// @vitest-environment node
// ==========================================
// security-headers.test.js
// firebase.json must ship the hosting security headers: clickjacking
// protection (XFO + frame-ancestors), nosniff, referrer and permissions
// policy, and an enforced CSP that does NOT break the app's inline
// handlers (so the enforced policy carries no script-src; the strict
// script-src policy rides along as Report-Only until the inline
// handlers are migrated).
// ==========================================
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import viteConfig from '../../vite.config.js';

const config = JSON.parse(readFileSync(resolve(process.cwd(), 'firebase.json'), 'utf8'));

function headerBlock(source) {
    const blocks = config.hosting.headers.filter(h => h.source === source);
    expect(blocks.length, `exactly one header block for ${source}`).toBe(1);
    return Object.fromEntries(blocks[0].headers.map(h => [h.key, h.value]));
}

describe('firebase.json hosting security headers', () => {
    const headers = headerBlock('**');

    it('block for ** exists alongside the /version.json cache block', () => {
        expect(config.hosting.headers.some(h => h.source === '/version.json')).toBe(true);
    });

    it('uses only the site-wide Hosting headers for Vite preview', () => {
        expect(viteConfig.preview?.headers).toEqual(headers);
    });

    it('clickjacking: X-Frame-Options DENY and frame-ancestors none', () => {
        expect(headers['X-Frame-Options']).toBe('DENY');
        expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    });

    it('X-Content-Type-Options nosniff and Referrer-Policy', () => {
        expect(headers['X-Content-Type-Options']).toBe('nosniff');
        expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    });

    it('enforced CSP has the hardening directives and no default-src/script-src', () => {
        const csp = headers['Content-Security-Policy'];
        expect(csp).toContain("object-src 'none'");
        expect(csp).toContain("base-uri 'self'");
        expect(csp).toContain("form-action 'self'");
        // Inline onclick/onchange handlers still exist in src, so an enforced
        // script-src (or a default-src it would inherit from) would brick the app.
        expect(csp).not.toMatch(/(^|;)\s*script-src/);
        expect(csp).not.toMatch(/(^|;)\s*default-src/);
    });

    it('enforced CSP allows everything the app actually loads', () => {
        const csp = headers['Content-Security-Policy'];
        // Firebase Auth/Firestore/Storage/Functions + websockets.
        expect(csp).toContain('https://*.googleapis.com');
        expect(csp).toContain('wss://*.googleapis.com');
        expect(csp).toContain('https://*.cloudfunctions.net');
        expect(csp).toContain('https://*.firebasestorage.app');
        // Weather + QSLI hole imagery + Google fonts.
        expect(csp).toContain('https://api.open-meteo.com');
        expect(csp).toContain('https://spatial-img.information.qld.gov.au');
        expect(csp).toContain('https://fonts.googleapis.com');
        expect(csp).toContain('https://fonts.gstatic.com');
        // Canvas/blob/chart images and recorded-audio playback; local emulators.
        expect(csp).toMatch(/img-src[^;]*\bdata:/);
        expect(csp).toMatch(/img-src[^;]*\bblob:/);
        expect(csp).toContain("media-src 'self' blob: https://firebasestorage.googleapis.com;");
        // Videos (src/videos.js) and voice diaries (src/ui.js) play straight from Storage download URLs.
        expect(csp).toContain('http://127.0.0.1:*');
    });

    it('strict script-src policy ships as Report-Only, never enforced', () => {
        const ro = headers['Content-Security-Policy-Report-Only'];
        expect(ro).toContain('https://www.google.com/recaptcha/');
        expect(ro).toContain('https://www.gstatic.com/recaptcha/');
        expect(ro).not.toContain("'unsafe-inline'");
        expect(ro).toMatch(/(^|;)\s*script-src\s+'self'/);
    });

    it.each(['manifest-src', 'worker-src'])('stages %s for the PWA in Report-Only', directive => {
        const directives = key => headers[key].split(';')
            .map(part => part.trim().split(/\s+/))
            .filter(([name]) => name.toLowerCase() === directive);
        expect(directives('Content-Security-Policy-Report-Only')).toEqual([[directive, "'self'"]]);
        expect(directives('Content-Security-Policy')).toEqual([]);
    });

    it('Permissions-Policy: geolocation and microphone self (GPS, voice diaries), camera off', () => {
        const pp = headers['Permissions-Policy'];
        expect(pp).toContain('geolocation=(self)');
        expect(pp).toContain('microphone=(self)');
        expect(pp).toContain('camera=()');
    });
});
