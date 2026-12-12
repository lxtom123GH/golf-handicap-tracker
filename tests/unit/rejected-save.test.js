// ==========================================
// rejected-save.test.js
// PRODUCT SWEEP 2026-09-10, SECOND PASS — F-5 (critical)
// ==========================================
//
// PR #135 made the cloud writes fire-and-forget, which is the right answer for
// the offline case it was aimed at: under persistentLocalCache an offline write
// promise never settles, so awaiting it hung the whole save. But it also
// deleted the only place a REJECTED write was ever noticed — `anyCloudFail`
// went from being set in the catch to being seeded once from navigator.onLine
// and never touched again.
//
// The distinction this file pins, and which the fix rests on: an OFFLINE write
// never rejects (Firestore queues it and replays on reconnect — verified
// against a real emulator in tests/offline/firestore-offline.test.js). So a
// rejection that actually ARRIVES is a real refusal, and the one thing
// "Round Saved Successfully" must never be shown for.
//
// It is not hypothetical. The app writes one whs_rounds document PER PLAYER in
// the group, and firestore.rules:315-318 allows only your own — a fact the
// repo's own green rules suite already proves (tests/rules/firestore.test.js:35
// asserts assertFails on exactly this write). So a player who marks a mate's
// card was told both rounds saved, and only theirs had.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

let autoId = 0;
let roundId = 'round_2000';
let setDocBehaviour = () => Promise.resolve();

vi.mock('../../src/firebase-config.js', () => ({
    db: {}, auth: { currentUser: { uid: 'u1' } }, functions: {}
}));

vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, name) => ({ _path: name })),
    query: vi.fn((c) => c),
    where: vi.fn(),
    orderBy: vi.fn(),
    onSnapshot: vi.fn(),
    serverTimestamp: vi.fn(() => 'SERVER_TS'),
    doc: vi.fn((_db, col, id) => (typeof col === 'string'
        ? { _path: `${col}/${id}`, id }
        : { _path: `${_db?._path || 'auto'}/${++autoId}`, id: `auto-${autoId}` })),
    getDoc: vi.fn(() => new Promise(() => { })),
    getDocs: vi.fn(async () => ({ forEach: () => { }, size: 0 })),
    addDoc: vi.fn(() => Promise.resolve({ id: 'comp-1' })),
    setDoc: vi.fn((...args) => setDocBehaviour(...args)),
    updateDoc: vi.fn(() => Promise.resolve()),
    deleteDoc: vi.fn(() => Promise.resolve()),
    writeBatch: vi.fn(() => ({ delete: vi.fn(), commit: vi.fn(() => Promise.resolve()) }))
}));

vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../src/ui.js', () => ({
    UI: { ocTeeSelect: null, ocAddedPlayersList: null, ocHoleEditorModal: null, penaltyModal: null, btnWizardDelete: null }
}));
vi.mock('../../src/notifications.js', () => ({ initNotifications: vi.fn() }));
vi.mock('../../src/whs.js', () => ({
    calculateDailyHandicap: vi.fn(() => 7),
    calculateHoleStableford: vi.fn(() => 2),
    convertStablefordToAGS: vi.fn(() => 45),
    scoringUnavailableReason: vi.fn(() => null)
}));
const proposeMock = vi.fn(async () => 'pending-1');
vi.mock('../../src/pending-rounds.js', () => ({
    proposeRound: (...a) => proposeMock(...a),
}));
vi.mock('../../src/guests.js', () => ({
    isGuestId: (uid) => typeof uid === 'string' && uid.startsWith('guest_') && uid.length > 6,
}));
vi.mock('../../src/course-data.js', () => ({
    COURSE_DATA: {}, KEPERRA_GPS: {}, getStrokeIndex: vi.fn(() => [1, 2, 3, 4, 5, 6, 7, 8, 9]),
    isRatableTee: vi.fn(() => false),
    isPlausibleRating: vi.fn(() => true),
    holesForPar: (par) => (Number(par) > 0 && Number(par) <= 40 ? 9 : 18)
}));

