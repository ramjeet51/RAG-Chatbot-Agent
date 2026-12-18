"use client";
import { useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BookMarked, FileUp, Trash2, X } from "lucide-react";
import { deleteBook, uploadBook } from "@/lib/api";

const MAX_MB = Number(process.env.NEXT_PUBLIC_MAX_UPLOAD_MB || 100);

const PILL = {
  ready: "bg-emerald-400/15 text-emerald-300",
  processing: "bg-periwinkle/15 text-periwinkle",
  failed: "bg-rose/15 text-rose",
};
const LABEL = { ready: "Ready", processing: "Indexing", failed: "Failed" };

function GlowBar({ value }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10" role="progressbar"
      aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <motion.div className="h-full rounded-full bg-gradient-to-r from-periwinkle to-gold"
        style={{ boxShadow: "0 0 14px 2px rgba(139,156,255,.65)" }}
        initial={false} animate={{ width: `${value}%` }} transition={{ ease: "easeOut", duration: 0.5 }} />
    </div>
  );
}

export default function Sidebar({ books, activeId, progress, open, onSelect, onUploaded, onDeleted, onClose }) {
  const [drag, setDrag] = useState(false);
  const [upload, setUpload] = useState(null); // { name, pct }
  const [error, setError] = useState("");
  const input = useRef(null);

  async function handleFile(file) {
    setError("");
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) return setError("Choose a PDF file.");
    if (file.size > MAX_MB * 1024 * 1024) return setError(`This file is over ${MAX_MB} MB.`);
    setUpload({ name: file.name, pct: 0 });
    try {
      onUploaded(await uploadBook(file, (pct) => setUpload({ name: file.name, pct })));
    } catch (e) { setError(e.message); }
    setUpload(null);
  }

  async function remove(e, book) {
    e.stopPropagation();
    if (!window.confirm(`Delete “${book.title}” and its chat history?`)) return;
    try { await deleteBook(book.id); onDeleted(book.id); } catch (err) { setError(err.message); }
  }

  return (
    <>
      {open && <div className="fixed inset-0 z-20 bg-black/60 md:hidden" onClick={onClose} />}
      <aside className={`glass fixed inset-y-0 left-0 z-30 flex w-80 max-w-[85vw] flex-col gap-4 border-y-0 border-l-0 p-4 transition-transform md:static md:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-periwinkle to-gold text-ink"><BookMarked size={18} /></span>
            <span className="font-serif text-xl font-semibold tracking-tight">BookMind</span>
          </div>
          <button onClick={onClose} aria-label="Close library" className="rounded-lg p-1.5 hover:bg-white/10 md:hidden"><X size={18} /></button>
        </div>

        <div role="button" tabIndex={0} onClick={() => input.current?.click()}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); handleFile(e.dataTransfer.files?.[0]); }}
          className={`cursor-pointer rounded-2xl border border-dashed p-4 text-center transition-colors ${drag ? "border-periwinkle bg-periwinkle/10" : "border-white/15 hover:border-white/30"}`}>
          <input ref={input} type="file" accept="application/pdf,.pdf" hidden
            onChange={(e) => { handleFile(e.target.files?.[0]); e.target.value = ""; }} />
          {upload ? (
            <div className="space-y-2 text-left">
              <p className="truncate text-sm">Uploading {upload.name}</p>
              <GlowBar value={upload.pct} />
            </div>
          ) : (
            <>
              <FileUp className="mx-auto mb-1.5 text-periwinkle" size={22} />
              <p className="text-sm font-medium">Drop a PDF or browse</p>
              <p className="text-xs text-white/50">Up to {MAX_MB} MB</p>
            </>
          )}
        </div>
        {error && <p role="alert" className="rounded-lg bg-rose/10 px-3 py-2 text-xs text-rose">{error}</p>}

        <nav className="-mx-1 flex-1 space-y-1 overflow-y-auto px-1" aria-label="Your books">
          {books.length === 0 && <p className="px-2 pt-4 text-sm text-white/45">Your library is empty. Upload a book to start asking questions.</p>}
          <AnimatePresence initial={false}>
            {books.map((b) => {
              const live = progress[b.id];
              const pct = live?.progress ?? 0;
              return (
                <motion.div key={b.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -20 }}>
                  <div onClick={() => onSelect(b.id)} role="button" tabIndex={0}
                    onKeyDown={(e) => e.key === "Enter" && onSelect(b.id)}
                    className="group relative w-full cursor-pointer rounded-xl p-3 text-left">
                    {activeId === b.id && (
                      <motion.span layoutId="active-book" className="absolute inset-0 rounded-xl border border-periwinkle/40 bg-periwinkle/10"
                        transition={{ type: "spring", stiffness: 420, damping: 36 }} />
                    )}
                    <div className="relative">
                      <div className="flex items-start justify-between gap-2">
                        <span className="line-clamp-2 text-sm font-medium leading-snug">{b.title}</span>
                        <button aria-label={`Delete ${b.title}`} onClick={(e) => remove(e, b)}
                          className="rounded-md p-1 text-white/40 opacity-0 transition hover:bg-white/10 hover:text-rose focus-visible:opacity-100 group-hover:opacity-100">
                          <Trash2 size={15} />
                        </button>
                      </div>
                      <div className="mt-2 flex items-center gap-2 text-xs">
                        <span className={`rounded-full px-2 py-0.5 font-medium ${PILL[b.status]}`}>{LABEL[b.status]}</span>
                        <span className="rounded-full bg-white/10 px-2 py-0.5 text-white/60">{b.total_pages} pages</span>
                      </div>
                      {b.status === "processing" && (
                        <div className="mt-2.5 space-y-1">
                          <GlowBar value={pct} />
                          <p className="truncate text-[11px] text-white/50">{live?.message || "Waiting to start"} · {pct}%</p>
                        </div>
                      )}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </nav>
      </aside>
    </>
  );
}
