// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { loadCallables } from './functions-fixture.js';

const auth = { uid: 'alice' };

function setup() {
    const collection = vi.fn(() => ({
        doc: () => ({
            get: async () => ({ exists: true, data: () => ({ isApproved: true }) }),
        }),
    }));
    const fn = loadCallables({ collection });
    fn.generateContent.mockResolvedValue({ text: 'Try a putting drill.' });
    return { ...fn, collection };
}

async function expectInvalid(name, data) {
    const fn = setup();
    await expect(fn.handlers[name]({ auth, data })).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(fn.collection).not.toHaveBeenCalled();
    expect(fn.consumeQuota).not.toHaveBeenCalled();
    expect(fn.generateContent).not.toHaveBeenCalled();
}

async function expectAnswer(name, data, contents) {
    const fn = setup();
    await expect(fn.handlers[name]({ auth, data })).resolves.toEqual({ answer: 'Try a putting drill.' });
    expect(fn.consumeQuota).toHaveBeenCalledOnce();
    expect(fn.generateContent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ contents }));
}

describe('callables with required data', () => {
    it.each([
        'askAiCoach', 'processRulesQuery', 'analyzeRoundStats',
        'generateAudioBriefing', 'analyzeSwingVideo', 'resolveUserByEmail',
    ])('%s handles an SDK call without arguments', name => expectInvalid(name, null));

    it('expects one audio URL as text', () =>
        expectInvalid('generateAudioBriefing', { audioUrl: ['https://example.invalid/recording.webm'] }));

    it('handles an incomplete audio URL', () =>
        expectInvalid('generateAudioBriefing', { audioUrl: 'recording.webm' }));
});

describe.each([
    ['askAiCoach', 'prompt'],
    ['processRulesQuery', 'query'],
])('%s text requests', (name, field) => {
    it('passes the original 4000 characters through', () => {
        const text = 'How can I improve my putting?'.padEnd(4000, ' ');
        return expectAnswer(name, { [field]: text }, text);
    });

    it('stops at 4001 characters', () => expectInvalid(name, { [field]: 'a'.repeat(4001) }));
    it('requires text', () => expectInvalid(name, { [field]: 42 }));
    it('requires a question beyond whitespace', () => expectInvalid(name, { [field]: ' \t\n ' }));
});

describe('analyzeRoundStats serialized size', () => {
    const stats = { par3Avg: null, par4Avg: 4.5, par5Avg: null, notes: '' };
    const notes = 'a'.repeat(4000 - JSON.stringify(stats).length);

    it('passes a partial round at the limit to the model as JSON', () => {
        const data = { ...stats, notes };
        return expectAnswer('analyzeRoundStats', data, JSON.stringify(data));
    });

    it('counts JSON escaping in the limit', () =>
        expectInvalid('analyzeRoundStats', { ...stats, notes: notes.slice(1) + '"' }));

    it('requires at least one average', () =>
        expectInvalid('analyzeRoundStats', { ...stats, par4Avg: null }));
});
