import { describe, it, expect, beforeEach } from 'vitest';
import * as F from '../../src/demo/fake-firestore.js';

const db = F.initializeFirestore();
const put = (id, data) => F.setDoc(F.doc(db, 'things', id), data);
const ids = snap => snap.docs.map(d => d.id);

beforeEach(async () => {
    localStorage.clear();
    F.__resetMemory();
    await put('a', { n: 1, tag: ['x'], who: 'u1' });
    await put('b', { n: 3, tag: ['y'], who: 'u2' });
    await put('c', { n: 2, tag: ['x', 'y'], who: 'u1' });
});

describe('fake firestore', () => {
    it('where / orderBy / limit / startAfter / or', async () => {
        const col = F.collection(db, 'things');
        expect(ids(await F.getDocs(F.query(col, F.where('who', '==', 'u1'), F.orderBy('n', 'desc'))))).toEqual(['c', 'a']);
        expect(ids(await F.getDocs(F.query(col, F.where('tag', 'array-contains', 'y'), F.orderBy('n'))))).toEqual(['c', 'b']);
        expect(ids(await F.getDocs(F.query(col, F.orderBy('n'), F.limit(2))))).toEqual(['a', 'c']);
        expect(ids(await F.getDocs(F.query(col, F.orderBy('n'), F.startAfter(1))))).toEqual(['c', 'b']);
        expect(ids(await F.getDocs(F.query(col, F.or(F.where('who', '==', 'u2'), F.where('n', '==', 1)), F.orderBy('n'))))).toEqual(['a', 'b']);
    });

    it('onSnapshot fires first, refires on write, stops after unsubscribe', async () => {
        const seen = [];
        const stop = F.onSnapshot(F.query(F.collection(db, 'things'), F.where('who', '==', 'u1')), s => seen.push(s.size));
        await new Promise(r => setTimeout(r, 0));
        expect(seen).toEqual([2]);
        await put('d', { n: 9, who: 'u1' });
        await new Promise(r => setTimeout(r, 0));
        expect(seen).toEqual([2, 3]);
        stop();
        await put('e', { n: 9, who: 'u1' });
        await new Promise(r => setTimeout(r, 0));
        expect(seen).toEqual([2, 3]);
    });

    it('setDoc merge, updateDoc with sentinels, deleteField', async () => {
        const ref = F.doc(db, 'things', 'a');
        await F.setDoc(ref, { extra: true }, { merge: true });
        await F.updateDoc(ref, { n: F.increment(4), tag: F.arrayUnion('z', 'x'), who: F.deleteField() });
        let d = (await F.getDoc(ref)).data();
        expect(d).toMatchObject({ n: 5, extra: true, tag: ['x', 'z'] });
        expect('who' in d).toBe(false);
        await F.updateDoc(ref, { tag: F.arrayRemove('x') });
        d = (await F.getDoc(ref)).data();
        expect(d.tag).toEqual(['z']);
        await F.setDoc(ref, { only: 1 });
        expect((await F.getDoc(ref)).data()).toEqual({ only: 1 });
    });

    it('writeBatch and runTransaction', async () => {
        const b = F.writeBatch();
        b.set(F.doc(db, 'things', 'x1'), { n: 1 });
        b.delete(F.doc(db, 'things', 'a'));
        await b.commit();
        expect((await F.getDoc(F.doc(db, 'things', 'a'))).exists()).toBe(false);
        expect((await F.getDoc(F.doc(db, 'things', 'x1'))).exists()).toBe(true);
        await F.runTransaction(db, async tx => {
            const s = await tx.get(F.doc(db, 'things', 'b'));
            tx.update(F.doc(db, 'things', 'b'), { n: s.data().n + 1 });
        });
        expect((await F.getDoc(F.doc(db, 'things', 'b'))).data().n).toBe(4);
    });

    it('Dates and serverTimestamp read back with toDate(), and data survives a reload', async () => {
        const when = new Date('2026-01-02T03:04:05Z');
        await F.setDoc(F.doc(db, 'things', 't'), { when, at: F.serverTimestamp() });
        F.__resetMemory(); // simulated page reload: re-read localStorage
        const d = (await F.getDoc(F.doc(db, 'things', 't'))).data();
        expect(d.when.toDate().toISOString()).toBe(when.toISOString());
        expect(d.when.seconds).toBe(Math.floor(when.getTime() / 1000));
        expect(typeof d.at.toMillis()).toBe('number');
    });

    it('seeds the demo golfer when storage is empty', async () => {
        localStorage.clear(); F.__resetMemory();
        const u = await F.getDoc(F.doc(db, 'users', 'demo-golfer'));
        expect(u.data().isApproved).toBe(true);
        const r = await F.getDocs(F.query(F.collection(db, 'whs_rounds'), F.where('uid', '==', 'demo-golfer')));
        expect(r.size).toBe(20);
    });
});