import { AppState } from '../../src/state.js';
import { bindHoleNav, loadHole } from '../../src/oncourse.js';
import { scoringUnavailableReason } from '../../src/whs.js';
import { addDoc, setDoc } from 'firebase/firestore';

const settleUi = () => new Promise(r => setTimeout(r, 20));

const roundDom = () => {
    document.body.innerHTML = `
        <div id="oncourse-wizard"></div>
        <div id="oc-hole-display"></div>
        <div id="oc-par-display"></div>
        <select id="oc-par-select"></select>
        <div id="oc-group-scores"></div>
        <button id="btn-oc-prev-hole"></button>
        <button id="btn-oc-next-hole"></button>
        <button id="btn-oc-finish"></button>
        <button id="btn-oc-save-whs"></button>
        <select id="oc-finish-holes"><option value="9" selected>9</option></select>
        <div id="oncourse-hub"></div>
        <div id="oncourse-setup"></div>
        <div id="oc-finish-modal"></div>
        <div id="oc-exit-bar"></div>
        <div id="oc-sub-nav"></div>
        <div id="hole-jumper-container"></div>
        <div id="tab-oncourse"></div>
        <div id="locker-milestones"></div>
        <div id="oc-locker-room" class="hidden">
            <div id="locker-room-msg"></div>
            <p id="locker-room-err" class="hidden"></p>
            <p id="locker-room-note" class="hidden"></p>
        </div>`;
};

function startRound(players) {
    AppState.currentUser = { uid: 'u1' };
    AppState.currentCoursePars = [4, 4, 3, 4, 5, 4, 3, 5, 4];
    AppState.currentRoundHoles = 9;
    AppState.currentRoundCourseName = 'Keperra – Old Course (9 holes)';
    AppState.currentRoundTee = 'White (Men)';
    AppState.currentRoundRatings = { rating: 34, slope: 121, par: 36, counting: true };
    AppState.currentTrackingMode = 'simple';
    AppState.currentHoleShots = [];
    AppState.currentLiveCompId = null;
    AppState.viewingPlayerId = 'u1';
    AppState.liveRoundGroups = players;
    AppState.currentHole = 1;
    roundId = `round_${Date.now()}_${++autoId}`;
    AppState.activeRoundId = roundId;
}

const self = () => ({ uid: 'u1', name: 'Alex', dailyHandicap: 7, dailyHandicapHoles: 9, scores: { 1: 4 }, compStats: {}, simpleStats: {} });
const guest = () => ({ uid: 'guest_dad', name: 'Dad', isGuest: true, dailyHandicap: 18, dailyHandicapHoles: 9, scores: { 1: 6 }, compStats: {}, simpleStats: {} });
const partner = () => ({ uid: 'u2', name: 'Bob', dailyHandicap: 12, dailyHandicapHoles: 9, scores: { 1: 5 }, compStats: {}, simpleStats: {} });

const whsWrites = () => setDoc.mock.calls.filter(c => String(c[0]?._path).startsWith('whs_rounds'));
const save = async () => { document.getElementById('btn-oc-save-whs').click(); await settleUi(); };

