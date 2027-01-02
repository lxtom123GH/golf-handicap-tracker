// @vitest-environment jsdom
// Wave 1 characterisation: one player's one hole, edited by each route.
//
// The real index.html, real initOnCourse() bindings, real state, persistence,
// scoring and course data. Only the Firebase SDK is stubbed; its writes never
// settle, as on a phone with no answer from the server.
//
// "CURRENT FAULT" pins a wrong outcome that happens today; the it.fails beside
// it states the wanted outcome, so a later fix makes it flip. Its body is one
// comparison of a value the setup has already read; see `setup` below.
// "CURRENT, POLICY OPEN" pins what happens where the owner has yet to decide.

import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';

const server = vi.hoisted(() => ({ next: 0, writes: [] }));

vi.hoisted(() => {
    const { readFileSync } = process.getBuiltinModule('node:fs');
    const html = readFileSync('index.html', 'utf8');
    document.body.innerHTML = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>'))
        .replace(/<script[\s\S]*?<\/script>/g, '');
    Element.prototype.scrollIntoView ??= () => {};
});

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: { currentUser: { uid: 'u1' } }, functions: {}, storage: {} }));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn(() => vi.fn()) }));
vi.mock('firebase/firestore', () => {
    const never = () => new Promise(() => {});
    const log = op => vi.fn((ref, data) => { server.writes.push({ op, path: ref._path, data }); return never(); });
    return {
        collection: vi.fn((_db, name) => ({ _path: name })),
        query: vi.fn(c => c), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(), onSnapshot: vi.fn(),
        serverTimestamp: vi.fn(() => 'SERVER_TS'), deleteField: vi.fn(),
        doc: vi.fn((parent, col, id) => {
            const key = id ?? `auto-${++server.next}`;
            return { _path: `${col ?? parent._path}/${key}`, id: key };
        }),
        getDoc: vi.fn(never), getDocs: vi.fn(async () => ({ forEach() {}, docs: [], size: 0 })),
        addDoc: log('add'), setDoc: log('set'), updateDoc: log('update'), deleteDoc: log('delete'),
        writeBatch: vi.fn(() => ({ delete: vi.fn(), set: vi.fn(), update: vi.fn(), commit: vi.fn(never) })),
    };
});

import { AppState } from '../../src/state.js';
import { initOnCourse, isGpsWatchActive, loadHole, jumpToHole, openHoleEditor } from '../../src/oncourse.js';
import { forgetRoundInMemory, loadRoundState, presentRestoredRound, writeRoundBackup, markRoundBackupUnsynced } from '../../src/persistence.js';
import { deleteShotData, loadExistingShotData, saveShotData, startNewShotInput } from '../../src/modules/score-input.js';
import { dismissUndoCard } from '../../src/modules/undo-card.js';

const KEY = 'golf_round_state';
const $ = id => document.getElementById(id);
const settle = () => new Promise(resolve => setTimeout(resolve, 30));
const player = uid => AppState.liveRoundGroups.find(p => p.uid === uid);
const me = () => player('u1');
const disk = () => JSON.parse(localStorage.getItem(KEY));
const diskPlayer = uid => disk().liveRoundGroups.find(p => p.uid === uid);
const copy = value => structuredClone(value);
const cardButton = (selector, index = 0) => document.querySelectorAll(`#oc-group-scores ${selector}`)[index];
const cards = () => [...document.querySelectorAll('#oc-group-scores .oc-score-value')].map(el => Number(el.textContent));
const undoButton = () => document.querySelector('.undo-card-btn');
const wizardOpen = () => !$('oncourse-wizard').classList.contains('hidden');
const count = expect.any(Number);

/**
 * beforeEach for this file. Vitest also counts an error thrown in beforeEach as
 * the failure an it.fails expects, so a broken setup would look green. Setup
 * errors are kept here and fail the file, even when that test runs alone.
 */
const setupErrors = [];
const setup = fn => beforeEach(async () => {
    try { await fn(); } catch (error) { setupErrors.push(error); throw error; }
});
afterAll(() => { if (setupErrors.length) throw setupErrors[0]; });

