import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    appState: {
        currentUser: { uid: 'host-uid' },
        liveRoundGroups: [],
        currentRoundHoles: 9,
        currentTrackingMode: 'simple',
        currentHole: 1,
        currentRoundTee: null,
        currentRoundRatings: null,
        currentRoundDate: null,
        currentSideGame: null,
        currentLiveCompId: null,
        currentLiveCompRules: [],
        currentHoleShots: [],
        currentCoursePars: [],
        activeRoundId: null,
        roundSelfOptOut: false,
    },
    mutateList: vi.fn(),
    ui: {},
    calculateDailyHandicap: vi.fn((handicapIndex) => handicapIndex === null ? null : 11),
    oncourse: {
        resolveRoundRatings: vi.fn(() => ({ rating: 72, slope: 113, par: 72, counting: true })),
        getPlayerHandicap: vi.fn(async () => null),
        bindHoleNav: vi.fn(),
        loadHole: vi.fn(),
        startGpsForRound: vi.fn(),
    },
    scoreInput: {
        quickLogReady: vi.fn(async () => false),
        startNewShotInput: vi.fn(),
        showToast: vi.fn(),
    },
}));

vi.mock('../../src/state.js', () => ({ AppState: mocks.appState, mutateList: mocks.mutateList }));
vi.mock('../../src/ui.js', () => ({ UI: mocks.ui }));
vi.mock('../../src/oncourse.js', () => mocks.oncourse);
vi.mock('../../src/whs.js', () => ({ calculateDailyHandicap: mocks.calculateDailyHandicap }));
vi.mock('../../src/course-data.js', () => ({
    COURSE_DATA: {},
    holesForPar: vi.fn(() => 18),
    holesForCourse: vi.fn(() => 18),
}));
vi.mock('../../src/dates.js', () => ({
    localToday: vi.fn(() => '2026-09-28'),
    isRoundDateInFuture: vi.fn(() => false),
}));
vi.mock('../../src/guests.js', () => ({ isGuestId: vi.fn(() => false) }));
vi.mock('../../src/hole-overlay.js', () => ({
    courseSlugFor: vi.fn(),
    loadCourseOverlay: vi.fn(),
}));
vi.mock('../../src/shot-entry.js', () => ({
    normaliseShotEntry: vi.fn(),
    shotEntryVisibility: vi.fn(),
}));
vi.mock('../../src/modules/card-render.js', () => ({ renderHoleJumper: vi.fn() }));
vi.mock('../../src/modules/score-input.js', () => mocks.scoreInput);

import { bindStartRound, rememberRoundSetup, updateDhPreview } from '../../src/modules/event-binders.js';
import { isGuestId as guestIds } from '../../src/guests.js';

// Codex review of the quick-start PR (owner 2026-10-05): the guards around
// Start Round that the one-tap Play again card depends on.

const group = (uid, name = uid, extra = {}) => ({
    uid, name, scores: {}, compStats: {}, simpleStats: {}, ...extra
});

beforeEach(() => {
    document.body.className = '';
    document.body.innerHTML = `
        <div id="oncourse-setup"></div><div id="oncourse-hub"></div>
        <select id="oc-course-select"><option value="A">A</option><option value="B">B</option></select>
        <select id="oc-tee-select"><option value="T">T</option></select>
        <select id="oc-start-hole">${Array.from({ length: 18 }, (_, i) => `<option value="${i + 1}">Hole ${i + 1}</option>`).join('')}</select>
        <div id="oc-dh-value"></div><input id="oc-dh-override" value="">`;
    mocks.ui.btnOcStart = document.createElement('button');
    mocks.ui.ocPlayerSelect = null;
    mocks.ui.ocCourseSelect = { value: 'test-course' };
    mocks.ui.ocTeeSelect = { value: 'test-tee' };
    mocks.ui.ocLinkComp = null;
    mocks.appState.currentUser = { uid: 'host-uid' };
    mocks.appState.liveRoundGroups = [group('host-uid', 'Host')];
    mocks.appState.currentHole = 1;
    mocks.appState.currentRoundStartHole = 1;
    mocks.appState.currentRoundHoles = 9;
    mocks.appState.currentTrackingMode = 'detailed';
    mocks.oncourse.getPlayerHandicap.mockReset();
    mocks.oncourse.updateModeVisibility = vi.fn();
    mocks.mutateList.mockReset();
    mocks.mutateList.mockImplementation((key, fn) => {
        const copy = [...mocks.appState[key]];
        fn(copy);
        mocks.appState[key] = copy;
    });
    mocks.calculateDailyHandicap.mockReset();
    mocks.calculateDailyHandicap.mockImplementation((hi) => (hi === null ? null : 11));
    globalThis.alert = vi.fn();
    localStorage.clear();
    mocks.scoreInput.quickLogReady.mockReset();
    mocks.scoreInput.quickLogReady.mockImplementation(async () => false);
    mocks.scoreInput.startNewShotInput.mockReset();
});

