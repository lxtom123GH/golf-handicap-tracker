// Marking a guest while you sit out: Finish must sum up the guest's card, and say so.
// It used to show 0 shots and 0 points.
import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup } from './helpers/emulator.js';

const WEST = 'Keperra – West Course (9 holes)';

async function setUp(page, mode) {
    const email = throwawayEmail('guest-only');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Display Golfer');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    await page.locator('.tab-btn[data-target="tab-oncourse"]').click();
    await page.locator(`#btn-mode-${mode}`).click();
    await page.locator('#btn-round-9').click();
    await page.locator('#oc-course-select').selectOption(WEST);
    await page.locator('#oc-tee-select').selectOption('Blue (Men)');
    await expect(page.locator('#oc-stat-par')).toHaveValue('35');
    // Remove yourself: the one way to start a round you are not in.
    await page.locator('#oc-player-select').selectOption({ label: 'Display Golfer' });
    await page.locator('#btn-oc-add-player').click();
    await page.locator('.remove-player-btn').click();
}

async function addGuest(page, name, dailyHandicap) {
    await page.locator('#oc-guest-name').fill(name);
    await page.locator('#btn-oc-add-guest').click();
    const box = page.locator('.player-hc-input');
    await expect(box).toHaveCount(1);
    if (dailyHandicap) { await box.fill(dailyHandicap); await box.blur(); }
}

async function start(page) {
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 15_000 });
}

async function play(page, scores) {
    const card = page.locator('#oc-group-scores .compact-score-card').first();
    for (const [i, score] of scores.entries()) {
        for (let n = 0; n < score; n++) await card.locator('.btn-grid-plus').click();
        await expect(card.locator('.oc-score-value')).toHaveText(String(score));
        if (i < scores.length - 1) await page.locator('#btn-oc-next-hole').click();
    }
}

async function open(page, button) {
    await page.locator('#btn-oc-more').click();
    await page.locator(button).click();
}

for (const [dh, points, reason] of [['', '—', 'Gross only: no Daily Handicap.'], ['10', '15', null]]) {
    test(`guest Jim alone, Daily Handicap ${dh || 'blank'}: Finish shows his totals`, async ({ page }, testInfo) => {
        test.setTimeout(120_000);
        await setUp(page, 'simple');
        await addGuest(page, 'Jim', dh);
        await start(page);
        await play(page, [6, 5, 5, 7, 6, 4, 5, 6, 4]); // 48
        await open(page, '#btn-oc-finish');
        await expect(page.locator('#oc-finish-modal')).toBeVisible();
        await testInfo.attach('finish', { body: await page.screenshot(), contentType: 'image/png' });
        await expect(page.locator('#sum-total-shots')).toHaveText('48');
        await expect(page.locator('#sum-total-points')).toHaveText(points);
        await expect(page.locator('.sum-player-note')).toHaveText('Summary for Jim');
        await expect(page.locator('.sum-points-note')).toHaveCount(reason ? 1 : 0);
        if (reason) await expect(page.locator('.sum-points-note')).toHaveText(reason);
    });
}

test('a long guest name wraps on Review and Finish at 375px', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await setUp(page, 'simple');
    const name = 'AlexanderthegreatvanHuygensgardener';
    await addGuest(page, name, '10');
    await start(page);
    await open(page, '#btn-oc-review-round');
    const card = page.locator('#review-content .card');
    await expect(card).toContainText(name);
    await testInfo.attach('review', { body: await page.screenshot(), contentType: 'image/png' });
    const fits = selector => page.locator(selector).evaluate(el => el.scrollWidth <= el.clientWidth);
    expect(await fits('#review-content')).toBe(true);
    const [box, badge] = [await card.boundingBox(), await card.getByText('DH: 10').boundingBox()];
    expect(badge.x + badge.width).toBeLessThanOrEqual(box.x + box.width);
    expect(badge.height).toBeLessThan(30); // the badge stays on one line
    await page.locator('#btn-review-finished').click();
    await open(page, '#btn-oc-finish');
    await expect(page.locator('.sum-player-note')).toHaveText(`Summary for ${name}`);
    expect(await fits('#oc-review-summary-container')).toBe(true);
});
