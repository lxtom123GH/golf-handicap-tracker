// ==========================================
// sw.js — offline-first app shell (BL-OFF-01)
// ==========================================
//
// Strategy (chosen for a golf course with patchy signal):
// - Navigations: network-first so deploys land immediately, falling back to
//   the cached shell when offline. The shell then boots from localStorage
//   (in-flight round, BL-UX-11 hydration) and Firestore's persistent
//   IndexedDB cache (rounds data + queued writes) — both already in place.
// - /assets/*: cache-first. Vite content-hashes these filenames, so a cached
//   entry can never be stale; new deploys reference new hashes via the
//   (network-first) HTML.
// - Icons/manifest: cache-first with backfill.
// - Everything else (Firestore, Open-Meteo, emulators, Vite dev modules):
//   untouched passthrough — caching an API response here would be a lie.

const CACHE_NAME = 'golf-app-v7.1.0-shell';
// A missing file can be rewritten to a successful HTML response. Only
// accept the expected media type, including when reading older cache entries.
function validResponse(path, res) {
    if (!res?.ok || res.type !== 'basic') return false;
    const mime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (path === '/') return mime === 'text/html';
    if (path === '/manifest.json' && mime === 'application/manifest+json') return true;
    if (path.endsWith('.json')) return mime === 'application/json';
    if (/\.(?:png|jpe?g|webp|gif|svg|ico|avif)$/.test(path)) return mime.startsWith('image/');
    if (path.startsWith('/courses/')) return false;
    if (path.endsWith('.css')) return mime === 'text/css';
    return path.endsWith('.js') &&
        ['text/javascript', 'application/javascript', 'application/ecmascript', 'text/ecmascript'].includes(mime);
}

const PRECACHE = ['/', '/manifest.json', '/favicon.ico'];

// The first page loads its JS/CSS before this worker controls it. Waiting for
// later fetch events leaves those boot assets uncached until an online reload.
// Vite emits the exact hashed build list. Validate and store every required
// asset before replacing the shell, preserving the previous shell on failure.
async function prepareOfflineShell() {
    const response = await fetch('/offline-shell.json', { cache: 'no-store', redirect: 'error' });
    if (!validResponse('/offline-shell.json', response)) throw new Error('Offline build manifest unavailable');
    const assets = await response.json();
    if (!Array.isArray(assets) || assets.length === 0 ||
        !assets.every(path => typeof path === 'string' && /^\/assets\/[\w.-]+\.(?:js|css)$/.test(path))) {
        throw new Error('Invalid offline build manifest');
    }
    const paths = ['/', ...new Set(assets)];
    const responses = await Promise.all(paths.map(async path => {
        const res = await fetch(path, { cache: 'no-store', redirect: 'error' });
        if (!validResponse(path, res)) {
            throw new Error(`Invalid offline shell response: ${path}`);
        }
        return res;
    }));
    const cache = await caches.open(CACHE_NAME);
    // Store these exact validated responses; addAll would fetch again and race
    // a deployment. If a body read or cache write fails, keep the old HTML.
    await Promise.all(paths.slice(1).map((path, i) => cache.put(path, responses[i + 1])));
    await cache.put('/', responses[0]);
    // Optional icons must not stop a complete app shell from activating.
    await Promise.allSettled(PRECACHE.filter(path => path !== '/').map(async path => {
        const res = await fetch(path);
        if (validResponse(path, res)) await cache.put(path, res);
    }));
}

self.addEventListener('install', (event) => {
    event.waitUntil(
        prepareOfflineShell()
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then(names =>
            Promise.all(names.map(n => n !== CACHE_NAME ? caches.delete(n) : null))
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return; // Firestore/APIs pass through

    // App shell: network-first, cache the fresh copy, fall back when offline.
    //
    // F-16: the cache write is GUARDED, the way the asset branch below always
    // was. Unguarded, a golf-club captive portal answering 200 with its own
    // "sign in to continue" page, or a transient 502 from hosting, overwrote
    // the only thing that can serve this app offline — and the player found
    // out on the first tee. `res.type === 'basic'` is what rejects a portal
    // interception: a same-origin navigation that ends up somewhere else comes
    // back 'opaqueredirect' or 'cors', never 'basic'.
    if (req.mode === 'navigate') {
        event.respondWith(
            fetch(req)
                .then(res => {
                    if (validResponse('/', res)) {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then(c => c.put('/', copy));
                    }
                    return res;
                })
                .catch(async () => {
                    const shell = await caches.match('/');
                    return validResponse('/', shell) ? shell : undefined;
                })
        );
        return;
    }

    // Course files (public/courses/*.json + imagery): stale-while-revalidate.
    // Serve the cached copy at once (no signal on the course is fine), and
    // refresh it in the background whenever we're online. Owner 2026-10-04:
    // the context aerial never appeared because course files were plain
    // cache-first and CACHE_NAME had never been bumped since they were added,
    // so every installed phone kept its first keperra.json forever.
    if (url.pathname.startsWith('/courses/')) {
        event.respondWith(
            caches.open(CACHE_NAME).then(cache => cache.match(req).then(candidate => {
                const hit = validResponse(url.pathname, candidate) ? candidate : undefined;
                const fresh = fetch(req).then(res => {
                    if (validResponse(url.pathname, res)) cache.put(req, res.clone());
                    return res;
                }).catch(() => hit);
                if (hit) { event.waitUntil(fresh); return hit; }
                return fresh;
            }))
        );
        return;
    }

    // Hashed build assets + static icons: cache-first with backfill.
    const isImmutable = url.pathname.startsWith('/assets/')
        || url.pathname.startsWith('/icons/')
        || url.pathname === '/manifest.json'
        || url.pathname === '/favicon.ico';
    if (isImmutable) {
        // A module/link request sends Origin even on the same origin; an
        // install-time fetch does not. Preview/hosting can return Vary: Origin.
        // These generated public JS/CSS files are identical for every user.
        // Keep normal Vary matching for icons and every other resource.
        const publicBuildAsset = /^\/assets\/[\w.-]+\.(?:js|css)$/.test(url.pathname);
        event.respondWith(
            caches.match(req, { ignoreVary: publicBuildAsset }).then(async hit => {
                if (validResponse(url.pathname, hit)) return hit;
                const res = await fetch(req);
                if (validResponse(url.pathname, res)) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then(c => c.put(req, copy));
                }
                return res;
            })
        );
    }
    // Anything else (Vite dev modules etc.): default network handling.
});
