// Disposable localhost experiment. The private receipt is the only readable
// missing document and must outlive any signing, edits or deletions.
import {
    doc, getDoc as getDocFromServer, runTransaction, serverTimestamp, getFirestore, connectFirestoreEmulator
} from 'firebase/firestore/lite';
import { auth, db as mainDb } from './firebase-config.js';
import { EMULATOR_PROJECT_ID } from './emulator-project.js';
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

export async function commitGroup(item, retryConflict = true) {
    const { game, scorer, attempt, rows, snapshot } = item;
    if (mainDb.app.options.projectId !== EMULATOR_PROJECT_ID || auth.currentUser?.uid !== scorer) {
        return { state: 'pending' };
    }
    if (!db) {
        const client = getFirestore(mainDb.app);
        connectFirestoreEmulator(client, '127.0.0.1', Number(import.meta.env.VITE_EMU_FS_PORT || 8080));
        db = client;
    }
    const main = doc(db, 'users', scorer, 'prefs', 'save_' + game);
    const uid = snapshot?.draftUid;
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
        // Even permission-denied can mean the OTHER copy already succeeded.
        try {
            const { existing: fresh } = await lookup(getDocFromServer);
            if (fresh.exists()) return saved(fresh.data(), true);
            // Two queued games can contend for the same competition.
            // Retry a definite abort once, only after observing no receipt.
            if (retryConflict && error.code === 'aborted') return commitGroup(item, false);
            if (error.code === 'permission-denied') return { state: 'refused' };
        } catch { /* no authoritative answer */ }
        return { state: 'pending' };
    }
}