/** Everything a hole stores for one player, as one comparable value. */
const hole = (p, h = 1) => copy({ score: p.scores[h] ?? null, stats: p.simpleStats[h] ?? null });

function startRound(mode = 'simple', { shotEntry = 'both' } = {}) {
    dismissUndoCard();
    document.body.className = '';
    for (const id of ['oc-detailed-review-modal', 'oc-hole-editor-modal', 'penalty-modal', 'oncourse-wizard']) $(id)?.classList.add('hidden');
    AppState.activeRoundId = null;
    localStorage.clear();
    server.writes.length = 0;
    AppState.currentUser = { uid: 'u1' };
    AppState.shotEntry = shotEntry;
    AppState.currentRoundCourseName = 'Keperra – West Course (9 holes)';
    AppState.currentRoundTee = 'Blue (Men)';
    AppState.currentRoundRatings = { rating: 35, slope: 131, par: 35, counting: true };
    AppState.currentCoursePars = [4, 4, 4, 4, 5, 4, 3, 4, 3];
    AppState.currentRoundHoles = 9;
    AppState.currentRoundStartHole = 1;
    AppState.currentTrackingMode = mode;
    AppState.currentShotData = {};
    AppState.currentHoleShots = [];
    AppState.currentHole = 1;
    AppState.liveRoundGroups = [
        { uid: 'u1', name: 'Alex' }, { uid: 'guest_dad', name: 'Dad', isGuest: true }, { uid: 'u2', name: 'Bob' },
    ].map(p => ({ ...p, dailyHandicap: 9, dailyHandicapHoles: 9, scores: {}, compStats: {}, simpleStats: {} }));
    AppState.activeRoundId = `round_${Date.now()}_${++server.next}`;
    loadHole();
}

function openReview(h = 1) {
    $('btn-oc-edit-review').click();
    $('oc-detailed-tbody').children[h - 1].click();
}
const bump = (field, by = 1) => window.adjustEditorField(field, by);
const saveReview = () => $('btn-editor-save').click();

/** Log one new shot through the wizard's own open and save. */
function logShot(fields = { club: '7 Iron' }) {
    startNewShotInput();
    Object.assign(AppState.currentShotData, fields);
    return saveShotData();
}
function openStored(id) {
    loadExistingShotData(id);
    expect(AppState.currentShotData.id).toBe(id);
}
const penalty = type => document.querySelector(`.penalty-opt[data-type="${type}"]`).click();

/** Drop memory without writing, then restore from the given bytes only. */
function reopenFrom(raw) {
    forgetRoundInMemory();
    localStorage.setItem(KEY, raw);
    expect(loadRoundState('u1')).toBe(true);
    loadHole();
}

function breakStorage({ times = Infinity, only = KEY } = {}) {
    const proto = Object.getPrototypeOf(localStorage);
    const real = proto.setItem;
    let left = times;
    return vi.spyOn(proto, 'setItem').mockImplementation(function (key, value) {
        if ((!only || key === only) && left-- > 0) throw new DOMException('full', 'QuotaExceededError');
        return real.call(this, key, value);
    });
}

beforeAll(async () => {
    // The app's own course files, read from disk; nothing else can be fetched.
    vi.stubGlobal('fetch', vi.fn(async url => {
        const file = /courses\/[\w.-]+\.json/.exec(String(url));
        if (!file) throw new Error(`Unexpected request: ${url}`);
        return new Response(readFileSync(`public/${file[0]}`));
    }));
    initOnCourse();
    await vi.waitFor(() => expect($('btn-oc-fast-card').getAttribute('aria-pressed')).not.toBeNull());
});
setup(() => {
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    startRound();
});
afterEach(() => { dismissUndoCard(); vi.restoreAllMocks(); });

