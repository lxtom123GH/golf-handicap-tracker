import { expect } from '@playwright/test';
import { findDocs, registerAndVerifySignup, seedPreapprovedEmail, throwawayEmail } from '../helpers/emulator.js';
import { course, tee } from './rounds.js';

export async function setup(page, round) {
    const email = throwawayEmail('replay');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Replay');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    const [user] = await findDocs('users', 'email', email);
    await page.locator('.tab-btn[data-target="tab-oncourse"]').click();
    await page.locator(`#btn-mode-${round.mode}`).click();
    await page.locator('#btn-round-9').click();
    await page.locator('#oc-course-select').selectOption(course);
    await page.locator('#oc-tee-select').selectOption(tee);
    await page.locator('#oc-start-hole').selectOption(String(round.start));
    for (const [index, name] of round.guests.entries()) {
        await page.locator('#oc-guest-name').fill(name);
        await page.locator('#btn-oc-add-guest').click();
        await expect(page.locator('#oc-players-list')).toContainText(name);
        const labels = await page.locator('#oc-players-list .player-category-input')
            .evaluateAll(inputs => inputs.map(i => i.ariaLabel));
        expect(labels, `Setup after adding ${name}`).toEqual(
            round.guests.slice(0, index + 1).map(n => `Handicap category for ${n}`));
    }
    const guests = await findDocs('guests', 'ownerUid', user._id);
    expect(guests.map(g => g.displayName).sort(), 'Guest records before Start').toEqual([...round.guests].sort());
    return [user._id, ...round.guests.map(name => guests.find(g => g.displayName === name)._id)];
}

export async function play(page, { action, player }) {
    if (action === 'start') {
        await page.locator('#btn-oc-start').click();
        await expect(page.locator('#oncourse-hub')).toBeVisible();
        return;
    }
    if (action === 'save') {
        // A reload on the summary resumes the live card. Reopen Finish.
        if (!await page.locator('#oc-finish-modal').isVisible()) await play(page, { action: 'finish' });
        await page.locator('#btn-oc-save-whs').click();
        await expect(page.locator('#locker-room-msg')).toBeVisible();
        return;
    }
    const sheet = page.locator('#btn-oc-score-sheet');
    const open = await sheet.getAttribute('aria-expanded') === 'true';
    if (open !== (player > 0)) await sheet.click();
    if (action === 'next' || action === 'finish') {
        await page.locator('#btn-oc-next-hole').click();
        if (action === 'finish') await expect(page.locator('#oc-finish-modal')).toBeVisible();
    } else if (action === 'shot') {
        // A weak fix lets us draw Actual, including with GPS denied.
        await page.locator('#btn-quick-actual').click();
        await expect(page.locator('#oc-play-map canvas')).toHaveAttribute('data-quick', 'actual');
        const { width, height } = page.viewportSize();
        await page.mouse.move(width / 2, height * 0.72);
        await page.mouse.down();
        await page.mouse.move(width / 2 + 10, height * 0.45, { steps: 10 });
        await page.mouse.up();
        await expect(page.locator('#oc-play-map canvas')).toHaveAttribute('data-quick', 'idle');
        // Disarming the drawing tool precedes the app's save confirmation.
        await expect(page.getByRole('status').filter({ hasText: /Shot \d+ logged/ }).first()).toBeVisible();
    } else {
        const button = { par: '.btn-grid-par', '+': '.btn-grid-plus', '-': '.btn-grid-minus', putt: '.putt-plus' };
        await page.locator('#oc-group-scores .compact-score-card').nth(player).locator(button[action]).click();
    }
}
