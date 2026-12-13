import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
    FAST_CARD_KEY, FAST_CARD_CLASS, readFastCard, writeFastCard, applyFastCard,
    toggleFastCard, mirrorSideGameStandings, initFastCard,
} from '../../src/fast-card.js';

// Owner 2026-12-13: Fast card — a persisted display toggle that only sets
// body.fast-card; CSS does the hiding.
const html = readFileSync('index.html', 'utf8');
const css = readFileSync('src/style.css', 'utf8');
const src = readFileSync('src/fast-card.js', 'utf8');

describe('fast card toggle', () => {
    beforeEach(() => {
        localStorage.clear();
        document.body.className = '';
        document.body.innerHTML = `
            <button id="a" data-fast-card-toggle aria-pressed="false">⚡ <span data-fast-card-state>Off</span></button>
            <button id="b" data-fast-card-toggle aria-pressed="false">⚡ <span data-fast-card-state>Off</span></button>
            <div id="oc-side-game-panel" class="hidden"></div>
            <div id="oc-fast-standings" class="hidden"></div>`;
    });

    it('defaults to off and survives blocked storage', () => {
        expect(readFastCard(localStorage)).toBe(false);
        const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
        expect(readFastCard(blocked)).toBe(false);
        expect(() => writeFastCard(blocked, true)).not.toThrow();
    });

    it('persists under localStorage "fastCard" and toggles body.fast-card', () => {
        expect(FAST_CARD_KEY).toBe('fastCard');
        expect(FAST_CARD_CLASS).toBe('fast-card');
        expect(toggleFastCard(document, localStorage)).toBe(true);
        expect(localStorage.getItem('fastCard')).toBe('on');
        expect(document.body.classList.contains('fast-card')).toBe(true);
        expect(toggleFastCard(document, localStorage)).toBe(false);
        expect(localStorage.getItem('fastCard')).toBe('off');
        expect(document.body.classList.contains('fast-card')).toBe(false);
    });

    it('re-applies the stored choice on boot and syncs every switch', () => {
        localStorage.setItem('fastCard', 'on');
        applyFastCard(document, localStorage);
        expect(document.body.classList.contains('fast-card')).toBe(true);
        for (const id of ['a', 'b']) {
            const b = document.getElementById(id);
            expect(b.getAttribute('aria-pressed')).toBe('true');
            expect(b.querySelector('[data-fast-card-state]').textContent).toBe('On');
        }
    });

    it('a click on any toggle flips it and announces the change', () => {
        initFastCard(document);
        let heard = null;
        document.addEventListener('fast-card-changed', e => { heard = e.detail.on; }, { once: true });
        document.getElementById('b').click();
        expect(heard).toBe(true);
        expect(document.body.classList.contains('fast-card')).toBe(true);
        expect(document.getElementById('a').getAttribute('aria-pressed')).toBe('true');
    });

    it('mirrors whatever side game the standings panel shows (generic, not BBB-only)', () => {
        const panel = document.getElementById('oc-side-game-panel');
        const slot = document.getElementById('oc-fast-standings');
        panel.innerHTML = '<h3>💰 Skins (net)</h3>';
        panel.classList.remove('hidden');
        mirrorSideGameStandings(document);
        expect(slot.innerHTML).toBe('<h3>💰 Skins (net)</h3>');
        expect(slot.classList.contains('hidden')).toBe(false);
        panel.classList.add('hidden');
        mirrorSideGameStandings(document);
        expect(slot.classList.contains('hidden')).toBe(true);
    });
});

describe('fast card contracts', () => {
    it('has a switch on the round screen and at round start, plus the standings slot', () => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        expect(doc.getElementById('oc-exit-bar').querySelector('[data-fast-card-toggle]')).not.toBeNull();
        expect(doc.getElementById('oncourse-setup').querySelector('[data-fast-card-toggle]')).not.toBeNull();
        expect(doc.getElementById('oncourse-hub').contains(doc.getElementById('oc-fast-standings'))).toBe(true);
    });

    it('the play map has the same switch in its ⚙ sheet (the strip one is hidden there)', () => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const sw = doc.getElementById('play-setting-fast-card');
        expect(sw).not.toBeNull();
        expect(doc.getElementById('play-settings-sheet').contains(sw)).toBe(true);
        expect(sw.hasAttribute('data-fast-card-toggle')).toBe(true);
        expect(sw.querySelector('[data-fast-card-state]')).not.toBeNull();
    });

    it('drops the accuracy (and ≈ on phones) so the Fast card distance never clips', () => {
        const block = css.slice(css.indexOf('Fast card (src/fast-card.js)'));
        expect(block).toMatch(/body\.fast-card \.oc-strip-gps-acc\s*\{\s*display: none;/);
        expect(block).toMatch(/@media \(max-width: 389px\)\s*\{\s*body\.fast-card \.oc-strip-gps-snap/);
        expect(block).toMatch(/@media \(max-width: 430px\)\s*\{\s*\.oc-strip-fast \[data-fast-card-state\]/);
    });

    it('hides by CSS class only: no .style.display, no !important', () => {
        expect(src).not.toMatch(/\.style\.display/);
        const block = css.slice(css.indexOf('Fast card (src/fast-card.js)'));
        expect(block.length).toBeGreaterThan(0);
        expect(block).not.toMatch(/!important/);
        expect(block).toMatch(/body\.fast-card #tab-oncourse \.oc-stats-row/);
        expect(block).toMatch(/body\.fast-card #tab-oncourse \.oc-track-wrap/);
    });
});
