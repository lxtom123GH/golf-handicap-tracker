import { isGuestId } from './guests.js';
import { cardSideGame } from './side-games.js';
import { parseLocalDate } from './dates.js';
import { serverTimestamp } from 'firebase/firestore';

// Helper for defensive serialization: deep clone & strip non-serializable objects (DOM/Functions)
export const safeSerialize = (obj) => {
    try {
        return JSON.parse(JSON.stringify(obj, (key, value) => {
            if ((typeof HTMLElement !== 'undefined' && value instanceof HTMLElement) || (value && typeof value === 'object' && value.nodeType)) return undefined;
            if (typeof value === 'undefined') return null;
            return value;
        }));
    } catch (e) {
        console.warn("Serialization warning:", e);
        return null;
    }
};

export function buildOnCourseRound({
    p, myUid, holeScores, sideGameData, courseName, trackingMode, roundDate,
    cr, sr, par, pHoles, adjustedGross, counting, notCountingReason,
    totalGross, totalStableford, blockedReason, sumPutts, sumGIR, sumFwy,
}) {
    const payload = safeSerialize({
        uid: p.uid,
        holeScores,
        ...cardSideGame(p.uid, sideGameData),
        course: courseName + ` (${pHoles}H)`,
        courseName: courseName,
        rating: cr,
        slope: sr,
        par: par,
        adjustedGross: adjustedGross,
        notCounting: !counting || !!notCountingReason,
        notCountingReason: notCountingReason || null,
        totalGross: totalGross,
        totalScore: totalGross,
        totalStableford: blockedReason ? null : totalStableford,
        dailyHandicap: p.dailyHandicap,
        isLiveTracked: true,
        liveRoundsMode: trackingMode,
        // 9 or 18 — drives the WHS 9→18 expected-score scaling in
        // calculateIndex (BL-UX-07). The rating/slope above are true
        // 9-hole values when a nine was played.
        holesPlayed: pHoles,
        stats: { putts: sumPutts, gir: sumGIR, fwy: sumFwy },
        totalPutts: sumPutts
    });
    // Inject date AFTER serialization to preserve sentinel/Date object.
    // The picked day becomes LOCAL midnight (F-7): new Date('2026-09-11')
    // is UTC midnight, which renders back as the previous day west of
    // Greenwich and as 10am here.
    payload.date = parseLocalDate(roundDate) || serverTimestamp();

    // The rules require this key for owned guests and forbid it for registered players.
    if (isGuestId(p.uid)) payload.guestOwnerUid = myUid;
    return payload;
}