// A Detailed round opens the first shot unless one-tap logging owns the
// map; a failure in that check must still leave a way to log (CI on #12
// hit an unhandled rejection here when the check threw).
describe('Start Round opens the first shot in a Detailed round', () => {
    it('opens the shot wizard when one-tap logging is off', async () => {
        await bindStartRound()();
        await vi.waitFor(() => expect(mocks.scoreInput.startNewShotInput).toHaveBeenCalledTimes(1));
    });

    it('leaves the wizard closed when one-tap logging is on', async () => {
        mocks.scoreInput.quickLogReady.mockImplementation(async () => true);
        await bindStartRound()();
        await vi.waitFor(() => expect(mocks.scoreInput.quickLogReady).toHaveBeenCalled());
        await new Promise(r => setTimeout(r, 0));
        expect(mocks.scoreInput.startNewShotInput).not.toHaveBeenCalled();
    });

    it('opens the wizard when one-tap is on but this hole has no map', async () => {
        mocks.scoreInput.quickLogReady.mockImplementation(async () => false);
        await bindStartRound()();
        await vi.waitFor(() => expect(mocks.scoreInput.startNewShotInput).toHaveBeenCalledTimes(1));
    });

    it('falls back to the wizard when the one-tap check throws', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        mocks.scoreInput.quickLogReady.mockImplementation(async () => { throw new TypeError('no pref'); });
        await bindStartRound()();
        await vi.waitFor(() => expect(mocks.scoreInput.startNewShotInput).toHaveBeenCalledTimes(1));
        warn.mockRestore();
    });
});

describe('Start Round runs one at a time', () => {
    it('starts at the selected course hole and records that as the round order origin', async () => {
        document.getElementById('oc-start-hole').value = '10';
        await bindStartRound()();
        expect(mocks.appState.currentRoundHoles).toBe(18);
        expect(mocks.appState.currentRoundStartHole).toBe(10);
        expect(mocks.appState.currentHole).toBe(10);
    });

    it('a second tap while the first is resolving handicaps does not start a second round', async () => {
        let release;
        mocks.oncourse.getPlayerHandicap.mockImplementation(() => new Promise(r => { release = r; }));
        const startRound = bindStartRound();
        const first = startRound();
        const second = startRound();
        expect(second).toBe(first);
        await vi.waitFor(() => expect(release).toBeTypeOf('function'));
        expect(startRound()).toBe(first); // still in flight
        release(10);
        await first;
        expect(mocks.oncourse.getPlayerHandicap).toHaveBeenCalledTimes(1);
        // …and once settled, the next tap works again.
        mocks.oncourse.getPlayerHandicap.mockResolvedValue(10);
        await startRound();
        expect(mocks.oncourse.getPlayerHandicap).toHaveBeenCalledTimes(2);
    });
});

// Simplify C19: Start Round always includes you, even with a guest showing
// in the player dropdown that was never added.
describe('Start Round with nobody added yet', () => {
    beforeEach(() => guestIds.mockImplementation(uid => String(uid).startsWith('guest_')));
    afterEach(() => guestIds.mockImplementation(() => false));
    const dropdownShowing = (uid, name) => {
        const sel = document.createElement('select');
        sel.innerHTML = `<option value="host-uid">Host</option><option value="${uid}">${name}</option>`;
        sel.value = uid;
        mocks.ui.ocPlayerSelect = sel;
    };

    it('starts the round with you, not the guest the dropdown shows', async () => {
        mocks.appState.liveRoundGroups = [];
        mocks.appState.roundSelfOptOut = false;
        dropdownShowing('guest_sam', 'Sam');
        await bindStartRound()();
        expect(mocks.appState.liveRoundGroups.map(p => p.uid)).toEqual(['host-uid']);
        expect(mocks.appState.liveRoundGroups[0].name).toBe('Host');
        expect(globalThis.alert).not.toHaveBeenCalled();
    });

    it('a coach who picked a student account (not a guest) still starts that student\'s round', async () => {
        mocks.appState.liveRoundGroups = [];
        mocks.appState.roundSelfOptOut = false;
        dropdownShowing('student-uid', 'Student');
        await bindStartRound()();
        expect(mocks.appState.liveRoundGroups.map(p => p.uid)).toEqual(['student-uid']);
    });

    it('asks for a player when you removed yourself and nobody else is in', async () => {
        mocks.appState.liveRoundGroups = [];
        mocks.appState.roundSelfOptOut = true;
        mocks.oncourse.resolveRoundRatings.mockClear();
        dropdownShowing('guest_sam', 'Sam');
        try {
            await bindStartRound()();
        } finally {
            mocks.appState.roundSelfOptOut = false;
        }
        expect(mocks.appState.liveRoundGroups).toEqual([]);
        expect(globalThis.alert).toHaveBeenCalledWith('Please add at least one player to track.');
        expect(mocks.oncourse.resolveRoundRatings).not.toHaveBeenCalled();
    });
});

