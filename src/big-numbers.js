// @ts-check
import { AppState } from './state.js';
import { GPS_POLICY } from './gps-capture.js';
import { createOverlayWakeLock } from './overlay-wake-lock.js';

// Pixel 7 needs ~0.77 at full height; 0.8 keeps it ≥ 30% of the viewport tall.
const MIN_SCALE_X = 0.8;
const DISTANCE_KEYS = /** @type {const} */ (['front', 'middle', 'back']);

/**
 * A new snapshot replaces the previous one. An empty snapshot clears the view.
 * @typedef {object} BigNumbersData
 * @property {number} [physicalHole]
 * @property {number|null} [par]
 * @property {number|null} [frontM]
 * @property {number|null} [middleM]
 * @property {number|null} [backM]
 * @property {number|null} [accuracyM]
 * @property {boolean} [warm]
 * @property {'fixed'|'from you'} [mode]
 */

/**
 * @typedef {object} BigNumbersView
 * @property {(next: BigNumbersData) => void} update
 * @property {() => void} close
 * @property {() => void} destroy
 */

function dialogRoot() {
    const root = document.getElementById('big-numbers-view');
    if (!root) throw new Error('Missing #big-numbers-view');
    return root;
}

/**
 * DOM controller. Distances stay out of persisted round state.
 * @param {() => void} [onOpen]
 * @returns {BigNumbersView}
 */
