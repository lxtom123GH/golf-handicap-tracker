import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup,
    findDocs, writeDocFields } from './helpers/emulator.js';

test('competition tables show points, rule counts and Delete under the right headings', async ({ page }, info) => {
    // Each failed visibility check waits 10s; the default 60s ran out before the later checks could report.
    test.setTimeout(150_000);
    const email = throwawayEmail('comps-tables');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Table Tester');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    const [user] = await findDocs('users', 'email', email);
    const compId = `tables-${user._id}`;
    await writeDocFields(`comp_rounds/${compId}`, { compId, uid: user._id, playerName: 'Table Tester', score: 90,
        holesPlayed: 18, totalPoints: 29, ruleCounts: { Birdies: 3 }, date: new Date(), createdAt: new Date() });
    await writeDocFields(`competitions/${compId}`, { name: 'Table Cup', visibility: 'public', ownerId: user._id,
        invitedUIDs: [], rules: [{ name: 'Birdies', pts: 2 }], startingPoints: {}, createdAt: new Date() });
    await page.locator('.tab-btn[data-target="tab-comp"]').click();
    await expect(page.locator(`#comp-select option[value="${compId}"]`)).toBeAttached();
    await page.locator('#comp-select').selectOption(compId);

    const leader = page.locator('#comp-leaderboard-tbody tr');
    await expect(leader).toHaveCount(1);
    const recent = page.locator('#comp-recent-rounds-tbody tr');
    const headings = page.locator('table', { has: page.locator('#comp-recent-rounds-tbody') }).locator('th');
    await expect.soft(headings).toHaveText(['Date', 'Player', 'Points', 'Detail', 'Action']);
    await expect.soft(page.locator('#comp-leaderboard-head th[data-sort="pts"]')).toBeVisible();
    await expect.soft(page.locator('#comp-leaderboard-head th[data-sort="Birdies"]')).toBeVisible();
    await expect.soft(leader.locator('td').nth(2)).toBeVisible();
    await expect.soft(leader.locator('td').nth(4)).toBeVisible();
    await expect.soft(recent.locator('td').nth(2)).toBeVisible();
    await expect.soft(headings.nth(2)).toBeVisible();
    await expect.soft(recent.locator('.del-comp-round')).toBeVisible();
    for (const col of [0, 2, 4]) {
        const [head, cell] = await Promise.all([page.locator('#comp-leaderboard-head th').nth(col).boundingBox(),
            leader.locator('td').nth(col).boundingBox()]);
        // A hidden cell has no box: NaN fails this check by name and the rest still run.
        expect.soft(Math.abs((head?.x ?? NaN) - (cell?.x ?? NaN)), `leaderboard column ${col + 1} sits under its heading`).toBeLessThan(2);
    }
    const card = await page.locator('#tab-comp section', { has: recent }).boundingBox();
    expect.soft(card ? card.x + card.width : NaN, 'the Recent Rounds card fits the screen').toBeLessThanOrEqual(page.viewportSize().width);
    await page.locator('#tab-comp').screenshot({ path: info.outputPath('comps-tables.png') });

    // toBeVisible passes for a button clipped by the table's scroll box, so
    // swipe the table to its end and tap Delete where it then sits.
    const del = recent.locator('.del-comp-round');
    const inView = await del.evaluate(el => {
        const scroller = el.closest('.table-responsive');
        scroller.scrollIntoView({ block: 'center', behavior: 'instant' });
        scroller.scrollLeft = scroller.scrollWidth;
        const [box, frame] = [el.getBoundingClientRect(), scroller.getBoundingClientRect()];
        return box.width > 0 && box.left >= Math.max(0, frame.left) && box.right <= Math.min(innerWidth, frame.right)
            && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === el;
    });
    expect.soft(inView, 'Delete can be scrolled fully into view').toBe(true);
    const asked = [];
    page.on('dialog', dialog => { asked.push(dialog.message()); return dialog.accept(); });
    // The desktop project has no touch screen, so it clicks.
    await del[info.project.use.hasTouch ? 'tap' : 'click']({ timeout: 5_000 });
    await expect(recent).toHaveCount(0);
    expect(asked).toEqual(['Delete this competition round?']);
    await expect.poll(async () => (await findDocs('comp_rounds', 'compId', compId)).length).toBe(0);
});