// Round ownership on restore: Start Round records who is scoring, drops a
// competition link left over from an earlier round, and never replaces a
// different live round saved on this phone without asking.
describe('Start Round and the round already saved on this phone', () => {
    const KEY = 'golf_round_state';
    const other = JSON.stringify({
        activeRoundId: 'round_other', roundOwnerUid: 'someone-else',
        currentRoundCourseName: 'Keperra', currentHole: 7, liveRoundGroups: [],
    });

    beforeEach(() => {
        mocks.appState.activeRoundId = null;
        mocks.appState.currentLiveCompId = null;
        mocks.appState.currentLiveCompRules = [];
        globalThis.confirm = vi.fn(() => true);
    });

    it('lets the scorer sit out when tracking another player', async () => {
        mocks.appState.liveRoundGroups = [group('student-uid', 'Student')];
        mocks.appState.roundSelfOptOut = true;
        try {
            await bindStartRound()();
        } finally {
            mocks.appState.roundSelfOptOut = false;
        }
        expect(mocks.appState.liveRoundGroups.map(p => p.uid)).toEqual(['student-uid']);
        expect(mocks.appState.activeRoundId).toMatch(/^round_\d+$/);
    });

    it('rejects solo Bingo Bango Bongo before asking about a saved round', async () => {
        document.body.insertAdjacentHTML('beforeend', '<select id="oc-side-game"><option value="bbb">BBB</option></select>');
        localStorage.setItem(KEY, other);
        await bindStartRound()();
        expect(globalThis.alert).toHaveBeenCalledWith('Bingo Bango Bongo needs at least 2 players in the group.');
        expect(globalThis.confirm).not.toHaveBeenCalled();
        expect(mocks.appState.activeRoundId).toBeNull();
        expect(localStorage.getItem(KEY)).toBe(other);
    });

    it('counts the automatically included scorer for Bingo Bango Bongo', async () => {
        document.body.insertAdjacentHTML('beforeend', '<select id="oc-side-game"><option value="bbb">BBB</option></select>');
        mocks.appState.liveRoundGroups = [group('partner')];
        await bindStartRound()();
        expect(mocks.appState.liveRoundGroups).toHaveLength(2);
        expect(mocks.appState.currentSideGame).toBe('bbb');
        expect(mocks.appState.bbbAwards).toEqual({});
        expect(mocks.appState.activeRoundId).toMatch(/^round_\d+$/);
    });

    it('drops a stale competition link when no competition is selected', async () => {
        mocks.appState.currentLiveCompId = 'comp-old';
        mocks.appState.currentLiveCompRules = [{ name: 'Birdie', pts: 2 }];
        mocks.ui.ocLinkComp = { value: '' }; // "No Competition Linked"
        await bindStartRound()();
        expect(mocks.appState.activeRoundId).toMatch(/^round_\d+$/);
        expect(mocks.appState.currentLiveCompId).toBeNull();
        expect(mocks.appState.currentLiveCompRules).toEqual([]);
    });

    it('links the selected competition and its rules', async () => {
        const sel = document.createElement('select');
        sel.innerHTML = `<option value="">No Competition Linked</option>
            <option value="comp-1" data-rules='[{"name":"Birdie","pts":2}]'>Summer Cup</option>`;
        sel.value = 'comp-1';
        mocks.ui.ocLinkComp = sel;
        await bindStartRound()();
        expect(mocks.appState.currentLiveCompId).toBe('comp-1');
        expect(mocks.appState.currentLiveCompRules).toEqual([{ name: 'Birdie', pts: 2 }]);
    });

    it('asks before replacing a different live round, and leaves it alone on No', async () => {
        localStorage.setItem(KEY, other);
        globalThis.confirm = vi.fn(() => false);
        await bindStartRound()();
        expect(globalThis.confirm).toHaveBeenCalledTimes(1);
        expect(globalThis.confirm.mock.calls[0][0]).toMatch(/replace/i);
        expect(mocks.appState.activeRoundId).toBeNull();
        expect(document.body.classList.contains('round-active')).toBe(false);
        expect(localStorage.getItem(KEY)).toBe(other);
    });

    it('checks the disk after asynchronous handicap lookups, before committing the new round', async () => {
        mocks.oncourse.getPlayerHandicap.mockImplementationOnce(async () => {
            localStorage.setItem(KEY, other);
            return 10;
        });
        globalThis.confirm = vi.fn(() => false);
        await bindStartRound()();
        expect(globalThis.confirm).toHaveBeenCalledOnce();
        expect(mocks.appState.activeRoundId).toBeNull();
        expect(localStorage.getItem(KEY)).toBe(other);
    });

    it('leaves the live round alone when another tab holds the scoring lock', async () => {
        localStorage.setItem(KEY, other);
        const locks = vi.spyOn(window, 'navigator', 'get').mockReturnValue({
            locks: { request: async (_name, _options, useLock) => useLock(null) },
        });
        try {
            await bindStartRound()();
            expect(globalThis.confirm).not.toHaveBeenCalled();
            expect(mocks.appState.activeRoundId).toBeNull();
            expect(localStorage.getItem(KEY)).toBe(other);
        } finally {
            locks.mockRestore();
        }
    });

    it('keeps the saved card and explains when the browser denies lock access', async () => {
        localStorage.setItem(KEY, other);
        document.body.insertAdjacentHTML('beforeend',
            '<div id="oc-round-in-use" class="hidden"><p role="status"></p><button></button></div>');
        const locks = vi.spyOn(window, 'navigator', 'get').mockReturnValue({
            locks: { request: async () => { throw new DOMException('Access denied', 'SecurityError'); } },
        });
        try {
            await bindStartRound()();
            expect(document.querySelector('#oc-round-in-use.hidden')).toBeNull();
            expect(document.querySelector('#oc-round-in-use p').textContent).toMatch(/browser/i);
            expect(mocks.appState.activeRoundId).toBeNull();
            expect(localStorage.getItem(KEY)).toBe(other);
        } finally {
            locks.mockRestore();
        }
    });

    it('cannot start an ownerless round when the signed-in account changes during setup', async () => {
        mocks.oncourse.getPlayerHandicap.mockImplementationOnce(async () => {
            mocks.appState.currentUser = null;
            return 10;
        });
        await bindStartRound()();
        expect(mocks.appState.activeRoundId).toBeNull();
    });

    it('asks even when the round being replaced was restored in memory', async () => {
        mocks.appState.activeRoundId = 'round_other';
        localStorage.setItem(KEY, other);
        globalThis.confirm = vi.fn(() => false);
        await bindStartRound()();
        expect(globalThis.confirm).toHaveBeenCalledOnce();
        expect(mocks.appState.activeRoundId).toBe('round_other');
        expect(localStorage.getItem(KEY)).toBe(other);
    });

    it('starts the round once the golfer says Yes', async () => {
        localStorage.setItem(KEY, other);
        await bindStartRound()();
        expect(globalThis.confirm).toHaveBeenCalledTimes(1);
        expect(mocks.appState.activeRoundId).toMatch(/^round_\d+$/);
    });

    it('preserves an unreadable snapshot when replacement is declined', async () => {
        localStorage.setItem(KEY, '{broken');
        globalThis.confirm = vi.fn(() => false);
        await bindStartRound()();
        expect(globalThis.confirm).toHaveBeenCalledOnce();
        expect(mocks.appState.activeRoundId).toBeNull();
        expect(localStorage.getItem(KEY)).toBe('{broken');
    });

    it('does not ask when no other round is saved', async () => {
        await bindStartRound()();
        expect(globalThis.confirm).not.toHaveBeenCalled();
        expect(mocks.appState.activeRoundId).toMatch(/^round_\d+$/);
    });

    it('does not ask about a refused start (the saved round is not being replaced)', async () => {
        localStorage.setItem(KEY, other);
        mocks.appState.liveRoundGroups = [];
        mocks.appState.roundSelfOptOut = true;
        try {
            await bindStartRound()();
        } finally {
            mocks.appState.roundSelfOptOut = false;
        }
        expect(globalThis.alert).toHaveBeenCalledWith('Please add at least one player to track.');
        expect(globalThis.confirm).not.toHaveBeenCalled();
    });
});