describe('F-5 a save that is REFUSED never reports success', () => {
    beforeEach(() => {
        localStorage.clear();
        setDoc.mockClear();
        setDocBehaviour = () => Promise.resolve();
        delete window.currentUserIsAdmin;
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
        AppState.activeRoundId = null;
        roundDom();
        startRound([self()]);
        bindHoleNav();
        loadHole();
    });
    afterEach(() => { vi.restoreAllMocks(); });

    function denyBackup() {
        AppState.currentLiveCompId = 'test-cup';
        addDoc.mockClear();
        vi.spyOn(window, 'alert').mockImplementation(() => {});
        return vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
            throw new DOMException('Storage unavailable', 'SecurityError');
        });
    }

    const competitionWrites = () => addDoc.mock.calls.filter(([ref]) => ref._path === 'comp_rounds');
    const heading = () => document.querySelector('#locker-room-msg').textContent;
    const warning = () => document.querySelector('#locker-room-err').textContent;

    it('keeps one acknowledged competition result when the local backup fails and Save is tapped again', async () => {
        const storage = denyBackup();
        await save();
        expect(competitionWrites()).toHaveLength(1);
        storage.mockRestore();
        await save();
        expect(competitionWrites()).toHaveLength(1);
        expect(window.alert).not.toHaveBeenCalled();
        expect(AppState.activeTab).toBe('oc-locker-room');
        expect(heading()).toMatch(/saved to the cloud/i);
        expect(warning()).toMatch(/local backup.*unavailable/i);
    });

    it('keeps the offline result queued and waits for both acknowledgements before confirming cloud storage', async () => {
        const storage = denyBackup();
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        const personal = Promise.withResolvers();
        const cup = Promise.withResolvers();
        setDocBehaviour = () => personal.promise;
        addDoc.mockReturnValueOnce(cup.promise);
        await save();
        storage.mockRestore();
        await save();
        expect(competitionWrites()).toHaveLength(1);
        expect(AppState.activeTab).toBe('oc-locker-room');
        expect(heading()).toMatch(/pending|waiting/i);
        expect(warning()).toMatch(/local backup.*unavailable/i);
        personal.resolve();
        await settleUi();
        expect(heading()).toMatch(/pending|waiting/i);
        cup.resolve();
        await settleUi();
        expect(heading()).toMatch(/saved to the cloud/i);
        expect(warning()).toMatch(/local backup.*unavailable/i);
    });

    it('reports a refused competition write without claiming a local backup', async () => {
        denyBackup();
        addDoc.mockRejectedValueOnce(new Error('permission-denied'));
        await save();
        expect(heading()).toMatch(/not saved to the cloud/i);
        expect(warning()).toMatch(/competition card/i);
        expect(warning()).toMatch(/local backup.*unavailable/i);
        expect(warning()).not.toMatch(/still on this device/i);
    });

    it('lets a group retry a preparation failure without resubmitting the first golfer’s result', async () => {
        startRound([self(), guest()]);
        AppState.currentLiveCompId = 'test-cup';
        addDoc.mockClear();
        vi.spyOn(window, 'alert').mockImplementation(() => {});
        scoringUnavailableReason.mockReturnValueOnce(null).mockImplementationOnce(() => { throw new Error('Preparation failed'); });
        await save();
        expect(window.alert).toHaveBeenCalledOnce();
        await save();
        expect(competitionWrites().map(([, result]) => result.uid)).toEqual(['u1', 'guest_dad']);
        expect(heading()).toMatch(/successfully/i);
    });

    it('keeps a late refusal on its own round when a newer round has saved', async () => {
        const storage = denyBackup();
        const cup = Promise.withResolvers();
        addDoc.mockReturnValueOnce(cup.promise);
        await save();
        storage.mockRestore();
        startRound([self()]);
        await save();
        cup.reject(new Error('permission-denied'));
        await settleUi();
        expect(heading()).toMatch(/successfully/i);
        const backup = Object.keys(localStorage).find(key => key.startsWith('round_backup_'));
        expect(JSON.parse(localStorage.getItem(backup)).synced).toBe(true);
    });

    it('says Saved Successfully when the write is accepted', async () => {
        await save();
        expect(document.getElementById('locker-room-msg').textContent).toMatch(/Successfully/i);
        expect(document.getElementById('locker-room-err').classList.contains('hidden')).toBe(true);
    });

    it('does NOT say Saved Successfully when the rules refuse the write', async () => {
        setDocBehaviour = () => Promise.reject(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }));
        await save();
        expect(document.getElementById('locker-room-msg').textContent).not.toMatch(/Saved Successfully/i);
        expect(document.getElementById('locker-room-err').classList.contains('hidden')).toBe(false);
        expect(document.getElementById('locker-room-err').textContent).toBeTruthy();
    });

    it('marks the local backup unsynced when the write was refused', async () => {
        setDocBehaviour = () => Promise.reject(new Error('permission-denied'));
        await save();
        const key = Object.keys(localStorage).find(k => k.startsWith('round_backup_'));
        expect(JSON.parse(localStorage.getItem(key)).synced).toBe(false);
    });

    it('still does not wait on the server ack — a hanging write is not a failure', async () => {
        setDocBehaviour = () => new Promise(() => { }); // offline: never settles
        await save();
        expect(AppState.activeTab).toBe('oc-locker-room');
        // Online + never-settling is not a refusal, so no error banner.
        expect(document.getElementById('locker-room-err').classList.contains('hidden')).toBe(true);
    });
});

