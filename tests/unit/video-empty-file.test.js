import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { getDoc } from 'firebase/firestore';
import { initVideos } from '../../src/videos.js';

vi.mock('../../src/firebase-config.js', () => ({
    db: {}, storage: {}, auth: { currentUser: { uid: 'player' } }, functions: {}
}));
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn() }));
vi.mock('../../src/modules/score-input.js', () => ({ showToast: vi.fn() }));

it('rejects a zero-byte clip before fetching quota or starting the upload', async () => {
    const markup = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
    document.body.replaceChildren(markup.getElementById('video-section'));
    initVideos();
    const input = document.getElementById('video-file-input');
    Object.defineProperty(input, 'files', { value: [new File([], 'empty.mp4', { type: 'video/mp4' })] });
    const button = document.getElementById('btn-upload-video');
    button.click();
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(getDoc).not.toHaveBeenCalled();
    expect(document.getElementById('video-upload-status').textContent).toMatch(/empty.*another/i);
});
