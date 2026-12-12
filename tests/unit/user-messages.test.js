// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { InputMessage, userErrorMessage } from '../../src/user-messages.js';

describe('safe user-facing errors', () => {
    it.each([null, undefined, 'SENSITIVE_DIAGNOSTIC', new Error('SENSITIVE_DIAGNOSTIC'),
        { code: 'unknown', message: 'SENSITIVE_DIAGNOSTIC' },
        { name: 'InputMessage', message: 'SENSITIVE_DIAGNOSTIC' }])('uses caller copy for an untrusted value (%j)', error => {
        expect(userErrorMessage(error, 'Try again.')).toBe('Try again.');
    });
    it.each([
        ['unauthenticated', /Sign in/],
        ['functions/unauthenticated', /Sign in/],
        ['storage/unauthenticated', /Sign in/],
        ['permission-denied', /administrator/],
        ['functions/permission-denied', /administrator/],
        ['storage/unauthorized', /administrator/],
        ['unavailable', /connection/],
        ['functions/unavailable', /connection/],
        ['auth/network-request-failed', /connection/],
        ['storage/retry-limit-exceeded', /connection/],
    ])('gives the right recovery advice for %s without revealing diagnostics', (code, advice) => {
        const result = userErrorMessage({ code, message: 'SENSITIVE_DIAGNOSTIC' }, 'Try again.');
        expect(result).not.toContain('SENSITIVE_DIAGNOSTIC');
        expect(result).toMatch(advice);
    });
    it('preserves a locally constructed input correction', () => {
        expect(userErrorMessage(new InputMessage('Choose a video smaller than 100 MB.'), 'Try again.'))
            .toBe('Choose a video smaller than 100 MB.');
    });
    it('keeps direct error-message sinks out of application renderers', () => {
        function files(dir) { return readdirSync(dir,{withFileTypes:true}).flatMap(e =>
            e.isDirectory() ? files(join(dir,e.name)) : e.name.endsWith('.js') ? [join(dir,e.name)] : []); }
        const bad=[];
        for (const path of files('src')) {
            const lines=readFileSync(path,'utf8').split('\n');
            lines.forEach((line,i) => {
                if (/(?:textContent\s*=|innerHTML\s*=|\balert\(|\bsay\().*(?:\b(?:err|error|e)\??\.message|String\((?:err|error|e)\))/.test(line)) bad.push(`${path}:${i+1}`);
            });
        }
        expect(bad).toEqual([]);
    });
});
