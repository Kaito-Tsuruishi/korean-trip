"use strict";

// オフラインでも動かすための仕組み(サービスワーカー)。
// - アプリ本体(HTML、CSS、JS、教材): つながるときは新しいものを取り、だめなら保存分を使う
// - 音声: ファイル名が内容で決まり、変わらないので、保存分があればそれを使う
const SHELL = "shell-v1";
const AUDIO = "audio-v1";
const SHELL_FILES = ["./", "index.html", "style.css", "app.js", "data.json", "manifest.json", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-180.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.addAll(SHELL_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== AUDIO).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// iPhone は音声を「範囲指定」で取りに来る。保存してある全体から、求められた範囲だけを切り出して返す
async function rangeResponse(request, full) {
  const header = request.headers.get("range");
  const match = header && /bytes=(\d*)-(\d*)/.exec(header);
  if (!match) return full;
  const data = await full.arrayBuffer();
  const size = data.byteLength;
  let start = match[1] === "" ? Math.max(0, size - Number(match[2])) : Number(match[1]);
  let end = match[1] === "" || match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }
  return new Response(data.slice(start, end + 1), {
    status: 206,
    statusText: "Partial Content",
    headers: {
      "Content-Type": full.headers.get("Content-Type") || "audio/mpeg",
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes",
    },
  });
}

async function audioResponse(request) {
  const cache = await caches.open(AUDIO);
  const key = request.url; // 範囲指定のヘッダーに関係なく、同じファイルは同じ保存分を使う
  let full = await cache.match(key);
  if (!full) {
    const fetched = await fetch(key);
    if (!fetched.ok) return fetched;
    await cache.put(key, fetched.clone());
    full = fetched;
  }
  return rangeResponse(request, full);
}

async function shellResponse(request) {
  const cache = await caches.open(SHELL);
  try {
    const fresh = await fetch(request);
    if (fresh.ok) cache.put(request, fresh.clone());
    return fresh;
  } catch (err) {
    const saved = await cache.match(request, { ignoreSearch: true });
    if (saved) return saved;
    throw err;
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(url.pathname.includes("/audio/") ? audioResponse(request) : shellResponse(request));
});
