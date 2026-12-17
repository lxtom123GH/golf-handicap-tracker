import { defineConfig, mergeConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import base from './vite.config.js';

// DEMO BUILD: swaps every Firebase SDK package (and src/firebase-config.js) for
// the in-browser fakes in src/demo/, so the bundle cannot reach the live project.
const here = p => fileURLToPath(new URL(p, import.meta.url));
const FAKES = {
    'firebase/app': here('./src/demo/fake-app.js'),
    'firebase/auth': here('./src/demo/fake-auth.js'),
    'firebase/firestore': here('./src/demo/fake-firestore.js'),
    'firebase/functions': here('./src/demo/fake-functions.js'),
    'firebase/storage': here('./src/demo/fake-storage.js'),
    'firebase/app-check': here('./src/demo/fake-app-check.js')
};
const CONFIG = here('./src/firebase-config.js').toLowerCase();

const demoSwap = () => ({
    name: 'golf-demo-swap',
    enforce: 'pre',
    resolveId(id, importer) {
        if (FAKES[id]) return FAKES[id];
        if (importer && /firebase-config\.js$/.test(id)) {
            const path = fileURLToPath(new URL(id, 'file:///' + importer.replace(/\\/g, '/'))).toLowerCase();
            if (path === CONFIG) return here('./src/demo/firebase-config.demo.js');
        }
        return null;
    },
    transformIndexHtml() {
        return [{ tag: 'script', attrs: { type: 'module', src: '/src/demo/banner.js' }, injectTo: 'body' }];
    }
});

export default mergeConfig(base, defineConfig({
    plugins: [demoSwap()],
    build: { outDir: 'demo-site/public', emptyOutDir: true }
}));
