import { describe, it, expect, beforeEach, vi } from 'vitest';
import { startUpdateWatch, bindCheckForUpdates } from '../../src/update-watch.js';

describe('REPRO: "Check for updates" falsely reports "You are on the latest version" when fetch fails', () => {
    beforeEach(() => {
        document.body.innerHTML = `
            <button id="btn-check-updates">Check for updates</button>
            <div id="check-updates-status"></div>
        `;
    });

    it('must report a server/network error instead of claiming the user is on the latest version', async () => {
        const local = { version: 'v7.0.0', commit: 'abc1234' };
        const watch = startUpdateWatch({
            fetchImpl: async () => { throw new TypeError('Failed to fetch'); },
            local,
            intervalMs: 0,
        });
        bindCheckForUpdates(watch, { local });

        document.getElementById('btn-check-updates').click();
        await vi.waitFor(() => expect(document.getElementById('btn-check-updates').disabled).toBe(false));
        watch.stop();

        const status = document.getElementById('check-updates-status').textContent;
        expect(status).toContain('Could not reach the server');
        expect(status).not.toContain('latest version');
    });
});
