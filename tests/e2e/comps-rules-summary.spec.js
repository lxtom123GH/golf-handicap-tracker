import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup,
    findDocs, writeDocFields } from './helpers/emulator.js';

test('a player who does not own a public competition can read its rule values and starting points', async ({ page }, info) => {
    const email = throwawayEmail('comps-summary');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Summary Tester');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    const [user] = await findDocs('users', 'email', email);
    const compId = `summary-${user._id}`;
    await writeDocFields(`competitions/${compId}`, { name: 'Summary Cup', visibility: 'public', ownerId: 'someone-else',
        invitedUIDs: [], rules: [{ name: 'Pars', pts: 1 }, { name: 'Birdies', pts: 2 }],
        startingPoints: { round: { enabled: true, type: 'fixed', value: 5 }, hole: { enabled: true, type: 'fixed', value: 1 } },
        createdAt: new Date() });
    await page.locator('.tab-btn[data-target="tab-comp"]').click();
    await expect(page.locator(`#comp-select option[value="${compId}"]`)).toBeAttached();
    await page.locator('#comp-select').selectOption(compId);

    await expect(page.locator('#active-comp-name')).toHaveText('Summary Cup');
    await expect(page.locator('#comp-creator-actions')).toBeHidden();
    const lines = [[page.locator('#active-comp-rules-summary'), 'Pars: 1 pts | Birdies: 2 pts'],
        [page.locator('#active-comp-sp-summary'), 'Starting points: +5/round · +1/hole']];
    for (const [line, text] of lines) {
        await expect.soft(line).toHaveText(text);
        await expect.soft(line).toBeVisible();
    }
    await page.locator('#active-comp-view .header').screenshot({ path: info.outputPath('summary.png') });
    for (const [line] of lines) {
        const box = await line.boundingBox();
        expect.soft(box && box.x >= 0 && box.x + box.width <= page.viewportSize().width, 'the line fits the screen').toBe(true);
    }
});