// The shot screen's real buttons load score-input.js with import() before they
// act, so nothing is stored in the click turn. How long that takes here is
// Vitest's module loader, not the app's: the built app is timed in
// tests/e2e/arch-w1-hole-edit.spec.js. `direct` routes skip the button and call
// the function behind it; they show only that the function itself is synchronous.
const tapLogShot = { edit: () => $('btn-save-shot-final').click(), button: true };
const tapDelete = { edit: () => $('btn-wizard-delete').click(), button: true };
const callSave = { edit: () => { void saveShotData(); } };
const callDelete = { edit: () => { void deleteShotData(); } };
const logged = {
    mode: 'detailed',
    prepare: () => { startNewShotInput(); AppState.currentShotData.club = 'Putter'; }, score: 1, shots: 1,
};
const edited = {
    mode: 'detailed',
    prepare: async () => { await logShot(); openStored(AppState.currentHoleShots[0].id); AppState.currentShotData.club = 'Putter'; },
    score: 1, shots: 1, putts: 1,
};
const deleted = {
    mode: 'detailed',
    prepare: async () => { await logShot(); await logShot({ club: 'Putter' }); openStored(AppState.currentHoleShots[1].id); },
    score: 1, shots: 1, putts: 0,
};

// Each route ends with one more stroke on hole 1 than it began with.
const routes = {
    'normal card': { edit: () => cardButton('.btn-grid-plus').click(), score: 1 },
    'Fast card': {
        prepare: () => { $('btn-oc-fast-card').click(); expect(document.body.classList.contains('fast-card')).toBe(true); },
        edit: () => cardButton('.btn-grid-plus').click(), score: 1,
    },
    Review: { prepare: () => { openReview(); bump('score'); }, edit: saveReview, score: 1 },
    'logged shot': { ...logged, ...tapLogShot },
    'edited shot': { ...edited, ...tapLogShot },
    'deleted shot': { ...deleted, ...tapDelete },
    'logged shot (direct saveShotData call)': { ...logged, ...callSave },
    'edited shot (direct saveShotData call)': { ...edited, ...callSave },
    'deleted shot (direct deleteShotData call)': { ...deleted, ...callDelete },
    'undone shot': {
        mode: 'detailed',
        prepare: async () => { await logShot(); await logShot({ club: 'Putter' }); },
        edit: () => undoButton().click(), score: 1, shots: 1, putts: 0,
    },
};

describe.each(Object.entries(routes))('A1-A3 %s', (name, route) => {
    setup(async () => {
        startRound(route.mode);
        await route.prepare?.();
    });

    /** Make the edit; for a real shot button also wait until it has acted. */
    async function editAndWait() {
        route.edit();
        // The shot screen closes in the same run of code that stores the edit.
        if (route.button) await vi.waitFor(() => expect(wizardOpen()).toBe(false), { interval: 5 });
    }

    function expectEdited(p, shots) {
        expect(p.scores[1]).toBe(route.score);
        if ('putts' in route) expect(p.simpleStats[1].putts).toBe(route.putts);
        if ('shots' in route) expect(shots).toHaveLength(route.shots);
    }

    it(`memory and the device snapshot hold the edit ${route.button ? 'once the button has loaded its code, not in the click turn' : 'in the same turn'}, and that snapshot alone restores it`, async () => {
        const before = { disk: localStorage.getItem(KEY), me: copy(me()), shots: copy(AppState.currentHoleShots) };
        if (route.button) {
            route.edit();
            expect(localStorage.getItem(KEY)).toBe(before.disk);
            expect(me()).toEqual(before.me);
            expect(AppState.currentHoleShots).toEqual(before.shots);
            await vi.waitFor(() => expect(wizardOpen()).toBe(false), { interval: 5 });
        } else route.edit();
        const stored = localStorage.getItem(KEY);
        expectEdited(me(), AppState.currentHoleShots);
        expectEdited(diskPlayer('u1'), disk().currentHoleShots);
        expect(diskPlayer('u1')).toEqual(copy(me()));
        await Promise.resolve();
        expect(JSON.parse(localStorage.getItem(KEY)).liveRoundGroups).toEqual(JSON.parse(stored).liveRoundGroups);

        reopenFrom(stored);
        expectEdited(me(), AppState.currentHoleShots);
        expect(cards()).toEqual([route.score, 0, 0]);
        expect(player('guest_dad').scores).toEqual({});
        expect(player('u2').scores).toEqual({});
    });

    it('one quota error: the retry stores the edit and nothing needs saying', async () => {
        const storage = breakStorage({ times: 1 });
        await editAndWait();
        expect(storage.mock.calls.filter(([key]) => key === KEY).length).toBeGreaterThan(1);
        expectEdited(me(), AppState.currentHoleShots);
        expectEdited(diskPlayer('u1'), disk().currentHoleShots);
        expect(window.alert).not.toHaveBeenCalled();
    });

    it('persistent quota errors: the golfer is told, memory keeps the edit, and the next good write recovers it', async () => {
        const before = localStorage.getItem(KEY);
        const storage = breakStorage();
        await editAndWait();
        expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('storage is full'));
        expectEdited(me(), AppState.currentHoleShots);
        expect(localStorage.getItem(KEY)).toBe(before);

        storage.mockRestore();
        // Any later round change saves the whole round, including what was missed.
        cardButton('.btn-grid-plus', 1).click();
        expectEdited(diskPlayer('u1'), disk().currentHoleShots);
        expect(diskPlayer('guest_dad').scores[1]).toBe(1);
    });
});

