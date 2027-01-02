import { saveRepair } from './save-mode.js';
// ==========================================
// persistence.js
// LocalStorage Persistence for AppState
// ==========================================
import { AppState } from './state.js';
import { claimRoundEditor, releaseRoundEditor, hideRoundNotice } from './round-editor.js';
import { loadHole, resumeGpsIfWasOn, resumeGroupSave } from './oncourse.js';
import { releaseRecorderStorage } from './diagnostics/recorder.js';
import { GOLF_APP_STATE_KEY, readRoundSnapshot, restoreDecision, canSaveRound, confirmRoundStart, writeRoundSnapshot } from './round-snapshot.js';

// Fields we want to persist (Round specific)
const PERSIST_FIELDS = [
    'currentTrackingMode',
    'currentRoundHoles',
    'currentRoundCourseName',
    'currentRoundTee',
    'currentRoundRatings', // BL-UX-08: resumed rounds must keep their resolved CR/SR/par
    'currentSideGame',
    'bbbAwards',
    'currentCoursePars',
    'liveRoundGroups',
    'currentHole',
    'currentRoundStartHole',
    'currentShotData',
    'currentLiveCompId',
    'currentLiveCompRules',
    'currentHoleShots',
    'activeRoundId',
    ...(saveRepair ? ['matchOpponentStatus', 'draftUid'] : []),
    'currentRoundDate',
    'myBag',
    // S5: the per-round GPS bias and its truth pairs — plain JSON, reset in
    // endRoundCleanup. Only meaningful while the assist toggle is on.
    'gpsBias',
    'gpsBiasSamples'
];

// F-14: end-of-round backups were written under a fresh timestamped key every
// round and never pruned, inside the same ~5 MB origin quota as the in-flight
// round. Keep the most recent few; they are the only copy of a round whose
// cloud write hasn't landed yet.
const BACKUP_PREFIX = 'round_backup_';
// The id of the last round handed to the save (simplify C21): Abandon must
// not delete a saved round, even after the backups were pruned for space.
const LAST_SAVED_KEY = 'golf_last_saved_round';

/** Remember that this round was saved. Never throws. */
export function markRoundSaved(roundId) {
    if (!roundId) return;
    try { localStorage.setItem(LAST_SAVED_KEY, roundId); } catch { /* full or off: the backup check remains */ }
}
const MAX_ROUND_BACKUPS = 5;

/**
 * List the end-of-round backup keys, oldest first (the suffix is Date.now()).
 * @returns {string[]}
 */
function listRoundBackups() {
    return Object.keys(localStorage)
        .filter(k => k.startsWith(BACKUP_PREFIX))
        .sort((a, b) => Number(a.slice(BACKUP_PREFIX.length)) - Number(b.slice(BACKUP_PREFIX.length)));
}

/**
 * Drop the oldest end-of-round backups until at most `keep` remain.
 * @param {number} keep - How many backups to leave behind.
 * @returns {number} How many keys were removed.
 */
export function pruneRoundBackups(keep = MAX_ROUND_BACKUPS) {
    const keys = listRoundBackups();
    const doomed = keys.slice(0, Math.max(0, keys.length - keep));
    doomed.forEach(k => localStorage.removeItem(k));
    return doomed.length;
}

/**
 * Write the end-of-round backup, capped at MAX_ROUND_BACKUPS.
 * @param {Object} backup - Serialisable round summary.
 * @returns {string|null} The key written, so a later cloud rejection can
 *   correct the `synced` flag it was optimistically stamped with (F-5).
 */
export function writeRoundBackup(backup) {
    const key = `${BACKUP_PREFIX}${Date.now()}`;
    let json;
    try {
        pruneRoundBackups(MAX_ROUND_BACKUPS - 1);
        json = JSON.stringify(backup);
        localStorage.setItem(key, json);
        return key;
    } catch (e) {
        // A backup outranks diagnostics: give back the flight recorder's
        // fallback copy (if any) and retry once.
        if (json !== undefined && releaseRecorderStorage()) {
            try { localStorage.setItem(key, json); return key; } catch { /* still full */ }
        }
        // A backup that cannot be written must never break the save it backs up.
        console.warn("[Persistence] Round backup not written:", e);
        return null;
    }
}

