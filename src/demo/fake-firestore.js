/**
 * @file fake-firestore.js
 * @description DEMO BUILD ONLY. In-browser stand-in for 'firebase/firestore'.
 * Holds all data in localStorage (key `golfDemo:db:v1`). Never touches a network.
 */
import { buildSeed, SEED_VERSION } from './seed.js';

export const DB_KEY = 'golfDemo:db:v1';

class FakeTimestamp {
    constructor(ms) { this._ms = ms; }
    get seconds() { return Math.floor(this._ms / 1000); }
    get nanoseconds() { return (this._ms % 1000) * 1e6; }
    toDate() { return new Date(this._ms); }
    toMillis() { return this._ms; }
    valueOf() { return this._ms; }
}
export const Timestamp = FakeTimestamp;

const SENTINEL = '__sentinel';
export const serverTimestamp = () => ({ [SENTINEL]: 'serverTimestamp' });
export const arrayUnion = (...v) => ({ [SENTINEL]: 'arrayUnion', v });
export const arrayRemove = (...v) => ({ [SENTINEL]: 'arrayRemove', v });
export const increment = n => ({ [SENTINEL]: 'increment', n });
export const deleteField = () => ({ [SENTINEL]: 'deleteField' });

// ---- storage ---------------------------------------------------------------
let store = null;
const listeners = new Set();

const encode = v => {
    if (v instanceof Date) return { __ts: v.getTime() };
    if (v instanceof FakeTimestamp) return { __ts: v.toMillis() };
    if (Array.isArray(v)) return v.map(encode);
    if (v && typeof v === 'object' && !v[SENTINEL]) {
        return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, encode(x)]));
    }
    return v;
};
const decode = v => {
    if (Array.isArray(v)) return v.map(decode);
    if (v && typeof v === 'object') {
        if (typeof v.__ts === 'number' && Object.keys(v).length === 1) return new FakeTimestamp(v.__ts);
        return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]));
    }
    return v;
};
const clone = v => JSON.parse(JSON.stringify(v));

function load() {
    if (store) return store;
    try {
        const raw = JSON.parse(localStorage.getItem(DB_KEY));
        if (raw && raw.version === SEED_VERSION && raw.docs) { store = raw.docs; return store; }
    } catch { /* fall through to seed */ }
    store = encode(buildSeed(new Date()));
    persist();
    return store;
}
function persist() {
    try { localStorage.setItem(DB_KEY, JSON.stringify({ version: SEED_VERSION, docs: store })); } catch { /* quota: keep in memory */ }
}
/** Test hook: forget the in-memory copy so the next call re-reads localStorage. */
export function __resetMemory() { store = null; listeners.clear(); }

// ---- refs ------------------------------------------------------------------
export const initializeFirestore = () => ({ type: 'firestore', demo: true });
export const persistentLocalCache = () => ({});
export const persistentMultipleTabManager = () => ({});
export const connectFirestoreEmulator = () => {};

const segs = p => p.split('/').filter(Boolean);
const autoId = () => 'demo' + Math.random().toString(36).slice(2, 12);
export function collection(base, ...path) {
    const p = (base && base.path ? [base.path, ...path] : path).join('/');
    return { type: 'collection', path: p, id: segs(p).pop() };
}
export function doc(base, ...path) {
    let p;
    if (typeof base === 'string') p = base;
    else if (base && base.type === 'collection' && path.length === 0) p = `${base.path}/${autoId()}`;
    else if (base && base.path) p = [base.path, ...path].join('/');
    else p = path.join('/');
    return { type: 'document', path: p, id: segs(p).pop(), parent: { type: 'collection', path: segs(p).slice(0, -1).join('/') } };
}

// ---- queries ---------------------------------------------------------------
export const where = (field, op, value) => ({ kind: 'where', field, op, value });
export const orderBy = (field, dir = 'asc') => ({ kind: 'orderBy', field, dir });
export const limit = n => ({ kind: 'limit', n });
export const startAfter = (...vals) => ({ kind: 'startAfter', vals });
export const or = (...cs) => ({ kind: 'or', cs });
export function query(base, ...constraints) {
    return { type: 'query', path: base.path, constraints: [...(base.constraints || []), ...constraints] };
}

const getField = (data, field) => field.split('.').reduce((o, k) => (o == null ? undefined : o[k]), data);
const cmpVal = v => (v instanceof FakeTimestamp ? v.toMillis() : v instanceof Date ? v.getTime() : v);
const eq = (a, b) => JSON.stringify(encode(a)) === JSON.stringify(encode(b));

function matches(data, c) {
    if (c.kind === 'or') return c.cs.some(x => matches(data, x));
    const v = getField(data, c.field);
    if (c.op === '==') return eq(v, c.value);
    if (c.op === 'array-contains') return Array.isArray(v) && v.some(x => eq(x, c.value));
    throw new Error(`Demo Firestore: operator ${c.op} is not supported`);
}

