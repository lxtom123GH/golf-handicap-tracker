// Gungahlin is a native practice map, never a scored round. No user or GPS needed.
import { test as base, expect } from '@playwright/test';
import { previewProxy } from './helpers/preview-proxy.js';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup } from './helpers/emulator.js';

// Playwright #42775: offline mode in WebKit rejects service-worker
// responses. Stop a private loopback origin instead, as in Keperra West.
const test = base.extend({
    offlineProxy: async ({ browserName, baseURL }, use) => {
        const proxy = browserName === 'webkit' ? await previewProxy(baseURL) : null;
        try { await use(proxy); } finally { await proxy?.stop(); }
    },
});

test('signed-in Practice tab opens the tour, not a new round', async ({ page }) => {
    const email = throwawayEmail('tour');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Map tester');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('synthetic-pass-1');
    await registerAndVerifySignup(page, email);
    await page.locator('.tab-btn[data-target="tab-practice"]').click();
    const before = await round(page);
    await page.locator('#btn-practice-map').click();
    await expect(page.locator('#preview-card')).toContainText(/Hole 1\b/);
    await page.locator('#preview-hole').selectOption('17');
    await expect(page.locator('#preview-note')).toContainText(/unconfirmed/i);
    await click(page, 'close');
    await expect(page.locator('#tab-practice')).toBeVisible();
    expect(await round(page)).toBe(before);
});

const JSON_PATH = '/courses/gungahlin.json';
const TERRAIN_PATH = '/courses/imagery/gungahlin-srtm.png';
const round = page => page.evaluate(() => localStorage.getItem('golf_round_state'));
const click = (page, id) => page.locator('#preview-' + id).click();
const map = page => page.locator('#preview-map');
async function open(page) {
    await page.locator('#btn-guest-map').click();
    await expect(page.locator('#course-preview')).toBeVisible();
    await expect(page.locator('#preview-card')).toContainText(/Hole 1\b.*Par 4\b.*360\s*m/);
    await expect(map(page)).toHaveAttribute('data-mpp', /[1-9]/);
}
async function draw(page, mode, dx) {
    await click(page, mode);
    const { x, y, width, height } = await map(page).boundingBox();
    await page.mouse.move(x + width / 2, y + height * 0.78);
    await page.mouse.down();
    await page.mouse.move(x + width * (0.5 + dx), y + height * 0.43, { steps: 7 });
    await page.mouse.up();
    await expect(map(page)).toHaveAttribute('data-' + mode, 'true');
}

test('guest map: all 18 holes, no GPS or round creation', async ({ page }) => {
    await page.addInitScript(() => {
        window.gpsRequests = 0;
        for (const method of ['watchPosition', 'getCurrentPosition']) {
            Object.defineProperty(navigator.geolocation, method, { value: () => ++window.gpsRequests });
        }
    });
    await page.goto('/?course=gungahlin');
    await expect(page.locator('#btn-guest-map')).toBeVisible();
    const before = await round(page);
    await open(page);
    const scales = new Set();
    for (let n = 1; n <= 18; n++) {
        await expect(page.locator('#preview-hole')).toHaveValue(String(n));
        await expect(page.locator('#preview-card')).toContainText(new RegExp('Hole ' + n + '\\b'));
        scales.add(await map(page).getAttribute('data-mpp'));
        await click(page, 'next');
    }
    expect(scales.size).toBeGreaterThan(5);
    await expect(page.locator('#preview-hole')).toHaveValue('1');
    await click(page, 'prev');
    await expect(page.locator('#preview-hole')).toHaveValue('18');
    await click(page, 'close');
    await expect(page.locator('#course-preview')).not.toBeVisible();
    await expect(page.locator('#btn-guest-map')).toBeVisible();
    expect(await round(page)).toBe(before);
    expect(await page.evaluate(() => window.gpsRequests)).toBe(0);
});