describe('a GPS position still being captured when Log shot is tapped', () => {
    let fix, releaseCourse = () => {};
    setup(() => {
        Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { watchPosition: cb => { fix = cb; return 7; }, clearWatch() {} } });
    });
    afterEach(async () => {
        releaseCourse();
        await settle();
        if (isGpsWatchActive()) $('btn-toggle-gps').click();
        delete navigator.geolocation;
    });
    function openShotWithGps(course) {
        startRound('detailed');
        if (course) AppState.currentRoundCourseName = course;
        $('btn-toggle-gps').click();
        expect(isGpsWatchActive()).toBe(true);
        startNewShotInput();
        expect($('gps-lock-ring').classList.contains('hidden')).toBe(false);
    }
    const good = () => fix({ coords: { latitude: -27.4454585, longitude: 152.9601132, accuracy: 5, speed: 0 }, timestamp: Date.now() });

    it('no decision yet: Log shot does not wait, and the shot is stored without a position', async () => {
        openShotWithGps();
        $('btn-save-shot-final').click();
        await settle();
        expect(disk().currentHoleShots).toHaveLength(1);
        expect(disk().currentHoleShots[0]).not.toHaveProperty('gpsCapture');
        expect(diskPlayer('u1').scores).toEqual({ 1: 1 });
    });

    it('CURRENT, POLICY OPEN: position accepted but the course file still loading: nothing is stored, on the device or for the server, until the file arrives', async () => {
        // Ashgrove is used nowhere else here, so its course file is still to be fetched.
        const fetchCourse = globalThis.fetch.getMockImplementation();
        const held = new Promise(resolve => { releaseCourse = resolve; });
        globalThis.fetch.mockImplementation(async url => { if (/ashgrove/.test(url)) await held; return fetchCourse(url); });
        openShotWithGps('Ashgrove GC');
        good(); good();
        expect($('gps-lock-ring').classList.contains('hidden')).toBe(true);
        $('btn-save-shot-final').click();
        $('btn-save-shot-final').click();
        await new Promise(resolve => setTimeout(resolve, 300));
        expect(wizardOpen()).toBe(true);
        expect(disk().currentHoleShots).toEqual([]);
        expect(diskPlayer('u1').scores).toEqual({});
        expect(server.writes).toEqual([]);

        releaseCourse();
        await vi.waitFor(() => expect(wizardOpen()).toBe(false));
        await settle();
        expect(disk().currentHoleShots).toMatchObject([{ gpsCapture: { accuracyM: 5 } }]);
        expect(diskPlayer('u1').scores).toEqual({ 1: 1 }); // two taps, one stroke
    });
});