/**
 * Look for a save marker or synced backup. A preparation backup alone
 * does not mean any request was made.
 * @param {string} roundId
 * @returns {boolean}
 */
export function hasRoundBackup(roundId) {
    if (!roundId) return false;
    // A one-line marker too: backups can be pruned when storage is full.
    try { if (localStorage.getItem(LAST_SAVED_KEY) === roundId) return true; } catch { /* storage off */ }
    // Review P2 (Codex): backups written before this change carry no roundId.
    // Round ids are `round_<start ms>` and backup keys `round_backup_<save ms>`,
    // and only one round is live at a time, so an id-less backup saved AFTER
    // this round started is this round's save. Errs toward keeping the data.
    const started = Number(/^round_(\d+)/.exec(roundId)?.[1]);
    return listRoundBackups().some(key => {
        try {
            const backup = JSON.parse(localStorage.getItem(key) || 'null');
            if (saveRepair && !backup?.synced) return false;
            if (backup?.roundId) return backup.roundId === roundId;
            const savedAt = Number(key.slice(BACKUP_PREFIX.length));
            return Number.isFinite(started) && savedAt >= started;
        } catch {
            return false;
        }
    });
}

/**
 * Correct a backup's `synced` flag after the fact.
 *
 * PRODUCT SWEEP 2026-09-10 SECOND PASS F-5: the backup is stamped
 * `synced: true` the moment the writes are issued, because a fire-and-forget
 * write has no answer yet. A refusal arrives one network round trip later, and
 * a backup that still claims it synced is exactly the record a player would
 * trust when trying to work out what happened to their round.
 *
 * @param {string|null} key - From writeRoundBackup().
 * @returns {void}
 */
export function markRoundBackupUnsynced(key) {
    if (!key) return;
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return;
        const backup = JSON.parse(raw);
        backup.synced = false;
        localStorage.setItem(key, JSON.stringify(backup));
    } catch (e) {
        console.warn("[Persistence] Could not mark backup unsynced:", e);
    }
}

// The scorer stays the same through hydration and pagehide saves.
let roundOwnerUid = null;
let firstWritePending = false;

// Web Locks normally admit a single editor. Also check the protected copy
// before every write, including pagehide and Save, in case a tab outlives
// its lock. An attempt alone does not identify a revision of the scores.
let editing = null;
function rememberCard(snapshot, item) {
    editing = {
        game: snapshot.activeRoundId, draftUid: snapshot.draftUid,
        attempt: item?.attempt, groups: JSON.stringify(snapshot.liveRoundGroups)
    };
}

// Compare with the copy the golfer will actually reopen. A successful
// earlier autosave says nothing about the last tap on a full phone.
function protectedCard(game, scorer, draftUid, item) {
    try {
        const copy = item ? item.snapshot : draftUid
            ? JSON.parse(localStorage.getItem(draftKey(game, scorer, draftUid))) : null;
        if (copy?.activeRoundId !== game || copy.roundOwnerUid !== scorer || copy.draftUid !== draftUid) return;
        if (copy.liveRoundGroups) return copy;
        // An id-only draft marker has no scores of its own.
        if (draftUid && !item) {
            const active = readRoundSnapshot();
            if (active?.activeRoundId === game && active.roundOwnerUid === scorer && active.draftUid === draftUid) return active;
        }
    } catch { /* no readable copy */ }
}

