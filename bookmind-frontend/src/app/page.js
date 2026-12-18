"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { MotionConfig } from "framer-motion";
import { Menu } from "lucide-react";
import Sidebar from "@/components/Sidebar";
import ChatWindow from "@/components/ChatWindow";
import { listBooks, progressSocket } from "@/lib/api";

export default function Home() {
  const [books, setBooks] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [progress, setProgress] = useState({});
  const [navOpen, setNavOpen] = useState(false);
  const sockets = useRef({});

  const refresh = useCallback(async () => {
    try { setBooks(await listBooks()); } catch {}
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  // One WebSocket per book that is still indexing
  useEffect(() => {
    for (const b of books) {
      if (b.status !== "processing" || sockets.current[b.id]) continue;
      sockets.current[b.id] = progressSocket(b.id, (m) => {
        setProgress((p) => ({ ...p, [b.id]: m }));
        if (m.status !== "processing") {
          sockets.current[b.id]?.();
          delete sockets.current[b.id];
          refresh();
        }
      });
    }
  }, [books, refresh]);

  useEffect(() => () => Object.values(sockets.current).forEach((close) => close()), []);

  const active = books.find((b) => b.id === activeId) || null;

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex h-dvh overflow-hidden">
        <Sidebar
          books={books} activeId={activeId} progress={progress} open={navOpen}
          onSelect={(id) => { setActiveId(id); setNavOpen(false); }}
          onUploaded={(book) => { setBooks((b) => [book, ...b]); setActiveId(book.id); setNavOpen(false); }}
          onDeleted={(id) => { setBooks((b) => b.filter((x) => x.id !== id)); if (id === activeId) setActiveId(null); }}
          onClose={() => setNavOpen(false)}
        />
        <main className="relative flex min-w-0 flex-1 flex-col">
          <button onClick={() => setNavOpen(true)} aria-label="Open library"
            className="glass absolute left-3 top-3 z-10 rounded-xl p-2 md:hidden"><Menu size={20} /></button>
          <ChatWindow book={active} progress={active ? progress[active.id] : null} />
        </main>
      </div>
    </MotionConfig>
  );
}