describe('A3 what else a full device costs', () => {
    it('CURRENT, POLICY OPEN: one quota error on a tap deletes every finished-round backup, even one the server refused', () => {
        const key = writeRoundBackup({ roundId: 'round_old', players: [{ uid: 'u1', scores: { 1: 5 } }], synced: true });
        markRoundBackupUnsynced(key);
        expect(JSON.parse(localStorage.getItem(key)).synced).toBe(false);
        breakStorage({ times: 1 });
        cardButton('.btn-grid-plus').click();
        expect(diskPlayer('u1').scores[1]).toBe(1);
        expect(localStorage.getItem(key)).toBeNull();
        expect(window.alert).not.toHaveBeenCalled();
    });

    it('CURRENT, POLICY OPEN: with storage full, logging one shot raises two identical blocking alerts', () => {
        startRound('detailed');
        startNewShotInput();
        window.alert.mockClear();
        breakStorage();
        void saveShotData();
        expect(window.alert).toHaveBeenCalledTimes(2);
    });
});

describe('the par on the card', () => {
    const changePar = () => {
        $('oc-par-select').value = '5';
        $('oc-par-select').dispatchEvent(new Event('change'));
    };
    let stored;
    setup(async () => {
        expect($('oc-par-select').value).toBe('4');
        changePar();
        expect($('oc-par-display').textContent).toBe('Par 5');
        expect(AppState.currentCoursePars[0]).toBe(5);
        await settle();
        stored = disk().currentCoursePars[0];
        expect(stored).toEqual(count);
    });
    it('CURRENT FAULT: a par correction is not in the device snapshot', () => {
        expect(stored).toBe(4);
    });
    it.fails('a par correction is in the device snapshot', () => {
        expect(stored).toBe(5);
    });
});

