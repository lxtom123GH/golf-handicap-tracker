import { doc, runTransaction } from 'firebase/firestore';

// One counter per normalized row per file. Two identical rounds in one file
// retain separate slots, even when a retry reorders the other rows.
export function createCsvImporter(db) {
    const counts = new Map();
    return async round => {
        const { uid, date, course, holes, adjustedGross, rating, slope, notCounting } = round;
        const key = JSON.stringify([uid, date, course, holes, adjustedGross, rating, slope, notCounting]);
        const occurrence = (counts.get(key) || 0) + 1;
        counts.set(key, occurrence);
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
        const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
        const ref = doc(db, 'whs_rounds', `csv_${hash}_${occurrence}`);
        return runTransaction(db, async tx => {
            if ((await tx.get(ref)).exists()) return false;
            tx.set(ref, round);
            return true;
        });
    };
}