export function unstoredScores() {
    const { activeRoundId: game, draftUid, liveRoundGroups } = AppState;
    if (!game || !liveRoundGroups.length) return '';
    const item = waitingSave(game, roundOwnerUid);
    let copy;
    if (editing?.conflict) {
        try { copy = JSON.parse(localStorage.getItem(editing.conflict)); } catch { /* unreadable */ }
    } else if (item || draftUid) {
        copy = protectedCard(game, roundOwnerUid, draftUid, item);
    } else {
        const active = readRoundSnapshot();
        if (active?.activeRoundId === game && active.roundOwnerUid === roundOwnerUid) copy = active;
    }
    const changes = [];
    for (const player of liveRoundGroups) {
        const prior = copy?.liveRoundGroups?.find(p => p.uid === player.uid)?.scores || {};
        const scores = player.scores || {};
        const holes = Object.keys({ ...prior, ...scores }).filter(h => prior[h] !== scores[h]);
        if (holes.length) changes.push((player.name || player.uid) + ' — '
            + holes.map(h => 'hole ' + h + ' (' + (scores[h] || 'cleared') + ')').join(', '));
    }
    return changes.length ? 'Not stored on this phone: ' + changes.join('. ')
        + '. Keep this page open. Check device storage, free up space and save again.' : '';
}

function cardChanged() {
    if (!editing) return false;
    if (editing.conflict) return true;
    const { game, draftUid } = editing;
    const item = waitingSave(game, roundOwnerUid);
    if (!editing.attempt && !draftUid && !item) {
        const active = readRoundSnapshot();
        if (active?.activeRoundId !== game) return true;
        // Legacy id-only markers contain no scores to overwrite.
        if (!active.liveRoundGroups) return false;
        return (active.roundOwnerUid && active.roundOwnerUid !== roundOwnerUid)
            || JSON.stringify(active.liveRoundGroups) !== editing.groups;
    }
    const copy = protectedCard(game, roundOwnerUid, draftUid, item);
    return item?.attempt !== editing.attempt || JSON.stringify(copy?.liveRoundGroups) !== editing.groups;
}

export function conflictingCards(scorer) {
    if (!scorer) return [];
    return Object.keys(localStorage).filter(key => key.startsWith('golf_conflict_')).flatMap(key => {
        try {
            const card = JSON.parse(localStorage.getItem(key));
            if (card.roundOwnerUid === scorer) return [card];
        } catch { /* leave unreadable slots intact */ }
        return [];
    });
}

export function conflictMessage() {
    if (!cardChanged()) return '';
    // An inaccessible slot is no evidence of an edit elsewhere.
    try { localStorage.getItem(GOLF_APP_STATE_KEY); }
    catch { return 'Cannot check the card on this phone. Keep this page open. Check device storage and try again.'; }
    return 'Another tab changed this card. This tab cannot replace it. '
        + (editing.conflict ? 'Review your separate copy in On Course.'
            : 'Open the latest card from On Course.');
}

function keepSeparateCopy(snapshot, payload) {
    if (!snapshot.liveRoundGroups.length) return;
    const groups = JSON.stringify(snapshot.liveRoundGroups);
    if (groups === editing.groups && !editing.conflict) return;
    const key = editing.conflict || 'golf_conflict_' + crypto.randomUUID();
    localStorage.setItem(key, payload);
    const first = !editing.conflict;
    editing.conflict = key;
    if (first) alert(conflictMessage());
}

/**
 * Save current round state to localStorage
 */