describe('A4 only the intended player\'s hole changes', () => {
    it.each(['u1', 'guest_dad', 'u2'])('normal card: every control on %s\'s row edits that player alone', uid => {
        const index = AppState.liveRoundGroups.findIndex(p => p.uid === uid);
        for (const control of ['.btn-grid-plus', '.btn-grid-plus', '.btn-grid-minus', '.putt-plus', '.mini-fw', '.mini-gir']) cardButton(control, index).click();
        for (const p of AppState.liveRoundGroups) {
            expect(hole(p)).toEqual(p.uid === uid
                ? { score: 1, stats: expect.objectContaining({ putts: 1, fwy: true, gir: true }) }
                : { score: null, stats: null });
        }
        expect(disk().liveRoundGroups).toEqual(copy(AppState.liveRoundGroups));
    });

    it('a control kept from before another player\'s tap still edits its own player', () => {
        const stale = cardButton('.btn-grid-plus', 1);
        cardButton('.btn-grid-plus', 0).click();
        expect(stale.isConnected).toBe(false);
        stale.click();
        expect(cards()).toEqual([1, 1, 0]);
        expect(disk().liveRoundGroups.map(p => p.scores[1] ?? 0)).toEqual([1, 1, 0]);
    });

    it('Review keeps the hole it was opened on when the card moves on underneath', () => {
        openReview(3);
        bump('score', 4);
        jumpToHole(5);
        saveReview();
        expect(me().scores).toEqual({ 3: 4 });
        expect(diskPlayer('u1').scores).toEqual({ 3: 4 });
        expect(player('guest_dad').scores).toEqual({});
    });

    it('a Review dialog left open across an account change edits nobody', () => {
        cardButton('.btn-grid-plus').click();
        const before = localStorage.getItem(KEY);
        openReview();
        bump('score', 4);
        // The partner is in this group, so a uid lookup alone would find a row.
        AppState.currentUser = { uid: 'u2' };
        presentRestoredRound('u2');
        saveReview();
        expect(AppState.liveRoundGroups).toEqual([]);
        expect(localStorage.getItem(KEY)).toBe(before);
    });

    it('undoing my shot leaves a stroke tapped for someone else in between', async () => {
        startRound('detailed');
        await logShot();
        cardButton('.btn-grid-plus', 2).click();
        undoButton().click();
        expect(cards()).toEqual([0, 0, 1]);
    });

    it('deleting a stored shot after the card moved on takes the stroke off the shot\'s own hole', async () => {
        startRound('detailed');
        await logShot();
        openStored(AppState.currentHoleShots[0].id);
        jumpToHole(2);
        cardButton('.btn-grid-plus').click();
        await deleteShotData();
        expect(me().scores).toEqual({ 1: 0, 2: 1 });
    });

    // Reached by real taps in tests/e2e/arch-w1-hole-edit.spec.js.
    describe('a shot open in the wizard when the hole changes underneath', () => {
        let shots, scores, stored;
        setup(async () => {
            startRound('detailed', { shotEntry: 'map' });
            await logShot({ club: 'Driver' });
            startNewShotInput();
            AppState.currentShotData.club = '7 Iron';
            $('btn-oc-next-hole').click(); // what the 600 ms advance after a holed putt clicks
            await settle();
            expect(AppState.currentHole).toBe(2);
            // A fix may close the shot screen here; then there is nothing to log.
            if (wizardOpen()) {
                $('btn-save-shot-final').click();
                await vi.waitFor(() => expect(wizardOpen()).toBe(false));
            }
            shots = server.writes.filter(w => w.op === 'set').map(w => w.data);
            expect(shots[0]).toMatchObject({ club: 'Driver', hole: 1, shotNumber: 1 });
            scores = copy(me().scores);
            stored = diskPlayer('u1').scores;
            expect(scores[1]).toBeGreaterThan(0);
        });
        /** Strokes per hole as the stored shots have them. */
        const strokesByShot = () => shots.reduce((sum, { hole }) => ({ ...sum, [hole]: (sum[hole] ?? 0) + 1 }), {});

        it('CURRENT FAULT: the stored shot says hole 1 but its stroke lands on hole 2', () => {
            expect(shots).toHaveLength(2);
            expect(shots[1]).toMatchObject({ club: '7 Iron', hole: 1, shotNumber: 2 });
            expect(scores).toEqual({ 1: 1, 2: 1 });
            expect(stored).toEqual({ 1: 1, 2: 1 });
        });
        // Every hole is compared, so crediting both holes is still a failure.
        it.fails('every hole scores exactly the shots stored for it', () => {
            expect(scores).toEqual(strokesByShot());
        });
    });
});

