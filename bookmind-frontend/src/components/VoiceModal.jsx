"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Mic, RotateCcw, Square, Volume2, VolumeX, X } from "lucide-react";
import { stt, tts } from "@/lib/api";

const LANGS = [
  { id: "auto", label: "Auto-Detect", code: "" },
  { id: "en", label: "English", code: "en" },
  { id: "hi", label: "हिन्दी / Hinglish", code: "hi" },
];
const HINT = {
  idle: "Tap the orb and ask your question",
  listening: "Listening… tap to finish",
  transcribing: "Transcribing…",
  thinking: "Reading the book…",
  speaking: "Speaking…",
};
const BARS = 28;

export default function VoiceModal({ onClose, onAsk }) {
  const [phase, setPhase] = useState("idle");
  const [lang, setLang] = useState("auto");
  const [heard, setHeard] = useState("");
  const [answer, setAnswer] = useState("");
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState("");
  const [hasAnswer, setHasAnswer] = useState(false);

  const r = useRef({ bars: [], chunks: [] }); // mutable, non-render state
  const orb = useRef(null);
  const mutedRef = useRef(false);
  const langRef = useRef("auto");
  mutedRef.current = muted; langRef.current = lang;

  const stopMic = useCallback(() => {
    const s = r.current;
    cancelAnimationFrame(s.raf);
    s.stream?.getTracks().forEach((t) => t.stop());
    s.ctx?.close().catch(() => {});
    s.stream = s.ctx = null;
    if (orb.current) orb.current.style.transform = "scale(1)";
    s.bars.forEach((b) => b && (b.style.height = "4px"));
  }, []);

  const stopAudio = useCallback(() => {
    const a = r.current.audio;
    if (a) { a.pause(); a.src = ""; }
    if (r.current.url) URL.revokeObjectURL(r.current.url);
    r.current.audio = r.current.url = null;
  }, []);

  const speak = useCallback(async (text, force = false) => {
    if (mutedRef.current && !force) return setPhase("idle");
    try {
      setPhase("speaking"); stopAudio();
      const url = await tts(text);
      const audio = new Audio(url);
      audio.muted = mutedRef.current && !force;
      r.current.audio = audio; r.current.url = url;
      audio.onended = () => setPhase("idle");
      await audio.play();
    } catch (e) { setError(e.message || "Couldn’t play the answer."); setPhase("idle"); }
  }, [stopAudio]);

  const handleBlob = useCallback(async (blob) => {
    try {
      setPhase("transcribing"); setAnswer("");
      const code = LANGS.find((l) => l.id === langRef.current)?.code || "";
      const { text } = await stt(blob, code);
      if (!text.trim()) { setError("I didn’t catch that. Tap the orb and try again."); return setPhase("idle"); }
      setHeard(text); setPhase("thinking");
      const res = await onAsk(text, (full) => setAnswer(full));
      r.current.last = res.text; setHasAnswer(true);
      await speak(res.text);
    } catch (e) { setError(e.message || "Something went wrong."); setPhase("idle"); }
  }, [onAsk, speak]);

  const stopRecording = useCallback(() => {
    const rec = r.current.rec;
    if (rec && rec.state !== "inactive") rec.stop();
  }, []);

  const startRecording = useCallback(async () => {
    setError(""); setHeard(""); setAnswer(""); stopAudio();
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { return setError("Microphone access is blocked. Allow it in your browser settings and try again."); }

    const s = r.current;
    s.stream = stream; s.chunks = [];
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const analyser = ctx.createAnalyser(); analyser.fftSize = 128;
    ctx.createMediaStreamSource(stream).connect(analyser);
    s.ctx = ctx;

    const rec = new MediaRecorder(stream, MediaRecorder.isTypeSupported("audio/webm") ? { mimeType: "audio/webm" } : undefined);
    rec.ondataavailable = (e) => e.data.size && s.chunks.push(e.data);
    rec.onstop = () => {
      stopMic();
      const blob = new Blob(s.chunks, { type: rec.mimeType || "audio/webm" });
      if (blob.size > 1500) handleBlob(blob);
      else { setError("That was too short. Tap the orb and try again."); setPhase("idle"); }
    };
    s.rec = rec; rec.start(250); setPhase("listening");

    const data = new Uint8Array(analyser.frequencyBinCount);
    const t0 = performance.now();
    let spoke = false, lastLoud = t0;
    const tick = () => {
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < BARS; i++) {
        const v = data[Math.floor((i / BARS) * data.length * 0.6)] / 255;
        sum += v;
        if (s.bars[i]) s.bars[i].style.height = `${4 + v * 64}px`;
      }
      const vol = sum / BARS;
      if (orb.current) orb.current.style.transform = `scale(${1 + Math.min(vol, 0.6) * 0.7})`;
      const now = performance.now();
      if (vol > 0.12) { spoke = true; lastLoud = now; }
      if ((spoke && now - lastLoud > 1700) || now - t0 > 60000) return stopRecording(); // auto-stop on silence
      s.raf = requestAnimationFrame(tick);
    };
    s.raf = requestAnimationFrame(tick);
  }, [handleBlob, stopAudio, stopMic, stopRecording]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); stopMic(); stopAudio(); };
  }, [onClose, stopMic, stopAudio]);

  function onOrb() {
    if (phase === "idle") startRecording();
    else if (phase === "listening") stopRecording();
    else if (phase === "speaking") { stopAudio(); setPhase("idle"); }
  }

  const busy = phase === "transcribing" || phase === "thinking";

  return (
    <motion.div role="dialog" aria-modal="true" aria-label="Voice mode"
      className="fixed inset-0 z-[60] flex flex-col items-center bg-ink/85 px-6 py-6 backdrop-blur-xl"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="flex w-full max-w-2xl items-center justify-between">
        <div className="glass flex rounded-full p-1" role="radiogroup" aria-label="Language">
          {LANGS.map((l) => (
            <button key={l.id} role="radio" aria-checked={lang === l.id} onClick={() => setLang(l.id)} disabled={phase !== "idle"}
              className={`rounded-full px-3 py-1.5 text-sm transition ${lang === l.id ? "bg-periwinkle text-ink" : "text-white/70 hover:text-white"}`}>
              {l.label}
            </button>
          ))}
        </div>
        <button onClick={onClose} aria-label="Close voice mode" className="rounded-full p-2.5 hover:bg-white/10"><X size={20} /></button>
      </div>

      <div className="flex flex-1 flex-col items-center justify-center gap-8">
        <div className="relative grid h-56 w-56 place-items-center">
          {phase === "thinking" && <motion.span className="absolute inset-0 rounded-full border border-periwinkle/50"
            animate={{ scale: [1, 1.25], opacity: [0.7, 0] }} transition={{ duration: 1.4, repeat: Infinity }} />}
          <div ref={orb} className="absolute inset-4 rounded-full transition-transform duration-75"
            style={{ background: "radial-gradient(circle at 35% 30%, #f2c46d, #8b9cff 55%, #2a2f66)", boxShadow: "0 0 70px 10px rgba(139,156,255,.35)",
              opacity: busy ? 0.55 : 1 }} />
          <button onClick={onOrb} disabled={busy} aria-label={phase === "listening" ? "Stop recording" : phase === "speaking" ? "Stop speaking" : "Start recording"}
            className="relative grid h-24 w-24 place-items-center rounded-full bg-ink/60 text-white backdrop-blur disabled:cursor-wait">
            {phase === "listening" || phase === "speaking" ? <Square size={26} fill="currentColor" /> : <Mic size={30} />}
          </button>
        </div>

        <div className="h-16" aria-hidden>
          {phase === "listening" && (
            <div className="flex h-full items-center gap-1">
              {Array.from({ length: BARS }, (_, i) => (
                <span key={i} ref={(el) => (r.current.bars[i] = el)} className="w-1 rounded-full bg-periwinkle" style={{ height: 4 }} />
              ))}
            </div>
          )}
          {phase === "speaking" && (
            <div className="flex h-full items-center gap-1.5">
              {Array.from({ length: 9 }, (_, i) => (
                <motion.span key={i} className="w-1.5 rounded-full bg-gold" animate={{ height: [8, 20 + ((i * 17) % 36), 8] }}
                  transition={{ duration: 0.7 + (i % 4) * 0.12, repeat: Infinity, ease: "easeInOut", delay: i * 0.05 }} />
              ))}
            </div>
          )}
        </div>

        <p className="text-sm text-white/60" aria-live="polite">{HINT[phase]}</p>
      </div>

      <div className="w-full max-w-2xl space-y-3 pb-2">
        {error && <p role="alert" className="text-center text-sm text-rose">{error}</p>}
        {heard && <p className="text-center text-sm text-white/55">“{heard}”</p>}
        {answer && <p className="mx-auto line-clamp-4 max-w-xl text-center font-serif text-lg leading-relaxed">{answer.replace(/\[Pages?[^\]]*\]/g, "")}</p>}
        <div className="flex justify-center gap-2 pt-1">
          <button onClick={() => { const next = !muted; setMuted(next); if (r.current.audio) r.current.audio.muted = next; }}
            className="glass flex items-center gap-2 rounded-full px-4 py-2 text-sm hover:bg-white/10">
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />} {muted ? "Unmute" : "Mute"}
          </button>
          <button disabled={!hasAnswer || busy} onClick={() => { setMuted(false); speak(r.current.last, true); }}
            className="glass flex items-center gap-2 rounded-full px-4 py-2 text-sm hover:bg-white/10 disabled:opacity-40">
            <RotateCcw size={16} /> Replay
          </button>
        </div>
      </div>
    </motion.div>
  );
}
