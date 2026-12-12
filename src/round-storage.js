export const GOLF_APP_STATE_KEY = 'golf_round_state';
export const LAST_CLOSED_KEY = 'golf_last_closed_round';

// F-13 can recover a lost snapshot. Only an explicit close retires the
// in-memory card, even if a new snapshot has already replaced the old one.
export function roundIsOpen(roundId) {
    if (!roundId) return false;
    try { return localStorage.getItem(LAST_CLOSED_KEY) !== roundId; }
    catch { return true; } // Save must still work with storage disabled.
}

// Settings may have opened in a different tab before the round began.
export function storedRoundIncludes(uid) {
    try {
        const card = JSON.parse(localStorage.getItem(GOLF_APP_STATE_KEY));
        return roundIsOpen(card?.activeRoundId) && card.liveRoundGroups?.some(p => p.uid === uid);
    } catch { return false; } // The in-memory roster is still checked.
}
