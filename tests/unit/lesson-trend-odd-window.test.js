import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
    promptSent: null,
    count: 5,
}));

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, name) => ({ name })),
    query: vi.fn((col) => ({ col: col?.name })),
    where: vi.fn(),
    getDocs: vi.fn(async (q) => {
        if (q?.col === 'whs_rounds') {
            // 5 identical rounds, all differential = 12.0 (adjustedGross 84, rating 72, slope 113)
            const rounds = Array.from({ length: h.count }, (_, i) => ({
                adjustedGross: 84,
                rating: 72,
                slope: 113,
                date: new Date(`2026-10-0${i + 1}`),
                stats: null,
            }));
            return { forEach: (cb) => rounds.forEach(r => cb({ data: () => r })) };
        }
        return { forEach: () => {} };
    }),
}));
vi.mock('firebase/functions', () => ({
    httpsCallable: vi.fn(() => async (payload) => {
        h.promptSent = payload.prompt;
        return { data: { answer: 'ok' } };
    }),
}));

import { UI } from '../../src/ui.js';
import { generateAIResponse } from '../../src/ai.js';

describe('REPRO: src/ai.js odd-window trend divides half+1 older rounds by half, reporting 5 identical rounds as IMPROVING by 6.0 strokes', () => {
    beforeEach(() => {
        h.promptSent = null;
        document.body.innerHTML = `
            <div id="ai-modal-overlay" class="hidden">
                <div id="ai-loading"></div>
                <div id="ai-response-area" class="hidden"><div id="ai-response-content"></div></div>
                <div id="ai-error-area" class="hidden"></div>
                <div id="ai-modal-title"></div>
                <div id="ai-modal-subtitle"></div>
                <button id="btn-regenerate-ai"></button>
            </div>
        `;
        UI.aiModalOverlay = document.getElementById('ai-modal-overlay');
    });

    it.each([5, 7, 9])('%i identical differentials give a stable trend', async count => {
        h.count = count;
        await generateAIResponse('u1', 'coach');
        expect(h.promptSent).toBeTruthy();
        expect(h.promptSent).toContain('STABLE');
        expect(h.promptSent).not.toContain('IMPROVING');
    });
});
