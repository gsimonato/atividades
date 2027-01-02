// Service worker: guarda a casca do app para abrir sem internet.
// Os pedidos à API (script.google.com) não passam por aqui.
// Ao mudar qualquer arquivo do app, suba VERSAO (o publicar.py faz isso sozinho).
const VERSAO = "0.3.0-202701020000";
const CACHE = "gs-atividades-" + VERSAO;
const ARQUIVOS = [
  "./", "index.html", "estilo.css", "app.js", "loja.js", "nucleo.js",
  "manifest.webmanifest", "icones/icone.svg", "icones/icone-192.png", "icones/icone-512.png", "icones/icone-180.png",
];

self.addEventListener("install", ev => {
  ev.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS)));
});

self.addEventListener("activate", ev => {
  ev.waitUntil((async () => {
    const nomes = await caches.keys();
    await Promise.all(nomes.filter(n => n.startsWith("gs-atividades-") && n !== CACHE).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", ev => { if (ev.data === "ativar") self.skipWaiting(); });

// Casca: do cache primeiro (abre na hora, inclusive offline).
self.addEventListener("fetch", ev => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== "GET" || url.origin !== self.location.origin) return;
  ev.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (VERSAO === "dev") {            // desenvolvimento: rede primeiro, cache só sem internet
      try {
        const r = await fetch(ev.request);
        cache.put(ev.request, r.clone());
        return r;
      } catch (e) {
        const c = await cache.match(ev.request, { ignoreSearch: true });
        if (c) return c;
        if (ev.request.mode === "navigate") return cache.match("index.html");
        throw e;
      }
    }
    const achado = await cache.match(ev.request, { ignoreSearch: true });
    if (achado) return achado;
    try {
      return await fetch(ev.request);
    } catch (e) {
      if (ev.request.mode === "navigate") return cache.match("index.html");
      throw e;
    }
  })());
});
