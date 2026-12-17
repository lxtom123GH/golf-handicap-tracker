// ==========================================
// sw-courses-poison.test.js
// Cache-poisoning guards for the two fetch branches that still wrote any
// 200 OK 'basic' response into the offline cache:
//  - navigations cached at '/' must be real text/html (a SPA fallback for an
//    asset URL or a captive-portal page is not the shell), and
//  - /courses/* must be JSON for .json URLs and image/* for imagery: a
//    MISSING course hits the hosting ** -> /index.html rewrite and comes
//    back 200 text/html, which would poison the offline course data.
// Same harness style as sw-course-refresh.test.js: public/sw.js runs verbatim.
// ==========================================
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SW_SRC = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8');

function makeCaches() {
    const entries = new Map();
    return {
        entries,
        open: async () => ({
            put: async (req, res) => { entries.set(typeof req === 'string' ? req : req.url, res); },
            match: async (req) => entries.get(typeof req === 'string' ? req : req.url),
        }),
        match: async (req) => entries.get(typeof req === 'string' ? req : req.url),
        keys: async () => [],
        delete: async () => true,
        add: async () => { },
    };
}
// A real overlay: the worker now rejects empty or unusable course JSON.
const GOOD = readFileSync(resolve(process.cwd(), 'public/courses/keperra.json'), 'utf8');
const response = (body, { ok = true, status = 200, type = 'basic', mime = 'text/html' } = {}) => ({
    ok, status, type, body,
    headers: new Headers({ 'content-type': mime }),
    json: async () => JSON.parse(body),
    clone() { return { ...this, clone: this.clone }; },
});
function loadWorker(fetchImpl, store = makeCaches()) {
    const listeners = {};
    const scope = {
        addEventListener: (t, fn) => { listeners[t] = fn; },
        location: { origin: 'https://golf.example' },
        skipWaiting: () => Promise.resolve(), clients: { claim: () => Promise.resolve() },
        caches: store, fetch: fetchImpl, listeners,
    };
    // eslint-disable-next-line no-new-func
    new Function('self', 'caches', 'fetch', 'URL', SW_SRC)(scope, store, fetchImpl, URL);
    return scope;
}
async function dispatch(scope, url, mode) {
    let answered; const waits = [];
    scope.listeners.fetch({
        request: { url, method: 'GET', mode },
        respondWith: (p) => { answered = p; },
        waitUntil: (p) => { waits.push(p); },
    });
    const res = await answered;
    await Promise.all(waits);
    await new Promise(r => setTimeout(r, 0));
    return res;
}

describe('navigate cache writes only real text/html shells', () => {
    it('caches a 200 text/html navigation at /', async () => {
        const store = makeCaches();
        const shell = response('<!doctype html><title>Golf</title>');
        await dispatch(loadWorker(vi.fn(async () => shell), store), 'https://golf.example/', 'navigate');
        expect(store.entries.get('/')).toBeTruthy();
    });

    it('does NOT cache a 200 application/json navigation at /', async () => {
        const store = makeCaches();
        const json = response('{"spoofed":true}', { mime: 'application/json' });
        await dispatch(loadWorker(vi.fn(async () => json), store), 'https://golf.example/', 'navigate');
        expect(store.entries.get('/')).toBeUndefined();
    });
});

describe('/courses/* cache writes only JSON or image bodies', () => {
    const JSON_URL = 'https://golf.example/courses/keperra.json';
    const IMG_URL = 'https://golf.example/courses/imagery/keperra-hole1.jpg';

    it('caches a real application/json course response', async () => {
        const store = makeCaches();
        const json = response(GOOD, { mime: 'application/json' });
        await dispatch(loadWorker(vi.fn(async () => json), store), JSON_URL, 'cors');
        expect(store.entries.get(JSON_URL)).toBeTruthy();
    });

    it('does NOT cache the HTML a MISSING course returns via the SPA rewrite', async () => {
        const store = makeCaches();
        const html = response('<!doctype html><title>Golf</title>', { mime: 'text/html; charset=utf-8' });
        const answered = await dispatch(loadWorker(vi.fn(async () => html), store), JSON_URL, 'cors');
        // The response still passes through to the page (it IS what hosting served)...
        expect(answered.body).toContain('Golf');
        // ...but it must not poison the offline course cache.
        expect(store.entries.get(JSON_URL)).toBeUndefined();
    });

    it('caches imagery under image/* and rejects HTML there too', async () => {
        const store = makeCaches();
        const jpg = response('jpg-bytes', { mime: 'image/jpeg' });
        await dispatch(loadWorker(vi.fn(async () => jpg), store), IMG_URL, 'cors');
        expect(store.entries.get(IMG_URL)).toBeTruthy();

        const store2 = makeCaches();
        const html = response('<!doctype html>', { mime: 'text/html' });
        await dispatch(loadWorker(vi.fn(async () => html), store2), IMG_URL, 'cors');
        expect(store2.entries.get(IMG_URL)).toBeUndefined();
    });

    it('does not cache a poisoned hit twice: HTML under a cached JSON URL is refreshed out', async () => {
        const store = makeCaches();
        const good = response(GOOD, { mime: 'application/json' });
        await dispatch(loadWorker(vi.fn(async () => good), store), JSON_URL, 'cors');
        // A later "refresh" that returns HTML must not overwrite the good JSON.
        const html = response('<!doctype html>', { mime: 'text/html' });
        await dispatch(loadWorker(vi.fn(async () => html), store), JSON_URL, 'cors');
        expect(store.entries.get(JSON_URL).body).toBe(GOOD);
    });
});

it.each(['/assets/logo.png', '/assets/other', '/icons/icon.png', '/manifest.json', '/favicon.ico'])(
    'rejects fallback HTML at %s', async path => {
        const store = makeCaches();
        await dispatch(loadWorker(async () => response('fallback'), store), 'https://golf.example' + path, 'cors');
        expect(store.entries.size).toBe(0);
    });

it('rejects a navigation with a misleading HTML MIME prefix', async () => {
    const store = makeCaches();
    await dispatch(loadWorker(async () => response('wrong', { mime: 'text/html-other' }), store),
        'https://golf.example/', 'navigate');
    expect(store.entries.size).toBe(0);
});
