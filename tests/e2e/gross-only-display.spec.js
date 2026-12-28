// With no Daily Handicap there are no points and no adjusted score, so Review and
// Finish show a dash. They used to show 0 points and AGS 53 for a gross 48.
import { test, expect } from '@playwright/test';
import {
    seedPreapprovedEmail, seedHandicapByEmail, throwawayEmail, findDocs, registerAndVerifySignup,
} from './helpers/emulator.js';

const WEST = 'Keperra – West Course (9 holes)';
const SCORES = [6, 5, 5, 7, 6, 4, 5, 6, 4]; // 48
const REASON = 'Gross only: no Daily Handicap.';

async function playWest(page, { index = null, category = null }) {
    const email = throwawayEmail('gross-only');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Gross Golfer');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    if (index !== null) await seedHandicapByEmail(email, index);
    await page.locator('.tab-btn[data-target="tab-oncourse"]').click();
    await page.locator('#btn-mode-simple').click();
    await page.locator('#btn-round-9').click();
    await page.locator('#oc-course-select').selectOption(WEST);
    await page.locator('#oc-tee-select').selectOption('Blue (Men)');
    if (category) await page.locator('#oc-handicap-category').selectOption(category);
    await expect(page.locator('#oc-dh-value')).toHaveText(category ? '10' : '—');
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 15_000 });

    const card = page.locator('#oc-group-scores .compact-score-card').first();
    for (const [i, score] of SCORES.entries()) {
        for (let n = 0; n < score; n++) await card.locator('.btn-grid-plus').click();
        await expect(card.locator('.oc-score-value')).toHaveText(String(score));
        if (i < 8) await page.locator('#btn-oc-next-hole').click();
    }
    return email;
}

async function readScreens(page, testInfo) {
    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-review-round').click();
    const review = page.locator('#review-content .card');
    await expect(review).toHaveCount(1);
    const [gross, pts, ags] = await review.locator(':scope > div:nth-child(2) > div > div:last-child').allInnerTexts();
    const reviewText = await review.innerText();
    await testInfo.attach('review', { body: await page.screenshot(), contentType: 'image/png' });
    await page.locator('#btn-review-finished').click();
    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-finish').click();
    await expect(page.locator('#oc-finish-modal')).toBeVisible();
    await testInfo.attach('finish', { body: await page.screenshot(), contentType: 'image/png' });
    return {
        gross, pts, ags, reviewText,
        shots: (await page.locator('#sum-total-shots').innerText()).trim(),
        points: (await page.locator('#sum-total-points').innerText()).trim(),
    };
}

async function savedRow(page, email) {
    await page.locator('#btn-oc-save-whs').click();
    await expect(page.locator('#locker-room-msg')).toHaveText('Round Saved Successfully', { timeout: 30_000 });
    const [user] = await findDocs('users', 'email', email);
    const rows = await findDocs('whs_rounds', 'uid', user._id);
    expect(rows).toHaveLength(1);
    return rows[0];
}

for (const [name, golfer] of [
    ['no index', {}],
    ['an index but no handicap category', { index: 18 }],
]) {
    test(`${name}: Review and Finish show a dash, and the stored round is gross only`, async ({ page }, testInfo) => {
        test.setTimeout(120_000);
        const email = await playWest(page, golfer);
        const s = await readScreens(page, testInfo);
        expect({ ...s, reviewText: undefined }).toEqual({ gross: '48', pts: '—', ags: '—', shots: '48', points: '—' });
        expect(s.reviewText).toContain(REASON);
        await expect(page.locator('.sum-points-note')).toHaveText(REASON);
        await expect(page.locator('.sum-points-note')).toBeInViewport();
        const row = await savedRow(page, email);
        expect(row).toMatchObject({ totalGross: 48, adjustedGross: 48, notCounting: true });
        expect(row.totalStableford ?? null).toBeNull();
    });
}

test('control: with a Daily Handicap the real figures show and are stored', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const email = await playWest(page, { index: 18, category: 'men' });
    const s = await readScreens(page, testInfo);
    expect({ ...s, reviewText: undefined }).toEqual({ gross: '48', pts: '15', ags: '48', shots: '48', points: '15' });
    expect(s.reviewText).not.toContain('Gross only');
    expect(await savedRow(page, email)).toMatchObject({ totalGross: 48, adjustedGross: 48, totalStableford: 15, notCounting: false });
});