describe('rememberRoundSetup', () => {
    it('stores course, tee, length, mode and the other players — never a handicap', () => {
        mocks.appState.liveRoundGroups = [
            group('host-uid', 'Host', { dailyHandicap: 11 }),
            group('guest_sam', 'Sam', { isGuest: true, dailyHandicapOverride: 18 }),
        ];
        rememberRoundSetup('Keperra - Old (1-18)', 'Blue (Men)', 18);
        const raw = localStorage.getItem('golf.lastSetup.host-uid');
        const saved = JSON.parse(raw).setups[0];
        expect(saved).toMatchObject({
            course: 'Keperra - Old (1-18)', tee: 'Blue (Men)', holes: 18, mode: 'detailed', selfIncluded: true,
            players: [{ uid: 'guest_sam', name: 'Sam', isGuest: true }],
        });
        expect(raw).not.toMatch(/[Hh]andicap/);
    });

    it('records that you sat out', () => {
        mocks.appState.liveRoundGroups = [group('friend', 'Jo')];
        rememberRoundSetup('Ashgrove GC', 'Blue (Men)', 18);
        expect(JSON.parse(localStorage.getItem('golf.lastSetup.host-uid')).setups[0].selfIncluded).toBe(false);
    });
});

describe('daily handicap preview', () => {
    it('ignores an old-category response after the category changed', async () => {
        document.body.insertAdjacentHTML('beforeend', '<select id="oc-handicap-category"><option value="men">Men</option><option value="women">Women</option></select>');
        let release;
        mocks.oncourse.getPlayerHandicap.mockImplementation(() => new Promise(r => { release = r; }));
        const pending = updateDhPreview();
        await vi.waitFor(() => expect(release).toBeTypeOf('function'));
        document.getElementById('oc-handicap-category').value = 'women';
        release(20); await pending;
        expect(document.getElementById('oc-dh-override').value).toBe('');
    });

    it("a preview for the old course never lands after the course changed (it would read as today's override)", async () => {
        let release;
        mocks.oncourse.getPlayerHandicap.mockImplementation(() => new Promise(r => { release = r; }));
        const sel = document.getElementById('oc-course-select');
        sel.value = 'A';
        const pending = updateDhPreview();
        await vi.waitFor(() => expect(release).toBeTypeOf('function'));
        sel.value = 'B'; // Play again (or the player) moved on
        release(20);
        await pending;
        expect(document.getElementById('oc-dh-override').value).toBe('');
        expect(mocks.oncourse.resolveRoundRatings).not.toHaveBeenCalledWith('A', 'T');
    });

    it('still writes when nothing changed', async () => {
        mocks.oncourse.getPlayerHandicap.mockResolvedValue(20);
        document.getElementById('oc-course-select').value = 'A';
        await updateDhPreview();
        expect(document.getElementById('oc-dh-override').value).toBe('11');
    });
});

