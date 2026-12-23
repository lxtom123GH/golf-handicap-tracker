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
