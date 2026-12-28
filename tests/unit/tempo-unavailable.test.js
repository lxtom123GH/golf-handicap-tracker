import { expect, it, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));

afterEach(() => vi.unstubAllGlobals());

it('explains unavailable audio instead of leaving START stuck on RENDERING', async () => {
    vi.stubGlobal('OfflineAudioContext', undefined);
    const markup = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
    document.body.replaceChildren(markup.getElementById('tab-tempo'), markup.getElementById('native-audio-player'));
    const { initTempo } = await import('../../src/tempo.js');
    initTempo();
    const button = document.getElementById('tempo-play-btn');
    expect(button.disabled).toBe(true);
    expect(button.textContent).toMatch(/audio.*unavailable/i);
});
