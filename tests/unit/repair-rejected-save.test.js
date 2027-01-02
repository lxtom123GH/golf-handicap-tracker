import '../helpers/enable-save-repair.js';
import { readCompetition, staged, writes, mountSaveControls, nineScores } from '../helpers/save-transaction.js';
// A rejected transaction must never look like a success. A fresh server
// read distinguishes a denial from a missing acknowledgement.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

let autoId = 0;
let roundId = 'round_2000';
let setDocBehaviour = () => Promise.resolve();

vi.mock('../../src/firebase-config.js', () => ({
    db: { app: { options: { projectId: 'demo-golf-tracker' } } }, auth: { currentUser: { uid: 'u1' } }, functions: {}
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
import { setDoc } from 'firebase/firestore';

const settleUi = () => new Promise(r => setTimeout(r, 20));

const roundDom = () => {
    Element.prototype.scrollIntoView = vi.fn();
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
    AppState.activeRoundId = null;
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

const self = () => ({ uid: 'u1', name: 'Alex', dailyHandicap: 7, dailyHandicapHoles: 9, scores: nineScores(4), compStats: {}, simpleStats: {} });
const guest = () => ({ uid: 'guest_dad', name: 'Dad', isGuest: true, dailyHandicap: 18, dailyHandicapHoles: 9, scores: nineScores(6), compStats: {}, simpleStats: {} });
const partner = () => ({ uid: 'u2', name: 'Bob', dailyHandicap: 12, dailyHandicapHoles: 9, scores: nineScores(5), compStats: {}, simpleStats: {} });

const whsWrites = () => writes('whs_rounds').map(([path, row]) => [{ _path: path }, row]);
const deny = { code: 'permission-denied' };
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
        mountSaveControls();
        staged.mockImplementation((path, row) => setDocBehaviour(path, row));
        startRound([self()]);
        bindHoleNav();
        loadHole();
    });
    afterEach(() => { vi.restoreAllMocks(); });

    it('keeps singles scores and handicaps through refusal, a partner draft and reopening', async () => {
        const { endRoundCleanup } = await import('../../src/oncourse.js');
        const { localDrafts, useLocalCard, waitingSave } = await import('../../src/persistence.js');
        const board = document.createElement('div');
        board.id = 'oc-leaderboard';
        document.body.append(board);
        const bob = { ...partner(), scores: { 1: 5 } };
        startRound([self(), bob]);
        AppState.currentSideGame = 'matchplay';
        setDocBehaviour = () => Promise.reject(deny);
        await save();
        const refused = waitingSave(roundId, 'u1');
        expect(refused.snapshot).toMatchObject({ currentSideGame: 'matchplay', liveRoundGroups: [self(), bob] });
        endRoundCleanup();
        expect(board.classList.contains('hidden')).toBe(true);
        await useLocalCard(refused.snapshot, { refused });
        expect(AppState.currentSideGame).toBe('matchplay');
        expect(document.getElementById('oc-sub-nav').classList.contains('hidden')).toBe(false);
        staged.mockClear();
        setDocBehaviour = () => Promise.resolve();
        await save();
        expect(whsWrites()[0][1]).toMatchObject({ dailyHandicap: 7, totalGross: 36 });
        endRoundCleanup();
        await useLocalCard(localDrafts('u1')[0]);
        expect(AppState.currentSideGame).toBe('matchplay');
        expect(AppState.liveRoundGroups).toEqual([bob]);
        AppState.liveRoundGroups = [partner()];
        await save();
        expect(whsWrites()).toHaveLength(1);
        expect(writes('pending_rounds')[0][1]).toMatchObject({
            dailyHandicap: 12, totalGross: 45, playerUid: 'u2', markerUid: 'u1'
        });
        expect(localDrafts('u1')).toEqual([]);
        endRoundCleanup();
    });

    it.each(['refused', 'draft', 'new'])('warns which %s scores are missing before leaving a full phone', async mode => {
        const { leaveRoundMessage, openFinishModal, endRoundCleanup } = await import('../../src/oncourse.js');
        const { localDrafts, useLocalCard } = await import('../../src/persistence.js');
        if (mode === 'refused') {
            setDocBehaviour = () => Promise.reject(deny);
            await save();
        } else if (mode === 'draft') {
            AppState.liveRoundGroups = [{ ...self(), scores: { 9: 9 } }];
            await save();
            endRoundCleanup();
            await useLocalCard(localDrafts('u1')[0]);
        }
        vi.spyOn(window, 'alert').mockImplementation(() => {});
        const storage = vi.spyOn(Object.getPrototypeOf(localStorage), 'setItem').mockImplementation(() => { throw Error('full'); });
        AppState.liveRoundGroups = AppState.liveRoundGroups.map(p => ({ ...p, scores: { ...p.scores, 9: 10 } }));
        const missing = /not stored.*Alex.*hole 9.*10/i;
        expect(leaveRoundMessage(roundId, 'u1')).toMatch(missing);
        expect(leaveRoundMessage(roundId, 'u1')).not.toMatch(/kept/i);
        expect(window.alert).toHaveBeenCalledWith(expect.stringMatching(missing));
        openFinishModal();
        expect(warning()).toMatch(missing);
        await save();
        expect(warning()).toMatch(missing);
        storage.mockRestore();
        setDocBehaviour = () => Promise.resolve();
        await save();
        expect(heading()).toMatch(mode === 'draft' ? /Draft kept/ : /Successfully/);
        endRoundCleanup();
    });

    it.each(['split', 'group', 'solo'])('names mismatched scores and keeps a readable copy after a %s save', async mode => {
        const { runTransaction, getDoc } = await import('firebase/firestore/lite');
        const { conflictingCards } = await import('../../src/persistence.js');
        document.body.insertAdjacentHTML('beforeend', '<section id="oc-local-cards"></section>');
        const players = mode === 'solo' ? [self()] : [self(), partner()];
        if (mode === 'split') players.push(guest());
        startRound(players);
        const docs = new Map();
        const get = async path => ({ exists: () => docs.has(path), data: () => docs.get(path) });
        await getDoc.withImplementation(get, () => runTransaction.withImplementation(async (_, callback) => {
            const batch = new Map();
            const result = await callback({ get, set: (key, data) => batch.set(key, data) });
            if ([...batch.keys()].some(path => path.endsWith('_guest_dad'))) throw deny;
            for (const [key, data] of batch) docs.set(key, data);
            return result;
        }, async () => {
            // An independent editor already saved Alex's 6 and Bob's unchanged card.
            const { deliverCards } = await import('../../src/group-save.js');
            vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
            await save();
            const { waitingSave } = await import('../../src/persistence.js');
            const first = waitingSave(roundId, 'u1');
            first.rows[0].round.holeScores[8].gross = 6;
            first.rows[0].round.totalGross += 2;
            await deliverCards(first, () => {});
            vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
            document.querySelector('#btn-post-retry').click();
            await settleUi();
        }));
        const text = mode === 'split' ? warning() : document.querySelector('#locker-room-note').textContent;
        if (mode === 'split') {
            expect(text).toContain('Refused: Dad.');
            expect(text).not.toContain('Saved: Alex');
            expect(text).toContain('Cards sent for approval: Bob.');
        }
        expect(text).toContain('Scores differ: Alex.');
        expect(text).toContain('Review scores in On Course');
        expect(conflictingCards('u1').map(c => c.liveRoundGroups)).toEqual([[self()]]);
        expect(conflictingCards('other')).toEqual([]);
        expect(document.querySelector('#oc-local-cards details').textContent).toMatch(/Alex.*Hole 9: 4/);
    });

    it.each(['partner refusal', 'partner draft', 'own refusal'])('identifies a restored %s before Finish', async kind => {
        const { forgetRoundInMemory, loadRoundState, localDrafts, useLocalCard } = await import('../../src/persistence.js');
        const draft = kind.endsWith('draft');
        const player = kind.startsWith('own') ? self() : partner();
        startRound([draft ? { ...player, scores: { 1: 5 } } : player]);
        if (!draft) setDocBehaviour = () => Promise.reject(deny);
        await save();
        forgetRoundInMemory();
        if (draft) await useLocalCard(localDrafts('u1')[0]);
        else expect(loadRoundState('u1')).toBe(true);
        const style = document.createElement('style');
        style.textContent = (await import('node:fs')).readFileSync('src/style.css', 'utf8');
        document.body.append(style);
        document.body.classList.add('play-mode', 'round-active');
        try {
            loadHole();
            const name = document.querySelector('.is-primary .oc-card-name');
            expect(getComputedStyle(name).display).not.toBe('none');
            expect(getComputedStyle(name).position).toBe('absolute');
            expect(name.textContent).toBe(draft ? 'Bob' : 'Refused: ' + player.name);
            document.body.classList.add('play-sheet-open');
            for (const button of document.querySelectorAll('.is-primary .oc-score-btns button')) {
                expect(document.getElementById(button.getAttribute('aria-describedby'))).toBe(name);
            }
        } finally {
            document.body.classList.remove('play-mode', 'play-sheet-open', 'round-active');
            style.remove();
            forgetRoundInMemory();
        }
    });

    it.each(['missing', 'landed', 'unreadable'])('checks on reconnect while stuck with a %s receipt', async kind => {
        const { getDoc, runTransaction } = await import('firebase/firestore/lite');
        const first = Promise.withResolvers();
        const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
        runTransaction.mockClear();
        getDoc.mockClear();
        setDocBehaviour = () => first.promise;
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            document.querySelector('#btn-oc-save-whs').click();
            await vi.waitFor(() => expect(writes('users')).toHaveLength(1));
            const receipt = writes('users')[0][1];
            online.mockReturnValue(false);
            await vi.advanceTimersByTimeAsync(kind === 'missing' ? 13000 : 21000);
            expect(document.querySelector('#btn-post-retry').disabled).toBe(true);
            expect.soft(document.querySelector('#locker-room-note').textContent).not.toMatch(/or check again/);
            setDocBehaviour = () => Promise.resolve();
            if (kind === 'unreadable') getDoc.mockRejectedValueOnce(deny);
            else getDoc.mockResolvedValueOnce({ exists: () => kind === 'landed', data: () => receipt });
            online.mockReturnValue(true);
            window.dispatchEvent(new Event('online'));
            window.dispatchEvent(new Event('online'));
            await vi.waitFor(() => expect(getDoc).toHaveBeenCalledTimes(1));
            if (kind === 'unreadable') {
                await vi.advanceTimersByTimeAsync(8000);
                expect(heading()).toBe('Save not confirmed');
            } else {
                await vi.waitFor(() => expect(heading()).toMatch(/saved/i));
            }
            expect(runTransaction).toHaveBeenCalledTimes(kind === 'missing' ? 2 : 1);
            if (kind === 'missing') {
                expect(getDoc.mock.invocationCallOrder[0]).toBeLessThan(runTransaction.mock.invocationCallOrder[1]);
            }
        } finally {
            first.resolve();
            vi.useRealTimers();
        }
    });

    it.each(['group', 'split'])('preserves typed competition counts and names only Bob in a %s conflict', async kind => {
        const { runTransaction, getDoc } = await import('firebase/firestore/lite');
        const { waitingSave } = await import('../../src/persistence.js');
        const { deliverCards } = await import('../../src/group-save.js');
        document.body.insertAdjacentHTML('beforeend', '<section id="oc-local-cards"></section>');
        const bob = { ...partner(), compStats: { 2: { Sand: 3 } } };
        startRound(kind === 'group' ? [self(), bob] : [self(), bob, guest()]);
        AppState.currentLiveCompId = 'cup';
        AppState.currentLiveCompRules = [{ name: 'Sand', pts: 2 }];
        const docs = new Map([['competitions/cup', { ownerId: 'u1' }]]);
        const read = async key => ({ exists: () => docs.has(key), data: () => docs.get(key) });
        const commit = async (_, callback) => {
            const batch = new Map();
            const result = await callback({ get: read, set: (key, data) => batch.set(key, data) });
            if ([...batch.keys()].some(key => key.endsWith('_guest_dad'))) throw deny;
            for (const [key, value] of batch) docs.set(key, value);
            return result;
        };
        await getDoc.withImplementation(read, () => runTransaction.withImplementation(commit, async () => {
            const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
            await save();
            const first = waitingSave(roundId, 'u1');
            first.attempt = 'other';
            const entry = first.rows[1].competition;
            entry.ruleCounts.Sand = 7;
            entry.rulePoints += 8;
            entry.totalPoints += 8;
            await deliverCards(first, () => {});
            online.mockReturnValue(true);
            document.querySelector('#btn-post-retry').click();
            await settleUi();
        }));
        const text = kind === 'split' ? warning() : document.querySelector('#locker-room-note').textContent;
        expect(text).toContain('Scores differ: Bob.');
        expect(text).not.toContain('approval: Bob');
        if (kind === 'split') expect(text).toMatch(/Refused: Dad.*Saved: Alex/);
        expect(document.querySelector('#oc-local-cards details').textContent).toMatch(/Bob.*Hole 2.*Sand.*3/);
        expect(docs.get('comp_rounds/' + roundId + '_u1_u2').ruleCounts.Sand).toBe(7);
    });

    it('names a refused partner on the reopened map without relabelling my incomplete card', async () => {
        const { forgetRoundInMemory, loadRoundState } = await import('../../src/persistence.js');
        startRound([{ ...self(), scores: { 1: 5 } }, partner()]);
        setDocBehaviour = () => Promise.reject(deny);
        await save();
        forgetRoundInMemory();
        expect(loadRoundState('u1')).toBe(true);
        const style = document.createElement('style');
        style.textContent = (await import('node:fs')).readFileSync('src/style.css', 'utf8');
        document.body.append(style);
        document.body.classList.add('play-mode', 'round-active');
        try {
            loadHole();
            const owner = document.querySelector('.is-primary .oc-card-name');
            expect(owner.textContent).toContain('Alex');
            expect(owner.textContent).toContain('Refused: Bob');
            expect(owner.textContent).not.toContain('Refused: Alex');
            expect(getComputedStyle(owner).position).toBe('absolute');
            expect(getComputedStyle(owner).display).not.toBe('none');
            document.body.classList.add('play-sheet-open');
            expect(getComputedStyle(owner.querySelector('.map-refusal')).display).toBe('none');
            expect(document.querySelectorAll('.oc-card-name')[1].textContent).toBe('Refused: Bob');
        } finally {
            document.body.classList.remove('play-mode', 'play-sheet-open', 'round-active');
            style.remove();
            forgetRoundInMemory();
        }
    });

    it('releases manual retry at 28 seconds even if the receipt read hangs', async () => {
        const { getDoc } = await import('firebase/firestore/lite');
        const stalled = Promise.withResolvers();
        getDoc.mockReturnValueOnce(stalled.promise);
        setDocBehaviour = () => stalled.promise;
        const retry = document.querySelector('#btn-post-retry');
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            document.querySelector('#btn-oc-save-whs').click();
            await vi.advanceTimersByTimeAsync(27999);
            expect(retry.disabled).toBe(true);
            await vi.advanceTimersByTimeAsync(1);
            expect(heading()).toBe('Save not confirmed');
            expect(retry.disabled).toBe(false);
            expect(document.querySelector('#locker-room-note').textContent).toContain('check again');
        } finally {
            stalled.resolve({ exists: () => false });
            vi.useRealTimers();
            getDoc.mockReset();
        }
    });

    it('reads the receipt when a second tab clears the same pending request', async () => {
        const { getDoc } = await import('firebase/firestore/lite');
        const { settleSend, waitingSave } = await import('../../src/persistence.js');
        const held = Promise.withResolvers();
        setDocBehaviour = () => held.promise;
        try {
            await save();
            const item = waitingSave(roundId, 'u1');
            const receipt = writes('users')[0][1];
            settleSend(item, true, true, [], receipt.included);
            getDoc.mockResolvedValueOnce({ exists: () => true, data: () => receipt });
            window.dispatchEvent(new StorageEvent('storage', {
                key: 'golf_sending_' + roundId + '_u1', oldValue: JSON.stringify(item), newValue: null
            }));
            await vi.waitFor(() => expect(heading()).toBe('Round was saved earlier'));
            expect(whsWrites()).toHaveLength(1);
            expect(document.querySelector('#btn-post-retry').classList.contains('hidden')).toBe(true);
        } finally {
            held.resolve();
        }
    });

    it('offers the separate copy inside Finish on a refused card', async () => {
        const { openFinishModal } = await import('../../src/oncourse.js');
        document.querySelector('#oc-finish-modal').innerHTML = '<section id="oc-refused-copies" class="hidden"></section>';
        localStorage.setItem('golf_conflict_test', JSON.stringify({ roundOwnerUid: 'u1', liveRoundGroups: [partner()] }));
        localStorage.setItem('golf_conflict_foreign', JSON.stringify({ roundOwnerUid: 'other', liveRoundGroups: [guest()] }));
        setDocBehaviour = () => Promise.reject(deny);
        await save();
        openFinishModal();
        const copies = document.querySelector('#oc-refused-copies');
        expect(copies.classList.contains('hidden')).toBe(false);
        expect(copies.querySelector('summary').textContent).toContain('Separate copy');
        expect(copies.textContent).toMatch(/Bob.*Hole 9: 5/);
        expect(copies.textContent).not.toContain('Dad');
    });

    it.each(['solo', 'split', 'missing reply'])('notices a slow %s save without another tap or sending twice', async kind => {
        const { getDoc } = await import('firebase/firestore/lite');
        if (kind === 'split') startRound([self(), guest()]);
        const reply = Promise.withResolvers();
        setDocBehaviour = path => path.endsWith('_guest_dad') ? Promise.reject(deny) : reply.promise;
        const tick = async ms => {
            await vi.advanceTimersByTimeAsync(ms);
            await new Promise(resolve => setImmediate(resolve));
        };
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            document.querySelector('#btn-oc-save-whs').click();
            await vi.waitFor(() => expect(staged).toHaveBeenCalled());
            await tick(8100);
            expect(heading()).toBe('Save not confirmed');
            if (kind === 'missing reply') {
                const receipt = writes('users')[0][1];
                getDoc.mockResolvedValueOnce({ exists: () => true, data: () => receipt });
                await tick(10000);
                await vi.waitFor(() => expect(heading()).toBe('Round was saved earlier'));
            } else {
                reply.resolve();
                await vi.waitFor(() => {
                    if (kind === 'split') expect(warning()).toMatch(/Refused: Dad.*Saved: Alex/);
                    else expect(heading()).toBe('Round Saved Successfully');
                });
            }
            await tick(60000);
            expect(whsWrites().map(([, row]) => row.uid)).toEqual(kind === 'split'
                ? ['u1', 'guest_dad', 'u1', 'guest_dad'] : ['u1']);
        } finally {
            reply.resolve();
            vi.useRealTimers();
        }
    });

    it.each(['draft', 'refused', 'both drafts'])('explains missing Match Play standings for %s', async kind => {
        const { endRoundCleanup } = await import('../../src/oncourse.js');
        const { localDrafts, useLocalCard } = await import('../../src/persistence.js');
        document.body.insertAdjacentHTML('beforeend',
            '<table><tbody id="oc-leaderboard-tbody"></tbody></table><div id="oc-side-game-panel"></div>');
        const incomplete = p => ({ ...p, scores: { 1: 4 } });
        startRound([kind === 'both drafts' ? incomplete(self()) : self(),
            kind === 'refused' ? partner() : incomplete(partner())]);
        AppState.currentSideGame = 'matchplay';
        setDocBehaviour = path => path.startsWith('pending_rounds/') ? Promise.reject(deny) : Promise.resolve();
        await save();
        if (kind !== 'refused') {
            endRoundCleanup();
            await useLocalCard(localDrafts('u1').find(card => card.draftUid === 'u2'));
        }
        const panel = document.getElementById('oc-side-game-panel');
        if (kind === 'both drafts') expect(panel.textContent).not.toMatch(/saved/);
        else {
            expect(panel.classList.contains('hidden')).toBe(false);
            expect(panel.textContent).toBe('Match Play standings unavailable. The other card was already saved.');
        }
        endRoundCleanup();
    });

    it('records refusal before optional permission reads finish', async () => {
        const { waitingSave } = await import('../../src/persistence.js');
        const { getDoc } = await import('firebase/firestore/lite');
        const check = Promise.withResolvers();
        getDoc.mockResolvedValueOnce({ exists: () => false }).mockReturnValueOnce(check.promise);
        startRound([guest()]);
        setDocBehaviour = () => Promise.reject(deny);
        await save();
        try {
            expect(getDoc).toHaveBeenCalledWith('guests/guest_dad');
            expect(waitingSave(roundId, 'u1')?.refused).toBe(true);
        } finally {
            check.resolve({ data: () => null });
            await settleUi();
        }
    });

    it('confirms valid cards once and reopens only the refused guest after losing a reply', async () => {
        const { getDoc, runTransaction } = await import('firebase/firestore/lite');
        const { waitingSave, useLocalCard } = await import('../../src/persistence.js');
        const { endRoundCleanup } = await import('../../src/oncourse.js');
        const docs = new Map();
        const committed = [];
        let refused = true;
        let lose = true;
        const read = async path => ({ exists: () => docs.has(path), data: () => docs.get(path) });
        const commit = async (_, callback) => {
            const batch = new Map();
            const answer = await callback({ get: read, set: (path, data) => batch.set(path, data) });
            if (refused && [...batch.keys()].some(path => path.endsWith('_guest_dad'))) throw deny;
            for (const [path, value] of batch) {
                docs.set(path, value);
                committed.push(path);
            }
            if (batch.size && lose) {
                lose = false;
                throw { code: 'unavailable' };
            }
            return answer;
        };
        await getDoc.withImplementation(read, () => runTransaction.withImplementation(commit, async () => {
            startRound([self(), guest(), partner()]);
            await save();
            expect(warning()).toMatch(/Save refused.*Dad/);
            expect(warning()).toMatch(/Saved: Alex/);
            expect(warning()).toMatch(/sent for approval: Bob/i);
            expect(AppState.liveRoundGroups).toEqual([guest()]);
            const item = waitingSave(roundId, 'u1');
            expect(item.snapshot.liveRoundGroups).toEqual([guest()]);
            endRoundCleanup();
            await useLocalCard(item.snapshot, { refused: item });
            await save();
            expect(warning()).toMatch(/Save refused.*Dad/);
            refused = false;
            await save();
            expect(heading()).toMatch(/Successfully/);
            expect(waitingSave(roundId, 'u1')).toBeNull();
            expect(committed.filter(path => !path.includes('/prefs/'))).toEqual([
                'whs_rounds/' + roundId + '_u1', 'pending_rounds/' + roundId + '_u1_u2',
                'whs_rounds/' + roundId + '_u1_guest_dad'
            ]);
            endRoundCleanup();
        }));
    });

    it('retry reflects the refusal another tab already received without sending it again', async () => {
        const { waitingSave, settleSend } = await import('../../src/persistence.js');
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        await save();
        expect(heading()).toBe('Save not confirmed');
        settleSend(waitingSave(roundId, 'u1'), false, false);
        document.getElementById('btn-post-retry').click();
        await settleUi();
        expect(warning() + heading()).toMatch(/Save refused/);
        expect(staged).not.toHaveBeenCalled();
    });

    it('updates a stale On Course retry button after a background refusal', async () => {
        const { waitingSave, settleSend } = await import('../../src/persistence.js');
        document.body.insertAdjacentHTML('beforeend', '<section id="oc-local-cards"></section>');
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        await save();
        const list = document.querySelector('#oc-local-cards');
        expect(list.textContent).toContain('Check and retry save');
        settleSend(waitingSave(roundId, 'u1'), false, false);
        list.querySelector('button').click();
        expect(list.textContent).toMatch(/Save refused.*Edit card/);
        expect(staged).not.toHaveBeenCalled();
    });

    it('keeps an incomplete refusal as one editable refused card with matching instructions', async () => {
        const { waitingSave } = await import('../../src/persistence.js');
        setDocBehaviour = () => Promise.reject(deny);
        await save();
        expect(warning()).toMatch(/Save refused/);
        AppState.liveRoundGroups = [{ ...self(), scores: { 1: 4 } }];
        staged.mockClear();
        await save();
        expect(heading()).toMatch(/refused card/i);
        expect(document.querySelector('#locker-room-note').textContent).toMatch(/Edit card/);
        expect(waitingSave(roundId, 'u1').snapshot.liveRoundGroups).toEqual(AppState.liveRoundGroups);
        expect(Object.keys(localStorage).filter(k => k.startsWith('golf_draft_'))).toEqual([]);
        expect(staged).not.toHaveBeenCalled();
    });

    it('never calls a reopened draft Save confirmed because the group already saved', async () => {
        const { leaveRoundMessage, endRoundCleanup } = await import('../../src/oncourse.js');
        const { localDrafts, useLocalCard } = await import('../../src/persistence.js');
        startRound([self(), { ...partner(), scores: { 1: 5 } }]);
        await save();
        expect(heading()).toBe('Round Saved Successfully');
        endRoundCleanup();
        await useLocalCard(localDrafts('u1')[0]);
        expect(AppState.draftUid).toBe('u2');
        expect(leaveRoundMessage(roundId, 'u1')).toBeNull();
        endRoundCleanup();
    });

    it.each([201, 45])('only identifies a refused player with evidence (adjusted gross %i)', async gross => {
        const { convertStablefordToAGS } = await import('../../src/whs.js');
        startRound([self(), partner()]);
        convertStablefordToAGS.mockReturnValueOnce(45).mockReturnValueOnce(gross);
        setDocBehaviour = () => Promise.reject(deny);
        await save();
        expect(warning()).toMatch(/Save refused/);
        if (gross > 200) expect(warning()).toMatch(/Bob.*200/);
        else expect(warning()).toMatch(/don't know which/i);
        expect(heading()).not.toMatch(/saved/i);
    });

    it.each(['foreground', 'background', 'switched'])('protects a %s refusal and never resends on connect', async mode => {
        const { waitingSave, queuedSaves, forgetRoundInMemory } = await import('../../src/persistence.js');
        const { auth } = await import('../../src/firebase-config.js');
        const { resumeGroupSave } = await import('../../src/oncourse.js');
        document.body.insertAdjacentHTML('beforeend', '<section id="oc-local-cards"></section>');
        const request = Promise.withResolvers();
        setDocBehaviour = () => request.promise;
        const game = roundId;
        await save();
        expect(staged).toHaveBeenCalled();
        if (mode !== 'foreground') forgetRoundInMemory();
        try {
            if (mode === 'switched') AppState.currentUser = auth.currentUser = { uid: 'blake' };
            request.reject(deny);
            await settleUi();
            expect(queuedSaves('blake')).toEqual([]);
            expect(waitingSave(game, 'u1')).toMatchObject({ refused: true, game, scorer: 'u1' });
        } finally {
            AppState.currentUser = auth.currentUser = { uid: 'u1' };
        }
        staged.mockClear();
        forgetRoundInMemory();
        resumeGroupSave(true);
        window.dispatchEvent(new Event('online'));
        await settleUi();
        expect(staged).not.toHaveBeenCalled();
        expect(document.querySelector('#oc-local-cards').textContent).toMatch(/Save refused.*Edit card/);
    });

    it('keeps the latest scores on a second refusal, then clears protection on confirmation', async () => {
        const { waitingSave } = await import('../../src/persistence.js');
        setDocBehaviour = () => Promise.reject(deny);
        await save();
        const first = waitingSave(roundId, 'u1');
        AppState.liveRoundGroups = [{ ...self(), scores: nineScores(5) }];
        await save();
        const next = waitingSave(roundId, 'u1');
        expect(next).toMatchObject({ refused: true, snapshot: { liveRoundGroups: AppState.liveRoundGroups } });
        expect(next.attempt).not.toBe(first.attempt);
        setDocBehaviour = () => Promise.resolve();
        staged.mockClear();
        await save();
        expect(whsWrites()).toHaveLength(1);
        expect(waitingSave(roundId, 'u1')).toBeNull();
        expect(heading()).toBe('Round Saved Successfully');
    });

    it('withholds every write with all storage full, then saves the latest edit exactly once', async () => {
        AppState.currentLiveCompId = 'test-cup';
        vi.spyOn(window, 'alert').mockImplementation(() => {});
        const full = vi.spyOn(Object.getPrototypeOf(localStorage), 'setItem').mockImplementation(() => {
            throw new DOMException('Full', 'QuotaExceededError');
        });
        AppState.liveRoundGroups = [{ ...self(), scores: nineScores(6) }];
        await save();
        expect(staged).not.toHaveBeenCalled();
        expect(warning()).toMatch(/Check device storage/);
        expect(heading()).not.toMatch(/saved|kept|refused/i);
        full.mockRestore();
        await save();
        await save();
        expect(whsWrites().map(([, row]) => row.totalGross)).toEqual([54]);
        expect(competitionWrites()).toHaveLength(1);
        expect(heading()).toBe('Round Saved Successfully');
    });

    function denyBackup() {
        AppState.currentLiveCompId = 'test-cup';
        vi.spyOn(window, 'alert').mockImplementation(() => {});
        const original = localStorage.setItem.bind(localStorage);
        return vi.spyOn(Object.getPrototypeOf(localStorage), 'setItem').mockImplementation((key, data) => {
            if (key.startsWith('round_backup_')) throw new DOMException('Storage unavailable', 'QuotaExceededError');
            original(key, data);
        });
    }

    const competitionWrites = () => writes('comp_rounds');
    const heading = () => document.querySelector('#locker-room-msg').textContent;
    const warning = () => document.querySelector('#oc-save-feedback').textContent;

    it('withholds writes when the local backup fails and sends exactly once after recovery', async () => {
        const storage = denyBackup();
        await save();
        expect(staged).not.toHaveBeenCalled();
        expect(warning()).toMatch(/Check device storage/);
        storage.mockRestore();
        await save();
        await save();
        expect(competitionWrites()).toHaveLength(1);
        expect(whsWrites()).toHaveLength(1);
        expect(window.alert).not.toHaveBeenCalled();
        expect(AppState.activeTab).toBe('oc-locker-room');
        expect(heading()).toBe('Round Saved Successfully');
    });

    it('keeps one offline request after storage recovery and waits for both acknowledgements', async () => {
        const storage = denyBackup();
        const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        const personal = Promise.withResolvers();
        const cup = Promise.withResolvers();
        setDocBehaviour = path => path.startsWith('comp_rounds/') ? cup.promise : personal.promise;
        await save();
        expect(warning()).toMatch(/Check device storage/);
        storage.mockRestore();
        await save();
        expect(staged).not.toHaveBeenCalled();
        expect(heading()).toBe('Save not confirmed');
        expect(AppState.activeTab).toBe('oc-locker-room');
        online.mockReturnValue(true);
        window.dispatchEvent(new Event('online'));
        await settleUi();
        expect(competitionWrites()).toHaveLength(1);
        expect(heading()).toBe('Save pending');
        personal.resolve();
        await settleUi();
        expect(heading()).toBe('Save pending');
        cup.resolve();
        await settleUi();
        expect(heading()).toBe('Round Saved Successfully');
    });

    it('never claims a backup on failure, then reports a refused competition commit after recovery', async () => {
        const storage = denyBackup();
        setDocBehaviour = path => path.startsWith('comp_rounds/') ? Promise.reject(deny) : Promise.resolve();
        await save();
        expect(warning()).toMatch(/Check device storage/);
        expect(warning()).not.toMatch(/still on this device/i);
        expect(competitionWrites()).toHaveLength(0);
        storage.mockRestore();
        await save();
        expect(competitionWrites()).toHaveLength(1);
        expect(warning()).toMatch(/Save refused/);
        expect(heading()).not.toMatch(/saved/i);
    });

    it('lets a group retry a preparation failure without resubmitting the first golfer’s result', async () => {
        startRound([self(), guest()]);
        AppState.currentLiveCompId = 'test-cup';
        vi.spyOn(window, 'alert').mockImplementation(() => {});
        scoringUnavailableReason.mockReturnValueOnce(null).mockImplementationOnce(() => { throw new Error('Preparation failed'); });
        await save();
        expect(window.alert).toHaveBeenCalledOnce();
        await save();
        expect(competitionWrites().map(([, result]) => result.uid)).toEqual(['u1', 'guest_dad']);
        expect(heading()).toMatch(/successfully/i);
    });

    it('keeps a late refusal on its own round when a newer round has saved', async () => {
        document.body.insertAdjacentHTML('beforeend', '<section id="oc-local-cards"></section>');
        const first = roundId;
        AppState.currentLiveCompId = 'test-cup';
        const cup = Promise.withResolvers();
        setDocBehaviour = path => path.startsWith('comp_rounds/') ? cup.promise : Promise.resolve();
        await save();
        expect(competitionWrites()).toHaveLength(1);
        startRound([self()]);
        await save();
        cup.reject(deny);
        await settleUi();
        expect(heading()).toBe('Round Saved Successfully');
        const backups = Object.keys(localStorage).filter(key => key.startsWith('round_backup_'))
            .map(key => JSON.parse(localStorage.getItem(key)));
        expect(backups.find(x => x.roundId === first).synced).toBe(false);
        expect(backups.find(x => x.roundId === roundId).synced).toBe(true);
        const local = document.querySelector('#oc-local-cards');
        expect(local.textContent).toContain('Save refused for this attempt');
        expect(local.textContent).toContain('Edit card');
        expect(AppState.activeRoundId).toBe(roundId);
        expect(AppState.activeTab).toBe('oc-locker-room');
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
        expect(document.getElementById('oc-finish-modal').classList.contains('hidden')).toBe(false);
        expect(warning()).toMatch(/Save refused/);
    });

    it('marks the local backup unsynced when the write was refused', async () => {
        setDocBehaviour = () => Promise.reject(deny);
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
        mountSaveControls();
        staged.mockImplementation((path, row) => setDocBehaviour(path, row));
        startRound([self(), partner()]);
        bindHoleNav();
        loadHole();
    });
    afterEach(() => { vi.restoreAllMocks(); });

    it('names the omitted player while still saving both rounds and the public self entry', async () => {
        AppState.currentLiveCompId = 'public-cup';
        readCompetition.mockReturnValue({ visibility: 'public', ownerId: 'other', invitedUIDs: ['u2'] });
        await save();
        expect(writes('comp_rounds').map(([, row]) => row.uid)).toEqual(['u1']);
        expect(writes('whs_rounds')).toHaveLength(1);
        expect(writes('pending_rounds')).toHaveLength(1);
        expect(document.getElementById('locker-room-note').textContent)
            .toContain('Cards sent for approval: Bob. No competition entry: Bob.');
    });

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
        expect(paths).toEqual([`whs_rounds/${roundId}_u1`, `whs_rounds/${roundId}_u1_u2`].sort());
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
        mountSaveControls();
        staged.mockImplementation((path, row) => setDocBehaviour(path, row));
        startRound([self(), guest()]);
        bindHoleNav();
        loadHole();
    });
    afterEach(() => { vi.restoreAllMocks(); });

    it("writes the guest's round as well as your own", async () => {
        await save();
        const paths = whsWrites().map(c => c[0]._path).sort();
        expect(paths).toEqual([
            `whs_rounds/${roundId}_u1_guest_dad`,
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
        startRound([self(), partner(), guest()]);
        await save();

        const paths = whsWrites().map(c => c[0]._path);
        expect(paths.some(p => p.endsWith('_guest_dad'))).toBe(true);
        expect(paths.some(p => p.endsWith('_u2'))).toBe(false);

        expect(writes('pending_rounds')).toHaveLength(1);
        const [path, proposed] = writes('pending_rounds')[0];
        expect(path).toBe(`pending_rounds/${roundId}_u1_u2`);
        expect(proposed.markerUid).toBe('u1');
        expect(proposed.playerUid).toBe('u2');
        expect(proposed.playerName).toBe('Bob');

        const note = document.getElementById('locker-room-note').textContent;
        expect(note).toContain('Bob');
        expect(note).toMatch(/Cards sent for approval: Bob/);
    });

    it('nobody is proposed a card in a solo round', async () => {
        startRound([self()]);
        await save();
        expect(writes('pending_rounds')).toHaveLength(0);
    });

    it('a guest is never sent a card to approve - they have no account', async () => {
        startRound([self(), guest()]);
        await save();
        expect(writes('pending_rounds')).toHaveLength(0);
    });
});
