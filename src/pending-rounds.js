import { InputMessage, userErrorMessage } from './user-messages.js';
// ==========================================
// pending-rounds.js — marker-attested cards
// ==========================================
//
// HOW GOLF ACTUALLY WORKS, which is the point. One player marks the card for the
// group; the player whose card it is checks it and signs. Nothing reaches a
// handicap record on a marker's say-so alone, and nothing is lost either.
//
// So: you keep score for the fourball, each registered partner receives a
// pre-filled card, and it becomes a round on their record when THEY approve it.
//
// THE SECURITY ARGUMENT, and why this beats the alternative. Approving writes
// the round under the APPROVER's own credentials, so `whs_rounds` stays
// self-only and the rule the 2026-09-10 sweep found being violated (F-5) is
// never widened. A pending card is a proposal carrying no handicap weight; only
// its owner can turn it into a record. Contrast letting a marker write straight
// into someone else's record, which is what the app used to attempt and what
// the rules correctly refused.
//
// AND IT COMPOSES WITH GUESTS. A guest (see guests.js) has no account to approve
// with, so their card is written directly by the host who owns them. A
// registered player has an account, so their card is proposed and they sign it.
// Between them the whole fourball is covered, and neither route lets anybody
// write a handicap record they do not own.

import { db, auth } from './firebase-config.js';
import { cardSideGame } from './side-games.js';
import { escapeHtml } from './escape.js';
import {
    collection, doc, addDoc, updateDoc, deleteDoc, getDocs, getDocsFromServer,
    documentId, orderBy, startAt, endAt, query, where, runTransaction, serverTimestamp
} from "firebase/firestore";

export const PENDING = 'pending';
export const APPROVED = 'approved';
export const DECLINED = 'declined';

/**
 * Propose a card to a registered player.
 *
 * @param {Object} params
 * @param {string} params.playerUid - whose card it is
 * @param {string} params.playerName
 * @param {Object} params.round - the same payload the save path builds
 * @returns {Promise<string|null>} the pending id, or null if it could not be proposed
 */
export async function proposeRound({ playerUid, playerName, round }) {
    const markerUid = auth.currentUser?.uid;
    if (!markerUid) throw new Error('Sign in before marking a card.');
    if (!playerUid || playerUid === markerUid) {
        // Your own round is saved directly; proposing it to yourself would be a
        // card you have to sign twice.
        return null;
    }
    const ref = await addDoc(collection(db, 'pending_rounds'), {
        ...round,
        uid: playerUid,          // whose round it will become
        playerUid,
        playerName: playerName || null,
        markerUid,
        markerName: auth.currentUser?.displayName || null,
        status: PENDING,
        proposedAt: serverTimestamp(),
    });
    return ref.id;
}

/** Cards waiting for the signed-in player to sign. */
export async function listPendingForMe() {
    const uid = auth.currentUser?.uid;
    if (!uid) return [];
    const snap = await getDocs(query(
        collection(db, 'pending_rounds'),
        where('playerUid', '==', uid),
        where('status', '==', PENDING),
    ));
    return snap.docs.map(d => ({ ...d.data(), id: d.id }));
}

// Keep in sync with oncourse.js and validApproval in firestore.rules. A marker cannot
// choose sharing settings, attach a diary, or confer guest ownership.
const SCORECARD_FIELDS = [
    'holeScores', 'course', 'courseName', 'rating', 'slope', 'par',
    'adjustedGross', 'notCounting', 'notCountingReason', 'totalGross',
    'totalScore', 'totalStableford', 'dailyHandicap', 'isLiveTracked',
    'liveRoundsMode', 'holesPlayed', 'stats', 'totalPutts', 'date',
];

// Separate Firestore reads return distinct maps, arrays and Timestamps.
function sameValue(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
    if (a instanceof Date) return a.getTime() === b.getTime();
    if (typeof a.isEqual === 'function') return a.isEqual(b);
    if (!Array.isArray(a) && Object.getPrototypeOf(a) !== Object.prototype) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length
        && keys.every(k => Object.hasOwn(b, k) && sameValue(a[k], b[k]));
}

const sameGame = (a, b) => a.sideGame === b.sideGame && sameValue(a.bbbAwards, b.bbbAwards);
const sameScores = (a, b) => sameGame(a, b) && SCORECARD_FIELDS.every(key => sameValue(a[key], b[key]));

// Older clients wrote the round first and could leave the proposal pending.
// Their marker-supplied roundId (or embedded id) is ONLY a lookup hint.
async function alreadyRecorded(tx, card, { uid, pendingId, roundId }) {
    const ids = [roundId];
    const legacyId = `${card.roundId || card.id || pendingId}_${uid}`;
    if (!legacyId.includes('/') && legacyId !== roundId) ids.push(legacyId);
    // A direct get or documentId() "in" checks read access even for missing
    // paths. Equal cursor bounds search the player's index for just that ID,
    // returning an empty result for a new card without relaxing read rules.
    const rounds = query(collection(db, 'whs_rounds'), where('uid', '==', uid), orderBy(documentId()));
    const matches = await Promise.all(ids.map(id =>
        getDocsFromServer(query(rounds, startAt(id), endAt(id)))));

    let recorded = false;
    for (const match of matches.flatMap(snapshot => snapshot.docs)) {
        // Re-read inside the transaction so a concurrent edit/delete invalidates
        // reconciliation. Rules reject a competing create at the destination.
        const prior = (await tx.get(match.ref)).data();
        if (match.id !== roundId && prior && !('attestedBy' in prior)) continue; // live round
        if (!prior?.approvedAt || prior.uid !== uid || prior.attestedBy !== card.markerUid
            || ('pendingId' in prior && prior.pendingId !== pendingId)
            || !sameValue(prior.attestedByName, card.markerName || null) || !sameScores(prior, card)
            || (card.proposedAt && prior.approvedAt < card.proposedAt)) {
            throw new InputMessage('A different round already uses this card. Ask the marker to send a new card.');
        }
        recorded = true;
    }
    return recorded;
}