function runQuery(q) {
    const s = load();
    const depth = segs(q.path).length + 1;
    const prefix = q.path + '/';
    let rows = Object.keys(s)
        .filter(k => k.startsWith(prefix) && segs(k).length === depth)
        .map(k => ({ id: segs(k).pop(), path: k, data: decode(clone(s[k])) }));
    for (const c of q.constraints) {
        if (c.kind === 'where' || c.kind === 'or') rows = rows.filter(r => matches(r.data, c));
    }
    const orders = q.constraints.filter(c => c.kind === 'orderBy');
    if (orders.length) {
        rows = rows.filter(r => orders.every(o => getField(r.data, o.field) !== undefined));
        rows.sort((a, b) => {
            for (const o of orders) {
                const x = cmpVal(getField(a.data, o.field)), y = cmpVal(getField(b.data, o.field));
                if (x === y) continue;
                return (x < y ? -1 : 1) * (o.dir === 'desc' ? -1 : 1);
            }
            return 0;
        });
        const sa = q.constraints.find(c => c.kind === 'startAfter');
        if (sa) {
            const o = orders[0];
            const y = cmpVal(sa.vals[0]);
            const idx = rows.findIndex(r => {
                const x = cmpVal(getField(r.data, o.field));
                return o.dir === 'desc' ? x < y : x > y;
            });
            rows = idx < 0 ? [] : rows.slice(idx);
        }
    }
    const lim = q.constraints.find(c => c.kind === 'limit');
    if (lim) rows = rows.slice(0, lim.n);
    return rows;
}

// ---- snapshots -------------------------------------------------------------
function docSnap(ref, data) {
    return { id: ref.id, ref, exists: () => data !== undefined, data: () => data };
}
function querySnap(q) {
    const docs = runQuery(q).map(r => docSnap(doc(r.path), r.data));
    return { docs, empty: docs.length === 0, size: docs.length, query: q, forEach: fn => docs.forEach(fn), docChanges: () => [] };
}
const readDoc = ref => {
    const raw = load()[ref.path];
    return raw === undefined ? undefined : decode(clone(raw));
};

export async function getDoc(ref) { return docSnap(ref, readDoc(ref)); }
export async function getDocs(q) { return querySnap(q.type === 'collection' ? query(q) : q); }

export function onSnapshot(target, onNext, onError) {
    const fire = () => {
        try {
            onNext(target.type === 'document'
                ? docSnap(target, readDoc(target))
                : querySnap(target.type === 'collection' ? query(target) : target));
        } catch (e) { if (typeof onError === 'function') onError(e); else console.error('[demo]', e); }
    };
    let live = true;
    const wrapped = () => { if (live) fire(); };
    listeners.add(wrapped);
    Promise.resolve().then(wrapped);
    return () => { live = false; listeners.delete(wrapped); };
}

// ---- writes ----------------------------------------------------------------
function applyFields(existing, fields, now) {
    const out = { ...existing };
    for (const [key, raw] of Object.entries(fields)) {
        const parts = key.split('.');
        let target = out;
        for (const p of parts.slice(0, -1)) { target[p] = { ...(target[p] || {}) }; target = target[p]; }
        const last = parts[parts.length - 1];
        const v = raw && typeof raw === 'object' ? raw : null;
        const kind = v && v[SENTINEL];
        if (kind === 'serverTimestamp') target[last] = { __ts: now };
        else if (kind === 'deleteField') delete target[last];
        else if (kind === 'increment') target[last] = (Number(target[last]) || 0) + v.n;
        else if (kind === 'arrayUnion') {
            const cur = Array.isArray(target[last]) ? target[last] : [];
            target[last] = [...cur, ...v.v.map(encode).filter(x => !cur.some(c => eq(c, x)))];
        } else if (kind === 'arrayRemove') {
            target[last] = (Array.isArray(target[last]) ? target[last] : []).filter(c => !v.v.some(x => eq(c, x)));
        } else target[last] = encode(raw);
    }
    return out;
}
function commit(ops) {
    const s = load();
    const now = Date.now();
    for (const op of ops) {
        if (op.type === 'delete') { delete s[op.path]; continue; }
        const existing = s[op.path];
        if (op.type === 'update' && existing === undefined) {
            throw Object.assign(new Error(`No document to update: ${op.path}`), { code: 'not-found' });
        }
        const base = op.type === 'set' && !op.merge ? {} : existing || {};
        s[op.path] = applyFields(base, op.data, now);
    }
    persist();
    [...listeners].forEach(fn => Promise.resolve().then(fn));
}
const opFor = (type, ref, data, merge) => ({ type, path: ref.path, data, merge });

export async function setDoc(ref, data, options) { commit([opFor('set', ref, data, options?.merge === true)]); }
export async function updateDoc(ref, ...args) {
    const data = typeof args[0] === 'string'
        ? Object.fromEntries(Array.from({ length: args.length / 2 }, (_, i) => [args[2 * i], args[2 * i + 1]]))
        : args[0];
    commit([opFor('update', ref, data)]);
}
export async function addDoc(col, data) { const ref = doc(col); commit([opFor('set', ref, data, false)]); return ref; }
export async function deleteDoc(ref) { commit([{ type: 'delete', path: ref.path }]); }

export function writeBatch() {
    const ops = [];
    const b = {
        set: (ref, data, o) => (ops.push(opFor('set', ref, data, o?.merge === true)), b),
        update: (ref, data) => (ops.push(opFor('update', ref, data)), b),
        delete: ref => (ops.push({ type: 'delete', path: ref.path }), b),
        commit: async () => commit(ops)
    };
    return b;
}
export async function runTransaction(_db, fn) {
    const ops = [];
    const tx = {
        get: ref => getDoc(ref),
        set: (ref, data, o) => (ops.push(opFor('set', ref, data, o?.merge === true)), tx),
        update: (ref, data) => (ops.push(opFor('update', ref, data)), tx),
        delete: ref => (ops.push({ type: 'delete', path: ref.path }), tx)
    };
    const result = await fn(tx);
    commit(ops);
    return result;
}
