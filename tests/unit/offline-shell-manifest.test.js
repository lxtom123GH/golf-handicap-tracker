// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { assertMatchingOverlayValidators, offlineShellManifest } from '../../vite.config.js';

describe('offline build inventory', () => {
    it('checks the shipped validators and fails on missing or divergent geometry checks', () => {
        expect(() => offlineShellManifest().buildStart()).not.toThrow();
        const app = 'function usableOverlay(data) { return data.holes.length > 0; }';
        expect(() => assertMatchingOverlayValidators(app, app.replace('> 0', '>= 0'))).toThrow(/usableOverlay/);
        expect(() => assertMatchingOverlayValidators('', '')).toThrow(/usableOverlay/);
    });

    it('lists all generated entry and lazy JS/CSS assets, excluding data and imagery', () => {
        const emitFile = vi.fn();
        offlineShellManifest().generateBundle.call({ emitFile }, {}, {
            'assets/main-abc.js': {}, 'assets/lazy-def.js': {}, 'assets/main-abc.css': {},
            'assets/photo.jpg': {}, 'version.json': {}, 'index.html': {},
        });
        const file = emitFile.mock.calls[0][0];
        expect(file.fileName).toBe('offline-shell.json');
        expect(JSON.parse(file.source)).toEqual([
            '/assets/lazy-def.js', '/assets/main-abc.css', '/assets/main-abc.js',
        ]);
    });

    it('fails the build rather than advertise an empty offline shell', () => {
        expect(() => offlineShellManifest().generateBundle.call({ emitFile: vi.fn() }, {}, {})).toThrow();
    });
});