export function saveRoundState() {
    const roundId = AppState.activeRoundId;
    // A background tab can still receive stateChange or pagehide after the
    // golfer confirmed a replacement elsewhere.
    if (!roundId || (!saveRepair && !canSaveRound(roundId, firstWritePending))) return;

    const stateToSave = { roundOwnerUid };
    PERSIST_FIELDS.forEach(field => {
        stateToSave[field] = AppState[field];
    });

    // F-14: this write was bare, and it runs inside a stateChange listener —
    // a QuotaExceededError here is swallowed by dispatchEvent, so the round
    // silently stopped being saved with no error and no UI change. Prune the
    // stale end-of-round backups (the things filling the quota) and retry once.
    const payload = JSON.stringify(stateToSave);
    const write = () => {
        if (!saveRepair) {
            writeRoundSnapshot(roundId, payload);
            firstWritePending = false;
            return;
        }
        if (cardChanged()) return keepSeparateCopy(stateToSave, payload);
        if (!canSaveRound(roundId, firstWritePending)) {
            if (editing) keepSeparateCopy(stateToSave, payload);
            return;
        }
        // Reopened cards must survive replacement of the shared slot.
        // Teardown clears the group before it releases the active round.
        const item = waitingSave(roundId, roundOwnerUid);
        if (item?.refused && stateToSave.liveRoundGroups.length) {
            localStorage.setItem(sendKey(roundId, roundOwnerUid), JSON.stringify({ ...item, snapshot: stateToSave }));
        } else if (!item && stateToSave.draftUid && stateToSave.liveRoundGroups.length) {
            const key = draftKey(roundId, roundOwnerUid, stateToSave.draftUid);
            if (localStorage.getItem(key)) localStorage.setItem(key, payload);
        }
        if (item && !item.refused && stateToSave.liveRoundGroups.length) {
            // A pending request is immutable until its answer arrives.
            return;
        }
        // Never publish the empty group halfway through teardown. Advance
        // the editor's baseline only after its authoritative write succeeds.
        if (!stateToSave.liveRoundGroups.length && editing) return;
        const protectedEdit = item || stateToSave.draftUid;
        if (protectedEdit) rememberCard(stateToSave, item);
        writeRoundSnapshot(roundId, payload);
        if (!protectedEdit) rememberCard(stateToSave);
        firstWritePending = false;
    };
    try {
        write();
    } catch (e) {
        console.warn("[Persistence] Round state write failed; pruning backups and retrying.", e);
        // The flight recorder's small fallback copy is given up first, before
        // any round backup is pruned. It only exists when IndexedDB failed.
        if (releaseRecorderStorage()) {
            try {
                write();
                console.log("[Persistence] Round state saved after releasing diagnostics storage.");
                return;
            } catch { /* still full: prune backups below */ }
        }
        pruneRoundBackups(0);
        try {
            write();
        } catch (e2) {
            console.error("[Persistence] Round state STILL not saved — device storage is full.", e2);
            if (!saveRepair) alert("Your phone's storage is full, so this round can no longer be saved automatically. Finish and save the round, or free up space.");
            else alert("Your phone's storage is full. " + (unstoredScores() || 'Could not update the active round. Free up space.'));
            return;
        }
    }
    console.log("[Persistence] Round state saved to localStorage.");
}

// Hydration and memory-only teardown both trigger the stateChange listener.
// Neither operation should write a partial round or erase the snapshot.
let applyingSnapshot = false;
const roundDefaults = PERSIST_FIELDS.map(field => [field, structuredClone(AppState[field])]);

// Direct hydration also supports loading before the scorer is known.
export function loadRoundState(uid = AppState.currentUser?.uid, expectedGame) {
    const active = readRoundSnapshot();
    if (!active?.activeRoundId || (expectedGame && active.activeRoundId !== expectedGame)) return false;
    if (uid !== undefined && restoreDecision(active, uid) !== 'present') return false;

    // A protected edit always writes first. The shared slot can still
    // describe the previous tap if the second write ran out of space.
    const { activeRoundId: game, roundOwnerUid: owner, draftUid } = active;
    const item = waitingSave(game, owner);
    // A repair draft or pending/refused request has its own durable slot.
    // Leave it for that writer. Replaying it with Stage 7 could double-send.
    if (!saveRepair && (item || draftUid)) return false;
    const saved = saveRepair ? protectedCard(game, owner, draftUid, item) ?? active : active;

    firstWritePending = false;
    applyingSnapshot = true;
    try {
        roundOwnerUid = saved.roundOwnerUid ?? null;
        if (saveRepair) rememberCard(saved, item);
        for (const field of PERSIST_FIELDS) {
            if (Object.hasOwn(saved, field)) AppState[field] = saved[field];
        }
    } finally {
        applyingSnapshot = false;
    }
    return true;
}

