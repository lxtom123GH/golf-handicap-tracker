import { beforeEach, expect, it, vi } from 'vitest';
import { AppState } from '../../src/state.js';
import { bindHoleNav, loadHole } from '../../src/oncourse.js';
import { readRoundSnapshot } from '../../src/round-snapshot.js';
import '../../src/persistence.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));

const find = selector => document.querySelector(selector);
const stats = (round = AppState) => round.liveRoundGroups[0].simpleStats[1];
const warning = () => find('.compact-score-card [role="status"]')?.textContent ?? null;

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

function changeToParThree() {
    const select = find('#oc-par-select');
    select.value = '3';
    select.dispatchEvent(new Event('change'));
    expect(AppState.currentCoursePars[0]).toBe(3);
    expect(readRoundSnapshot().currentCoursePars[0]).toBe(3);
}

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
    changeToParThree();
    expect(stats()).toStrictEqual(manual);
    expect(stats(readRoundSnapshot())).toStrictEqual(manual);
});
