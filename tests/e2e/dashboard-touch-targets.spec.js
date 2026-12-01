import axe from 'axe-core';
import { expect, test } from '@playwright/test';
import { findDocs, seedUxHarnessFixtures, UX_HARNESS_PASSWORD, UX_HARNESS_PERSONAS as personas,
    writeDocFields } from './helpers/emulator.js';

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

test('Coach can open the athlete, reach the note action and return to the roster at touch size', async ({ page }, info) => {
    const [coach] = await findDocs('users', 'email', personas.coach.email);
    const athlete = 'Roster athlete ' + info.project.name;
    const uid = 'roster-target-' + info.project.name;
    await writeDocFields('users/' + uid, { uid, displayName: athlete, isApproved: true, coaches: [coach._id] });
    await openTab(page, 'coach', 'coach');
    const card = page.locator('.coach-roster-card').filter({ hasText: athlete });
    const view = card.getByRole('button', { name: 'View' });
    await capture(card, info, 'roster-card');
    await view.click();
    await expect(page.locator('#coach-view-name')).toHaveText(athlete);
    const noteCard = page.locator('#btn-save-coach-note').locator('..');
    await capture(noteCard, info, 'athlete-note');
    if (page.viewportSize().width <= 900) {
        const grid = await page.locator('#coach-player-view .dashboard-grid').boundingBox();
        const note = await noteCard.boundingBox();
        expect(note.width).toBeGreaterThanOrEqual(grid.width - 1);
    }
    await expectTouchTargets(page.locator('#btn-coach-back, #btn-save-coach-note'), 2);
    const messages = [
        page.locator('#coach-shot-dispersion p').filter({ hasText: 'No detailed shots match' }),
        page.locator('#coach-drill-impact p').filter({ hasText: 'No drills assigned yet' }),
    ];
    for (const message of messages) {
        await expect(message).toBeVisible();
        const [background, foreground] = await message.evaluate(el => [
            getComputedStyle(el.closest('.card')).backgroundColor, getComputedStyle(el).color,
        ]);
        const { Color, getContrast } = axe.commons.color;
        const bg = new Color();
        const fg = new Color();
        bg.parseRgbString(background);
        fg.parseRgbString(foreground);
        expect.soft(getContrast(bg, fg), await message.textContent()).toBeGreaterThanOrEqual(4.5);
    }
    await page.locator('#btn-coach-back').click();
    await expectTouchTargets(view, 1);
});

test('Handicap controls give the golfer room to select a player and open explanations', async ({ page }, info) => {
    await openTab(page, 'player', 'whs');
    const selector = page.locator('#player-select');
    const [player] = await findDocs('users', 'email', personas.player.email);
    await expect(selector).toHaveValue(player._id);
    await capture(page.locator('#tab-whs .player-management-bar'), info, 'player-bar');
    await page.locator('#btn-manage-coaches').click();
    await expect(page.locator('#manage-coaches-container')).toBeVisible();
    await page.locator('#btn-close-coaches').click();
    const explainer = page.locator('#explainer-handicaps');
    await explainer.locator('summary').click();
    await expect(explainer.getByText('score differential', { exact: true })).toBeVisible();
    await explainer.locator('summary').click();
    await capture(page.locator('#index-explainer-section'), info, 'handicap-help');
    await expectTouchTargets(page.locator('#player-select, #btn-manage-coaches, #explainer-handicaps > summary'), 3);
});