test('map layers redraw without shifting the measure or discarding lines', async ({ page }) => {
    await page.goto('/?course=gungahlin');
    await open(page);
    const canvas = map(page);
    const { x, y, width, height } = await canvas.boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await expect(canvas).toHaveAttribute('data-measure', /^\d+,\d+$/);
    await page.mouse.up();
    const measure = await canvas.getAttribute('data-measure');
    const mpp = await canvas.getAttribute('data-mpp');
    const pixels = () => canvas.evaluate(c => {
        const ctx = c.getContext('2d');
        const rgba = ctx.getImageData(0, 0, c.width, c.height).data;
        let hash = 0;
        for (let i = 0; i < rgba.length; i += 16) hash = (Math.imul(hash, 31) + rgba[i] + rgba[i + 1]) | 0;
        return hash;
    });
    const initial = await pixels();
    await click(page, 'fairway');
    await expect(page.locator('#preview-fairway')).toHaveAttribute('aria-pressed', 'false');
    const noEdge = await pixels();
    expect(noEdge).not.toBe(initial);
    await click(page, 'terrain');
    await expect(page.locator('#preview-terrain')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#preview-fairway')).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(pixels).not.toBe(noEdge);
    await expect(canvas).toHaveAttribute('data-measure', measure);
    await expect(canvas).toHaveAttribute('data-mpp', mpp);
    await draw(page, 'plan', -0.1);
    await draw(page, 'actual', 0.1);
    await click(page, 'course');
    await click(page, 'fairway');
    const v = page.viewportSize();
    await page.setViewportSize({ width: v.height, height: v.width });
    await expect(canvas).toHaveAttribute('data-plan', 'true');
    await expect(canvas).toHaveAttribute('data-actual', 'true');
    await click(page, 'next');
    await expect(canvas).toHaveAttribute('data-plan', 'false');
    await expect(canvas).toHaveAttribute('data-actual', 'false');
    await expect(canvas).not.toHaveAttribute('data-measure', /.+/);
    await click(page, 'prev');
    await expect(canvas).toHaveAttribute('data-plan', 'true');
    await expect(canvas).toHaveAttribute('data-actual', 'true');
    await click(page, 'close');
    await open(page);
    await expect(canvas).toHaveAttribute('data-plan', 'false');
    await expect(canvas).toHaveAttribute('data-actual', 'false');
});

test('course already cached: offline reload can still draw terrain', async ({ page, context, offlineProxy }) => {
    test.setTimeout(90_000);
    await page.goto((offlineProxy?.url || '') + '/?course=gungahlin');
    // checkAppVersion can reload on first boot; wait across the navigation.
    await expect(page.locator('#app-loading-cloak')).toHaveClass(/cloak-hidden/, { timeout: 20_000 });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 30_000 });
    await open(page);
    await click(page, 'terrain');
    for (const file of [JSON_PATH, TERRAIN_PATH]) {
        await expect.poll(() => page.evaluate(async path => !!await caches.match(path), file)).toBe(true);
    }
    if (offlineProxy) await offlineProxy.stop();
    else await context.setOffline(true);
    const response = await page.reload();
    expect(response.fromServiceWorker()).toBe(true);
    await open(page);
    await click(page, 'terrain');
    await expect(page.locator('#preview-terrain')).toHaveAttribute('aria-pressed', 'true');
});

test.describe('missing local course assets', () => {
    test.use({ serviceWorkers: 'block' }); // intercept on the page, not in a worker
    test('course can retry and a missing hillshade leaves the hole usable', async ({ page }) => {
        await page.route('**' + JSON_PATH, route => route.abort());
        await page.route('**' + TERRAIN_PATH, route => route.abort());
        await page.goto('/?course=gungahlin');
        await page.locator('#btn-guest-map').click();
        await expect(page.locator('#preview-retry')).toBeVisible();
        await page.unroute('**' + JSON_PATH);
        await click(page, 'retry');
        await expect(map(page)).toHaveAttribute('data-mpp', /[1-9]/);
        await expect(page.locator('#preview-terrain')).toBeDisabled();
        await click(page, 'next');
        await expect(page.locator('#preview-hole')).toHaveValue('2');
        await click(page, 'close');
    });
});
