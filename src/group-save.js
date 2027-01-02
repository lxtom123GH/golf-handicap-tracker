// Disposable localhost experiment. The private receipt is the only readable
// missing document and must outlive any signing, edits or deletions.
import {
    doc, getDoc as getDocFromServer, runTransaction, serverTimestamp, getFirestore, connectFirestoreEmulator
} from 'firebase/firestore/lite';
import { auth, db as mainDb } from './firebase-config.js';
import { saveRepair } from './save-mode.js';
import { trackWrite } from './diagnostics/recorder.js';
import { proposalData } from './pending-rounds.js';

// The main client's multi-tab cache can stop processing requests after
// quota exhaustion. Lite shares Auth but has no persistent cache or queue.
// Its getDoc always reads the server. Never initialise outside the demo.
let db;
async function scoreFingerprint(rows) {
    const scores = rows.map(({ round, competition }) => [
        round.uid, round.holeScores, round.totalGross, round.totalStableford,
        round.adjustedGross, competition?.compId, competition?.ruleCounts
    ]);
    const bytes = new TextEncoder().encode(JSON.stringify(scores));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('');
}

// A transaction refusal doesn't identify the failing write. After checking
// the receipt, look for direct writes the scorer cannot currently make.
// A failed connection proves nothing. Never probe by writing player data.
async function blockedPlayers({ scorer, rows }) {
    let profile, timer;
    const checks = rows.map(async ({ round, proposal }) => {
        if (proposal || round.uid === scorer || auth.currentUser?.uid !== scorer) return;
        try {
            if (round.guestOwnerUid) {
                const guest = await getDocFromServer(doc(db, 'guests', round.uid));
                if (guest.data()?.ownerUid !== scorer) return round.uid;
            } else {
                profile ??= getDocFromServer(doc(db, 'users', scorer));
                if ((await profile).data()?.isAdmin !== true) return round.uid;
            }
        } catch (error) {
            // An owned guest is always readable by its signed-in owner.
            if (round.guestOwnerUid && error.code === 'permission-denied') return round.uid;
        }
    });
    const ids = await Promise.race([
        Promise.all(checks), new Promise(resolve => { timer = setTimeout(() => resolve([]), 1000); })
    ]);
    clearTimeout(timer);
    return auth.currentUser?.uid === scorer ? ids.filter(Boolean) : [];
}

export async function commitGroup(item, retryConflict = true, onRefusal) {
    const { game, scorer, attempt, rows, snapshot } = item;
    if (!saveRepair || auth.currentUser?.uid !== scorer) {
        return { state: 'pending' };
    }
    if (!db) {
        const client = getFirestore(mainDb.app);
        connectFirestoreEmulator(client, '127.0.0.1', Number(import.meta.env.VITE_EMU_FS_PORT || 8080));
        db = client;
    }
    const main = doc(db, 'users', scorer, 'prefs', 'save_' + game);
    const uid = snapshot?.draftUid ?? (rows.length === 1 ? rows[0].round.uid : null);
    if (uid && (rows.length !== 1 || rows[0].round.uid !== uid)) return { state: 'pending' };
    // The first completed card(s) own the original receipt forever. Only
    // a reopened, previously omitted player may use a separate receipt.
    async function lookup(read) {
        const first = await read(main);
        if (!uid || !first.exists() || first.data().included.some(p => p.uid === uid)) {
            return { receipt: main, existing: first };
        }
        const receipt = doc(db, 'users', scorer, 'prefs', 'save_' + game + '_draft_' + uid);
        return { receipt, existing: await read(receipt) };
    }
    let fingerprint;
    const saved = (data, earlier) => ({ state: 'saved', data, earlier, different: data.fingerprint !== fingerprint });
    try {
        fingerprint = await scoreFingerprint(rows);
        if (item.checkOnly) {
            const { existing } = await lookup(getDocFromServer);
            return existing.exists() ? saved(existing.data(), true) : { state: 'pending', missing: true };
        }
        const request = runTransaction(db, async tx => {
            const { receipt, existing } = await lookup(ref => tx.get(ref));
            if (existing.exists()) return saved(existing.data(), true);

            const compId = rows[0].competition?.compId;
            let cup;
            if (compId) {
                try {
                    cup = (await tx.get(doc(db, 'competitions', compId))).data();
                } catch (error) {
                    // Private and missing competitions both deny this read.
                    // A transport error gives no membership answer at all.
                    if (error.code !== 'permission-denied') throw error;
                }
            }
            // A successful parent read establishes canReadCompetition.
            // Match comp_rounds create for each player. Only consult the
            // server role when it can admit an otherwise excluded player.
            const member = uid => cup.ownerId === uid || cup.invitedUIDs?.includes(uid);
            const allowed = uid => uid === scorer || cup.ownerId === scorer || (member(scorer) && member(uid));
            const needsRole = cup && rows.some(row => row.competition && !allowed(row.round.uid));
            const admin = needsRole && (await tx.get(doc(db, 'users', scorer))).data()?.isAdmin === true;
            const included = [];
            if (auth.currentUser?.uid !== scorer) throw new Error('Scorer changed');
            for (const row of rows) {
                const { proposal, name, competition } = row;
                // JSON turns Dates into strings and loses SDK sentinels.
                const date = row.round.date;
                const round = { ...row.round, date: typeof date === 'string' ? new Date(date)
                    : date instanceof Date ? date : serverTimestamp() };
                const { uid } = round;
                const id = uid === scorer ? game + '_' + scorer : game + '_' + scorer + '_' + uid;
                const destination = (proposal ? 'pending_rounds/' : 'whs_rounds/') + id;
                tx.set(doc(db, destination), proposal ? proposalData(scorer, uid, name, round, serverTimestamp()) : round);
                const entry = competition && cup && (admin || allowed(uid)) ? 'comp_rounds/' + id : null;
                if (entry) tx.set(doc(db, entry), { ...competition, date: serverTimestamp() });
                included.push({ uid, name, destination, entry });
            }
            const data = { attempt, fingerprint, included, compId: compId || null, time: serverTimestamp() };
            tx.set(receipt, data);
            return saved(data, false);
        }, { maxAttempts: 1 });
        return await trackWrite('round', request);
    } catch (error) {
        if (item.checkOnly) return { state: 'pending' };
        // Even permission-denied can mean the OTHER copy already succeeded.
        try {
            const { existing: fresh } = await lookup(getDocFromServer);
            if (fresh.exists()) return saved(fresh.data(), true);
            // Two queued games can contend for the same competition.
            // Retry a definite abort once, only after observing no receipt.
            if (retryConflict && error.code === 'aborted') return commitGroup(item, false, onRefusal);
            if (error.code === 'permission-denied') {
                // A denied group will be checked individually. Only a
                // single-card denial needs optional permission details.
                if (onRefusal?.() === false) return { state: 'refused' };
                const blockedIds = await blockedPlayers(item);
                const blocked = rows.filter(row => blockedIds.includes(row.round.uid)).map(row => row.name);
                return { state: 'refused', blocked, blockedIds };
            }
        } catch { /* no authoritative answer */ }
        return { state: 'pending' };
    }
}