describe('A5 repeats', () => {
    it('a double tap on + is two strokes, once each, in memory and on the device', () => {
        cardButton('.btn-grid-plus').click();
        cardButton('.btn-grid-plus').click();
        expect(me().scores[1]).toBe(2);
        expect(diskPlayer('u1').scores[1]).toBe(2);
    });

    it('− stops at zero for strokes and putts', () => {
        for (let i = 0; i < 2; i++) { cardButton('.btn-grid-minus').click(); cardButton('.putt-minus').click(); }
        expect(me().scores[1] ?? 0).toBe(0);
        expect(me().simpleStats[1].putts ?? 0).toBe(0);
    });

    it('Review Save tapped twice stores strokes, putts and penalties once', () => {
        openReview();
        bump('score', 4); bump('putts', 2); bump('penalties');
        saveReview();
        const once = hole(me());
        saveReview();
        expect(hole(me())).toEqual(once);
        expect(once).toMatchObject({ score: 5, stats: { putts: 2 } });
    });

    it('saving the same Review values again after a reload changes nothing', () => {
        openReview(); bump('score', 5); bump('putts', 2); saveReview();
        const once = hole(me());
        reopenFrom(localStorage.getItem(KEY));
        openReview(); saveReview();
        expect(hole(me())).toEqual(once);
    });

    it('CURRENT, POLICY OPEN: a Review penalty is folded into the score and forgotten, so entering it again adds another stroke', () => {
        for (const expected of [5, 6]) {
            openReview();
            if (expected === 5) bump('score', 4);
            expect($('editor-pen-val').textContent).toBe('0');
            bump('penalties');
            saveReview();
            expect(me().scores[1]).toBe(expected);
        }
    });

    it('editing and deleting after a reload continue from the restored hole', async () => {
        startRound('detailed');
        await logShot(); await logShot({ club: 'Putter' });
        reopenFrom(localStorage.getItem(KEY));
        cardButton('.btn-grid-plus').click();
        expect(hole(me())).toMatchObject({ score: 3, stats: { putts: 1 } });
        openStored(AppState.currentHoleShots[1].id);
        await deleteShotData();
        await deleteShotData(); // the second tap has no shot left to delete
        expect(hole(me())).toMatchObject({ score: 2, stats: { putts: 0 } });
        expect(server.writes.filter(w => w.op === 'delete')).toHaveLength(1);
    });

    it('applying the same shot edit twice counts its putt once', async () => {
        startRound('detailed');
        await logShot();
        for (let i = 0; i < 2; i++) {
            openStored(AppState.currentHoleShots[0].id);
            AppState.currentShotData.club = 'Putter';
            await saveShotData();
        }
        expect(hole(me())).toMatchObject({ score: 1, stats: { putts: 1 } });
    });

    it('one penalty adds its stroke once and the next shot number skips it', async () => {
        startRound('detailed');
        startNewShotInput();
        penalty('hazard');
        await settle();
        expect(me().scores[1]).toBe(2);
        expect(AppState.currentShotData.shotNumber).toBe(3);
    });

    describe('a penalty already on a logged shot', () => {
        setup(async () => {
            startRound('detailed');
            startNewShotInput();
            penalty('hazard');
            await settle();
            expect(me().scores[1]).toBe(2);
            openStored(AppState.currentHoleShots[0].id);
        });

        describe('chosen again', () => {
            let score;
            setup(async () => {
                penalty('hazard');
                await settle();
                expect(AppState.currentHoleShots).toMatchObject([{ penalty: 'Hazard Drop' }]);
                score = me().scores[1];
                expect(score).toEqual(count);
            });
            it('CURRENT FAULT: choosing the same penalty again adds another stroke for the one stored penalty', () => {
                expect(score).toBe(3);
                expect(diskPlayer('u1').scores[1]).toBe(3);
            });
            it.fails('choosing the same penalty again leaves the score alone', () => {
                expect(score).toBe(2);
            });
        });

        describe('deleted', () => {
            let score;
            setup(async () => {
                await deleteShotData();
                expect(AppState.currentHoleShots).toEqual([]);
                score = me().scores[1];
                expect(score).toEqual(count);
            });
            it('CURRENT FAULT: deleting the shot leaves its penalty stroke on the hole', () => {
                expect(score).toBe(1);
                expect(diskPlayer('u1').scores[1]).toBe(1);
            });
            it.fails('deleting the shot takes its penalty stroke with it', () => {
                expect(score).toBe(0);
            });
        });
    });
});

