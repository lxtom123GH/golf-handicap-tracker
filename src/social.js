// ==========================================
// social.js — Friends & Activity Feed
// ==========================================
import { db } from './firebase-config.js';
import { AppState, normalizeUserDoc } from './state.js';
import { escapeHtml } from './escape.js';
import {
    collection, doc, setDoc, deleteDoc, getDocs, getDocsFromServer,
    query, where, orderBy, limit, getDoc, getDocFromServer, startAfter
} from "firebase/firestore";

export function initSocialFeed() {
    const btnSearch = document.getElementById('btn-feed-search');
    const searchInput = document.getElementById('feed-search-input');
    if (!btnSearch || !searchInput) return;

    btnSearch.addEventListener('click', async () => {
        const term = searchInput.value.trim().toLowerCase();
        if (!term) return;
        const resultsEl = document.getElementById('feed-search-results');
        resultsEl.textContent = 'Searching...';

        try {
            if (!AppState.allUsersCache) {
                // BL-DD-05: search the public profiles projection (displayName +
                // isApproved), not the locked-down users collection.
                const snap = await getDocs(collection(db, 'profiles'));
                AppState.allUsersCache = snap.docs.map(d => normalizeUserDoc({ uid: d.id, ...d.data() }));
            }

            const matches = [];
            AppState.allUsersCache.forEach(data => {
                if (data.uid === AppState.currentUser.uid) return;
                if (!data.isApproved) return;
                const name = (data.displayName || '').toLowerCase();
                if (name.includes(term)) matches.push(data);
            });

            if (!matches.length) {
                resultsEl.textContent = 'No players found. Check the name and try another search.';
                return;
            }

            resultsEl.innerHTML = '';
            matches.forEach(player => {
                const row = document.createElement('div');
                row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid #f1f5f9;';
                row.innerHTML = `
                    <span style="font-weight:600;">${escapeHtml(player.displayName || player.uid)}</span>
                    <button data-uid="${escapeHtml(player.uid)}" class="btn btn-primary btn-sm follow-btn" style="width:auto;margin:0;">Follow</button>
                `;
                row.querySelector('.follow-btn').addEventListener('click', async (e) => {
                    const uid = e.target.dataset.uid;
                    // F-20 (2026-09-10): this used to await an unguarded write
                    // that the rules ALWAYS denied, then set "✓ Following"
                    // regardless — the rejection became an unhandled promise
                    // rejection and the user was told a lie. Follow is a
                    // request now, and a failure says so.
                    try {
                        await requestFollow(uid);
                        e.target.textContent = 'Requested';
                        e.target.disabled = true;
                    } catch (err) {
                        console.error('[Social] Follow request failed:', err);
                        e.target.textContent = 'Failed — retry';
                        return;
                    }
                    loadFollowing();
                    loadFeed();
                });
                resultsEl.appendChild(row);
            });
        } catch (err) {
            resultsEl.textContent = 'Error searching. Try again.';
        }
    });

    loadFollowRequests();
    loadFollowing();
    loadFeed();
}

window.refreshSocialFeed = async () => {
    await loadFollowRequests();
    await loadFollowing();
    await loadFeed();
};

/**
 * F-20: following someone is a data-sharing grant, so it needs their consent.
 * The follower lodges a request on the target's doc; the target approves it in
 * "Follow requests" below, which writes the consent ledger; onFollowerWritten
 * then mirrors the accepted edge into users/{me}/following/{target}, which is
 * what the round fan-out queries (BL-DD-09). The follower never writes that
 * edge directly — the rules require the acceptance to exist first, and after
 * approval the function has already written it.
 * @param {string} targetUid the player being asked
 */
async function requestFollow(targetUid) {
    const myUid = AppState.currentUser.uid;
    await setDoc(doc(db, 'users', targetUid, 'followRequests', myUid), {
        requesterUid: myUid,
        requestedAt: new Date().toISOString()
    });
}

/**
 * F-20: the target's side of the handshake. Writing the followers doc IS the
 * consent — nothing else in the system may write it.
 * @param {string} requesterUid
 */
async function acceptFollowRequest(requesterUid) {
    const myUid = AppState.currentUser.uid;
    await setDoc(doc(db, 'users', myUid, 'followers', requesterUid), {
        acceptedAt: new Date().toISOString()
    });
    await deleteDoc(doc(db, 'users', myUid, 'followRequests', requesterUid));
}

/** F-20: decline — drop the request and grant nothing. */
async function declineFollowRequest(requesterUid) {
    const myUid = AppState.currentUser.uid;
    await deleteDoc(doc(db, 'users', myUid, 'followRequests', requesterUid));
}

