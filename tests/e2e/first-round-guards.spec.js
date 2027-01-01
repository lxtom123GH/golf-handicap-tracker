// An invited golfer's first round: Start must refuse a blank course, and the
// receipt must not say "on your record" before the round is on it.
import { test, expect } from '@playwright/test';
import {
    seedPreapprovedEmail, throwawayEmail, findDocs, registerAndVerifySignup,
} from './helpers/emulator.js';

const WEST = 'Keperra – West Course (9 holes)';
const TEE = 'Blue (Men)';
const SCORES = [5, 4, 4, 3, 6, 4, 3, 4, 3];
const GROSS = 36;

const draft = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('golf_round_state')));

async function firstLogin(page) {
    const email = throwawayEmail('first-round');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('First Golfer');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    await page.locator('.tab-btn[data-target="tab-oncourse"]').click();
    await expect(page.locator('#oncourse-setup')).toBeVisible();
    return email;
}

async function chooseWest(page) {
    await page.locator('#btn-round-9').click();
    await page.locator('#oc-course-select').selectOption(WEST);
    await page.locator('#oc-tee-select').selectOption(TEE);
    await expect(page.locator('#oc-stat-par')).toHaveValue('35');
}

test('switching a chosen nine to 18 holes stops Start until a course is chosen', async ({ page }) => {
    await firstLogin(page);
    await chooseWest(page);
    await page.locator('#btn-round-18').click();
    await expect(page.locator('#oc-course-select')).toHaveValue('');

    const messages = [];
    page.on('dialog', async (dialog) => { messages.push(dialog.message()); await dialog.dismiss(); });
    await page.locator('#btn-oc-start').click();
    // Settles either way: a message, or (the fault) a round.
    await expect.poll(async () => messages.length > 0 || !!(await draft(page))?.activeRoundId).toBe(true);
    expect((await draft(page))?.activeRoundId).toBeFalsy();
    expect(messages).toEqual(['Choose a course and tee for your 18-hole round.']);
    await expect(page.locator('#oncourse-setup')).toBeVisible();
    await expect(page.locator('#oncourse-hub')).toBeHidden();

    // A custom course has no preset tee and must still start.
    await page.locator('#oc-course-select').selectOption('Custom Course');
    await page.locator('#oc-custom-course-name').fill('Riverside');
    await expect(page.locator('#oc-stat-par')).toBeEditable();
    await page.locator('#oc-stat-par').fill('72');
    await page.locator('#oc-stat-cr').fill('71');
    await page.locator('#oc-stat-sr').fill('120');
    await expect(page.locator('#oc-tee-select')).toHaveValue('');
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible();
    expect(await draft(page)).toMatchObject({ currentRoundCourseName: 'Riverside', currentRoundHoles: 18 });
    expect(messages).toHaveLength(1);
});

test('first nine: reload partway, finish offline, reconnect, one stored row, then Play again', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const email = await firstLogin(page);
    await chooseWest(page);
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible();
    const { activeRoundId } = await draft(page);

    const card = page.locator('#oc-group-scores .compact-score-card').first();
    for (const [i, score] of SCORES.entries()) {
        for (let n = 0; n < score; n++) await card.locator('.btn-grid-plus').click();
        await expect(card.locator('.oc-score-value')).toHaveText(String(score));
        if (i === 3) {
            await page.reload();
            await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 20_000 });
            await expect(card.locator('.oc-score-value')).toHaveText(String(score));
            expect((await draft(page)).activeRoundId).toBe(activeRoundId);
        }
        if (i < 8) await page.locator('#btn-oc-next-hole').click();
    }

    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-finish').click();
    await expect(page.locator('#oc-finish-modal')).toBeVisible();
    await page.context().setOffline(true);
    await page.locator('#btn-oc-save-whs').click();

    const heading = page.locator('#locker-room-msg');
    const milestones = page.locator('#locker-milestones');
    await expect(heading).toHaveText('Round Saved Locally');
    await testInfo.attach('offline-receipt', { body: await page.screenshot(), contentType: 'image/png' });
    await expect(milestones).toContainText('on your record'); // earned, but held back
    await expect(milestones).toBeHidden();
    expect(await page.locator('#oc-locker-room').innerText()).not.toMatch(/on your record/i);

    await page.context().setOffline(false);
    await expect(heading).toHaveText('Round Saved Successfully', { timeout: 30_000 });
    await expect(milestones).toBeVisible();
    await expect(milestones).toContainText('First 9-hole round on your record!');
    await testInfo.attach('confirmed-receipt', { body: await page.screenshot(), contentType: 'image/png' });

    const [user] = await findDocs('users', 'email', email);
    const rows = await findDocs('whs_rounds', 'uid', user._id);
    expect(rows).toHaveLength(1);
    expect(rows[0]._id).toBe(`${activeRoundId}_${user._id}`);
    expect(rows[0].courseName).toBe(WEST);
    expect(rows[0].holeScores.map(h => h.gross)).toEqual(SCORES);
    expect(rows[0].totalGross).toBe(GROSS);

    await page.locator('#btn-post-home').click();
    await expect.poll(() => draft(page)).toBeNull();
    expect(await findDocs('whs_rounds', 'uid', user._id)).toHaveLength(1);

    // The one-tap repeat still passes the new Start check.
    await page.locator('.tab-btn[data-target="tab-oncourse"]').click();
    await page.locator('#btn-oc-play-again').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible();
    const again = await draft(page);
    expect(again).toMatchObject({ currentRoundCourseName: WEST, currentRoundTee: TEE, currentRoundHoles: 9 });
    expect(again.activeRoundId).not.toBe(activeRoundId);
});
