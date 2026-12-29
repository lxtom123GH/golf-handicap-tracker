// Finish lists the holes with no score, fits both phone layouts, and never gets in the way of Save.
import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup, findDocs } from './helpers/emulator.js';

const WEST = 'Keperra – West Course (9 holes)';
const GUEST = 'AlexanderthegreatvanHuygensgardener';

test('the list fits, follows an edit, and leaves Save reachable', async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    const email = throwawayEmail('unscored');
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
    await expect(page.locator('#oc-stat-par')).toHaveValue('35');
    await page.locator('#oc-dh-override').fill('10');
    await page.locator('#oc-guest-name').fill(GUEST);
    await page.locator('#btn-oc-add-guest').click();
    await expect(page.locator('.player-hc-input')).toHaveCount(1);
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 15_000 });

    page.on('dialog', d => d.accept()); // the app asks before you leave a hole nobody scored
    // You miss tee signs 20 and 27; the guest scores the first hole only.
    const cards = page.locator('#oc-group-scores .compact-score-card');
    const mine = cards.filter({ hasNotText: GUEST }), guest = cards.filter({ hasText: GUEST });
    await guest.locator('.btn-grid-plus').dispatchEvent('click'); // a partner's card is folded
    for (let hole = 1; hole <= 9; hole++) {
        if (hole !== 2 && hole !== 9) {
            await mine.locator('.btn-grid-plus').click();
            await expect(mine.locator('.oc-score-value')).toHaveText('1');
        }
        if (hole < 9) {
            await page.locator('#btn-oc-next-hole').click();
            await expect(page.locator('#oc-hole-display')).toHaveText(`Hole ${hole + 19}`); // tee sign
        }
    }
    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-finish').click();

    const list = page.locator('#oc-finish-unscored');
    const theirs = `${GUEST}: no score for holes 20, 21, 22, 23, 24, 25, 26 and 27.`;
    const END = 'Go back to add a score, or keep a draft.';
    await expect(list.locator('div')).toHaveText(['No score for holes 20 and 27.', theirs, END]);

    const save = page.locator('#btn-oc-save-whs');
    for (const [width, height] of [[375, 667], [812, 375]]) {
        await page.setViewportSize({ width, height });
        // Centre it: scrollIntoViewIfNeeded can stop a fraction of a pixel short of the edge.
        await list.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await expect(list).toBeInViewport({ ratio: 1 });
        const box = await list.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(await list.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
        await testInfo.attach(`list-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
        await save.scrollIntoViewIfNeeded();
        await expect(save).toBeInViewport({ ratio: 1 });
        await save.click({ trial: true }); // nothing covers it
    }

    await page.setViewportSize({ width: 375, height: 667 });
    await page.locator('#btn-oc-edit-review').click();
    await page.locator('#oc-detailed-tbody tr').nth(1).click();
    await page.evaluate(() => window.adjustEditorField('score', 4));
    await page.locator('#btn-editor-save').click();
    await page.locator('#btn-detailed-done').click();
    await expect(list.locator('div')).toHaveText(['No score for hole 27.', theirs, END]);

    await save.dispatchEvent('click'); // tapping it is checked above; WebKit's smooth scroll never settles here
    await expect(page.locator('#locker-room-msg')).toHaveText('Draft kept on this phone', { timeout: 30_000 });
    const [user] = await findDocs('users', 'email', email);
    expect(await findDocs('whs_rounds', 'uid', user._id)).toHaveLength(0);
    await page.locator('#btn-post-home').click();
    await expect(page.getByRole('button', { name: 'Reopen draft' })).toHaveCount(2);
});