describe('F-5 a group round does not write documents the rules will refuse', () => {
    beforeEach(() => {
        localStorage.clear();
        setDoc.mockClear();
        setDocBehaviour = () => Promise.resolve();
        delete window.currentUserIsAdmin;
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
        AppState.activeRoundId = null;
        roundDom();
        startRound([self(), partner()]);
        bindHoleNav();
        loadHole();
    });
    afterEach(() => { vi.restoreAllMocks(); });

    it('writes only the signed-in player to whs_rounds', async () => {
        await save();
        const paths = whsWrites().map(c => c[0]._path);
        expect(paths).toEqual([`whs_rounds/${roundId}_u1`]);
        // Before the fix a second document was written for u2 and refused by
        // firestore.rules:315-318, while the screen said both had saved.
        expect(paths.some(p => p.endsWith('_u2'))).toBe(false);
    });

    it('tells the player, by name, whose card did not reach their record', async () => {
        await save();
        const note = document.getElementById('locker-room-note');
        expect(note.classList.contains('hidden')).toBe(false);
        expect(note.textContent).toContain('Bob');
    });

    it('says nothing of the sort for a solo round', async () => {
        startRound([self()]);
        await save();
        expect(document.getElementById('locker-room-note').textContent).not.toContain('Bob');
    });

    it('an admin may write for the whole group — that route is still open', async () => {
        window.currentUserIsAdmin = true;
        startRound([self(), partner()]);
        await save();
        const paths = whsWrites().map(c => c[0]._path).sort();
        expect(paths).toEqual([`whs_rounds/${roundId}_u1`, `whs_rounds/${roundId}_u2`].sort());
    });
});


describe('F-5 a guest IS written, because they are a golfer you own', () => {
    beforeEach(() => {
        localStorage.clear();
        setDoc.mockClear();
        setDocBehaviour = () => Promise.resolve();
        delete window.currentUserIsAdmin;
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
        AppState.activeRoundId = null;
        roundDom();
        startRound([self(), guest()]);
        bindHoleNav();
        loadHole();
    });
    afterEach(() => { vi.restoreAllMocks(); });

    it("writes the guest's round as well as your own", async () => {
        await save();
        const paths = whsWrites().map(c => c[0]._path).sort();
        expect(paths).toEqual([
            `whs_rounds/${roundId}_guest_dad`,
            `whs_rounds/${roundId}_u1`,
        ].sort());
    });

    it('names you as the guest owner, which is what the rule checks', async () => {
        await save();
        const guestWrite = whsWrites().find(c => String(c[0]._path).includes('guest_dad'));
        expect(guestWrite[1].guestOwnerUid).toBe('u1');
        expect(guestWrite[1].uid).toBe('guest_dad');
    });

    it('does NOT put a guestOwnerUid on your own round', async () => {
        await save();
        const mine = whsWrites().find(c => String(c[0]._path).endsWith('_u1'));
        expect(mine[1].guestOwnerUid).toBeUndefined();
    });

    it('says nothing about partners not being saved, because none were skipped', async () => {
        await save();
        const note = document.getElementById('locker-room-note');
        expect(note.textContent).not.toContain('kept for this round only');
    });

    it('a REGISTERED partner is not written directly - their card is PROPOSED', async () => {
        // The distinction the whole design rests on. A guest has no account, so
        // the host writes their round. A registered player has one, so only they
        // may write their own record - their card is sent for them to sign.
        proposeMock.mockClear();
        startRound([self(), partner(), guest()]);
        await save();

        const paths = whsWrites().map(c => c[0]._path);
        expect(paths.some(p => p.endsWith('_guest_dad'))).toBe(true);
        expect(paths.some(p => p.endsWith('_u2'))).toBe(false);

        expect(proposeMock).toHaveBeenCalledTimes(1);
        const proposed = proposeMock.mock.calls[0][0];
        expect(proposed.playerUid).toBe('u2');
        expect(proposed.playerName).toBe('Bob');

        const note = document.getElementById('locker-room-note').textContent;
        expect(note).toContain('Bob');
        expect(note).toMatch(/sent to them to approve/i);
    });

    it('nobody is proposed a card in a solo round', async () => {
        proposeMock.mockClear();
        startRound([self()]);
        await save();
        expect(proposeMock).not.toHaveBeenCalled();
    });

    it('a guest is never sent a card to approve - they have no account', async () => {
        proposeMock.mockClear();
        startRound([self(), guest()]);
        await save();
        expect(proposeMock).not.toHaveBeenCalled();
    });
});

