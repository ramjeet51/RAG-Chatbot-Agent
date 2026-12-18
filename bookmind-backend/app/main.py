import asyncio
import json
import logging
import os
import time
import uuid
from contextlib import asynccontextmanager

import fitz
from fastapi import BackgroundTasks, Depends, FastAPI, File, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from .ai import complete, embed, stream_llm
from .config import settings
from .database import SessionLocal, get_db, init_db, redis
from .ingestion import process_book
from .models import Book, BookChunk, ChatMessage
from .voice import router as voice_router

logging.basicConfig(level=logging.INFO)
TOP_K = 5

SYSTEM_PROMPT = """You are BookMind, a reading assistant for one specific book.
Rules:
1. Answer ONLY from the BOOK EXCERPTS provided. Never use outside knowledge. If the excerpts do not contain the answer, say so plainly.
2. Cite every claim inline with the page it came from, written exactly as [Page 14]. For several pages write [Page 14] [Page 15].
3. Reply in the SAME language AND script as the user's question: English stays English, Devanagari Hindi stays Devanagari, Hinglish typed in Roman letters stays Roman Hinglish, Gurmukhi Punjabi stays Gurmukhi. Keep the [Page N] marker in English. The excerpts may be in a different language than the question: translate the facts into the user's language, but keep commands, code and technical terms (such as Pod, kubectl, YAML) in English.
4. Be clear and concise. Use short Markdown lists only when they help."""


@asynccontextmanager
async def lifespan(_: FastAPI):
    os.makedirs(settings.upload_dir, exist_ok=True)
    await init_db()
    yield


app = FastAPI(title="BookMind AI", version="1.0.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=settings.origins, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"], expose_headers=["X-TTS-Cache"])
app.include_router(voice_router)


# ---------- health ----------
@app.get("/api/health")
async def health(db: AsyncSession = Depends(get_db)):
    out, ok = {}, True
    t = time.perf_counter()
    try:
        await db.execute(text("SELECT 1"))
        ext = (await db.execute(text("SELECT 1 FROM pg_extension WHERE extname='vector'"))).scalar()
        out["postgres"] = {"ok": True, "pgvector": bool(ext), "latency_ms": round((time.perf_counter() - t) * 1000, 1)}
        ok &= bool(ext)
    except Exception as e:
        out["postgres"], ok = {"ok": False, "error": str(e)[:200]}, False
    t = time.perf_counter()
    try:
        await redis.ping()
        out["redis"] = {"ok": True, "latency_ms": round((time.perf_counter() - t) * 1000, 1)}
    except Exception as e:
        out["redis"], ok = {"ok": False, "error": str(e)[:200]}, False
    return {"status": "ok" if ok else "degraded", **out}


# ---------- books ----------
@app.get("/api/books")
async def list_books(db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Book).order_by(Book.created_at.desc()))).scalars().all()
    return [b.to_dict() for b in rows]


@app.post("/api/books", status_code=201)
async def upload_book(tasks: BackgroundTasks, file: UploadFile = File(...), db: AsyncSession = Depends(get_db)):
    name = file.filename or "book.pdf"
    if not name.lower().endswith(".pdf"):
        raise HTTPException(400, "Only PDF files are supported")
    limit = settings.max_upload_mb * 1024 * 1024
    tmp = os.path.join(settings.upload_dir, f".{uuid.uuid4().hex}.part")
    size = 0
    with open(tmp, "wb") as f:
        while chunk := await file.read(1024 * 1024):
            size += len(chunk)
            if size > limit:
                f.close(); os.unlink(tmp)
                raise HTTPException(413, f"File exceeds {settings.max_upload_mb} MB")
            f.write(chunk)
    try:
        with fitz.open(tmp) as d:
            pages = d.page_count
    except Exception:
        os.unlink(tmp)
        raise HTTPException(400, "That file is not a readable PDF")
    book = Book(title=os.path.splitext(name)[0][:300], filename=name[:300], total_pages=pages, status="processing")
    db.add(book)
    await db.commit()
    path = os.path.join(settings.upload_dir, f"{book.id}.pdf")
    os.replace(tmp, path)
    tasks.add_task(process_book, book.id, path)
    return book.to_dict()


@app.delete("/api/books/{book_id}", status_code=204)
async def delete_book(book_id: int, db: AsyncSession = Depends(get_db)):
    if not await db.get(Book, book_id):
        raise HTTPException(404, "Book not found")
    await db.execute(delete(Book).where(Book.id == book_id))  # chunks + messages cascade
    await db.commit()
    await redis.delete(f"book_progress_last:{book_id}")
    try:
        os.unlink(os.path.join(settings.upload_dir, f"{book_id}.pdf"))
    except FileNotFoundError:
        pass


