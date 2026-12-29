import '../helpers/enable-save-repair.js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {}, storage: {} }));
vi.mock('../../src/modules/event-binders.js');

let button, permission, getUserMedia, track, stream, start, stop;

beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    document.body.innerHTML = '<button id="btn-post-audio">Record Audio Diary</button>';
    button = document.getElementById('btn-post-audio');
    const { initOnCourse } = await import('../../src/oncourse.js');
    initOnCourse();
    await vi.dynamicImportSettled();

    permission = Promise.withResolvers();
    getUserMedia = vi.fn(() => permission.promise);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    vi.stubGlobal('alert', vi.fn());
    track = { readyState: 'live', stop() { this.readyState = 'ended'; } };
    stream = { getTracks: () => [track] };
    start = vi.fn();
    stop = vi.fn(function () { setTimeout(() => this.onstop(), 10); });
    vi.stubGlobal('MediaRecorder', class {
        static isTypeSupported() { return true; }
        start = start;
        stop = stop;
    });
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.replaceChildren();
});

it('shows Stop for a live microphone after a second tap and a late permission grant', async () => {
    button.click();
    button.click();
    await vi.advanceTimersByTimeAsync(1000);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();

    permission.resolve(stream);
    await vi.advanceTimersByTimeAsync(1000);
    expect(start).toHaveBeenCalledTimes(1);
    expect(track.readyState).toBe('live');
    expect(button.textContent).toContain('Stop (00:01)');
    expect(button.disabled).toBe(false);

    button.click();
    await vi.advanceTimersByTimeAsync(10);
    expect(track.readyState).toBe('ended');
    expect(button.textContent).toContain('Play');
});

it('recovers from denial and ignores repeated taps while a normal stop finishes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    button.click();
    expect(button.disabled).toBe(true);
    expect(button.textContent).not.toContain('Stop');
    permission.reject(new DOMException('Denied', 'NotAllowedError'));
    await vi.advanceTimersByTimeAsync(0);
    expect(start).not.toHaveBeenCalled();
    expect(button.textContent).toContain('Record Audio Diary');
    expect(button.disabled).toBe(false);

    getUserMedia.mockResolvedValueOnce(stream);
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(button.textContent).toContain('Stop (00:00)');
    button.click();
    button.click();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(1010);
    expect(track.readyState).toBe('ended');
    expect(button.textContent).toContain('Upload Diary');
});

it.each(['start', 'stop'])('releases the microphone if recorder %s throws', async action => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const method = action === 'start' ? start : stop;
    method.mockImplementationOnce(() => { throw new Error('Recorder failed'); });
    button.click();
    permission.resolve(stream);
    await vi.advanceTimersByTimeAsync(0);
    if (action === 'stop') {
        button.click();
        await vi.advanceTimersByTimeAsync(0);
    }
    expect(method).toHaveBeenCalledOnce();
    expect(button.textContent).toContain('Record Audio Diary');
    expect(track.readyState).toBe('ended');
    expect(button.disabled).toBe(false);
});

it('retries a failed upload with the same recording without reopening the microphone', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { AudioService } = await import('../../src/services/audioService.js');
    const upload = vi.spyOn(AudioService, 'uploadDiary')
        .mockRejectedValueOnce(new Error('Offline'))
        .mockResolvedValue('diary-url');

    button.click();
    permission.resolve(stream);
    await vi.advanceTimersByTimeAsync(0);
    AudioService.mediaRecorder.ondataavailable({ data: new Blob(['diary']) });
    button.click();
    await vi.advanceTimersByTimeAsync(10);

    const uploadButton = button.querySelector('.btn-success');
    uploadButton.click();
    await vi.advanceTimersByTimeAsync(0);
    const recording = upload.mock.calls[0][0];
    expect(recording.size).toBe(5);
    expect(uploadButton.disabled).toBe(false);
    expect.soft(uploadButton.textContent).toContain('Retry');

    uploadButton.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls[1][0]).toBe(recording);
    expect(start).toHaveBeenCalledOnce();
    expect(button.textContent).toContain('Saved');
});

