// ==========================================
// fast-card.js — "Fast card" on-course display option
// ==========================================
//
// Owner 2026-12-13: a stripped-down scoring screen for a quick round. Shows
// only the hole + par, the live GPS distance to the middle of the green
// (the existing hole strip), the existing per-player score entry, the
// existing side-game award chips (BBB today) and the running side-game
// standings. Everything else on the round screen is hidden by CSS keyed off
// body.fast-card — no inline display styles, no new important overrides.
//
// Display only: it never touches scoring, saving, Firestore or side-game
// logic. The standings it shows are a mirror of #oc-side-game-panel, which
// card-render.js already fills for every side game, so Skins / Match Play /
// Nassau totals appear here with no per-game code.

export const FAST_CARD_KEY = 'fastCard';
export const FAST_CARD_CLASS = 'fast-card';

/** The stored preference as a boolean. Never throws (blocked storage). */
export function readFastCard(storage) {
    try {
        return storage?.getItem(FAST_CARD_KEY) === 'on';
    } catch {
        return false;
    }
}

/** Store the preference; never throws. */
export function writeFastCard(storage, on) {
    try { storage?.setItem(FAST_CARD_KEY, on ? 'on' : 'off'); } catch { /* storage full or blocked */ }
}

const storage = () => { try { return window.localStorage; } catch { return null; } };

/** Put body.fast-card and every switch in line with the stored preference. */
export function applyFastCard(doc = document, store = storage()) {
    const on = readFastCard(store);
    doc.body.classList.toggle(FAST_CARD_CLASS, on);
    doc.querySelectorAll('[data-fast-card-toggle]').forEach(btn => {
        btn.setAttribute('aria-pressed', String(on));
        const label = btn.querySelector('[data-fast-card-state]');
        if (label) label.textContent = on ? 'On' : 'Off';
    });
    return on;
}

/** Flip the preference, apply it, and tell listeners (play mode) it changed. */
export function toggleFastCard(doc = document, store = storage()) {
    writeFastCard(store, !readFastCard(store));
    const on = applyFastCard(doc, store);
    doc.dispatchEvent(new CustomEvent('fast-card-changed', { detail: { on } }));
    return on;
}

/**
 * Copy the side-game standings (any game) into the fast-card slot. Called
 * after card-render.js redraws #oc-side-game-panel.
 */
export function mirrorSideGameStandings(doc = document) {
    const src = doc.getElementById('oc-side-game-panel');
    const dst = doc.getElementById('oc-fast-standings');
    if (!dst) return;
    const show = !!src && !src.classList.contains('hidden') && src.innerHTML.trim() !== '';
    dst.innerHTML = show ? src.innerHTML : '';
    dst.classList.toggle('hidden', !show);
}

let _bound = false;
/** Wire every [data-fast-card-toggle] button once and apply the preference. */
export function initFastCard(doc = document) {
    applyFastCard(doc);
    if (_bound) return;
    _bound = true;
    doc.addEventListener('click', e => {
        const btn = e.target?.closest?.('[data-fast-card-toggle]');
        if (!btn) return;
        e.preventDefault();
        toggleFastCard(doc);
    });
}
