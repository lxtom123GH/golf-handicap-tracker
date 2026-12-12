import { expect } from '@playwright/test';

export const scenarios = ['kill', 'offline', 'two-tabs', 'reload', 'worker', 'gps-timeout', 'gps-denied', 'quota', 'control'];

export async function instrument(page, scenario) {
    if (scenario.startsWith('gps-')) {
        await page.addInitScript(() => {
            // Deliver the browser error code to the actual watch callback.
            const watches = new Map();
            let id = 0;
            navigator.geolocation.watchPosition = (_, error) => {
                watches.set(++id, error);
                return id;
            };
            navigator.geolocation.clearWatch = key => watches.delete(key);
            window.failGps = code => {
                // Retry after a previous denial stopped the watch.
                if (!watches.size) document.querySelector('#btn-toggle-gps').click();
                if (watches.size !== 1) throw new Error('Expected one GPS watch');
                watches.get(id)({ code });
                return watches.size;
            };
        });
    } else if (scenario === 'quota') {
        await page.addInitScript(() => {
            const set = Storage.prototype.setItem;
            Storage.prototype.setItem = function (key, value) {
                const fault = window.quotaFault;
                if (fault && this === localStorage && (fault.backup
                    ? key.startsWith('round_backup_') : key === 'golf_round_state' && !fault.hits)) {
                    fault.hits++;
                    throw new DOMException('Replay storage full', 'QuotaExceededError');
                }
                return set.call(this, key, value);
            };
        });
    }
}

// One session per fault, typically repeated at every boundary. Keep a peer
// alive across the next input so that pagehide has a stale snapshot to write.
export async function interrupt(page, scenario, peer, input) {
    const context = page.context();
    if (scenario === 'reload' || scenario === 'offline') {
        const response = await page.reload();
        if (scenario === 'offline') expect(response.fromServiceWorker()).toBe(true);
    } else if (scenario === 'kill') {
        const cdp = await context.newCDPSession(page);
        const crash = page.waitForEvent('crash');
        // Chromium can't answer this command once the renderer dies.
        void cdp.send('Page.crash').catch(() => {});
        await crash;
        await page.close();
        page = await context.newPage();
        await page.goto('/');
    } else if (scenario === 'two-tabs') {
        if (!peer) {
            peer = await context.newPage();
            await peer.goto('/');
        } else {
            await peer.reload();
        }
        await expect(peer.locator('#oncourse-hub')).toBeVisible();
    } else if (scenario === 'worker') {
        // New script URL, same scope and real install/activate/cache logic.
        const url = new URL(`/sw.js?replay=${input.step}`, page.url()).href;
        await page.evaluate(async src => { await navigator.serviceWorker.register(src); }, url);
        await expect.poll(() => page.evaluate(() => {
            const sw = navigator.serviceWorker.controller;
            return sw && { url: sw.scriptURL, state: sw.state };
        }), { message: 'Updated worker controlling the page', timeout: 15_000 })
            .toEqual({ url, state: 'activated' });
    } else if (scenario.startsWith('gps-')) {
        const code = scenario === 'gps-denied' ? 1 : 3;
        const remaining = await page.evaluate(n => window.failGps(n), code);
        // Cold start retries timeouts, permission denial stops the watch.
        expect(remaining).toBe(code === 1 ? 0 : 1);
    } else if (scenario === 'quota') {
        const hits = await page.evaluate(action => {
            // Finish only opens a modal. Exercise F-13's missing-key recovery
            // with the same first-write quota failure as the score inputs.
            if (action === 'finish') {
                localStorage.removeItem('golf_round_state');
                window.dispatchEvent(new Event('pagehide'));
            }
            return window.quotaFault.hits;
        }, input.action);
        expect(hits).toBeGreaterThan(0);
        if (input.action === 'save') {
            await expect(page.locator('#locker-room-err')).toContainText('Local backup unavailable');
        }
    }
    if (['reload', 'kill', 'offline'].includes(scenario)) {
        await expect(page.locator('#oncourse-hub')).toBeVisible();
    }
    return { page, peer };
}
