import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onAuthStateChanged } from 'firebase/auth';
import { bootFlightRecorder } from '../../src/diagnostics/boot.js';
import { noteAccount, startFlightRecorder } from '../../src/diagnostics/hooks.js';
import { mountFlightRecorderCard, setCloudStatusSource } from '../../src/diagnostics/panel.js';
import { startCloudUpload } from '../../src/diagnostics/cloud-upload.js';

vi.mock('../../src/firebase-config.js', () => ({ auth: {} }));
vi.mock('firebase/auth', () => ({ onAuthStateChanged: vi.fn() }));
vi.mock('../../src/diagnostics/hooks.js', () => ({ noteAccount: vi.fn(), startFlightRecorder: vi.fn() }));
vi.mock('../../src/diagnostics/panel.js', () => ({
    mountFlightRecorderCard: vi.fn(), setCloudStatusSource: vi.fn(),
}));
vi.mock('../../src/diagnostics/cloud-upload.js', () => ({
    startCloudUpload: vi.fn(), cloudStatusText: status => status,
}));

async function boot() {
    bootFlightRecorder();
    await vi.dynamicImportSettled();
    return onAuthStateChanged.mock.calls[0][1];
}

async function advance(ms) {
    await vi.advanceTimersByTimeAsync(ms);
    await vi.dynamicImportSettled();
}

describe('flight recorder boot', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        noteAccount.mockResolvedValue(true);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.resetAllMocks();
    });

    it('starts locally right away and delays a single cloud start for 30 seconds', async () => {
        const up = { status: () => ({ state: 'on', sent: 3 }), stop: vi.fn() };
        startCloudUpload.mockResolvedValueOnce(up);
        const change = await boot();
        expect(startFlightRecorder).toHaveBeenCalledOnce();
        expect(mountFlightRecorderCard).toHaveBeenCalledOnce();
        const status = setCloudStatusSource.mock.calls[0][0];
        expect(status()).toEqual({ state: 'off', reason: 'not-started' });
        change({ uid: 'one' });
        await advance(29999);
        change({ uid: 'one' });
        expect(noteAccount).toHaveBeenCalledExactlyOnceWith('one');
        expect(startCloudUpload).not.toHaveBeenCalled();
        await advance(1);
        expect(startCloudUpload).toHaveBeenCalledExactlyOnceWith('one');
        expect(status()).toEqual({ state: 'on', sent: 3 });
        change(null);
        expect(up.stop).toHaveBeenCalledWith('signed-out');
        expect(status()).toEqual({ state: 'off', reason: 'not-started' });
    });

    it('restarts the delay when the selected profile changes', async () => {
        const change = await boot();
        change({ uid: 'one' });
        await advance(20000);
        change({ uid: 'two' });
        await advance(10000);
        expect(startCloudUpload).not.toHaveBeenCalled();
        await advance(20000);
        expect(startCloudUpload).toHaveBeenCalledExactlyOnceWith('two');
    });

    it('stays local when setup declines or rejects', async () => {
        noteAccount.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('unavailable'));
        const change = await boot();
        for (const uid of ['one', 'two']) {
            change({ uid });
            await advance(30000);
        }
        expect(noteAccount).toHaveBeenCalledTimes(2);
        expect(startCloudUpload).not.toHaveBeenCalled();
    });

    it('leaves local recording available if the optional listener cannot start', async () => {
        onAuthStateChanged.mockImplementationOnce(() => { throw new Error('unavailable'); });
        await boot();
        await advance(30000);
        expect(startFlightRecorder).toHaveBeenCalledOnce();
        expect(startCloudUpload).not.toHaveBeenCalled();
    });

    it('discards a delayed result when its startup has been cancelled', async () => {
        const pending = Promise.withResolvers();
        noteAccount.mockReturnValueOnce(pending.promise);
        const change = await boot();
        change({ uid: 'one' });
        await advance(30000);
        expect(startCloudUpload).not.toHaveBeenCalled();
        change(null);
        pending.resolve(true);
        await advance(0);
        expect(startCloudUpload).not.toHaveBeenCalled();
    });

    it('keeps only the latest uploader when a previous start finishes late', async () => {
        const pending = Promise.withResolvers();
        const first = { stop: vi.fn() };
        const latest = { stop: vi.fn() };
        startCloudUpload.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(latest);
        const change = await boot();
        change({ uid: 'one' });
        await advance(30000);
        change(null);
        change({ uid: 'one' });
        await advance(30000);
        expect(startCloudUpload).toHaveBeenCalledTimes(2);
        pending.resolve(first);
        await advance(0);
        expect(first.stop).toHaveBeenCalledOnce();
        expect(latest.stop).not.toHaveBeenCalled();
        change(null);
        expect(latest.stop).toHaveBeenCalledOnce();
    });
});
