// Review must never show an adjusted score that Save would not store. On a part-played
// card that depends on the 9/18 choice at Finish, so Review shows a dash and says why.
import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup, findDocs } from './helpers/emulator.js';

const REASON = 'No adjusted score yet: it depends on the holes you confirm at Finish.';

async function start18(page) {
    const email = throwawayEmail('part-played');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Display Golfer');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    await page.locator('.tab-btn[data-target="tab-oncourse"]').click();
    await page.locator('#btn-mode-simple').click();
    await page.locator('#btn-round-18').click();
    const course = page.locator('#oc-course-select option', { hasText: 'Old + North' }).first();
    await page.locator('#oc-course-select').selectOption(await course.getAttribute('value'));
    await page.locator('#oc-tee-select').selectOption('Blue (Men)');
    await page.locator('#oc-dh-override').fill('0');
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 15_000 });
    return email;
}

/** Score the first `count` holes in par. */
async function playPars(page, count) {
    const pars = await page.evaluate(() => JSON.parse(localStorage.getItem('golf_round_state')).currentCoursePars);
    const card = page.locator('#oc-group-scores .compact-score-card').first();
    for (let i = 0; i < count; i++) {
        for (let n = 0; n < pars[i]; n++) await card.locator('.btn-grid-plus').click();
        await expect(card.locator('.oc-score-value')).toHaveText(String(pars[i]));
        if (i < count - 1) await page.locator('#btn-oc-next-hole').click();
    }
}

async function open(page, button) {
    await page.locator('#btn-oc-more').click();
    await page.locator(button).click();
}

for (const [holes, choice, stored] of [[9, '9', 36], [14, '18', 72]]) {
    test(`${holes} of 18 holes: Review does not show a figure Save would not store`, async ({ page }, testInfo) => {
        test.setTimeout(150_000);
        const email = await start18(page);
        await playPars(page, holes);
        const ags = page.locator('#review-content .card > div:nth-child(2) > div:last-child > div:last-child');
        const check = async when => {
            await open(page, '#btn-oc-review-round');
            await expect(ags).toBeVisible();
            await testInfo.attach(when, { body: await page.screenshot(), contentType: 'image/png' });
            await expect.soft(ags).toHaveText('—');
            await expect.soft(page.locator('.review-ags-note')).toHaveText(REASON);
            await page.locator('#btn-review-finished').click();
        };
        await check('before reload');
        await page.reload();
        await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 20_000 });
        await check('after reload');
        await open(page, '#btn-oc-finish');
        await expect(page.locator('#oc-finish-holes')).toHaveValue(choice);
        if (holes === 14) {
            await expect(page.locator('#oc-save-plan')).toContainText('Draft on this phone only');
            await page.locator('#btn-oc-save-whs').click();
            await expect(page.locator('#locker-room-msg')).toHaveText('Draft kept on this phone');
            const [user] = await findDocs('users', 'email', email);
            expect(await findDocs('whs_rounds', 'uid', user._id)).toHaveLength(0);
            await page.locator('#btn-post-home').click();
            await page.getByText('Reopen draft', { exact: true }).click();
            await expect(page.locator('#oncourse-hub')).toBeVisible();
            const round = await page.evaluate(() => JSON.parse(localStorage.golf_round_state));
            expect(Object.values(round.liveRoundGroups[0].scores)).toEqual(round.currentCoursePars.slice(0, 14));
            for (const par of round.currentCoursePars.slice(14)) {
                await page.locator('#btn-oc-next-hole').click();
                for (let i = 0; i < par; i++) await page.locator('#oc-group-scores .btn-grid-plus').first().click();
            }
            await open(page, '#btn-oc-finish');
        }
        await page.locator('#btn-oc-save-whs').click();
        await expect(page.locator('#locker-room-msg')).toHaveText('Round Saved Successfully', { timeout: 30_000 });
        const [user] = await findDocs('users', 'email', email);
        const [round] = await findDocs('whs_rounds', 'uid', user._id);
        expect(round.adjustedGross).toBe(stored);
    });
}