it('finishes Stop with the captured audio when the recorder already stopped itself', async () => {
    const { AudioService } = await import('../../src/services/audioService.js');
    button.click();
    permission.resolve(stream);
    await vi.advanceTimersByTimeAsync(0);

    const recorder = AudioService.mediaRecorder;
    recorder.state = 'inactive';
    recorder.ondataavailable({ data: new Blob(['diary']) });
    recorder.onstop?.();
    stop.mockImplementationOnce(() => {}); // An inactive recorder emits no second stop event.
    button.click();
    await vi.advanceTimersByTimeAsync(10);

    expect(button.textContent).toContain('Upload Diary');
    expect(track.readyState).toBe('ended');
    expect(stop).not.toHaveBeenCalled();
    const upload = vi.spyOn(AudioService, 'uploadDiary').mockResolvedValue('diary-url');
    button.querySelector('.btn-success').click();
    await vi.advanceTimersByTimeAsync(0);
    expect(upload.mock.calls[0][0].size).toBe(5);
});

async function bindReturnHome() {
    document.body.insertAdjacentHTML('beforeend', `
        <div id="oncourse-setup" class="hidden"></div>
        <p id="oc-save-feedback"></p><div id="oc-finish-modal"><select id="oc-finish-holes"></select></div>
        <button id="btn-post-home">Return to Home</button>
    `);
    const { openFinishModal } = await import('../../src/oncourse.js');
    openFinishModal();
    return document.getElementById('btn-post-home');
}

it('releases the microphone and resets the diary on Return to Home', async () => {
    const home = await bindReturnHome();
    button.click();
    permission.resolve(stream);
    await vi.advanceTimersByTimeAsync(0);
    expect(track.readyState).toBe('live');
    expect(start).toHaveBeenCalledOnce();

    home.click();
    expect(track.readyState).toBe('ended');
    await vi.advanceTimersByTimeAsync(1000);
    expect(button.textContent).toContain('Record Audio Diary');
    expect(button.disabled).toBe(false);
});

it('releases a microphone granted after Return to Home without starting the recorder', async () => {
    const home = await bindReturnHome();
    button.click();
    expect(getUserMedia).toHaveBeenCalledOnce();
    home.click();
    permission.resolve(stream);
    await vi.advanceTimersByTimeAsync(0);
    expect(track.readyState).toBe('ended');
    expect(start).not.toHaveBeenCalled();
    expect(button.textContent).toContain('Record Audio Diary');
    expect(button.disabled).toBe(false);
});

it('keeps the diary reset when a pending stop finishes after Return to Home', async () => {
    const home = await bindReturnHome();
    button.click();
    permission.resolve(stream);
    await vi.advanceTimersByTimeAsync(0);
    button.click();
    home.click();
    expect(track.readyState).toBe('ended');
    await vi.advanceTimersByTimeAsync(10);
    expect(button.textContent).toContain('Record Audio Diary');
    expect(button.disabled).toBe(false);
});

it('does not replace the next record button with a late upload result', async () => {
    const home = await bindReturnHome();
    const { AudioService } = await import('../../src/services/audioService.js');
    const pending = Promise.withResolvers();
    vi.spyOn(AudioService, 'uploadDiary').mockReturnValue(pending.promise);
    button.click();
    permission.resolve(stream);
    await vi.advanceTimersByTimeAsync(0);
    button.click();
    await vi.advanceTimersByTimeAsync(10);
    button.querySelector('.btn-success').click();
    home.click();
    pending.resolve('diary-url');
    await vi.advanceTimersByTimeAsync(0);
    expect(button.textContent).toContain('Record Audio Diary');
    expect(button.disabled).toBe(false);
});

async function startDiary() {
    const { AudioService } = await import('../../src/services/audioService.js');
    button.click();
    permission.resolve(stream);
    await vi.advanceTimersByTimeAsync(0);
    AudioService.mediaRecorder.ondataavailable({ data: new Blob(['diary']) });
    return AudioService;
}

it('reports an upload failure after Home without offering a retry in the next round', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const home = await bindReturnHome();
    const service = await startDiary();
    const pending = Promise.withResolvers();
    vi.spyOn(service, 'uploadDiary').mockReturnValue(pending.promise);
    button.click();
    await vi.advanceTimersByTimeAsync(10);
    button.querySelector('.btn-success').click();
    home.click();

    pending.reject(new Error('Offline'));
    await vi.advanceTimersByTimeAsync(0);
    expect(alert).toHaveBeenCalledOnce();
    expect(alert).toHaveBeenCalledWith(expect.stringMatching(/could not upload|upload failed/i));
    expect(alert.mock.calls[0][0]).not.toMatch(/retry/i);
    expect(button.textContent).toContain('Record Audio Diary');
    expect(button.disabled).toBe(false);
});

