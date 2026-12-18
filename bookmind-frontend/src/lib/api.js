const API = process.env.NEXT_PUBLIC_API_URL;
const WS = process.env.NEXT_PUBLIC_WS_URL;
export const VOICE_ENABLED = process.env.NEXT_PUBLIC_ENABLE_VOICE !== "false";

async function json(res) {
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = (await res.json()).detail || msg; } catch {}
    throw new Error(typeof msg === "string" ? msg : "Request failed");
  }
  return res.status === 204 ? null : res.json();
}

export const listBooks = () => fetch(`${API}/books`, { cache: "no-store" }).then(json);
export const deleteBook = (id) => fetch(`${API}/books/${id}`, { method: "DELETE" }).then(json);
export const getMessages = (id) => fetch(`${API}/books/${id}/messages`, { cache: "no-store" }).then(json);

export function uploadBook(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const form = new FormData();
    form.append("file", file);
    xhr.open("POST", `${API}/books`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let body = {};
      try { body = JSON.parse(xhr.responseText); } catch {}
      xhr.status < 300 ? resolve(body) : reject(new Error(body.detail || "Upload failed"));
    };
    xhr.onerror = () => reject(new Error("Network error while uploading"));
    xhr.send(form);
  });
}

/** POST + Server-Sent Events. Resolves with { text, citations }. */
export async function askStream(bookId, question, { onToken, onCitations, signal } = {}) {
  const res = await fetch(`${API}/books/${bookId}/ask`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }), signal,
  });
  if (!res.ok) await json(res);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "", text = "", citations = [];
  const handle = (event, data) => {
    if (event === "token") { text += data.text; onToken?.(data.text, text); }
    else if (event === "citations") { citations = data; onCitations?.(data); }
    else if (event === "error") throw new Error(data.message);
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      let event = "message", data = "";
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data += line.slice(5).trim();
      }
      if (data) handle(event, JSON.parse(data));
    }
  }
  return { text, citations };
}

export async function stt(blob, language = "") {
  const form = new FormData();
  form.append("file", blob, "speech.webm");
  form.append("language", language);
  return fetch(`${API}/voice/stt`, { method: "POST", body: form }).then(json);
}

export async function tts(text) {
  const res = await fetch(`${API}/voice/tts`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }),
  });
  if (!res.ok) await json(res);
  return URL.createObjectURL(await res.blob());
}

/** Live indexing progress. Returns a close function. */
export function progressSocket(bookId, onMessage) {
  const ws = new WebSocket(`${WS}/progress/${bookId}`);
  ws.onmessage = (e) => {
    try { const m = JSON.parse(e.data); if (m.status) onMessage(m); } catch {}
  };
  return () => ws.close();
}
