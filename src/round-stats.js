// ==========================================
// round-stats.js — putts / GIR / fairways totals: "untracked" is not zero
// ==========================================
//
// Pure: no DOM, no Firebase.
//
// Cross-review 17 Dec (#187): the manual "log a past round" form already saves
// null for a blank box, so a stored 0 there is a real zero. The On Course save
// did not: it started every total at 0, so a Simple-mode golfer who only typed
// scores saved stats {putts: 0, gir: 0, fwy: 0} and the coach's averages were
// dragged towards "0.0 putts". Both halves live here: the writer saves null for
// a stat no hole recorded, and the reader drops the zeros older live rounds
// were saved with.

import { derivedGir, girOf, fairwayHit } from './play-mode.js';

const isCount = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * Totals for a live round's saved `stats`. A stat is null unless at least one
 * hole recorded it:
 *  - putts: some hole has at least one putt. The hole editor writes its
 *    default `putts: 0` back on every save, so a 0 on its own proves nothing
 *    (and no one takes 0 putts over a round).
 *  - GIR: a scored hole has putts it can be worked out from, or a GIR the
 *    player marked as hit. A stored `false` alone is the editor's default.
 *  - fairways: a par 4/5 carries a fairway answer (`.fwy`, or the old
 *    `.fir`). Only the card's toggle, the editor's toggle and a detailed
 *    round's lie write it, so `false` there is a real miss.
 * A player who marks only the hits and hits none is indistinguishable from
 * one who never tracked that stat; the round saves null, which leaves the
 * average alone rather than pulling it to zero.
 *
 * @param {Object<string, object>|undefined} simpleStats - per-hole stats.
 * @param {Object<string, number>|undefined} scores - per-hole gross.
 * @param {(hole: number) => number} parOf - par of a course-hole number.
 * @returns {{putts: number|null, gir: number|null, fwy: number|null}}
 */
export function liveRoundStats(simpleStats, scores, parOf) {
    let putts = 0, gir = 0, fwy = 0;
    let puttsKnown = false, girKnown = false, fwyKnown = false;
    for (const h in simpleStats || {}) {
        const st = simpleStats[h] || {};
        const par = parOf(Number(h));
        const gross = scores?.[h] || 0;
        if (isCount(st.putts)) putts += st.putts;
        if (isCount(st.putts) && st.putts > 0) puttsKnown = true;
        if (Number(gross) > 0 && (st.gir === true || derivedGir({ par, gross, putts: st.putts }) !== null)) {
            girKnown = true;
        }
        if (girOf({ par, gross, putts: st.putts, stored: st.gir })) gir += 1;
        if (Number(par) >= 4 && (typeof st.fwy === 'boolean' || typeof st.fir === 'boolean')) fwyKnown = true;
        if (fairwayHit(st, par)) fwy += 1;
    }
    return { putts: puttsKnown ? putts : null, gir: girKnown ? gir : null, fwy: fwyKnown ? fwy : null };
}

/** A stored count, or null. '6' → 6 (old CSV rows); '6/14', '', null → null. */
function storedCount(value) {
    const n = typeof value === 'string' && value.trim() ? Number(value) : value;
    return isCount(n) ? n : null;
}

/**
 * A saved round's stats for averaging, scaled to eighteen holes, with
 * untracked stats as null.
 *
 * - Live rounds saved before liveRoundStats wrote every untracked total as 0.
 *   A live round reading exactly 0 putts, 0 GIR and 0 fairways is that write,
 *   not a round (no one takes 0 putts over a round), so all three are null.
 * - A nine is doubled, so it averages against the "/18" and "/14" labels
 *   instead of halving them (the same 18/holes scaling as insights.js).
 *
 * @param {object} round - a whs_rounds document.
 * @returns {{putts: number|null, gir: number|null, fwy: number|null}}
 */
export function statsPer18(round) {
    const s = round?.stats || {};
    const raw = { putts: storedCount(s.putts), gir: storedCount(s.gir), fwy: storedCount(s.fwy) };
    if (round?.isLiveTracked && raw.putts === 0 && raw.gir === 0 && raw.fwy === 0) {
        return { putts: null, gir: null, fwy: null };
    }
    const scale = round?.holesPlayed === 9 ? 2 : 1;
    const per18 = (v) => (v === null ? null : v * scale);
    return { putts: per18(raw.putts), gir: per18(raw.gir), fwy: per18(raw.fwy) };
}
