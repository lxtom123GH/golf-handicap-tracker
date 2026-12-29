import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppState, mutateList } from '../../src/state.js';
import { bindHoleNav, loadHole } from '../../src/oncourse.js';
import { GOLF_APP_STATE_KEY, readRoundSnapshot } from '../../src/round-snapshot.js';
import '../../src/persistence.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));

const find = selector => document.querySelector(selector);
const stats = (round = AppState) => round.liveRoundGroups[0].simpleStats[1];
const warning = () => find('.compact-score-card [role="status"]')?.textContent ?? null;
const storage = Object.getPrototypeOf(localStorage);

afterEach(() => vi.restoreAllMocks());

beforeEach(() => {
    AppState.activeRoundId = null;
    localStorage.clear();
    document.body.innerHTML = `
        <select id="oc-par-select"><option>3</option><option>4</option></select>
        <div id="oc-group-scores"></div>`;
    AppState.currentUser = { uid: 'u1' };
    AppState.currentHole = 1;
    AppState.currentRoundHoles = 9;
    AppState.currentCoursePars = Array(9).fill(4);
    AppState.liveRoundGroups = [
        { uid: 'u1', name: 'Alex', dailyHandicap: 0, scores: {}, simpleStats: {}, compStats: {} }
    ];
    AppState.activeRoundId = 'round_120';
    bindHoleNav();
    loadHole();
    expect(find('#oc-par-select').value).toBe('4');
    for (let i = 0; i < 4; i++) find('.btn-grid-plus').click();
    for (let i = 0; i < 2; i++) find('.putt-plus').click();
    expect(AppState.liveRoundGroups[0].scores[1]).toBe(4);
    expect(stats()).toMatchObject({ putts: 2, gir: true, girAuto: true });
    expect(stats(readRoundSnapshot())).toEqual(stats());
    expect(warning()).toBeNull();
});

function selectParThree() {
    const select = find('#oc-par-select');
    select.value = '3';
    select.dispatchEvent(new Event('change'));
}

function changeToParThree() {
    selectParThree();
    expect(AppState.currentCoursePars[0]).toBe(3);
    expect(readRoundSnapshot().currentCoursePars[0]).toBe(3);
}

it('saves the new par and every player’s automatic GIR in one write', () => {
    mutateList('liveRoundGroups', players => players.push({
        uid: 'u2', name: 'Sam', dailyHandicap: 0, scores: { 1: 3 }, compStats: {},
        simpleStats: { 1: { putts: 1, gir: true, girAuto: true } },
    }));
    const writes = vi.spyOn(storage, 'setItem');
    changeToParThree();

    const expected = [
        { putts: 2, gir: false, girAuto: true },
        { putts: 1, gir: false, girAuto: true },
    ];
    for (const round of [AppState, readRoundSnapshot()]) {
        expect(round.liveRoundGroups.map(p => p.simpleStats[1])).toEqual(expected);
    }
    expect(writes.mock.calls.filter(([key]) => key === GOLF_APP_STATE_KEY)).toHaveLength(1);
});

it('keeps the previous par and GIR together when the complete edit exceeds storage quota', () => {
    const before = readRoundSnapshot();
    const limit = localStorage.getItem(GOLF_APP_STATE_KEY).length;
    const setItem = storage.setItem;
    // Par 4 → 3 fits. Changing true to false needs one more character.
    vi.spyOn(storage, 'setItem').mockImplementation(function (key, value) {
        if (key === GOLF_APP_STATE_KEY && value.length > limit) {
            throw new DOMException('Storage full', 'QuotaExceededError');
        }
        return setItem.call(this, key, value);
    });
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    selectParThree();

    expect(AppState.currentCoursePars[0]).toBe(3);
    expect(stats()).toMatchObject({ gir: false, girAuto: true });
    expect(alert).toHaveBeenCalledOnce();
    expect(readRoundSnapshot()).toEqual(before);
});

it.each(['.btn-grid-plus', '.putt-minus'])('updates automatic GIR before the next %s tap', button => {
    changeToParThree();
    expect(find('.oc-card-gir').textContent).toBe('no GIR');
    const immediately = { live: { ...stats() }, saved: stats(readRoundSnapshot()), warning: warning() };

    find(button).click();
    expect(stats()).toMatchObject({ gir: false, girAuto: true });
    expect(stats(readRoundSnapshot())).toEqual(stats());
    expect(warning()).toBeNull();

    const miss = { putts: 2, gir: false, girAuto: true };
    expect(immediately).toEqual({ live: miss, saved: miss, warning: null });
});

it('preserves a manually tapped GIR even when putts are recorded', () => {
    find('.mini-gir').click();
    find('.mini-gir').click();
    const manual = { putts: 2, gir: true };
    expect(stats()).toStrictEqual(manual);
    const writes = vi.spyOn(storage, 'setItem');
    changeToParThree();
    expect(stats()).toStrictEqual(manual);
    expect(stats(readRoundSnapshot())).toStrictEqual(manual);
    expect(writes.mock.calls.filter(([key]) => key === GOLF_APP_STATE_KEY)).toHaveLength(1);
});
