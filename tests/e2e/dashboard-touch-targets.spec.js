import { expect, test } from '@playwright/test';
import { seedUxHarnessFixtures, UX_HARNESS_PASSWORD, UX_HARNESS_PERSONAS as personas } from './helpers/emulator.js';

test.beforeAll(seedUxHarnessFixtures);

async function openTab(page, role, tab) {
    await page.goto('/');
    await page.locator('#auth-email').fill(personas[role].email);
    await page.locator('#auth-password').fill(UX_HARNESS_PASSWORD);
    await page.locator('#btn-login').click();
    await page.locator(`.tab-btn[data-target="tab-${tab}"]`).click();
}

async function expectTouchTargets(controls, count) {
    await expect(controls).toHaveCount(count);
    const misses = await controls.evaluateAll(nodes => nodes.flatMap(node => {
        const { width, height } = node.getBoundingClientRect();
        return width < 44 || height < 44 ? [{ control: node.id || node.getAttribute('aria-label'), width, height }] : [];
    }));
    expect(misses).toEqual([]);
}

async function capture(section, info, name) {
    await section.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await section.screenshot({ path: info.outputPath(name + '.jpg'), type: 'jpeg', quality: 75, scale: 'css' });
}

test('Admin quota and import controls support touch and recover from missing input', async ({ page }, info) => {
    await openTab(page, 'admin', 'admin');
    const pending = page.locator('#admin-users-list tr').filter({ hasText: personas.pending.email });
    await expect(pending.getByRole('spinbutton')).toHaveValue('500');
    await capture(pending, info, 'quota');
    await page.locator('#btn-import-csv').click();
    await expect(page.locator('#import-msg')).toContainText('Please select a user and a CSV file');
    await capture(page.locator('#btn-import-csv').locator('..'), info, 'csv');

    const controls = pending.getByRole('spinbutton').or(page.locator('#admin-preapprove-form button, ' +
        '#btn-download-csv-template, #btn-import-csv, #excel-file-input'));
    await expectTouchTargets(controls, 5);
});