/**
 * Clear round state from localStorage
 */
export function clearRoundState() {
    localStorage.removeItem(GOLF_APP_STATE_KEY);
    console.log("[Persistence] Round state cleared from localStorage.");
}

// F-15: preserve the disk copy if presentation rejects a round in memory.
export function forgetRoundInMemory() {
    applyingSnapshot = true;
    try {
        editing = null;
        roundOwnerUid = null;
        firstWritePending = false;
        for (const [field, value] of roundDefaults) AppState[field] = structuredClone(value);
    } finally {
        applyingSnapshot = false;
        releaseRoundEditor();
    }
}

/**
 * The approved auth callback bootstraps routing before round listeners and
 * tab selection. Presentation runs after the navigation handlers are bound.
 */
export async function initializeAppRouting() {
    const uid = AppState.currentUser?.uid;
    if (restoreDecision(readRoundSnapshot(), uid) !== 'present') return;
    if (!await claimRoundEditor()) return;
    // Another tab may have finished the round while the lock was requested.
    let restored = false;
    try {
        restored = AppState.currentUser?.uid === uid && loadRoundState(uid);
    } finally {
        if (!restored) releaseRoundEditor();
    }
}

/**
 * Present the restored round — invoked only once auth has confirmed an
 * APPROVED session. loadRoundState() already hydrates nothing for another
 * uid; this checks again rather than rely on that, and a round in memory
 * that is not this uid's is dropped from memory, never from disk.
 * @param {string} uid - The authenticated, approved user's uid.
 */
export function presentRestoredRound(uid) {
    if (!AppState.activeRoundId) return saveRepair ? resumeGroupSave() : undefined;

    const { activeRoundId, liveRoundGroups } = AppState;
    if (restoreDecision({ activeRoundId, roundOwnerUid, liveRoundGroups }, uid) !== 'present') {
        forgetRoundInMemory();
        return;
    }

    roundOwnerUid ??= uid;
    console.log("[Persistence] Scorer confirmed — routing to On-Course Hub.");
    document.body.classList.add('round-active');
    const setupScreen = document.getElementById('oncourse-setup');
    const hubScreen = document.getElementById('oncourse-hub');
    const ocExitBar = document.getElementById('oc-exit-bar');

    if (setupScreen) setupScreen.classList.add('hidden');
    if (hubScreen) hubScreen.classList.remove('hidden');
    if (ocExitBar) ocExitBar.classList.remove('hidden');
    // Keep the standings reachable from More after a reload.
    if (AppState.currentSideGame === 'bbb' || (saveRepair && AppState.currentSideGame === 'matchplay')) document.getElementById('oc-sub-nav')?.classList.remove('hidden');

    // Switch to the On Course tab (state-driven; nav listeners are bound by
    // now since this runs after initializeAppCallback). The old code clicked
    // #tab-btn-oncourse, an id that has never existed.
    const ocTabBtn = document.querySelector('.tab-btn[data-target="tab-oncourse"]');
    if (ocTabBtn) ocTabBtn.click();

    // Initialize display for the current hole
    loadHole();
    // GPS distances come back with the card if they were on before the reload.
    resumeGpsIfWasOn();

    // Global override for AI Coach redirects
    window.isRestoringRound = true;
    if (saveRepair) resumeGroupSave(true);
}

// F-13 belt and braces: a phone that backgrounds or kills the tab fires
// pagehide/visibilitychange and nothing else — no unload, no stateChange. A
// localStorage write is synchronous, so it completes inside the handler.
function saveOnHide() {
    if (AppState.activeRoundId) saveRoundState();
}
window.addEventListener('pagehide', saveOnHide);
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveOnHide();
});

