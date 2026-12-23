const sw = globalThis as unknown as ServiceWorkerGlobalScope;
/** Remplacés à la compilation par vite.config.ts. */
declare const __VERSION__: string;
declare const __FICHIERS__: string[];

const PREFIXE = 'suivi-depenses-interface-';
const CACHE = PREFIXE + __VERSION__;
const PORTEE = new URL(sw.registration.scope);
const connus = new Set(__FICHIERS__.map((f) => new URL(f, PORTEE).href));

sw.addEventListener('install', (e) => {
  // addAll est atomique : une installation incomplète laisse l'ancienne version en place.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(__FICHIERS__.map((f) => new Request(new URL(f, PORTEE), { cache: 'reload' })))));
});

sw.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(cles.filter((k) => k.startsWith(PREFIXE) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => sw.clients.claim()),
  );
});

// La nouvelle version attend l'accord de l'utilisateur.
sw.addEventListener('message', (e) => {
  if (e.data === 'ACTIVER') void sw.skipWaiting();
});

sw.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  // Liste blanche : uniquement les fichiers de l'interface. Aucune réponse Google ne passe par ici.
  if (request.method !== 'GET' || url.origin !== PORTEE.origin || !url.pathname.startsWith(PORTEE.pathname)) return;
  url.search = '';
  url.hash = '';
  const cible = request.mode === 'navigate' ? PORTEE.href : url.href;
  if (request.mode !== 'navigate' && !connus.has(cible)) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(cible)).then((r) => r ?? fetch(request)));
});
