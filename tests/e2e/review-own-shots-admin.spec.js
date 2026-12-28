// Review lists only the signed-in golfer's own shots, for an admin too.
import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup, findDocs, patchDocFields, writeDocFields } from './helpers/emulator.js';

test('an admin sees their own shots in Review, not a playing partner\'s', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const email = throwawayEmail('own-shots');
    await seedPreapprovedEmail(email);
    // A registered golfer the admin can add to the card.
    const pat = `pat-${Date.now()}`, patName = `Pat ${Date.now()}`;
    await writeDocFields(`users/${pat}`, { uid: pat, displayName: patName, email: `${pat}@test.local`,
        isApproved: true, isAdmin: false, isCoach: false, coaches: [] });
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Admin Golfer');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    const [me] = await findDocs('users', 'email', email);
    await patchDocFields(`users/${me._id}`, { isAdmin: true });
    await page.reload();
    await expect(page.locator('#tab-btn-admin')).toBeVisible({ timeout: 20_000 });
    await page.locator('.tab-btn[data-target="tab-oncourse"]').click();
    await page.locator('#btn-mode-simple').click();
    await page.locator('#btn-round-9').click();
    await page.locator('#oc-course-select').selectOption('Keperra – West Course (9 holes)');
    await page.locator('#oc-tee-select').selectOption('Blue (Men)');
    await page.locator('#oc-dh-override').fill('10');
    for (const name of ['Admin Golfer', patName]) {
        const option = page.locator('#oc-player-select option', { hasText: name }).first();
        await expect(option).toBeAttached({ timeout: 15_000 });
        await page.locator('#oc-player-select').selectOption(await option.getAttribute('value'));
        await page.locator('#btn-oc-add-player').click();
    }
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#oc-group-scores .compact-score-card')).toHaveCount(2);

    const roundId = await page.evaluate(() => JSON.parse(localStorage.getItem('golf_round_state')).activeRoundId);
    const shot = (uid, club) => ({ uid, roundId, hole: 1, shotNumber: 1, club, outcome: 'Fairway' });
    await writeDocFields(`shots/own-${roundId}`, shot(me._id, 'OwnWedge'));
    await writeDocFields(`shots/pat-${roundId}`, shot(pat, 'PatDriver'));

    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-review-round').click();
    await expect(page.locator('#review-content .card')).toHaveCount(2);
    await testInfo.attach('review', { body: await page.screenshot(), contentType: 'image/png' });
    await expect(page.locator('#review-content')).toContainText('OwnWedge');
    await expect(page.locator('#review-content')).not.toContainText('PatDriver');
});