it('merges a unique score version into the same WHS document for each live card', async () => {
    setDoc.mockClear();
    roundDom();
    startRound([self(), guest()]);
    bindHoleNav();
    await save();
    const writes = whsWrites();
    expect(writes).toHaveLength(2);
    for (const [ref, data, options] of writes) {
        expect(ref.id).toBe(`${roundId}_${data.uid}`);
        expect(options).toEqual({ merge: true });
        expect(data.lastScoreWrite).toBeTruthy();
        expect(data.scoreVersions).toEqual({ [data.lastScoreWrite]: data.holeScores });
    }
});

it('picks up a peer correction at Save even before the storage event arrives', async () => {
    setDoc.mockClear();
    roundDom();
    startRound([self()]);
    bindHoleNav();
    const peer = JSON.parse(localStorage.getItem('golf_round_state'));
    peer.liveRoundGroups[0].scores[1] = 5;
    localStorage.setItem('golf_round_state', JSON.stringify(peer));
    await save();
    expect(whsWrites()[0][1]).toMatchObject({ totalGross: 5, holeScores: [{ h: 1, gross: 5 }] });
});

describe('a closed card cannot be submitted', () => {
    beforeEach(() => {
        AppState.activeRoundId = null;
        localStorage.clear();
        roundDom();
        startRound([self(), guest(), partner()]);
        AppState.currentLiveCompId = 'cup';
        AppState.activeTab = 'tab-oncourse';
        bindHoleNav();
        setDoc.mockClear();
        addDoc.mockClear();
        proposeMock.mockClear();
    });

    it.each([null, 'another-round'])('blocks every write before the close event, next card %s', async next => {
        localStorage.setItem('golf_last_closed_round', roundId);
        const key = 'golf_round_state';
        if (next) localStorage.setItem(key, JSON.stringify({ activeRoundId: next }));
        else localStorage.removeItem(key);
        const stored = localStorage.getItem(key);
        await save();
        await save();
        expect(whsWrites()).toEqual([]);
        expect(addDoc).not.toHaveBeenCalled();
        expect(proposeMock).not.toHaveBeenCalled();
        expect(localStorage.getItem('golf_last_saved_round')).toBeNull();
        expect(Object.keys(localStorage).some(k => k.startsWith('round_backup_'))).toBe(false);
        expect(localStorage.getItem(key)).toBe(stored);
        expect(AppState.activeRoundId).toBeNull();
        expect(AppState.activeTab).toBe('tab-oncourse');
    });

    it('allows saving when only the recovery key was lost', async () => {
        localStorage.removeItem('golf_round_state');
        await save();
        expect(whsWrites()).toHaveLength(2);
        expect(proposeMock).toHaveBeenCalledOnce();
    });
});

