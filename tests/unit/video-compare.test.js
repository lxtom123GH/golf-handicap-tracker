import { readFileSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';
import { getDownloadURL } from 'firebase/storage';
import { showToast } from '../../src/modules/score-input.js';
import { initVideos } from '../../src/videos.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, storage: {}, auth: {}, functions: {} }));
vi.mock('firebase/storage', () => ({ ref: (_storage, path) => path, getDownloadURL: vi.fn() }));
vi.mock('../../src/modules/score-input.js', () => ({ showToast: vi.fn() }));
const html = readFileSync('index.html', 'utf8');
const el = id => document.getElementById(id);
function select(a, b) {
    el('compare-select-a').value = a;
    el('compare-select-b').value = b;
}
const load = () => el('btn-load-compare').click();
const pair = () => ['a', 'b'].map(side => el('compare-video-' + side).getAttribute('src'));
beforeEach(() => {
    const markup = new DOMParser().parseFromString(html, 'text/html');
    document.body.innerHTML = markup.querySelector('#video-file-input').closest('.card').outerHTML;
    if (!el('compare-stage')) document.body.append(markup.querySelector('#compare-stage').closest('.card'));
    for (const side of ['a', 'b']) el('compare-select-' + side).innerHTML = ['1','2','3']
        .map(n => `<option value="${side}${n}">${n}</option>`).join('');
    getDownloadURL.mockReset().mockImplementation(async path => '/' + path);
    showToast.mockClear();
    initVideos();
});
it('keeps both old sources and their impact marks if replacement fails', async () => {
    load();
    await vi.waitFor(() => expect(pair()).toEqual(['/a1','/b1']));
    for (const side of ['a','b']) el('btn-mark-impact-' + side).click();
    expect(el('compare-sync-status').textContent).toMatch(/Synced/);
    select('a2','b2');
    getDownloadURL.mockResolvedValueOnce('/a2').mockRejectedValueOnce(new Error('unavailable'));
    load();
    await vi.waitFor(() => expect(showToast).toHaveBeenCalled());
    expect(pair()).toEqual(['/a1','/b1']);
    expect(el('compare-sync-status').textContent).toMatch(/Synced/);
});
it('keeps the latest requested pair when an earlier lookup resolves last', async () => {
    let resolveFirst;
    getDownloadURL.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }));
    load();
    select('a3','b3');
    load();
    await vi.waitFor(() => expect(pair()).toEqual(['/a3','/b3']));
    resolveFirst('/a1');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(pair()).toEqual(['/a3','/b3']);
});