// PR #17 review, 13 Oct, P2 (issuecomment-6146051522): synthetic race regressions.
describe('category refresh while starting a round', () => {
    it.each([['women', 39], ['', null]])('ignores the old automatic preview when category becomes %s', async (category, expected) => {
        document.body.insertAdjacentHTML('beforeend', '<select id="oc-handicap-category"><option value="men">Men</option><option value="women">Women</option><option value="">Unknown</option></select>');
        mocks.calculateDailyHandicap.mockImplementation((hi, slope, rating, par, holes, c) => c === 'men' ? 37 : c === 'women' ? 39 : null);
        mocks.oncourse.getPlayerHandicap.mockResolvedValue(40);
        await updateDhPreview();
        expect(document.getElementById('oc-dh-override').value).toBe('37');
        document.getElementById('oc-handicap-category').value = category;
        let release;
        mocks.oncourse.getPlayerHandicap.mockImplementationOnce(() => new Promise(r => { release = r; }));
        const pending = updateDhPreview();
        await vi.waitFor(() => expect(release).toBeTypeOf('function'));
        await bindStartRound()();
        expect(mocks.appState.liveRoundGroups[0].dailyHandicap).toBe(expected);
        release(40); await pending;
    });

    it('preserves a genuine manual zero through pending and completed previews', async () => {
        mocks.oncourse.getPlayerHandicap.mockResolvedValue(40);
        await updateDhPreview();
        const input = document.getElementById('oc-dh-override');
        input.value = '0'; input.dispatchEvent(new Event('input'));
        let release;
        mocks.oncourse.getPlayerHandicap.mockImplementationOnce(() => new Promise(r => { release = r; }));
        const pending = updateDhPreview();
        await vi.waitFor(() => expect(release).toBeTypeOf('function'));
        await bindStartRound()();
        expect(mocks.appState.liveRoundGroups[0].dailyHandicap).toBe(0);
        release(40); await pending;
        expect(input.value).toBe('0');
    });
});