/** F-20: pending requests addressed to me, with Approve / Decline. */
async function loadFollowRequests() {
    const listEl = document.getElementById('feed-requests-list');
    const section = document.getElementById('feed-requests-section');
    if (!listEl) return;
    const myUid = AppState.currentUser?.uid;
    if (!myUid) return;
    try {
        const snap = await getDocs(collection(db, 'users', myUid, 'followRequests'));
        listEl.innerHTML = '';
        if (section) section.classList.toggle('hidden', snap.empty);
        if (snap.empty) return;

        for (const d of snap.docs) {
            const uid = d.id;
            const profileSnap = await getDoc(doc(db, 'profiles', uid)); // BL-DD-05: public projection
            const name = profileSnap.exists() ? (profileSnap.data().displayName || uid) : uid;
            const li = document.createElement('li');
            li.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid #f1f5f9;';
            li.innerHTML = `<span>${escapeHtml(name)}</span>
                <span style="display:flex;gap:6px;">
                    <button data-uid="${escapeHtml(uid)}" class="btn btn-primary btn-sm approve-follow-btn" style="width:auto;margin:0;font-size:0.78rem;">Approve</button>
                    <button data-uid="${escapeHtml(uid)}" class="btn btn-secondary btn-sm decline-follow-btn" style="width:auto;margin:0;font-size:0.78rem;">Decline</button>
                </span>`;
            li.querySelector('.approve-follow-btn').addEventListener('click', async (e) => {
                e.target.disabled = true;
                try { await acceptFollowRequest(e.target.dataset.uid); }
                catch (err) { console.error('[Social] Approve failed:', err); e.target.disabled = false; return; }
                loadFollowRequests();
            });
            li.querySelector('.decline-follow-btn').addEventListener('click', async (e) => {
                e.target.disabled = true;
                try { await declineFollowRequest(e.target.dataset.uid); }
                catch (err) { console.error('[Social] Decline failed:', err); e.target.disabled = false; return; }
                loadFollowRequests();
            });
            listEl.appendChild(li);
        }
    } catch (err) {
        console.error('[Social] Failed to load follow requests:', err);
    }
}

export async function unfollowPlayer(targetUid) {
    const myUid = AppState.currentUser.uid;
    // F-20: revoke the consent record first — the follower is allowed to, and
    // onFollowerWritten removes the following edge in response, so the two
    // halves cannot drift apart. Deleting the edge here as well keeps the UI
    // honest immediately rather than waiting on the trigger.
    try {
        await deleteDoc(doc(db, 'users', targetUid, 'followers', myUid));
    } catch (err) {
        console.error('[Social] Failed to revoke follow consent:', err);
    }
    await deleteDoc(doc(db, 'users', myUid, 'following', targetUid));
    loadFollowing();
    loadFeed();
}

async function loadFollowing() {
    try {
        const listEl = document.getElementById('feed-following-list');
        if (!listEl) return;
        const myUid = AppState.currentUser?.uid;
        if (!myUid) return;
        const snap = await getDocs(collection(db, 'users', myUid, 'following'));
        if (listEl) listEl.innerHTML = '';

        if (snap.empty) {
            if (listEl) listEl.innerHTML = '<li style="color:var(--text-muted);">Not following anyone yet.</li>';
            return;
        }

        for (const d of snap.docs) {
            const uid = d.id;
            const userSnap = await getDoc(doc(db, 'profiles', uid)); // BL-DD-05: public projection
            const name = userSnap.exists() ? (userSnap.data().displayName || uid) : uid;
            const li = document.createElement('li');
            li.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid #f1f5f9;';
            li.innerHTML = `<span>${escapeHtml(name)}</span><button data-uid="${escapeHtml(uid)}" class="btn btn-secondary btn-sm unfollow-btn" style="width:auto;margin:0;font-size:0.78rem;">Unfollow</button>`;
            li.querySelector('.unfollow-btn').addEventListener('click', (e) => unfollowPlayer(e.target.dataset.uid));
            if (listEl) listEl.appendChild(li);
        }
    } catch (err) {
        console.error("[Social] Failed to load following:", err);
    }
}

const FEED_PAGE_SIZE = 20;
let feedLoad = 0;

// Reads come from the server, never the offline cache: a cached page can show a
// player who has since revoked consent, and a partial one makes paging skip cards.
async function readFeedPage(user, afterDoc) {
    const constraints = [where('recipientUid', '==', user.uid), orderBy('createdAt', 'desc')];
    if (afterDoc) constraints.push(startAfter(afterDoc));
    constraints.push(limit(FEED_PAGE_SIZE));
    const feed = collection(db, 'feed');
    if (user.isAdmin) return (await getDocsFromServer(query(feed, ...constraints))).docs;

    // Each query names the actor so Firestore can check their current consent.
    const following = await getDocsFromServer(collection(db, 'users', user.uid, 'following'));
    const pages = await Promise.all(following.docs.map(async edge => {
        try {
            return (await getDocsFromServer(query(feed, where('actorUid', '==', edge.id), ...constraints))).docs;
        } catch (err) {
            // Revocation can precede deletion of the mirrored following edge.
            if (err.code !== 'permission-denied') throw err;
            const consent = await getDocFromServer(doc(db, 'users', edge.id, 'followers', user.uid));
            if (consent.exists()) throw err;
            return [];
        }
    }));
    // Match Firestore's descending timestamp and implicit descending document ID
    // across actors, including timestamp ties at the shared page cursor.
    return pages.flat().sort((a, b) => {
        const left = a.get('createdAt');
        const right = b.get('createdAt');
        return right.seconds - left.seconds || right.nanoseconds - left.nanoseconds
            || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
    }).slice(0, FEED_PAGE_SIZE);
}