// Keep the fast, atomic path for a normal group. After a denial, use the
// same receipt lookup as a late draft. Each transaction reads the original
// receipt first, so a race with an intact group cannot write a player twice.
async function deliverGroup(item, refused) {
    const { rows, snapshot, blocked } = item;
    if (rows.length === 1) return commitGroup(item, true, refused);

    const included = [], blockedIds = [];
    let earlier = false, different = false, pending = false;
    if (!blocked?.includes('2')) {
        const group = await commitGroup(item, true, () => false);
        if (group.state === 'pending') return group;
        if (group.state === 'saved') {
            const original = group.data.included;
            const covered = rows.filter(r => original.some(p => p.uid === r.round.uid));
            if (covered.length === rows.length) return group;
            // A previous split can have committed just the first player
            // before the browser closed. Check only those scores against it.
            if (covered.length) {
                earlier = true;
                different = await scoreFingerprint(covered) !== group.data.fingerprint;
                included.push(...original.filter(p => covered.some(r => r.round.uid === p.uid)));
            }
        }
    }
    for (const [i, row] of rows.entries()) {
        const uid = row.round.uid;
        if (blocked?.[i] === '2' || included.some(p => p.uid === uid)) continue;
        const single = { ...item, rows: [row], snapshot: { ...snapshot, draftUid: uid } };
        const result = await commitGroup(single, true, () => refused(i));
        if (item.checkOnly && result.missing) return result;
        if (result.state === 'pending') pending = true;
        else if (result.state === 'refused') blockedIds.push(...result.blockedIds);
        else {
            earlier ||= result.earlier;
            different ||= result.different;
            included.push(result.data.included.find(p => p.uid === uid));
        }
    }
    if (pending) return { state: 'pending' };
    if (included.length < rows.length) return { state: 'refused', included, blockedIds, different, earlier };
    return { state: 'saved', data: { included, compId: rows[0].competition?.compId }, earlier, different };
}

// Keep existing receipt fingerprints compatible. They omit entered values
// like awards, fairways and handicaps, so check the destinations whenever a
// different attempt won. Ignore SDK timestamps and proposal-only metadata.
function stable(value) {
    return JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]])) : v);
}

function matches(saved, expected) {
    return Object.entries(expected).every(([key, value]) => {
        if (key !== 'date') return stable(saved[key]) === stable(value);
        // A picked day survives the local queue as an ISO string.
        if (!(value instanceof Date) && !(typeof value === 'string' && Number.isFinite(Date.parse(value)))) return true;
        const actual = saved.date?.toMillis?.() ?? new Date(saved.date).getTime();
        return actual === new Date(value).getTime();
    });
}

export async function deliverCards(item, refused) {
    const result = await deliverGroup(item, refused);
    if (!result.different && (!result.earlier || result.data?.attempt === item.attempt)) return result;
    const receipt = result.data || result;
    const included = await Promise.all(receipt.included.map(async player => {
        const row = item.rows.find(r => r.round.uid === player.uid);
        if (!row) return player;
        const different = { ...player, mismatch: 'different' };
        const unknown = { ...player, mismatch: 'unknown' };
        try {
            const saved = (await getDocFromServer(doc(db, player.destination))).data();
            if (!saved) return unknown;
            if (!matches(saved, row.round) || row.name !== player.name) return different;
            if (player.entry) {
                if (!row.competition) return different;
                const entry = (await getDocFromServer(doc(db, player.entry))).data();
                if (!entry) return unknown;
                if (!matches(entry, row.competition)) return different;
            } else if (row.competition && result.different) {
                // No entry exists to verify the typed rule counts against.
                return unknown;
            }
            return player;
        } catch { return unknown; }
    }));
    const different = included.some(p => p.mismatch);
    return result.data ? { ...result, different, data: { ...receipt, included } } : { ...result, different, included };
}
