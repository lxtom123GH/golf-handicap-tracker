export const LAST_CLOSED_KEY = 'golf_last_closed_round';

// F-13 can recover a lost snapshot. Only an explicit close retires the
// in-memory card, even if a new snapshot has already replaced the old one.
export function roundIsOpen(roundId) {
    if (!roundId) return false;
    try { return localStorage.getItem(LAST_CLOSED_KEY) !== roundId; }
    catch { return true; } // Save must still work with storage disabled.
}
