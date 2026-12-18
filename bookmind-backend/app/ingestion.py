import asyncio
import json
import logging
import re
import uuid

import fitz  # pymupdf
from sqlalchemy import update

from .ai import embed
from .config import settings
from .database import SessionLocal, redis
from .models import Book, BookChunk

log = logging.getLogger("bookmind.ingest")
RELEASE = "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end"
EMBED_BATCH = 48


async def publish(book_id: int, progress: int, status: str = "processing", message: str = "") -> None:
    payload = json.dumps({"book_id": book_id, "progress": progress, "status": status, "message": message})
    await redis.set(f"book_progress_last:{book_id}", payload, ex=3600)
    await redis.publish(f"book_progress:{book_id}", payload)


def split_text(text: str, size: int, overlap: int) -> list[str]:
    text = re.sub(r"\s+", " ", text.replace("\x00", "")).strip()
    out, i = [], 0
    while i < len(text):
        end = min(i + size, len(text))
        if end < len(text):
            cut = max(text.rfind(s, i + size // 2, end) for s in (". ", "। ", "? ", "! ", " "))
            if cut > 0:
                end = cut + 1
        piece = text[i:end].strip()
        if piece:
            out.append(piece)
        if end >= len(text):
            break
        i = max(end - overlap, i + 1)
    return out


async def process_book(book_id: int, path: str) -> None:
    key, token = f"lock:book:{book_id}", uuid.uuid4().hex
    if not await redis.set(key, token, nx=True, ex=7200):
        log.warning("book %s already being indexed", book_id)
        return
    try:
        await publish(book_id, 0, message="Reading pages")
        doc = await asyncio.to_thread(fitz.open, path)
        total = doc.page_count
        pieces: list[tuple[int, int, str]] = []
        for p in range(total):
            text = await asyncio.to_thread(lambda n=p: doc.load_page(n).get_text("text"))
            for idx, piece in enumerate(split_text(text, settings.chunk_size, settings.chunk_overlap)):
                pieces.append((p + 1, idx, piece))
            if p % 5 == 0 or p == total - 1:
                await publish(book_id, int(30 * (p + 1) / total), message=f"Reading page {p + 1} of {total}")
        doc.close()
        if not pieces:
            raise ValueError("No extractable text found. Scanned PDFs need OCR before upload.")

        done = 0
        async with SessionLocal() as db:
            for s in range(0, len(pieces), EMBED_BATCH):
                batch = pieces[s:s + EMBED_BATCH]
                vecs = await embed([b[2] for b in batch])
                db.add_all([BookChunk(book_id=book_id, page_number=pg, chunk_index=ix, content=tx, embedding=v)
                            for (pg, ix, tx), v in zip(batch, vecs)])
                await db.commit()
                done += len(batch)
                await publish(book_id, 30 + int(70 * done / len(pieces)), message=f"Indexing {done} of {len(pieces)} passages")
            await db.execute(update(Book).where(Book.id == book_id).values(status="ready", total_pages=total))
            await db.commit()
        await publish(book_id, 100, "ready", "Ready to ask")
    except Exception as e:
        log.exception("indexing failed for book %s", book_id)
        async with SessionLocal() as db:
            await db.execute(update(Book).where(Book.id == book_id).values(status="failed"))
            await db.commit()
        await publish(book_id, 0, "failed", str(e)[:300])
    finally:
        await redis.eval(RELEASE, 1, key, token)