@app.get("/api/books/{book_id}/messages")
async def messages(book_id: int, db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(ChatMessage).where(ChatMessage.book_id == book_id)
                             .order_by(ChatMessage.id).limit(200))).scalars().all()
    return [m.to_dict() for m in rows]


# ---------- ask (SSE) ----------
class AskBody(BaseModel):
    question: str = Field(min_length=1, max_length=2000)


def sse(event: str, data) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


REWRITE_PROMPT = ("Rewrite the user's question as a short English search query for finding the answer in a book. "
                  "Translate from Hindi, Hinglish, Punjabi or any other language. Keep technical terms as they are. "
                  "Output only the query, nothing else.")


async def english_query(q: str) -> str:
    try:
        return (await complete(REWRITE_PROMPT, q)).strip().strip('"') or q
    except Exception:
        return q


@app.post("/api/books/{book_id}/ask")
async def ask(book_id: int, body: AskBody, db: AsyncSession = Depends(get_db)):
    book = await db.get(Book, book_id)
    if not book:
        raise HTTPException(404, "Book not found")
    if book.status != "ready":
        raise HTTPException(409, "This book is still being indexed")

    search_q = await english_query(body.question)
    queries = [body.question] if search_q.lower() == body.question.lower() else [body.question, search_q]
    best = {}
    for qvec in await embed(queries, "RETRIEVAL_QUERY"):
        dist = BookChunk.embedding.cosine_distance(qvec)
        found = (await db.execute(select(BookChunk, dist.label("d")).where(BookChunk.book_id == book_id)
                                  .order_by(dist).limit(TOP_K))).all()
        for c, d in found:
            if c.id not in best or d < best[c.id][1]:
                best[c.id] = (c, d)
    rows = sorted(best.values(), key=lambda x: x[1])[:TOP_K]
    context = "\n\n".join(f"[Page {c.page_number}]\n{c.content}" for c, _ in rows)
    citations = [{"page": c.page_number, "chunk_id": c.id, "excerpt": c.content, "score": round(1 - float(d), 4)}
                 for c, d in rows]
    recent = (await db.execute(select(ChatMessage).where(ChatMessage.book_id == book_id)
                               .order_by(ChatMessage.id.desc()).limit(6))).scalars().all()
    history = "\n".join(f"{m.role.upper()}: {m.content[:600]}" for m in reversed(recent))
    db.add(ChatMessage(book_id=book_id, role="user", content=body.question))
    await db.commit()

    convo = f"EARLIER CONVERSATION:\n{history}\n\n" if history else ""
    prompt = f"BOOK: {book.title}\n\nBOOK EXCERPTS:\n{context}\n\n{convo}QUESTION: {body.question}"

    async def gen():
        answer = []
        try:
            async for tok in stream_llm(SYSTEM_PROMPT, prompt):
                answer.append(tok)
                yield sse("token", {"text": tok})
            yield sse("citations", citations)
            yield sse("done", {})
        except asyncio.CancelledError:
            raise
        except Exception as e:
            logging.exception("ask failed")
            yield sse("error", {"message": str(e)[:300]})
        finally:
            if answer:
                async with SessionLocal() as s:
                    s.add(ChatMessage(book_id=book_id, role="assistant", content="".join(answer), citations=citations))
                    await s.commit()

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"})


# ---------- WebSocket progress ----------
@app.websocket("/ws/progress/{book_id}")
async def ws_progress(ws: WebSocket, book_id: int):
    origin = (ws.headers.get("origin") or "").rstrip("/")
    if origin and origin not in settings.origins:
        await ws.close(code=1008)
        return
    await ws.accept()
    pubsub = redis.pubsub()
    await pubsub.subscribe(f"book_progress:{book_id}")
    try:
        last = await redis.get(f"book_progress_last:{book_id}")
        if last:
            await ws.send_text(last)
            if json.loads(last)["status"] in ("ready", "failed"):
                return
        while True:
            msg = await pubsub.get_message(ignore_subscribe_messages=True, timeout=15)
            if msg:
                await ws.send_text(msg["data"])
                if json.loads(msg["data"])["status"] in ("ready", "failed"):
                    break
            else:
                await ws.send_text('{"type":"ping"}')  # keep-alive; also detects dead clients
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        await pubsub.unsubscribe()
        await pubsub.aclose()
        try:
            await ws.close()
        except RuntimeError:
            pass