// Global listener for state changes
window.addEventListener('stateChange', (e) => {
    const { property, newValue } = e.detail;

    // A round restored or started: nothing is left to resume.
    if (property === 'activeRoundId' && newValue) hideRoundNotice();
    if (applyingSnapshot || !PERSIST_FIELDS.includes(property)) return;
    if (property === 'activeRoundId') {
        // Only a new round may create an empty slot. Once persisted, an
        // empty slot means another tab ended the round.
        const stale = !newValue && cardChanged();
        editing = null;
        firstWritePending = Boolean(newValue);
        if (!newValue) {
            roundOwnerUid = null;
            try {
                if (!stale && readRoundSnapshot()?.activeRoundId === e.detail.oldValue) clearRoundState();
            } finally {
                releaseRoundEditor();
            }
            return;
        }
        roundOwnerUid = AppState.currentUser?.uid ?? null;
    }
    if (AppState.activeRoundId) saveRoundState();
});

// The old app can still read the active card. Keep the send instruction
// separate and synchronous so closing immediately after the tap is safe.
function sendKey(game, scorer) {
    return 'golf_sending_' + game + '_' + scorer;
}

export function waitingSave(game, scorer) {
    try { return JSON.parse(localStorage.getItem(sendKey(game, scorer))); }
    catch { return null; }
}

export function prepareSend(game, scorer, holes, drafts, rows) {
    // A quota failure may have left the active snapshot one edit behind.
    saveRoundState();
    if (cardChanged()) throw new Error(conflictMessage());
    const snapshot = readRoundSnapshot();
    if (snapshot?.activeRoundId !== game || restoreDecision(snapshot, scorer) !== 'present'
        || JSON.stringify(snapshot.liveRoundGroups) !== JSON.stringify(AppState.liveRoundGroups)) {
        throw new Error('The card on this device is not current.');
    }
    // With no new submission, the editable refusal remains the one card
    // shown in On Course. Don't put a second draft behind it.
    const refused = !rows.length && waitingSave(game, scorer)?.refused;
    if (!refused) {
        for (const p of drafts) {
            localStorage.setItem(draftKey(game, scorer, p.uid),
                JSON.stringify({ ...snapshot, draftUid: p.uid, liveRoundGroups: [p] }));
        }
    }
    if (!rows.length) {
        editing = null;
        clearRoundState();
        return refused ? { refused: true } : undefined;
    }
    const backup = writeRoundBackup({
        roundId: game, roundOwnerUid: scorer, date: new Date().toISOString(),
        course: snapshot.currentRoundCourseName, players: snapshot.liveRoundGroups,
        ...(snapshot.currentSideGame === 'bbb' ? { sideGame: 'bbb', bbbAwards: snapshot.bbbAwards || {} } : {}),
        synced: false
    });
    if (!backup) throw new Error('Backup unavailable');
    // The rolling backups may be pruned. Keep a separate, self-contained
    // request until a receipt is read, even if another golfer takes the phone.
    // Reserve the flag now. Recording a refusal takes less space than
    // the request even if the phone fills up during the send.
    const intent = { game, scorer, refused: false, individual: true, blocked: '0'.repeat(rows.length), attempt: crypto.randomUUID(), holes, snapshot, rows, backup };
    localStorage.setItem(sendKey(game, scorer), JSON.stringify(intent));
    rememberCard(snapshot, intent);
    return intent;
}

export function queuedSaves(scorer) {
    if (!scorer) return [];
    return Object.keys(localStorage).filter(key => key.startsWith('golf_sending_')).flatMap(key => {
        try {
            const item = JSON.parse(localStorage.getItem(key));
            if (item.scorer === scorer && item.snapshot.roundOwnerUid === scorer
                && key === sendKey(item.game, scorer)) return [item];
        } catch { /* leave unreadable slots intact */ }
        return [];
    });
}

