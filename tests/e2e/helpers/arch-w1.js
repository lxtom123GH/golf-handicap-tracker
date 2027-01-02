import { expect } from '@playwright/test';
import { findDocs, registerAndVerifySignup, seedPreapprovedEmail, throwawayEmail } from './emulator.js';

export const KEY = 'golf_round_state';

/** A new approved golfer, signed in through the real screen. Returns the uid. */
export async function signUp(page) {
    const email = throwawayEmail('w1');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Alex Synthetic');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    return (await findDocs('users', 'email', email))[0]._id;
}

let rounds = 0;
/**
 * Resume a nine from the snapshot format persistence.js writes. `gross` scores
 * every hole for the golfer; the guest starts blank. Returns the round id.
 */
export async function resumeRound(page, uid, { mode = 'simple', gross = 0, dailyHandicap = 7, guest = true, hole = 1, shots = [], playMode = 'off' } = {}) {
    const roundId = `round_${Date.now()}_${++rounds}`;
    await page.evaluate(([key, snapshot, playMode]) => {
        localStorage.setItem(key, JSON.stringify(snapshot));
        // The player's own Play mode choice: 'off' shows the card, not the map.
        localStorage.setItem('golf.playMode', playMode);
    }, [KEY, {
        activeRoundId: roundId, roundOwnerUid: uid, currentLiveCompId: null, currentLiveCompRules: [],
        currentRoundCourseName: 'Keperra – West Course (9 holes)', currentRoundTee: 'Blue (Men)',
        currentRoundRatings: { rating: 35, slope: 131, par: 35, counting: true },
        currentCoursePars: [4, 4, 4, 4, 5, 4, 3, 4, 3], currentRoundHoles: 9, currentHole: hole,
        currentRoundStartHole: 1, currentTrackingMode: mode, currentRoundDate: '2026-09-01',
        currentShotData: {}, currentHoleShots: shots.map(s => ({ uid, roundId, timestamp: new Date().toISOString(), ...s })),
        liveRoundGroups: [[uid, 'Alex Synthetic'], ...(guest ? [[`guest_${uid}`, 'Kit Guest']] : [])].map(([id, name], i) => ({
            uid: id, name, ...(i ? { isGuest: true } : {}), dailyHandicap, dailyHandicapHoles: 9,
            scores: i ? {} : gross ? Object.fromEntries(Array.from({ length: 9 }, (_, h) => [h + 1, gross]))
                : shots.length ? { [hole]: shots.length } : {},
            simpleStats: {}, compStats: {},
        })),
    }, playMode]);
    await page.reload();
    await expect(page.locator('#oc-group-scores .btn-grid-plus')).toHaveCount(guest ? 2 : 1, { timeout: 20_000 });
    return roundId;
}

export const snapshot = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), KEY);
export const cardScores = page => page.locator('#oc-group-scores .oc-score-value').evaluateAll(els => els.map(el => Number(el.textContent)));
