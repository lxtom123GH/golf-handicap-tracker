import { vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const requireFunction = createRequire(new URL('../../functions/index.js', import.meta.url));
const source = readFileSync(new URL('../../functions/index.js', import.meta.url), 'utf8');

export function loadCallables(db) {
    const consumeQuota = vi.fn();
    const generateContent = vi.fn();
    const log = vi.fn();
    class HttpsError extends Error {
        constructor(code, message) { super(message); this.code = code; }
    }
    const modules = {
        'firebase-functions/v2/https': {
            HttpsError, onCall: (options, handler) => Object.assign(handler, { options }),
        },
        'firebase-functions/v2/firestore': {
            onDocumentCreated: vi.fn(), onDocumentDeleted: vi.fn(), onDocumentWritten: vi.fn(),
        },
        '@google/genai': { GoogleGenAI: class { models = { generateContent }; } },
        'firebase-admin': { initializeApp() {}, firestore: () => db },
        'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'timestamp' } },
        './quota': { checkAndConsumeQuota: consumeQuota },
    };
    const exports = {};
    runInNewContext(source, {
        exports, URL,
        require(name) {
            if (Object.hasOwn(modules, name)) return modules[name];
            if (name.startsWith('./')) return requireFunction(name);
            throw new Error(`Missing Functions test double for ${name}`);
        },
        console: { log, warn() {}, error() {} },
        process: { env: { GEMINI_API_KEY: 'test-key' } },
    });
    return { handlers: exports, consumeQuota, generateContent, log };
}