function feedDash(value) {
    return (value === null || value === undefined || value === '') ? '—' : String(value);
}

function feedDate(value) {
    if (!value) return '';
    const d = value?.toDate ? value.toDate() : new Date(value);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-AU');
}

function buildFeedCard(entry) {
    const card = document.createElement('div');
    card.style.cssText = 'background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;';

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:center;gap:10px;margin-bottom:6px;';

    const avatar = document.createElement('div');
    avatar.style.cssText = 'width:36px;height:36px;border-radius:50%;background:linear-gradient(135deg,#3867d6,#4b7bec);color:white;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:0.9rem;';
    avatar.textContent = (entry.actorDisplayName || '?').charAt(0).toUpperCase();

    const nameBlock = document.createElement('div');
    const nameEl = document.createElement('strong');
    nameEl.textContent = entry.actorDisplayName || 'Unknown';
    const dateEl = document.createElement('span');
    dateEl.style.cssText = 'color:var(--text-muted);font-size:0.8rem;margin-left:8px;';
    dateEl.textContent = feedDate(entry.date);
    nameBlock.appendChild(nameEl);
    nameBlock.appendChild(dateEl);

    header.appendChild(avatar);
    header.appendChild(nameBlock);

    const details = document.createElement('div');
    details.style.cssText = 'font-size:0.88rem;color:#475569;';

    const courseStrong = document.createElement('strong');
    courseStrong.textContent = feedDash(entry.courseName);
    const scoreStrong = document.createElement('strong');
    scoreStrong.textContent = feedDash(entry.adjustedGrossScore);
    // BL-4.09 DECIDED 2026-07-05: differential column DROPPED — it was queried
    // but never computed at fan-out, so it always rendered a dash. The number
    // lives on the WHS tab; reinstate at fan-out if the feed goes social-real.
    details.append('⛳ ', courseStrong, ' ·  Score: ', scoreStrong);

    card.appendChild(header);
    card.appendChild(details);
    return card;
}

async function loadFeed(afterDoc = null) {
    // A refresh or unfollow makes any page still loading out of date.
    const load = ++feedLoad;
    try {
        const feedEl = document.getElementById('feed-activity-list');
        if (!feedEl) return;
        const user = AppState.currentUser;
        if (!user?.uid) return;

        if (!afterDoc) {
            feedEl.innerHTML = '<p style="color:var(--text-muted);">Loading recent activity… Please wait.</p>';
        }

        const docs = await readFeedPage(user, afterDoc);
        if (load !== feedLoad || AppState.currentUser?.uid !== user.uid) return;
        const existingLoadMore = feedEl.querySelector('.feed-load-more-btn');
        if (existingLoadMore) existingLoadMore.remove();

        if (!docs.length) {
            if (!afterDoc) {
                feedEl.innerHTML = '<p style="color:var(--text-muted);">Follow some players to see their recent rounds here.</p>';
            }
            return;
        }

        const lastFeedDoc = docs[docs.length - 1];

        if (!afterDoc) feedEl.innerHTML = '';

        docs.forEach(d => feedEl.appendChild(buildFeedCard(d.data())));

        if (docs.length === FEED_PAGE_SIZE) {
            const loadMoreBtn = document.createElement('button');
            loadMoreBtn.className = 'btn btn-secondary btn-sm feed-load-more-btn';
            loadMoreBtn.style.cssText = 'width:100%;margin-top:8px;';
            loadMoreBtn.textContent = 'Load more';
            loadMoreBtn.addEventListener('click', () => {
                // A second tap before the page arrives would append it twice.
                loadMoreBtn.disabled = true;
                loadFeed(lastFeedDoc);
            });
            feedEl.appendChild(loadMoreBtn);
        }
    } catch (err) {
        console.error("[Social] Failed to load feed:", err);
        if (load !== feedLoad) return;
        const feedEl = document.getElementById('feed-activity-list');
        const loadMoreBtn = feedEl?.querySelector('.feed-load-more-btn');
        if (afterDoc && loadMoreBtn) {
            loadMoreBtn.disabled = false;
            loadMoreBtn.textContent = 'Could not load more. Tap to try again';
            return;
        }
        if (feedEl) feedEl.innerHTML = '<p style="color:var(--danger);">Could not load recent activity. Try again later; if it keeps happening, ask the app administrator for help.</p>';
    }
}
