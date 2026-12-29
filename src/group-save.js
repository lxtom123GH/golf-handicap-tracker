// Disposable localhost experiment. The private receipt is the only readable
// missing document and must outlive any signing, edits or deletions.
import { doc, getDocFromServer, runTransaction, serverTimestamp } from 'firebase/firestore';
import { auth, db } from './firebase-config.js';
import { EMULATOR_PROJECT_ID } from './emulator-project.js';
import { proposalData } from './pending-rounds.js';

async function scoreFingerprint(rows) {
    const scores = rows.map(({ round, competition }) => [
        round.uid, round.holeScores, round.totalGross, round.totalStableford,
        round.adjustedGross, competition?.compId, competition?.ruleCounts
    ]);
    const bytes = new TextEncoder().encode(JSON.stringify(scores));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('');
}

export async function commitGroup({ game, scorer, attempt, rows }) {
    if (db.app.options.projectId !== EMULATOR_PROJECT_ID || auth.currentUser?.uid !== scorer) {
        return { state: 'pending' };
    }
    const receipt = doc(db, 'users', scorer, 'prefs', 'save_' + game);
    let fingerprint;
    const saved = data => ({ state: 'saved', data, different: data.fingerprint !== fingerprint });
    try {
        fingerprint = await scoreFingerprint(rows);
        const result = await runTransaction(db, async tx => {
            const existing = await tx.get(receipt);
            if (existing.exists()) return existing.data();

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
            const member = uid => cup?.ownerId === uid || cup?.invitedUIDs?.includes(uid);
            const included = [];
            for (const { round, proposal, name, competition } of rows) {
                const { uid } = round;
                const id = uid === scorer ? game + '_' + scorer : game + '_' + scorer + '_' + uid;
                const destination = (proposal ? 'pending_rounds/' : 'whs_rounds/') + id;
                tx.set(doc(db, destination), proposal ? proposalData(scorer, uid, name, round) : round);
                const entry = competition && member(scorer) && member(uid) ? 'comp_rounds/' + id : null;
                if (entry) tx.set(doc(db, entry), competition);
                included.push({ uid, name, destination, entry });
            }
            const data = { attempt, fingerprint, included, compId: compId || null, time: serverTimestamp() };
            tx.set(receipt, data);
            return data;
        }, { maxAttempts: 1 });
        return saved(result);
    } catch (error) {
        // Even permission-denied can mean the OTHER copy already succeeded.
        try {
            const fresh = await getDocFromServer(receipt);
            if (fresh.exists()) return saved(fresh.data());
            if (error.code === 'permission-denied') return { state: 'refused' };
        } catch { /* no authoritative answer */ }
        return { state: 'pending' };
    }
}
