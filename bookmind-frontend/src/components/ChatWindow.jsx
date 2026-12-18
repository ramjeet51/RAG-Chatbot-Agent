"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowUp, Loader2, Mic, Sparkles } from "lucide-react";
import CitationDrawer from "./CitationDrawer";
import VoiceModal from "./VoiceModal";
import { VOICE_ENABLED, askStream, getMessages } from "@/lib/api";

const CITE_RE = /\[Pages?\s+([\d,\s&-]+)\]/g;
const withCites = (t) =>
  t.replace(CITE_RE, (_, nums) =>
    nums.split(/\D+/).filter(Boolean).map((n) => `[Page ${n}](cite:${n})`).join(" "));

function Message({ m, index, onCite }) {
  const user = m.role === "user";
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index, 8) * 0.04, duration: 0.3 }}
      className={`flex ${user ? "justify-end" : "justify-start"}`}>
      <div className={user
        ? "max-w-[85%] rounded-2xl rounded-br-md bg-periwinkle/20 px-4 py-2.5 text-[15px]"
        : "glass max-w-[92%] rounded-2xl rounded-bl-md px-5 py-3.5 font-serif text-[17px] leading-[1.7] sm:max-w-[85%]"}>
        {user ? m.content : (
          <div className="md">
            <ReactMarkdown remarkPlugins={[remarkGfm]} urlTransform={(u) => u}
              components={{
                a: ({ href, children }) => href?.startsWith("cite:") ? (
                  <button onClick={() => onCite(Number(href.slice(5)), m.citations || [])}
                    className="mx-0.5 inline-flex items-center rounded-md border border-gold/40 bg-gold/10 px-1.5 py-px align-baseline font-sans text-xs font-medium text-gold transition hover:bg-gold/25">
                    {children}
                  </button>
                ) : <a href={href} target="_blank" rel="noreferrer" className="text-periwinkle underline">{children}</a>,
              }}>
              {withCites(m.content || "")}
            </ReactMarkdown>
            {m.streaming && <span className="caret" aria-hidden />}
          </div>
        )}
      </div>
    </motion.div>
  );
}

export default function ChatWindow({ book, progress }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [drawer, setDrawer] = useState({ open: false, page: 0, citations: [] });
  const [voiceOpen, setVoiceOpen] = useState(false);
  const scroller = useRef(null);
  const abort = useRef(null);
  const ready = book?.status === "ready";

  useEffect(() => {
    abort.current?.abort();
    setMessages([]); setError(""); setDrawer((d) => ({ ...d, open: false }));
    if (book?.status === "ready") getMessages(book.id).then(setMessages).catch(() => {});
  }, [book?.id, book?.status]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  /** Streams an answer into the chat. Used by both the text box and voice mode. */
  const ask = useCallback(async (question, onText) => {
    setError(""); setBusy(true);
    setMessages((m) => [...m, { role: "user", content: question }, { role: "assistant", content: "", streaming: true, citations: [] }]);
    const patch = (fn) => setMessages((m) => { const c = [...m]; c[c.length - 1] = fn(c[c.length - 1]); return c; });
    abort.current = new AbortController();
    try {
      const res = await askStream(book.id, question, {
        signal: abort.current.signal,
        onToken: (_, full) => { patch((x) => ({ ...x, content: full })); onText?.(full); },
        onCitations: (citations) => patch((x) => ({ ...x, citations })),
      });
      patch((x) => ({ ...x, streaming: false }));
      return res;
    } catch (e) {
      if (e.name !== "AbortError") setError(e.message);
      patch((x) => ({ ...x, streaming: false, content: x.content || "I couldn’t answer that. Try again." }));
      throw e;
    } finally { setBusy(false); }
  }, [book?.id]);

  function submit(e) {
    e.preventDefault();
    const q = input.trim();
    if (!q || busy || !ready) return;
    setInput("");
    ask(q).catch(() => {});
  }

  if (!book) {
    return (
      <div className="grid flex-1 place-items-center p-8 text-center">
        <div className="max-w-sm">
          <Sparkles className="mx-auto mb-4 text-gold" />
          <h1 className="font-serif text-3xl font-semibold">Ask your book anything</h1>
          <p className="mt-3 text-white/60">Upload a PDF, then ask in English, हिन्दी, Hinglish or ਪੰਜਾਬੀ — by typing or speaking. Answers come with the page they came from.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="border-b border-white/10 px-5 py-4 pl-14 md:pl-5">
        <h2 className="truncate font-serif text-xl font-semibold">{book.title}</h2>
        <p className="text-xs text-white/50">{book.total_pages} pages</p>
      </header>

      <div ref={scroller} className="flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-8">
        {book.status === "processing" && (
          <div className="glass mx-auto flex max-w-md items-center gap-3 rounded-2xl p-4 text-sm">
            <Loader2 className="animate-spin text-periwinkle" size={18} />
            <span>Indexing this book… {progress?.progress ?? 0}%. You can ask once it’s ready.</span>
          </div>
        )}
        {book.status === "failed" && (
          <div role="alert" className="mx-auto max-w-md rounded-2xl bg-rose/10 p-4 text-sm text-rose">
            Indexing failed{progress?.message ? `: ${progress.message}` : "."} Delete the book and upload it again.
          </div>
        )}
        {ready && messages.length === 0 && (
          <p className="pt-10 text-center text-white/45">Ask a question about this book to begin.</p>
        )}
        {messages.map((m, i) => (
          <Message key={m.id ?? i} m={m} index={i}
            onCite={(page, citations) => setDrawer({ open: true, page, citations })} />
        ))}
        {error && <p role="alert" className="text-center text-sm text-rose">{error}</p>}
      </div>

      <form onSubmit={submit} className="px-4 pb-4 sm:px-8">
        <div className="glass flex items-end gap-2 rounded-2xl p-2">
          <textarea value={input} rows={1} disabled={!ready} placeholder={ready ? "Ask in any language…" : "Available once indexing finishes"}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) submit(e); }}
            className="max-h-40 flex-1 resize-none bg-transparent px-3 py-2.5 text-[15px] outline-none placeholder:text-white/35 disabled:cursor-not-allowed" />
          {VOICE_ENABLED && (
            <button type="button" disabled={!ready || busy} onClick={() => setVoiceOpen(true)} aria-label="Ask by voice"
              className="grid h-10 w-10 place-items-center rounded-xl bg-white/10 text-gold transition hover:bg-white/15 disabled:opacity-40"><Mic size={19} /></button>
          )}
          <button type="submit" disabled={!ready || busy || !input.trim()} aria-label="Send question"
            className="grid h-10 w-10 place-items-center rounded-xl bg-periwinkle text-ink transition hover:brightness-110 disabled:opacity-40">
            {busy ? <Loader2 size={18} className="animate-spin" /> : <ArrowUp size={19} />}
          </button>
        </div>
      </form>

      <CitationDrawer {...drawer} onClose={() => setDrawer((d) => ({ ...d, open: false }))} />
      <AnimatePresence>
        {voiceOpen && <VoiceModal key="voice" onClose={() => setVoiceOpen(false)} onAsk={ask} />}
      </AnimatePresence>
    </div>
  );
}
