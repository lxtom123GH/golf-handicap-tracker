// Review says which length its adjusted score is for, follows a change at Finish, and matches
// the stored row in both directions.
import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup, findDocs } from './helpers/emulator.js';

const WEST = 'Keperra – West Course (9 holes)';

async function start(page, holes, dailyHandicap) {
    const email = throwawayEmail('review-length');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Display Golfer');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    await page.locator('.tab-btn[data-target="tab-oncourse"]').click();
    await page.locator('#btn-mode-simple').click();
    await page.locator(`#btn-round-${holes}`).click();
    const course = holes === 9 ? WEST
        : await page.locator('#oc-course-select option', { hasText: 'Old + North' }).first().getAttribute('value');
    await page.locator('#oc-course-select').selectOption(course);
    await page.locator('#oc-tee-select').selectOption('Blue (Men)');
    await page.locator('#oc-dh-override').fill(dailyHandicap);
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 15_000 });
    return email;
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

async function reload(page) {
    await page.reload({ waitUntil: 'load' });
    await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 20_000 });
}

const SIZES = [[375, 667], [812, 375]];

for (const { holes, dh, own, other, changed } of [
    { holes: 18, dh: '0', own: '72', other: '9', changed: '18' },
    { holes: 9, dh: '10', own: '49', other: '18', changed: '56' },
]) {
    for (const reloaded of [false, true]) {
        test(`a complete ${holes} with ${other} chosen${reloaded ? ' after a reload' : ''}: Review follows the choice and the draft keeps the original scores`, async ({ page }, testInfo) => {
            test.setTimeout(150_000);
            const email = await start(page, holes, dh);
            const pars = await page.evaluate(() => JSON.parse(localStorage.getItem('golf_round_state')).currentCoursePars);
            await play(page, holes === 9 ? [12, 5, 6, 8, 5, 6, 7, 4, 3] : pars);
            if (reloaded) await reload(page);
            const note = page.locator('.review-ags-length');
            const review = async (figure, length, shot) => {
                await open(page, '#btn-oc-review-round');
                await expect(page.locator('#review-content .card > div:nth-child(2) > div:last-child > div:last-child')).toHaveText(figure);
                await expect(note).toHaveText(`Adjusted score: ${figure} if saved as ${length} holes.`);
                for (const [width, height] of shot ? SIZES : []) {
                    await page.setViewportSize({ width, height });
                    await note.scrollIntoViewIfNeeded();
                    await expect(note).toBeInViewport({ ratio: 1 });
                    expect(await page.locator('#review-content').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
                    await testInfo.attach(`review-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
                }
                await page.locator('#btn-review-finished').click();
            };
            await review(own, holes);
            await open(page, '#btn-oc-finish');
            await page.locator('#btn-oc-finish-close').click();
            await review(own, holes);
            await open(page, '#btn-oc-finish');
            await expect(page.locator('#oc-finish-holes')).toHaveValue(String(holes));
            await page.locator('#oc-finish-holes').selectOption(other);
            await page.locator('#btn-oc-finish-close').click();
            await review(changed, other, !reloaded);
            await open(page, '#btn-oc-finish');
            await page.locator('#oc-finish-holes').selectOption(other);
            await expect(page.locator('#oc-save-plan')).toContainText('Draft on this phone only');
            await page.locator('#btn-oc-save-whs').dispatchEvent('click');
            await expect(page.locator('#locker-room-msg')).toHaveText('Draft kept on this phone');
            const [owner] = await findDocs('users', 'email', email);
            expect(await findDocs('whs_rounds', 'uid', owner._id)).toEqual([]);
            await page.locator('#btn-post-home').click();
            await page.getByText('Reopen draft', { exact: true }).click();
            await expect(page.locator('#oncourse-hub')).toBeVisible();
            await open(page, '#btn-oc-finish');
            await expect(page.locator('#oc-finish-holes')).toHaveValue(String(holes));
            await page.locator('#btn-oc-save-whs').dispatchEvent('click'); // WebKit's smooth scroll may not settle
            await expect(page.locator('#locker-room-msg')).toHaveText('Round Saved Successfully', { timeout: 30_000 });
            const [user] = await findDocs('users', 'email', email);
            const [round] = await findDocs('whs_rounds', 'uid', user._id);
            expect(String(round.adjustedGross)).toBe(own);
            expect(round.holeScores.map(r => r.gross)).toEqual(holes === 9 ? [12, 5, 6, 8, 5, 6, 7, 4, 3] : pars);
        });
    }
}
