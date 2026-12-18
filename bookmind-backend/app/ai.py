"""Provider abstraction: Gemini (google-genai) or Ollama (HTTP)."""
import asyncio
import json
from typing import AsyncIterator

import httpx

from .config import settings
from .models import EMBED_DIM

_gemini = None


def _client():
    global _gemini
    if _gemini is None:
        from google import genai
        _gemini = genai.Client(api_key=settings.gemini_api_key)
    return _gemini


async def embed(texts: list[str], task: str = "RETRIEVAL_DOCUMENT") -> list[list[float]]:
    last: Exception | None = None
    for attempt in range(4):
        try:
            if settings.ai_provider == "ollama":
                async with httpx.AsyncClient(timeout=180) as c:
                    r = await c.post(f"{settings.ollama_base_url}/api/embed",
                                     json={"model": settings.embedding_model, "input": texts})
                    r.raise_for_status()
                    vecs = r.json()["embeddings"]
            else:
                from google.genai import types
                res = await _client().aio.models.embed_content(
                    model=settings.embedding_model, contents=texts,
                    config=types.EmbedContentConfig(task_type=task, output_dimensionality=EMBED_DIM),
                )
                vecs = [e.values for e in res.embeddings]
            if vecs and len(vecs[0]) != EMBED_DIM:
                raise ValueError(f"Embedding model returns {len(vecs[0])} dims; database expects {EMBED_DIM}.")
            return vecs
        except ValueError:
            raise
        except Exception as e:  # rate limits, transient network errors
            last = e
            await asyncio.sleep(2 ** attempt)
    raise RuntimeError(f"Embedding failed: {last}")


async def stream_llm(system: str, prompt: str) -> AsyncIterator[str]:
    if settings.ai_provider == "ollama":
        payload = {"model": settings.llm_model, "stream": True,
                   "messages": [{"role": "system", "content": system}, {"role": "user", "content": prompt}]}
        async with httpx.AsyncClient(timeout=None) as c:
            async with c.stream("POST", f"{settings.ollama_base_url}/api/chat", json=payload) as r:
                r.raise_for_status()
                async for line in r.aiter_lines():
                    if line:
                        tok = json.loads(line).get("message", {}).get("content", "")
                        if tok:
                            yield tok
    else:
        from google.genai import types
        stream = await _client().aio.models.generate_content_stream(
            model=settings.llm_model, contents=prompt,
            config=types.GenerateContentConfig(system_instruction=system, temperature=0.2),
        )
        async for chunk in stream:
            if chunk.text:
                yield chunk.text


async def complete(system: str, prompt: str) -> str:
    """Single, non-streaming completion (used for query translation)."""
    if settings.ai_provider == "ollama":
        async with httpx.AsyncClient(timeout=120) as c:
            r = await c.post(f"{settings.ollama_base_url}/api/chat", json={
                "model": settings.llm_model, "stream": False,
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": prompt}]})
            r.raise_for_status()
            return r.json()["message"]["content"].strip()
    from google.genai import types
    res = await _client().aio.models.generate_content(
        model=settings.llm_model, contents=prompt,
        config=types.GenerateContentConfig(system_instruction=system, temperature=0))
    return (res.text or "").strip()
