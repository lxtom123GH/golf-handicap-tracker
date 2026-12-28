import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup,
    findDocs, writeDocFields } from './helpers/emulator.js';

const fixed = value => ({ enabled: true, type: 'fixed', value });

test('a negative starting point shows one sign, and other values keep the plus', async ({ page }, info) => {
    const email = throwawayEmail('comps-negative');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Sign Tester');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    const [user] = await findDocs('users', 'email', email);
    const cups = [['Minus Cup', -5, -1, '-5/round · -1/hole'], ['Half Cup', -0.5, 2, '-0.5/round · +2/hole'],
        ['Plus Cup', 5, 0, '+5/round · +0/hole']];
    const idOf = name => `${name.replace(' ', '-')}-${user._id}`;
    for (const [name, round, hole] of cups) {
        await writeDocFields(`competitions/${idOf(name)}`, { name, visibility: 'public', ownerId: 'someone-else',
            invitedUIDs: [], rules: [], startingPoints: { round: fixed(round), hole: fixed(hole) }, createdAt: new Date() });
    }
    await page.locator('.tab-btn[data-target="tab-comp"]').click();
    const line = page.locator('#active-comp-sp-summary');
    for (const [name, round, hole, text] of cups) {
        await expect(page.locator(`#comp-select option[value="${idOf(name)}"]`)).toBeAttached();
        await page.locator('#comp-select').selectOption(idOf(name));
        await expect(page.locator('#active-comp-name')).toHaveText(name);
        await expect.soft(line).toBeVisible();
        await expect.soft(line).toHaveText(`Starting points: ${text}`);
        await page.locator('#active-comp-view .header').screenshot({ path: info.outputPath(`${idOf(name).split('-')[0]}.png`) });
        // Display only: the saved rule keeps its values.
        const [stored] = await findDocs('competitions', 'name', name);
        expect.soft(stored.startingPoints).toMatchObject({ round: { value: round }, hole: { value: hole } });
    }
});