describe('shot wizard on a closed card', () => {
    it.each(['delivered', 'queued'])('blocks Log and Plan when the close event is %s', async delivery => {
        const { startNewShotInput, saveShotData, saveShotPlan } = await import('../../src/modules/score-input.js');
        AppState.activeRoundId = null;
        localStorage.clear();
        roundDom();
        startRound([self()]);
        document.body.classList.add('round-active');
        startNewShotInput(2);
        expect(document.body.classList.contains('active-wizard-mode')).toBe(true);
        AppState.currentShotData = { ...AppState.currentShotData, lineIntended: [{ x: 0, y: 0 }, { x: 3, y: 41 }] };
        const key = 'golf_last_closed_round';
        localStorage.removeItem('golf_round_state');
        localStorage.setItem(key, roundId);
        const deliver = () => window.dispatchEvent(new StorageEvent('storage', { key, newValue: roundId }));
        setDoc.mockClear();
        if (delivery === 'queued') {
            saveShotPlan();
            await saveShotData();
            expect.soft(setDoc).not.toHaveBeenCalled();
        }
        deliver();
        expect.soft(document.body.classList.contains('active-wizard-mode')).toBe(false);
        expect.soft(document.querySelector('#oncourse-wizard').classList.contains('hidden')).toBe(true);
        expect(AppState.activeRoundId).toBeNull();
        await saveShotData(); // a late Log callback after cleanup
        startNewShotInput(3); // a pending auto-open
        expect(setDoc).not.toHaveBeenCalled();
        expect(AppState.currentShotData).toEqual({});
        expect(AppState.currentHoleShots).toEqual([]);
        expect(document.body.classList.contains('active-wizard-mode')).toBe(false);
    });
});

describe('peer corrections at Save and locker exit', () => {
    beforeEach(() => {
        AppState.activeRoundId = null;
        localStorage.clear();
        roundDom();
        document.querySelector('#hole-jumper-container').remove();
        document.body.insertAdjacentHTML('beforeend', '<button id="btn-post-home"></button>');
        startRound([self(), guest()]);
        bindHoleNav();
        setDoc.mockClear();
    });
    afterEach(() => vi.restoreAllMocks());

    function editPar(par, notify) {
        const key = 'golf_round_state';
        const peer = JSON.parse(localStorage.getItem(key));
        peer.currentCoursePars[0] = par;
        const newValue = JSON.stringify(peer);
        localStorage.setItem(key, newValue);
        if (notify) window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
    }

    it.each([[5, false], [3, true]])('submits par %i on both cards (notified %s)', async (par, notify) => {
        editPar(par, notify);
        if (notify) AppState.currentHole = 2;
        await save();
        expect(whsWrites().map(([, data]) => data.holeScores[0].par)).toEqual([par, par]);
        const key = Object.keys(localStorage).find(k => k.startsWith('round_backup_'));
        expect(JSON.parse(localStorage.getItem(key)).currentCoursePars[0]).toBe(par);
        expect(JSON.parse(localStorage.golf_round_state).currentCoursePars[0]).toBe(par);
    });

    it.each([[3, false], [5, true]])('keeps a par-only change to %i after Save (notified %s)', async (par, notify) => {
        const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
        await save();
        editPar(par, notify);
        document.getElementById('btn-post-home').click();
        expect(alert).toHaveBeenCalledWith(expect.stringContaining('Another tab changed'));
        expect(JSON.parse(localStorage.golf_round_state).currentCoursePars[0]).toBe(par);
    });

    it.each([1, 2])('keeps a plan saved on hole %i by a peer after submission', async hole => {
        const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
        await save();
        const peer = JSON.parse(localStorage.golf_round_state);
        const plan = { id: 'plan', hole, roundId, uid: 'u1', shotNumber: 1, planned: true };
        localStorage.setItem('golf_round_state', JSON.stringify({ ...peer, currentHole: hole, currentHoleShots: [plan] }));
        document.getElementById('btn-post-home').click();
        expect(alert).toHaveBeenCalledWith(expect.stringContaining('Another tab changed'));
        expect(JSON.parse(localStorage.golf_round_state).currentHoleShots).toEqual([plan]);
    });

    it('still closes if a peer only changes holes after Save', async () => {
        const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
        const drive = { id: 'drive', hole: 1, roundId, uid: 'u1', shotNumber: 1 };
        AppState.currentHoleShots = [drive];
        await save();
        const peer = JSON.parse(localStorage.golf_round_state);
        localStorage.setItem('golf_round_state', JSON.stringify({
            ...peer, currentHole: 2, currentHoleShots: [], otherHoleShots: [drive],
        }));
        document.getElementById('btn-post-home').click();
        expect(alert).not.toHaveBeenCalled();
        expect(localStorage.getItem('golf_round_state')).toBeNull();
    });
});
