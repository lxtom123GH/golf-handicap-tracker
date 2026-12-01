import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import base from '../../../playwright.config.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const viewport = { phone: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } };
export default defineConfig({
    ...base,
    testDir: '.',
    testMatch: 'journeys.spec.js',
    globalSetup: root + 'tests/e2e/helpers/install-webkit.js',
    webServer: base.webServer.map(server => ({ ...server, cwd: root })),
    projects: base.projects.filter(p => p.name !== 'iphone-webkit').map(p => ({
        ...p, use: { ...p.use, viewport: viewport[p.name] || p.use.viewport,
            timezoneId: 'Australia/Brisbane', locale: 'en-AU', deviceScaleFactor: 1 },
    })),
});
