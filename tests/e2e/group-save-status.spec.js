import { test, expect } from '@playwright/test';
import { findDocs, registerAndVerifySignup, seedPreapprovedEmail, throwawayEmail, writeDocFields } from './helpers/emulator.js';

test('a refused proposal does not make the next stored card a failure', async ({ page }) => {
    const email = throwawayEmail('group');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Alex');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    const [{ _id: uid }] = await findDocs('users', 'email', email);
    await writeDocFields('competitions/' + uid, { name: 'Cup', ownerId: uid, rules: [], visibility: 'public' });

    // Resume a scored nine. With no Daily Handicap Bob's gross of 207
    // reaches the real rules unchanged. All three competition rows are valid.
    await page.evaluate(uid => {
        localStorage.setItem('golf_round_state', JSON.stringify({
            activeRoundId: 'round_' + uid, roundOwnerUid: uid, currentLiveCompId: uid, currentLiveCompRules: [],
            currentRoundCourseName: 'Keperra – West Course (9 holes)', currentRoundTee: 'Blue (Men)',
            currentRoundRatings: { rating: 35, slope: 131, par: 35, counting: true },
            currentCoursePars: [4, 4, 3, 4, 4, 4, 3, 5, 4], currentRoundHoles: 9, currentHole: 9,
            currentRoundStartHole: 1, currentTrackingMode: 'simple', currentRoundDate: '2026-09-01',
            currentHoleShots: [], liveRoundGroups: ['Alex', 'Bob', 'Cara'].map((name, i) => ({
                name, uid: i ? uid + i : uid, dailyHandicap: i === 1 ? null : 7, dailyHandicapHoles: 9,
                scores: Object.fromEntries(Array.from({ length: 9 }, (_, h) => [h + 1, i === 1 ? 23 : 4])),
                simpleStats: {}, compStats: {},
            })),
        }));
    }, uid);
    await page.reload();
    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-finish').click();
    await page.locator('#btn-oc-save-whs').dispatchEvent('click');

    await expect.poll(async () => (await findDocs('comp_rounds', 'compId', uid)).length).toBe(3);
    expect(await findDocs('whs_rounds', 'uid', uid)).toHaveLength(1);
    expect(await findDocs('pending_rounds', 'markerUid', uid)).toMatchObject([{ playerName: 'Cara' }]);
    const locker = page.locator('#oc-locker-room');
    await expect(locker).toContainText("Could not save Bob's card for approval");
    await expect(locker).not.toContainText(/could not save [^.]*Cara|Bob[^.]*sent to them/i);
    await expect(locker).toContainText(/Cara's card (for approval not confirmed|saved)/);
});
