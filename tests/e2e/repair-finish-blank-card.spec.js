// Finish lists a card with no scores without inviting you to save it, and still fits the phone.
import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup } from './helpers/emulator.js';

const WEST = 'Keperra – West Course (9 holes)';

async function start(page, guest) {
    const email = throwawayEmail('blank-card');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Display Golfer');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    await page.locator('.tab-btn[data-target="tab-oncourse"]').click();
    await page.locator('#btn-mode-simple').click();
    await page.locator('#btn-round-9').click();
    await page.locator('#oc-course-select').selectOption(WEST);
    await page.locator('#oc-tee-select').selectOption('Blue (Men)');
    await page.locator('#oc-dh-override').fill('10');
    await page.locator('#oc-guest-name').fill(guest);
    await page.locator('#btn-oc-add-guest').click();
    await expect(page.locator('.player-hc-input')).toHaveCount(1);
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 15_000 });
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

test('nobody has scored: Finish lists it and does not invite a save, live and after a reload', async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    const guest = 'W'.repeat(60); // the longest, widest name the box takes
    await start(page, guest);
    const list = page.locator('#oc-finish-unscored');
    for (const reloaded of [false, true]) {
        if (reloaded) await reload(page);
        await open(page, '#btn-oc-finish');
        await expect(list.locator('div')).toHaveText(['No scores entered.', `${guest}: no scores entered.`]);
        for (const [width, height] of SIZES) {
            await page.setViewportSize({ width, height });
            await list.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' })); // clear of sub-pixel edges
            await expect(list).toBeInViewport({ ratio: 1 });
            expect(await list.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
            await testInfo.attach(`list-${width}-${reloaded}`, { body: await page.screenshot(), contentType: 'image/png' });
            const save = page.locator('#btn-oc-save-whs');
            await save.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
            await expect(save).toHaveText('Keep drafts on this phone');
            await expect(page.locator('#oc-save-plan')).toHaveText(
                `No cards will be sent. Draft on this phone only, excluded from scoring and competition: Display Golfer, ${guest}.`
            );
            await expect(save).toBeInViewport({ ratio: 1 });
            await expect(save).toBeEnabled();
        }
        await page.locator('#btn-oc-finish-close').click();
    }
});
