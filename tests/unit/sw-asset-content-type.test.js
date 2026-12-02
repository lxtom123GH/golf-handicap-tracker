import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

describe('REPRO: Service worker permanently caches 200 OK text/html under /assets/*.js', () => {
    it.each([
        ['js', 'text/html', false, false],
        ['css', 'text/html', false, false],
        ['js', 'application/javascript; charset=utf-8', true, true],
        ['css', 'text/css', true, true],
    ])('validates %s against %s and repairs stale cached entries', async (ext, mime, cacheable, stale) => {
        const swCode = fs.readFileSync(path.resolve('public/sw.js'), 'utf8');
        const listeners = {};
        const cacheStore = new Map();

        const fakeCache = {
            match: async (req) => cacheStore.get(typeof req === 'string' ? req : req.url) || undefined,
            put: async (req, res) => { cacheStore.set(typeof req === 'string' ? req : req.url, res); },
            addAll: async () => {},
        };

        const htmlResp = {
            ok: true,
            status: 200,
            type: 'basic',
            headers: new Headers({ 'content-type': mime }),
            clone() { return { ...this }; },
        };

        const sandbox = {
            self: {
                location: { origin: 'https://golf.example.com' },
                addEventListener: (type, fn) => { listeners[type] = fn; },
                skipWaiting: () => {},
                clients: { claim: () => Promise.resolve() },
            },
            URL,
            caches: {
                match: async (req) => fakeCache.match(req),
                open: async () => fakeCache,
                keys: async () => [],
                delete: async () => true,
            },
            fetch: async () => htmlResp,
        };
        vm.runInNewContext(swCode, sandbox);

        let responded;
        const req = { url: `https://golf.example.com/assets/chunk-deadbeef.${ext}`, method: 'GET', mode: 'cors' };
        if (stale) cacheStore.set(req.url, { ...htmlResp, headers: new Headers({ 'content-type': 'text/html' }) });
        listeners.fetch({
            request: req,
            respondWith: (p) => { responded = p; },
        });
        expect(await responded).toBe(htmlResp);
        await new Promise(r => setTimeout(r, 0));
        expect(cacheStore.has(req.url)).toBe(cacheable);
        if (cacheable) expect(cacheStore.get(req.url).headers.get('content-type')).toBe(mime);
    });
});
