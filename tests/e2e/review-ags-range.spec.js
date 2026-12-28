// Review shows a dash and the reason for an adjusted score the database would refuse (outside 1 to 200).
import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup } from './helpers/emulator.js';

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

for (const { name, holes, dh, gross, own, other } of [
    { name: 'Keperra Old + North, 3 on every hole', holes: 18, dh: '0', gross: 3, own: '54', other: '9' },
    { name: 'Keperra West, 23 on every hole', holes: 9, dh: '10', gross: 23, own: '63', other: '18' },
]) {
    for (const reloaded of [false, true]) {
        test(`${name}, ${other} chosen${reloaded ? ' after a reload' : ''}: a dash and the reason`, async ({ page }, testInfo) => {
            test.setTimeout(150_000);
            await start(page, holes, dh);
            await play(page, Array(holes).fill(gross));
            if (reloaded) await reload(page);
            const figure = page.locator('#review-content .card > div:nth-child(2) > div:last-child > div:last-child');
            await open(page, '#btn-oc-review-round');
            await expect(figure).toHaveText(own);
            await expect(page.locator('.review-ags-length')).toHaveText(`Adjusted score: ${own} if saved as ${holes} holes.`);
            await page.locator('#btn-review-finished').click();
            await open(page, '#btn-oc-finish');
            await page.locator('#oc-finish-holes').selectOption(other);
            await page.locator('#btn-oc-finish-close').click();
            await open(page, '#btn-oc-review-round');
            await expect(figure).toHaveText('—');
            await expect(page.locator('.review-ags-length')).toHaveCount(0);
            const note = page.locator('.review-ags-range');
            await expect(note).toHaveText(`No adjusted score if saved as ${other} holes: it must be from 1 to 200.`);
            for (const [width, height] of SIZES) {
                await page.setViewportSize({ width, height });
                await note.scrollIntoViewIfNeeded();
                await expect(note).toBeInViewport({ ratio: 1 });
                expect(await page.locator('#review-content').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
                await testInfo.attach(`review-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
            }
        });
    }
}