describe('Player list changes while Start Round is loading', () => {
    const guest = () => group('guest_sam', 'Sam', { isGuest: true, dailyHandicapOverride: 18 });

    beforeEach(() => {
        mocks.appState.activeRoundId = null;
        mocks.appState.roundSelfOptOut = false;
        mocks.oncourse.getPlayerHandicap.mockResolvedValue(10);
        globalThis.confirm = vi.fn(() => true);
    });

    it.each([
        ['adding a guest to a solo round', [], [guest()]],
        ['removing the only guest', [guest()], []],
    ])('keeps setup open after %s and starts with the scorer on retry', async (_, initial, edited) => {
        mocks.appState.liveRoundGroups = initial;
        const lookup = Promise.withResolvers();
        mocks.oncourse.getPlayerHandicap.mockReturnValueOnce(lookup.promise);
        const start = bindStartRound();
        const pending = start();
        await vi.waitFor(() => expect(mocks.oncourse.getPlayerHandicap).toHaveBeenCalledWith('host-uid'));
        mocks.appState.liveRoundGroups = structuredClone(edited);
        lookup.resolve(10);
        await pending;

        expect(mocks.appState.activeRoundId).toBeNull();
        expect(document.getElementById('oncourse-setup').classList.contains('hidden')).toBe(false);
        expect(mocks.appState.liveRoundGroups).toMatchObject(edited);
        expect(globalThis.alert).toHaveBeenCalledWith(expect.stringMatching(/tap Start.*again/i));
        expect(mocks.ui.btnOcStart.disabled).toBe(false);

        await start();
        expect(mocks.appState.activeRoundId).toMatch(/^round_\d+$/);
        expect(mocks.appState.liveRoundGroups.map(p => p.uid)).toEqual(['host-uid', ...edited.map(p => p.uid)]);
    });

    it('checks the player count again on retry if a second guest joined Match Play', async () => {
        localStorage.setItem('golf_round_state', JSON.stringify({ activeRoundId: 'saved' }));
        document.body.insertAdjacentHTML('beforeend', '<select id="oc-side-game"><option value="matchplay">Match Play</option></select>');
        mocks.appState.liveRoundGroups = [guest()];
        mocks.oncourse.getPlayerHandicap.mockImplementationOnce(async () => {
            mocks.appState.liveRoundGroups = [...mocks.appState.liveRoundGroups, group('guest_jo', 'Jo', { isGuest: true })];
            return 10;
        });
        const start = bindStartRound();
        await start();
        expect(mocks.appState.activeRoundId).toBeNull();
        expect(globalThis.confirm).not.toHaveBeenCalled();
        expect(mocks.appState.liveRoundGroups.map(p => p.uid)).toEqual(['guest_sam', 'guest_jo']);

        await start();
        expect(globalThis.alert).toHaveBeenLastCalledWith('Match Play and Nassau need exactly 2 players in the group.');
        expect(mocks.appState.activeRoundId).toBeNull();
    });

    it('starts with the scorer and guest on the first tap when the list stays unchanged', async () => {
        mocks.appState.liveRoundGroups = [guest()];
        await bindStartRound()();
        expect(globalThis.alert).not.toHaveBeenCalled();
        expect(mocks.appState.activeRoundId).toMatch(/^round_\d+$/);
        expect(mocks.appState.liveRoundGroups).toMatchObject([
            { uid: 'host-uid', dailyHandicap: 11 },
            { uid: 'guest_sam', dailyHandicap: 18 },
        ]);
    });
});
