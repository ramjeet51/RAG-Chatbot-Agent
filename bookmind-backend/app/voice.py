import asyncio
import hashlib
import os
import re
import tempfile

import edge_tts
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .config import settings
from .database import redis_bin

router = APIRouter(prefix="/api/voice", tags=["voice"])
_model, _lock = None, asyncio.Lock()
TTS_TTL = 60 * 60 * 24


def _require_voice():
    if not settings.enable_voice_mode:
        raise HTTPException(503, "Voice mode is disabled")


async def _whisper():
    global _model
    async with _lock:
        if _model is None:
            from faster_whisper import WhisperModel
            _model = await asyncio.to_thread(WhisperModel, settings.whisper_model_size, device="cpu", compute_type="int8")
    return _model


@router.post("/stt")
async def stt(file: UploadFile = File(...), language: str = Form("")):
    _require_voice()
    data = await file.read()
    if not data or len(data) > 25 * 1024 * 1024:
        raise HTTPException(400, "Audio missing or larger than 25 MB")
    suffix = ".wav" if (file.filename or "").endswith(".wav") else ".webm"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(data)
        path = tmp.name
    try:
        model = await _whisper()

        def run():
            segs, info = model.transcribe(path, language=language or None, vad_filter=True, beam_size=5)
            return " ".join(s.text.strip() for s in segs).strip(), info

        text, info = await asyncio.to_thread(run)
        return {"text": text, "language": info.language, "probability": round(info.language_probability, 3)}
    finally:
        os.unlink(path)


def clean_for_speech(text: str) -> str:
    text = re.sub(r"\[Pages?[^\]]*\]", "", text)              # drop citation markers
    text = re.sub(r"[*_`#>]+|\[([^\]]+)\]\([^)]*\)", r"\1", text)
    return re.sub(r"\s+", " ", text).strip()


def pick_voice(text: str) -> str:
    if re.search(r"[\u0900-\u097F]", text):
        return "hi-IN-SwaraNeural"
    if re.search(r"[\u0A00-\u0A7F]", text):
        return "pa-IN-GurpreetNeural"
    return "en-IN-NeerjaNeural"


class TTSBody(BaseModel):
    text: str = Field(min_length=1, max_length=6000)
    voice: str | None = None


@router.post("/tts")
async def tts(body: TTSBody):
    _require_voice()
    text = clean_for_speech(body.text)[:3000]
    if not text:
        raise HTTPException(400, "Nothing to speak")
    voice = body.voice or pick_voice(text)
    key = "tts:" + hashlib.sha256(f"{voice}|{text}".encode()).hexdigest()
    headers = {"Cache-Control": "no-store", "X-Accel-Buffering": "no"}

    cached = await redis_bin.get(key)
    if cached:
        return StreamingResponse(iter([cached]), media_type="audio/mpeg", headers={**headers, "X-TTS-Cache": "hit"})

    async def gen():
        buf = bytearray()
        for v in dict.fromkeys([voice, settings.default_tts_voice]):  # fall back if a voice is unavailable
            try:
                async for ch in edge_tts.Communicate(text, v).stream():
                    if ch["type"] == "audio":
                        buf.extend(ch["data"])
                        yield ch["data"]
                break
            except Exception:
                if buf:
                    return
        if buf:
            await redis_bin.set(key, bytes(buf), ex=TTS_TTL)

    return StreamingResponse(gen(), media_type="audio/mpeg", headers={**headers, "X-TTS-Cache": "miss"})
