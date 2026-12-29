// The update banner cannot see whether there is a round or whether the phone
// is still storing it, so it must not promise either.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { showUpdateBanner } from '../../src/update-watch.js';
import { GOLF_APP_STATE_KEY } from '../../src/round-snapshot.js';

const REMOTE = { version: 'v7.0.1', commit: 'def5678' };
const CARD = JSON.stringify({ activeRoundId: 'round_1', currentHole: 4, liveRoundGroups: [{ uid: 'u1', scores: { 1: 5 } }] });

function bannerText() {
    showUpdateBanner(REMOTE, { onReload: () => { } });
    return document.getElementById('update-banner-text').textContent;
}

beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = `<div id="update-banner" class="hidden"><span id="update-banner-text"></span>
        <button id="btn-update-reload">Reload</button><button id="btn-update-later">Later</button></div>`;
});
afterEach(() => vi.restoreAllMocks());

describe('the update banner claims nothing it does not know', () => {
    it.each([
        ['no round', () => { }],
        ['a card that is only on this phone', () => localStorage.setItem(GOLF_APP_STATE_KEY, CARD)],
        ['storage refusing writes', () => {
            localStorage.setItem(GOLF_APP_STATE_KEY, CARD);
            vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
        }],
    ])('%s: no claim of a save or of a safe reload', (_state, arrange) => {
        arrange();
        const text = bannerText();
        expect(text).not.toMatch(/saved?\b|safe|your round|record|history|won't lose/i);
        expect(text).toBe('New version available (v7.0.1 · def5678). Reload when online to update, or tap Later to keep this version.');
    });
});