// Reserve one character per row before sending. A known denial must
// survive losing a later player's reply, even on a completely full phone.
export function recordPlayerRefusal({ game, scorer, attempt }, index) {
    const item = waitingSave(game, scorer);
    if (item?.attempt !== attempt || item.refused) return;
    const flags = [...(item.blocked || '0'.repeat(item.rows.length))];
    flags[index] = '2';
    localStorage.setItem(sendKey(game, scorer), JSON.stringify({ ...item, blocked: flags.join('') }));
}

export function settleSend(intent, confirmed, synced, blockedIds, included) {
    const { game, scorer, backup } = intent;
    const current = waitingSave(game, scorer);
    if (current?.attempt !== intent.attempt) return;
    // Only a confirmed result explains why the other Match Play card
    // is missing. Two separate unfinished drafts are not proof of a save.
    const match = current.snapshot.currentSideGame === 'matchplay'
        && current.snapshot.liveRoundGroups.length === 2 && included?.length === 1;
    const opponent = match && (included[0].destination.startsWith('pending_rounds/') ? 'sent' : 'saved');
    const review = included?.filter(p => p.mismatch);
    if (review?.length) {
        const { currentRoundCourseName, currentRoundDate, liveRoundGroups } = current.snapshot;
        const card = { roundOwnerUid: scorer, currentRoundCourseName, currentRoundDate,
            liveRoundGroups: liveRoundGroups.filter(p => review.some(r => r.uid === p.uid)),
            rows: current.rows.filter(row => review.some(r => r.uid === row.round.uid)) };
        // Never drop the protected request if there is no room for the copy.
        try { localStorage.setItem('golf_conflict_' + intent.attempt, JSON.stringify(card)); }
        catch { return false; }
    }
    if (!confirmed) {
        const refusal = { ...current, refused: true };
        if (included?.length) {
            // A confirmed card is no longer editable. Shrink the protected
            // copy first so hydration also works after an interrupted update.
            if (current.refused) return;
            const done = new Set(included.map(p => p.uid));
            refusal.rows = current.rows.filter(r => !done.has(r.round.uid));
            refusal.snapshot = { ...current.snapshot,
                liveRoundGroups: current.snapshot.liveRoundGroups.filter(p => !done.has(p.uid)) };
            if (opponent) refusal.snapshot.matchOpponentStatus = opponent;
            refusal.included = included;
        }
        // The mask is reserved before sending so a full phone can still record the answer.
        if (blockedIds && current.blocked) {
            refusal.blocked = refusal.rows.map(row => blockedIds.includes(row.round.uid) ? '1' : '0').join('');
        }
        localStorage.setItem(sendKey(game, scorer), JSON.stringify(refusal));
        for (const p of included || []) localStorage.removeItem(draftKey(game, scorer, p.uid));
        return;
    }
    if (opponent) {
        const other = current.snapshot.liveRoundGroups.find(p => p.uid !== included[0].uid);
        const key = draftKey(game, scorer, other.uid);
        try {
            const draft = JSON.parse(localStorage.getItem(key));
            if (draft?.roundOwnerUid === scorer && draft.activeRoundId === game && draft.draftUid === other.uid) {
                localStorage.setItem(key, JSON.stringify({ ...draft, matchOpponentStatus: opponent }));
            }
        } catch { /* Leave the draft intact if there is no room for the note. */ }
    }
    if (editing?.attempt === intent.attempt) editing = null;
    const active = readRoundSnapshot();
    if (active?.activeRoundId === game && restoreDecision(active, scorer) === 'present') clearRoundState();
    for (const row of intent.rows) localStorage.removeItem(draftKey(game, scorer, row.round.uid));
    localStorage.removeItem(sendKey(game, scorer));
    if (synced) {
        try {
            const copy = JSON.parse(localStorage.getItem(backup));
            if (copy?.roundId === game && copy.roundOwnerUid === scorer) {
                localStorage.setItem(backup, JSON.stringify({ ...copy, synced: true }));
            }
        } catch { /* the server receipt remains authoritative */ }
    }
}

