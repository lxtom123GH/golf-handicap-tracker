import { expect, test } from '@playwright/test';
import { seedUxHarnessFixtures, UX_HARNESS_PASSWORD, UX_HARNESS_PERSONAS } from './helpers/emulator.js';

test('a golfer can change round options and enter custom course details at touch size', async ({ page }) => {
    await seedUxHarnessFixtures();
    await page.goto('/');
    await page.locator('#auth-email').fill(UX_HARNESS_PERSONAS.player.email);
    await page.locator('#auth-password').fill(UX_HARNESS_PASSWORD);
    await page.locator('#btn-login').click();
    await page.locator('.tab-btn[data-target="tab-oncourse"]').click();

    const setup = page.locator('#oncourse-setup');
    await setup.locator('#btn-mode-detailed').click();
    await expect(setup.locator('#oc-mode-desc')).toContainText('Detailed');
    await setup.locator('#btn-mode-simple').click();
    await setup.locator('#btn-round-18').click();
    await setup.locator('#btn-round-9').click();
    await setup.locator('#oc-course-select').selectOption('Custom Course');
    await setup.locator('#oc-custom-course-name').fill('Synthetic Nine');
    const explainer = setup.locator('#explainer-course-ratings');
    await explainer.locator('summary').click();
    await expect(explainer.locator('p')).toBeVisible();
    await explainer.locator('summary').click();
    await expect(explainer.locator('p')).toBeHidden();
    await setup.locator('#oc-stat-par').fill('36');
    await setup.locator('#oc-dh-override').fill('8');
    await setup.getByRole('textbox', { name: /Guest name/ }).fill('Demo Guest');
    await setup.getByRole('button', { name: 'Add guest' }).click();
    await expect(setup.locator('#oc-players-list')).toContainText('Demo Guest');

    const controls = setup.locator('.oc-mode-btn, .oc-roundtype-btn, #oc-course-stats input, ' +
        '#explainer-course-ratings > summary, #oc-dh-override, #oc-guest-name, #btn-oc-add-guest');
    await expect(controls).toHaveCount(11);
    const misses = await controls.evaluateAll(nodes => nodes.flatMap(node => {
        const { width, height } = node.getBoundingClientRect();
        return width < 44 || height < 44 ? [{ control: node.id || node.tagName, width, height }] : [];
    }));
    expect(misses).toEqual([]);
});