export function createBigNumbersView(onOpen = () => {}) {
    const root = dialogRoot();
    const openers = ['btn-big-numbers', 'oc-gps-widget']
        .map(id => document.getElementById(id))
        .filter(el => el !== null);
    /** @type {BigNumbersData} */
    let data = {};
    /** @type {Element|null} */
    let previousFocus = null;
    // A close's history.back() lands asynchronously; its popstate is ours to swallow.
    let pendingBack = false;
    const pushEntry = () => history.pushState({ ...history.state, golfBigNumbers: true }, '');
    const wake = createOverlayWakeLock(() => AppState.bigNumbersOpen);
    /**
     * @param {string} id
     * @param {string} text
     */
    function put(id, text) {
        const el = document.getElementById(`big-${id}`);
        if (el) el.textContent = text;
    }
    function fitMiddle() {
        const middle = document.getElementById('big-middle');
        if (!AppState.bigNumbersOpen || !middle?.offsetWidth || !middle.parentElement) return;
        // Keep the 32%-of-height type while a mild horizontal fit (≥ 80%) suffices;
        // narrower than that, squashed glyphs read worse in sun, so shrink the type.
        root.style.setProperty('--big-middle-size', '1'); // measure at full size
        const fit = Math.max(0.1, Math.min(1, (middle.parentElement.clientWidth - 16) / middle.offsetWidth));
        const scaleX = Math.max(MIN_SCALE_X, fit);
        root.style.setProperty('--big-middle-scale', String(scaleX));
        root.style.setProperty('--big-middle-size', String(fit / scaleX));
    }
    function render() {
        put('hole', `Hole ${data.physicalHole ?? AppState.currentHole} · Par ${data.par ?? AppState.currentCoursePars[AppState.currentHole - 1] ?? '?'}`);
        for (const key of DISTANCE_KEYS) {
            const metres = data[`${key}M`];
            put(key, metres != null && Number.isFinite(metres) ? String(Math.round(metres)) : '—');
        }
        put('mode', data.mode ?? 'fixed');
        const accuracyM = Number.isFinite(data.accuracyM) ? data.accuracyM : null;
        put('accuracy', !data.warm ? 'GPS warming' : accuracyM != null ? `GPS ±${Math.round(accuracyM)} m` : 'GPS');
        const accuracy = document.getElementById('big-accuracy');
        accuracy?.classList.remove('gps-acc-good', 'gps-acc-warn', 'gps-acc-bad');
        if (data.warm && accuracyM != null) {
            accuracy?.classList.add(accuracyM <= GPS_POLICY.acceptNowM ? 'gps-acc-good'
                : accuracyM <= GPS_POLICY.acceptWindowM ? 'gps-acc-warn' : 'gps-acc-bad');
        }
        fitMiddle();
    }
    function sync() {
        const open = AppState.bigNumbersOpen;
        root.classList.toggle('hidden', !open);
        document.body.classList.toggle('big-numbers-open', open);
        wake.sync();
        if (open) {
            previousFocus = document.activeElement;
            if (!pendingBack) pushEntry(); // else re-pushed once the pending back lands
            onOpen();
            render();
            root.focus({ preventScroll: true });
        } else if (previousFocus && 'focus' in previousFocus && typeof previousFocus.focus === 'function') {
            previousFocus.focus({ preventScroll: true });
        }
    }
    function close() {
        if (!AppState.bigNumbersOpen) return; // cleanup/tab switches close unconditionally
        AppState.bigNumbersOpen = false;
        if (history.state?.golfBigNumbers && !pendingBack) {
            pendingBack = true;
            history.back();
        }
    }
    const open = () => { AppState.bigNumbersOpen = true; };
    /** @param {KeyboardEvent} event */
    const openerKey = event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); }
    };
    /** @param {KeyboardEvent} event */
    const keydown = event => {
        if (!AppState.bigNumbersOpen) return;
        if (event.key === 'Escape' || event.key === 'Backspace') {
            // Capture phase on window: no document/window Escape handler beneath the dialog runs.
            event.preventDefault();
            event.stopImmediatePropagation();
            close();
        }
        if (event.key === 'Tab') {
            event.preventDefault();
            // With two stops, Tab and Shift+Tab both toggle the focused element.
            const back = root.querySelector('footer button');
            if (back instanceof HTMLButtonElement && document.activeElement !== back) back.focus();
            else root.focus();
        }
    };
    const popstate = () => {
        if (pendingBack) {
            pendingBack = false;
            if (AppState.bigNumbersOpen) pushEntry(); // reopened while the back was in flight
            return;
        }
        AppState.bigNumbersOpen = false;
    };
    const cold = () => { data = { ...data, warm: false }; render(); };
    const visibility = () => { if (document.visibilityState === 'visible') cold(); };
    /** @param {Event} event */
    const stateChange = event => {
        if (!(event instanceof CustomEvent)) return;
        /** @type {{property: string}|null} */
        const detail = event.detail;
        if (detail?.property === 'bigNumbersOpen') sync();
        if (detail?.property === 'activeTab' && AppState.activeTab !== 'tab-oncourse') close();
    };
    openers.forEach(el => { el.addEventListener('click', open); });
    const widget = document.getElementById('oc-gps-widget');
    widget?.addEventListener('keydown', openerKey);
    root.addEventListener('click', close);
    window.addEventListener('keydown', keydown, true);
    window.addEventListener('popstate', popstate);
    window.addEventListener('stateChange', stateChange);
    window.addEventListener('pageshow', cold);
    window.addEventListener('resize', fitMiddle);
    document.addEventListener('visibilitychange', visibility);
    render();
    return {
        update(next) { data = { ...next }; render(); }, close,
        destroy() {
            wake.destroy();
            openers.forEach(el => el.removeEventListener('click', open));
            widget?.removeEventListener('keydown', openerKey);
            root.removeEventListener('click', close);
            window.removeEventListener('keydown', keydown, true);
            window.removeEventListener('popstate', popstate);
            window.removeEventListener('stateChange', stateChange);
            window.removeEventListener('pageshow', cold);
            window.removeEventListener('resize', fitMiddle);
            document.removeEventListener('visibilitychange', visibility);
        }
    };
}

/** @type {BigNumbersView|undefined} */
let view;

/**
 * @param {() => void} [onOpen]
 * @returns {void}
 */
export function initBigNumbersView(onOpen) {
    if (!view && document.getElementById('big-numbers-view')) view = createBigNumbersView(onOpen);
}

/**
 * @param {BigNumbersData} data
 * @returns {void}
 */
export function updateBigNumbersView(data) { view?.update(data); }

/** @returns {void} */
export function closeBigNumbersView() { view?.close(); }
