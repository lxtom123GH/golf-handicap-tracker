import { updateDoc } from 'firebase/firestore';

// Patch individual fields so guest ownership and attestation survive edits.
export function toggleRoundCounting(ref, isCurrentlyNotCounting) {
    return updateDoc(ref, { notCounting: !isCurrentlyNotCounting });
}

export function saveRoundAudio(ref, audioUrl) {
    return updateDoc(ref, { audioUrl });
}

export function saveRoundSummary(ref, aiSummary) {
    return updateDoc(ref, { aiSummary });
}
