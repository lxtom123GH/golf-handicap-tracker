import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

describe('REPRO: Service worker permanently caches 200 OK text/html under /assets/*.js', () => {
    it.each(['js', 'css'])('must NOT cache an HTML captive-portal or SPA-fallback response under an immutable .%s asset URL', async ext => {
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
            headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
            clone() { return { ...this }; },
        };

        let network = htmlResp;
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
            fetch: async () => network,
        };
        vm.runInNewContext(swCode, sandbox);

        let responded;
        const req = { url: `https://golf.example.com/assets/chunk-deadbeef.${ext}`, method: 'GET', mode: 'cors' };
        listeners.fetch({
            request: req,
            respondWith: (p) => { responded = p; },
        });
        await responded;
        await new Promise(r => setTimeout(r, 10));

        // Poisoned HTML must NOT be stored under the JS asset URL!
        expect(cacheStore.has(req.url)).toBe(false);

        // A previous worker may already have cached the fallback.
        cacheStore.set(req.url, htmlResp);
        network = { ...htmlResp, headers: new Headers({
            'content-type': ext === 'js' ? 'application/javascript' : 'text/css',
        }) };
        listeners.fetch({ request: req, respondWith: p => { responded = p; } });
        expect(await responded).toBe(network);
        await Promise.resolve();
        expect(cacheStore.get(req.url).headers.get('content-type')).toBe(network.headers.get('content-type'));
    });
});