/** Sign the reviewed card and save it under the signed-in player's uid atomically. */
export async function approve(pending) {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new InputMessage('Sign in to approve a card.');
    if (!pending?.id) throw new InputMessage('No card is selected. Choose a card, then try again.');
    if (pending.playerUid !== uid) throw new InputMessage('That card belongs to another player. Choose a card addressed to you.');

    const pendingRef = doc(db, 'pending_rounds', pending.id);
    const roundRef = doc(db, 'whs_rounds', `attested_${uid}_${pending.id}`);
    return runTransaction(db, async tx => {
        const card = (await tx.get(pendingRef)).data();
        if (card?.playerUid !== uid || card.status !== PENDING || !sameScores(card, pending)
            || !['markerUid', 'markerName', 'proposedAt', 'roundId'].every(k => sameValue(card[k], pending[k]))) {
            throw new InputMessage('That card has changed. Refresh your cards and review it again.');
        }

        const game = cardSideGame(uid, card);
        if (!sameGame(game, card)) {
            throw new InputMessage('Check the side game with your marker and ask for a new card.');
        }

        const recorded = await alreadyRecorded(tx, card, { uid, pendingId: pendingRef.id, roundId: roundRef.id });
        if (!recorded) {
            const roundFields = Object.fromEntries(SCORECARD_FIELDS
                .filter(key => Object.hasOwn(card, key))
                .map(key => [key, card[key]]));
            tx.set(roundRef, {
                ...roundFields, ...game, uid, visibility: 'private',
                pendingId: pendingRef.id,
                attestedBy: card.markerUid,
                attestedByName: card.markerName || null,
                approvedAt: serverTimestamp(),
            });
        }
        tx.update(pendingRef, { status: APPROVED });
        return true;
    });
}

/** Reject a card. It stays visible to the marker, who can see it was declined. */
export async function decline(pendingId) {
    if (!pendingId) return false;
    await updateDoc(doc(db, 'pending_rounds', pendingId), { status: DECLINED });
    return true;
}

/** Clear a settled proposal away. */
export async function dismiss(pendingId) {
    if (!pendingId) return false;
    await deleteDoc(doc(db, 'pending_rounds', pendingId));
    return true;
}

/**
 * Render the "cards waiting for you to sign" panel.
 *
 * Deliberately on the Handicap tab: that is where a person goes to look at
 * their record, so it is where an unsigned card belongs. A card nobody ever
 * sees is the same as a card that was never sent — which is the failure mode
 * the whole flow exists to avoid, and the one the sweep found in its first
 * form (a partner's round silently refused while the screen said it saved).
 *
 * @returns {Promise<number>} how many cards are waiting.
 */
export async function renderPendingCards() {
    const panel = document.getElementById('pending-cards');
    const list = document.getElementById('pending-cards-list');
    if (!panel || !list) return 0;

    let cards = [];
    try {
        cards = await listPendingForMe();
    } catch (e) {
        console.warn('[Pending] could not load cards:', e);
        return 0;
    }

    if (!cards.length) {
        panel.classList.add('hidden');
        list.innerHTML = '';
        return 0;
    }

    list.innerHTML = '';
    for (const c of cards) {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex; align-items:center; gap:10px; padding:8px 0; border-bottom:1px solid #dbeafe;';
        const who = c.markerName ? `${c.markerName} marked` : 'Someone marked';
        const where = c.course ? ` at ${c.course}` : '';
        row.innerHTML = `<div style="flex:1;">
                <strong>${escapeHtml(who)} your card${escapeHtml(where)}</strong>
                <div style="color:#475569; font-size:0.9rem;">${escapeHtml(String(c.adjustedGross ?? '—'))} adjusted strokes${c.holesPlayed ? ` over ${escapeHtml(String(c.holesPlayed))} holes` : ''}</div>
            </div>`;

        const yes = document.createElement('button');
        yes.className = 'btn btn-primary btn-sm';
        yes.textContent = 'Approve';
        const no = document.createElement('button');
        no.className = 'btn btn-secondary btn-sm';
        no.textContent = 'Decline';

        yes.addEventListener('click', async () => {
            yes.disabled = no.disabled = true;
            yes.textContent = 'Saving...';
            try {
                await approve(c);
                await renderPendingCards();
            } catch (err) {
                console.error('[Pending] approve failed:', err);
                yes.disabled = no.disabled = false;
                yes.textContent = 'Approve';
                alert(userErrorMessage(err, 'Could not finish approving that card. Check your scoring record before trying Approve again.'));
            }
        });
        no.addEventListener('click', async () => {
            yes.disabled = no.disabled = true;
            try {
                await decline(c.id);
                await renderPendingCards();
            } catch (err) {
                console.error('[Pending] decline failed:', err);
                yes.disabled = no.disabled = false;
            }
        });

        row.appendChild(yes);
        row.appendChild(no);
        list.appendChild(row);
    }
    panel.classList.remove('hidden');
    return cards.length;
}
