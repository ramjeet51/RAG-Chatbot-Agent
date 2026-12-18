"use client";
import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Quote, X } from "lucide-react";

export default function CitationDrawer({ open, page, citations = [], onClose }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const matching = citations.filter((c) => c.page === page);
  const others = citations.filter((c) => c.page !== page);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div key="scrim" className="fixed inset-0 z-40 bg-black/50" onClick={onClose}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.aside key="drawer" role="dialog" aria-label={`Source excerpts for page ${page}`}
            className="glass fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col bg-deep/80"
            initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 34 }}>
            <header className="flex items-center justify-between border-b border-white/10 p-4">
              <div>
                <p className="font-serif text-lg font-semibold text-gold">Page {page}</p>
                <p className="text-xs text-white/50">Passages used for this answer</p>
              </div>
              <button onClick={onClose} aria-label="Close sources" className="rounded-lg p-2 hover:bg-white/10"><X size={18} /></button>
            </header>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {matching.length === 0 && <p className="text-sm text-white/50">No excerpt was stored for this page.</p>}
              {matching.map((c) => <Excerpt key={c.chunk_id} c={c} primary />)}
              {others.length > 0 && <p className="pt-3 text-xs text-white/45">Also retrieved</p>}
              {others.map((c) => <Excerpt key={c.chunk_id} c={c} />)}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

function Excerpt({ c, primary }) {
  return (
    <figure className={`rounded-2xl border p-4 ${primary ? "border-gold/40 bg-gold/5" : "border-white/10 bg-white/[.03]"}`}>
      <figcaption className="mb-2 flex items-center justify-between text-xs">
        <span className={`flex items-center gap-1.5 font-medium ${primary ? "text-gold" : "text-white/60"}`}><Quote size={13} /> Page {c.page}</span>
        <span className="text-white/40">match {Math.round(c.score * 100)}%</span>
      </figcaption>
      <blockquote className="font-serif text-[15px] leading-relaxed text-white/85">{c.excerpt}</blockquote>
    </figure>
  );
}
