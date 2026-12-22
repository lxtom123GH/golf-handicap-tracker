// Run from the repository root. No server, account or emulator required.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { build } from 'vite';

const html = readFileSync('index.html', 'utf8')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link\b[^>]*>/gi, '');
const { output } = (await build({
    configFile: false, logLevel: 'error',
    plugins: [{
        name: 'offline-fixture',
        enforce: 'pre',
        load(id) {
            if (id.endsWith('/firebase-config.js')) return 'export const db = null, auth = {}, functions = null, storage = null;';
            if (id.endsWith('/auth-v2.js')) return 'export function setupAuthUI() {}';
        },
    }],
    build: {
        write: false,
        lib: { entry: 'tests/a11y/fixture.js', name: 'fixture', formats: ['iife'] },
    },
}))[0];

export const browser = await chromium.launch({
    executablePath: process.env.GOLDEN_CHROME_EXECUTABLE || undefined,
    args: ['--renderer-process-limit=2'],
});

export async function fixture(viewport) {
    const page = await browser.newPage({ viewport, serviceWorkers: 'block', reducedMotion: 'reduce' });
    await page.route('**/*', route => route.request().url() === 'http://localhost/'
        ? route.fulfill({ contentType: 'text/html', body: html })
        : route.abort());
    await page.goto('http://localhost/');
    await page.addStyleTag({ path: 'src/style.css' });
    await page.evaluate(() => {
        document.getElementById('app-loading-cloak').remove();
        localStorage.setItem('app_version', document.querySelector('[name=application-version]').content);
    });
    await page.addScriptTag({ content: output.find(file => file.isEntry).code });
    await page.addScriptTag({ path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') });
    return page;
}

export async function show(page, tab) {
    await page.evaluate(tab => {
        document.getElementById('auth-overlay').classList.add('hidden');
        document.getElementById('main-app').classList.remove('hidden');
        document.body.dataset.activeTab = tab;
        window.scrollTo(0, 0);
    }, tab);
}