describe('A6 two routes in sequence', () => {
    /** The same hole as the live card and the Review table show it. */
    function shown() {
        loadHole();
        const card = document.querySelector('#oc-group-scores .compact-score-card');
        $('btn-oc-edit-review').click();
        const [, score, points, putts, stats] = [...$('oc-detailed-tbody').children[0].children].map(td => td.textContent.trim());
        return {
            card: [card.querySelector('.oc-score-value').textContent, card.querySelector('.oc-putts-val').textContent.match(/\d+/)[0]],
            points: [card.querySelector('.oc-card-total').textContent.match(/Pts: (\d+)/)[1], points],
            review: [score, putts], stats,
        };
    }

    it('strokes and putts entered on the card or in Review give the same values on both screens', () => {
        for (let i = 0; i < 4; i++) cardButton('.btn-grid-plus').click();
        for (let i = 0; i < 2; i++) cardButton('.putt-plus').click();
        const byCard = shown();
        expect(byCard).toMatchObject({ card: ['4', '2'], review: ['4', '2'], stats: 'GIR' });
        expect(byCard.points[0]).toBe(byCard.points[1]);

        startRound();
        openReview(); bump('score', 4); bump('putts', 2); saveReview();
        expect(shown()).toEqual(byCard);
    });

    it('a card tap after a Review save continues from the corrected value', () => {
        cardButton('.btn-grid-plus').click();
        openReview(); bump('score', 4); saveReview();
        expect(cards()[0]).toBe(5);
        cardButton('.btn-grid-minus').click();
        expect(me().scores[1]).toBe(4);
        openHoleEditor(1);
        expect($('editor-score-val').textContent).toBe('4');
    });

    it('CURRENT, POLICY OPEN: a stroke tapped on the card and then logged as a shot counts twice', async () => {
        startRound('detailed');
        cardButton('.btn-grid-plus').click();
        await logShot();
        expect(me().scores[1]).toBe(2);
        expect(AppState.currentHoleShots).toHaveLength(1);
    });

    it('CURRENT, POLICY OPEN: taking a putt off with − keeps the putt and the shot; deleting the shot removes both', async () => {
        const result = {};
        for (const route of ['minus', 'delete']) {
            startRound('detailed');
            await logShot(); await logShot(); await logShot({ club: 'Putter' });
            if (route === 'minus') cardButton('.btn-grid-minus').click();
            else { openStored(AppState.currentHoleShots[2].id); await deleteShotData(); }
            result[route] = { score: me().scores[1], putts: me().simpleStats[1].putts, shots: AppState.currentHoleShots.length };
        }
        expect(result).toEqual({
            minus: { score: 2, putts: 1, shots: 3 },
            delete: { score: 2, putts: 0, shots: 2 },
        });
    });

    describe('a fairway tapped by hand between logging shot 2 and undoing it', () => {
        let stats;
        setup(async () => {
            startRound('detailed');
            await logShot({ club: 'Driver' });
            await logShot({ club: '7 Iron', lie: 'Rough' });
            expect(me().simpleStats[1]).toMatchObject({ fwy: false, fwyAuto: true });
            cardButton('.mini-fw').click();
            expect(me().simpleStats[1]).toEqual({ fwy: true });
            undoButton().click();
            expect(me().scores[1]).toBe(1);
            stats = copy(me().simpleStats[1]);
            expect(stats).toEqual(expect.any(Object));
        });
        it('CURRENT FAULT: Undo erases the golfer\'s own fairway tap', () => {
            expect(stats).toEqual({});
            expect(diskPlayer('u1').simpleStats[1]).toEqual({});
        });
        it.fails('Undo keeps the golfer\'s own fairway tap', () => {
            expect(stats.fwy).toBe(true);
        });
    });

    describe('an unchanged Review save between logging a putt and deleting it', () => {
        async function run(review) {
            startRound('detailed');
            await logShot({ club: 'Driver' }); await logShot(); await logShot({ club: 'Putter' });
            expect(me().simpleStats[1]).toMatchObject({ putts: 1, gir: true, girAuto: true });
            if (review) { openReview(); saveReview(); }
            openStored(AppState.currentHoleShots[2].id);
            await deleteShotData();
            expect(hole(me())).toMatchObject({ score: 2, stats: { putts: 0 } });
            return shown().stats;
        }
        it('without the Review save the worked-out GIR goes with the putt', async () => {
            expect(await run(false)).toBe('-');
        });
        describe('with the Review save', () => {
            let stats;
            setup(async () => {
                stats = await run(true);
                expect(stats).toMatch(/./);
            });
            it('CURRENT FAULT: a GIR nobody tapped stays on the hole', () => {
                expect(stats).toBe('GIR');
                expect(diskPlayer('u1').simpleStats[1].gir).toBe(true);
            });
            it.fails('an unchanged Review save makes no difference to the GIR', () => {
                expect(stats).toBe('-');
            });
        });
    });
});
