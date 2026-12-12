import { expect } from '@playwright/test';

export const scenarios = ['control', 'reload', 'kill', 'two-tabs', 'offline'];

// One session per fault, typically repeated at every boundary. Keep a peer
// alive across the next input so that pagehide has a stale snapshot to write.
export async function interrupt(page, scenario, peer) {
    const context = page.context();
    if (scenario === 'reload' || scenario === 'offline') {
        const response = await page.reload();
        if (scenario === 'offline') expect(response.fromServiceWorker()).toBe(true);
    } else if (scenario === 'kill') {
        const cdp = await context.newCDPSession(page);
        const crash = page.waitForEvent('crash');
        // Chromium can't answer this command once the renderer dies.
        void cdp.send('Page.crash').catch(() => {});
        await crash;
        await page.close();
        page = await context.newPage();
        await page.goto('/');
    } else if (scenario === 'two-tabs') {
        if (!peer) {
            peer = await context.newPage();
            await peer.goto('/');
        } else {
            await peer.reload();
        }
        await expect(peer.locator('#oncourse-hub')).toBeVisible();
    }
    if (['reload', 'kill', 'offline'].includes(scenario)) {
        await expect(page.locator('#oncourse-hub')).toBeVisible();
    }
    return { page, peer };
}