const unsavedStages = ['recording', 'stopping', 'review', 'uploading'];

async function prepareUnsavedDiary(stage) {
    const home = await bindReturnHome();
    const service = await startDiary();
    const pending = Promise.withResolvers();
    const upload = vi.spyOn(service, 'uploadDiary').mockReturnValue(pending.promise);
    if (stage !== 'recording') button.click();
    if (stage === 'review' || stage === 'uploading') await vi.advanceTimersByTimeAsync(10);
    if (stage === 'uploading') button.querySelector('.btn-success').click();
    return { home, service, pending, upload };
}

it.each(unsavedStages)('keeps the round and take when Home is cancelled during %s', async stage => {
    vi.stubGlobal('confirm', vi.fn(() => false));
    const { home, pending, upload } = await prepareUnsavedDiary(stage);
    home.click();

    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/discard.*diary/i));
    expect(document.getElementById('oncourse-setup').classList.contains('hidden')).toBe(true);
    if (stage === 'recording') {
        expect(track.readyState).toBe('live');
        button.click();
    }
    await vi.advanceTimersByTimeAsync(10);
    if (stage !== 'uploading') button.querySelector('.btn-success').click();
    expect(upload).toHaveBeenCalledOnce();
    expect(upload.mock.calls[0][0].size).toBe(5);
    pending.resolve('diary-url');
    await vi.advanceTimersByTimeAsync(0);
    expect(button.textContent).toContain('Saved');

    home.click();
    expect(confirm).toHaveBeenCalledOnce();
    expect(document.getElementById('oncourse-setup').classList.contains('hidden')).toBe(false);
});

it.each(unsavedStages)('discards only after confirmation when leaving during %s', async stage => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    const { home, service, pending, upload } = await prepareUnsavedDiary(stage);
    const previousUpload = button.querySelector('.btn-success');
    home.click();

    expect(confirm).toHaveBeenCalledOnce();
    expect(track.readyState).toBe('ended');
    expect(service.mediaRecorder).toBeNull();
    expect(document.getElementById('oncourse-setup').classList.contains('hidden')).toBe(false);
    const { AppState } = await import('../../src/state.js');
    AppState.activeRoundId = 'next-round';
    previousUpload?.click();
    pending.resolve('diary-url');
    await vi.advanceTimersByTimeAsync(10);
    expect(upload).toHaveBeenCalledTimes(stage === 'uploading' ? 1 : 0);
    expect(button.textContent).toContain('Record Audio Diary');
    expect(button.disabled).toBe(false);
});

it('asks for another take when the recorder stopped itself without audio', async () => {
    const { AudioService } = await import('../../src/services/audioService.js');
    button.click();
    permission.resolve(stream);
    await vi.advanceTimersByTimeAsync(0);
    const recorder = AudioService.mediaRecorder;
    recorder.state = 'inactive';
    recorder.ondataavailable({ data: new Blob([]) });
    recorder.onstop?.();
    button.click();
    await vi.advanceTimersByTimeAsync(10);

    expect(track.readyState).toBe('ended');
    expect(button.querySelector('.btn-success')).toBeNull();
    expect(button.textContent).toContain('Record Audio Diary');
    expect(button.disabled).toBe(false);
    expect(alert).toHaveBeenCalledWith(expect.stringMatching(/record.*again/i));
});

it('never uploads or reports Saved for a zero-byte take after Stop', async () => {
    const { AudioService } = await import('../../src/services/audioService.js');
    const upload = vi.spyOn(AudioService, 'uploadDiary').mockResolvedValue('empty-url');
    button.click();
    permission.resolve(stream);
    await vi.advanceTimersByTimeAsync(0);
    button.click();
    await vi.advanceTimersByTimeAsync(10);
    button.querySelector('.btn-success')?.click();
    await vi.advanceTimersByTimeAsync(0);

    expect(upload).not.toHaveBeenCalled();
    expect(button.textContent).not.toContain('Saved');
    expect(button.textContent).toContain('Record Audio Diary');
    expect(button.disabled).toBe(false);
    expect(alert).toHaveBeenCalledWith(expect.stringMatching(/record.*again/i));
});
