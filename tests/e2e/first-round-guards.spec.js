// An invited golfer's first round: Start must refuse a blank course.
import { test, expect } from '@playwright/test';
import {
    seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup,
} from './helpers/emulator.js';

const WEST = 'Keperra – West Course (9 holes)';
const TEE = 'Blue (Men)';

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
