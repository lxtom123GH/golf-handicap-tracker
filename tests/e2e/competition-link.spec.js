import { expect, test } from '@playwright/test';
import { findDocs, seedUxHarnessFixtures, UX_HARNESS_PASSWORD, UX_HARNESS_PERSONAS, writeDocFields } from './helpers/emulator.js';

test('a new competition arriving during setup keeps the selected cup on the saved scorecard', async ({ page }) => {
    await seedUxHarnessFixtures();
    const [player] = await findDocs('users', 'email', UX_HARNESS_PERSONAS.player.email);
    const cupId = `club-cup-${Date.now()}`;
    const cup = { name: 'Club Cup', ownerId: player._id, invitedUIDs: [], visibility: 'public',
        createdAt: new Date(), rules: [{ name: 'Birdie', pts: 2 }] };
    await writeDocFields(`competitions/${cupId}`, cup);

    await page.goto('/');
    await page.locator('#auth-email').fill(UX_HARNESS_PERSONAS.player.email);
    await page.locator('#auth-password').fill(UX_HARNESS_PASSWORD);
    await page.locator('#btn-login').click();
    await page.locator('.tab-btn[data-target="tab-oncourse"]').click();
    await page.locator('#btn-round-18').click();
    await page.locator('#oc-course-select').selectOption({ label: 'Ashgrove GC' });
    await page.locator('#oc-link-comp').selectOption(cupId);

    const otherId = cupId + '-other';
    await writeDocFields(`competitions/${otherId}`, { ...cup, name: 'Another Cup' });
    await expect(page.locator(`#oc-link-comp option[value="${otherId}"]`)).toBeAttached();
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible();
    await expect.poll(() => page.evaluate(() => {
        const card = JSON.parse(localStorage.getItem('golf_round_state'));
        return card && { id: card.currentLiveCompId, rules: card.currentLiveCompRules };
    })).toEqual({ id: cupId, rules: cup.rules });
});