function draftKey(game, scorer, uid) {
    return 'golf_draft_' + JSON.stringify([game, scorer, uid]);
}

export function localDrafts(scorer) {
    if (!scorer) return [];
    return Object.keys(localStorage).filter(key => key.startsWith('golf_draft_')).flatMap(key => {
        try {
            const card = JSON.parse(localStorage.getItem(key));
            if (card.roundOwnerUid === scorer && key === draftKey(card.activeRoundId, scorer, card.draftUid)
                && !waitingSave(card.activeRoundId, scorer)) return [card];
        } catch { /* leave unreadable slots intact */ }
        return [];
    });
}

export async function useLocalCard(card, { discard = false, refused } = {}) {
    const { activeRoundId: game, roundOwnerUid: scorer, draftUid } = card;
    if (AppState.activeRoundId || !await claimRoundEditor()) return;
    try {
        const key = draftKey(game, scorer, draftUid);
        if (AppState.currentUser?.uid !== scorer) return;
        // A list button identifies a card. Its scores can be older than
        // another tab's edits, even when the attempt number hasn't changed.
        const latest = () => {
            const waiting = waitingSave(game, scorer);
            const copy = refused ? waiting?.refused && waiting.snapshot
                : !waiting && JSON.parse(localStorage.getItem(key));
            if (copy?.activeRoundId === game && copy.roundOwnerUid === scorer
                && (refused || copy.draftUid === draftUid)) return copy;
        };
        if (!latest()) return;
        if (discard) {
            if (JSON.stringify(latest()) !== JSON.stringify(card)
                || (refused && waitingSave(game, scorer).attempt !== refused.attempt)) {
                alert('Another tab changed this card. Review it before discarding.');
                return;
            }
            if (refused) {
                if (!confirm('Discard this refused card from this phone? This cannot be undone.')) return;
                if (JSON.stringify(latest()) !== JSON.stringify(card)
                    || waitingSave(game, scorer)?.attempt !== refused.attempt) return;
                const active = readRoundSnapshot();
                if (active?.activeRoundId === game && active.roundOwnerUid === scorer
                    && active.draftUid === card.draftUid) clearRoundState();
                for (const p of card.liveRoundGroups) localStorage.removeItem(draftKey(game, scorer, p.uid));
                localStorage.removeItem(sendKey(game, scorer));
                return;
            }
            discardDraft(game, scorer, draftUid);
            return;
        }
        if (!confirmRoundStart(game)) return;
        const current = latest();
        if (!current || AppState.currentUser?.uid !== scorer) return;
        writeRoundSnapshot(game, JSON.stringify(current));
        if (loadRoundState(scorer)) {
            presentRestoredRound(scorer);
        }
    } catch {
        alert('Could not open the card. Check phone storage and try again.');
    } finally {
        if (!AppState.activeRoundId) releaseRoundEditor();
    }
}

// A draft can share a game id with signed cards. Discard only this
// player's local copy, never the group's shots or results.
export function discardDraft(game, scorer, uid) {
    if (waitingSave(game, scorer) || cardChanged()) return false;
    const key = draftKey(game, scorer, uid);
    const before = localStorage.getItem(key);
    if (!confirm('Discard this draft from this phone? This cannot be undone.')) return false;
    if (waitingSave(game, scorer) || cardChanged() || localStorage.getItem(key) !== before) {
        alert('Another tab changed this card. Review it before discarding.');
        return false;
    }
    // Discard from the list can follow a tab closing with this draft
    // still active. Retire exactly that slot before teardown begins.
    const active = readRoundSnapshot();
    if (active?.activeRoundId === game && active.roundOwnerUid === scorer && active.draftUid === uid) {
        clearRoundState();
    }
    editing = null;
    localStorage.removeItem(key);
    return true;
}
