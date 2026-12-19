import { beforeEach, expect, it, vi } from 'vitest';
import { setDoc } from 'firebase/firestore';
import { auth } from '../../../firebase-config.js';
import { setGuestHandicap } from '../../../guests.js';

vi.mock('../../../firebase-config.js', () => ({ db: {}, auth: {} }));
vi.mock('firebase/firestore', () => ({
    doc: (_, collection, id) => [collection, id],
    setDoc: vi.fn(),
}));

beforeEach(() => {
    auth.currentUser = { uid: 'marker' };
    setDoc.mockReset();
});

it.each([0, -2, 17, null])('merges only the guest handicap (%s), preserving name and owner', async value => {
    await setGuestHandicap('guest_1', value);
    expect(setDoc).toHaveBeenCalledExactlyOnceWith(
        ['guests', 'guest_1'], { dailyHandicap: value }, { merge: true },
    );
});

it('refuses a non-guest or signed-out edit before writing', async () => {
    await expect(setGuestHandicap('marker', 5)).rejects.toThrow(/guest/i);
    auth.currentUser = null;
    await expect(setGuestHandicap('guest_1', 5)).rejects.toThrow(/sign in/i);
    expect(setDoc).not.toHaveBeenCalled();
});

it('reports a refused edit to the caller', async () => {
    const error = new Error('write refused');
    setDoc.mockRejectedValueOnce(error);
    await expect(setGuestHandicap('guest_1', 0)).rejects.toBe(error);
});
