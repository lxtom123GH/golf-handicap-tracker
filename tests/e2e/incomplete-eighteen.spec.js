// A new 18 with holes not scored: Finish and Review say it will not count, and History keeps it
// with the reason and no Include.
import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup, findDocs } from './helpers/emulator.js';

test('14 of 18 holes: saved in History, not counted, and every screen says so', async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    const email = throwawayEmail('incomplete');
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
    await page.locator('#oc-guest-name').fill('Gus');
    await page.locator('#btn-oc-add-guest').click();
    await expect(page.locator('.player-hc-input')).toHaveCount(1);
    await page.locator('.player-hc-input').fill('0');
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 15_000 });

    const pars = await page.evaluate(() => JSON.parse(localStorage.getItem('golf_round_state')).currentCoursePars);
    const cards = page.locator('#oc-group-scores .compact-score-card');
    const mine = cards.filter({ hasNotText: 'Gus' }), guest = cards.filter({ hasText: 'Gus' });
    for (let i = 0; i < 14; i++) {
        for (let n = 0; n < pars[i]; n++) await mine.locator('.btn-grid-plus').click();
        await expect(mine.locator('.oc-score-value')).toHaveText(String(pars[i]));
        for (let n = 0; n < pars[i]; n++) await guest.locator('.btn-grid-plus').dispatchEvent('click'); // a partner's card is folded
        if (i < 13) await page.locator('#btn-oc-next-hole').click();
    }

    const fits = async (el, name) => {
        for (const [width, height] of [[375, 667], [812, 375]]) {
            await page.setViewportSize({ width, height });
            await el.evaluate(e => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
            await expect(el).toBeInViewport({ ratio: 1 });
            expect(await el.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
            await testInfo.attach(`${name}-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
        }
    };

    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-review-round').click();
    const note = page.locator('#review-content .review-incomplete'); // only the guest's length is already settled
    await expect(note).toHaveText("Only 14 of 18 holes have a score: it would be saved in History but not counted in this app's unofficial estimate.");
    await fits(note, 'review');
    await page.locator('#btn-review-finished').click();

    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-finish').click();
    await expect(page.locator('#oc-finish-holes')).toHaveValue('18');
    const warn = page.locator('#oc-finish-holes-warn');
    await expect(warn).toHaveText("You scored 14 holes but chose 18. This round will be saved in History but not counted in this app's unofficial estimate. "
        + 'The official Golf Australia handicap is what counts. Also saved but not counted, with fewer than 18 holes scored: Gus.');
    await fits(warn, 'finish');
    await page.setViewportSize({ width: 375, height: 667 });
    await page.locator('#btn-oc-save-whs').dispatchEvent('click');
    await expect(page.locator('#locker-room-msg')).toHaveText('Round Saved Successfully', { timeout: 30_000 });

    const reason = "Only 14 of 18 holes have a score, so this round is saved in History but not counted in this app's unofficial estimate. The official Golf Australia handicap is what counts";
    await expect(page.locator('#locker-room-note')).toContainText(reason);
    const [user] = await findDocs('users', 'email', email);
    const [own] = await findDocs('whs_rounds', 'uid', user._id);
    expect(own).toMatchObject({ holesPlayed: 18, adjustedGross: 72, notCounting: true, notCountingReason: `${reason}.` });
    expect(own.holeScores).toHaveLength(14);
    const [theirs] = await findDocs('whs_rounds', 'guestOwnerUid', user._id);
    expect(theirs).toMatchObject({ holesPlayed: 18, notCounting: true, notCountingReason: `${reason}.` });

    await page.locator('#btn-post-home').click();
    await page.locator('.tab-btn[data-target="tab-whs"]').click();
    const row = page.locator('#history-tbody tr').first();
    await expect(row.locator('.round-excluded-tag')).toBeVisible({ timeout: 15_000 });
    await row.locator('.round-actions > summary').click();
    const why = row.locator('.round-excluded-why');
    await expect(why).toHaveText(`Can't count: ${reason}`);
    await expect(row.locator('.toggle-count-btn')).toHaveCount(0);
    await why.scrollIntoViewIfNeeded();
    const box = await why.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    await row.locator('.del-round-btn').click({ trial: true }); // the menu is not cut off
    await testInfo.attach('history-375', { body: await page.screenshot(), contentType: 'image/png' });
});
