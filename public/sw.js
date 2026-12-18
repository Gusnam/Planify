/* Planify service worker — installable app + an offline shell.
 *
 * Three lanes, deliberately narrow:
 *   1. Navigations (HTML): network-first, so a signed-in member always
 *      gets a fresh page; the cached copy is the offline fallback.
 *   2. Static assets (css/js/icons/fonts): stale-while-revalidate —
 *      instant paint from cache, refreshed in the background. The
 *      router already serves these compressed with ETags, so the
 *      revalidate is a cheap 304 most of the time.
 *   3. Everything else (the JSON APIs, POSTs, the ICS feed): never
 *      touched. A cache in front of tasks.php or prefs.php would show
 *      stale boards and swallow writes.
 *
 * Bump VERSION to invalidate every cache at once.
 */
const VERSION = 'planify-v1';
const PAGES = VERSION + '-pages';
const STATIC = VERSION + '-static';

const STATIC_EXT = /\.(?:css|js|mjs|png|jpg|jpeg|svg|webp|ico|woff2?|ttf|json|map)$/i;

self.addEventListener('install', event => {
  // activate on the next load rather than waiting for every tab to close
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(k => k !== PAGES && k !== STATIC)
      .map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'planify-skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;                 // writes are never cached
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;  // fonts/CDN stay with the network

  // navigations: fresh HTML when online, the cached shell when not
  if (req.mode === 'navigate') {
    event.respondWith(networkFirstPages(req));
    return;
  }

  // the JSON APIs and anything explicitly no-store: pass straight through
  if (/\.php$/i.test(url.pathname)) return;
  if (STATIC_EXT.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(req));
  }
});

async function networkFirstPages(req) {
  const cache = await caches.open(PAGES);
  try {
    const fresh = await fetch(req);
    /* Cache only clean URLs: query strings here are cache-busters and
       one-shot notices (?z=, ?registered=1), and storing every variant
       would let the cache grow without bound. */
    if (fresh && fresh.ok && new URL(req.url).search === '') {
      cache.put(req, fresh.clone());
    }
    return fresh;
  } catch (err) {
    const cached = await cache.match(req, { ignoreSearch: false });
    if (cached) return cached;
    // last resort: the app shell, so the offline card can explain itself
    const shell = await cache.match('index.php') || await cache.match('./index.php');
    if (shell) return shell;
    throw err;
  }
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(STATIC);
  const cached = await cache.match(req);
  const refresh = fetch(req)
    .then(res => {
      if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
      return res;
    })
    .catch(() => null);
  return cached || (await refresh) || Response.error();
}
