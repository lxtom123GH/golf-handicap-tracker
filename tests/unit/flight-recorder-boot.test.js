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
