/**
 * scripts/export-hand-traces.mjs - S6 Part 2b: pull hand-traced hole
 * features (the "Map this hole" card's output) out of Firestore and merge
 * them into the shipped course file, ready for the existing validator and
 * merge pipeline.
 *
 * OWNER-RUN ONLY. Dry runs use the local emulator. Writing without
 * --emulator reads Firestore through the owner's Admin SDK setup.
 *
 *   node scripts/export-hand-traces.mjs --course keperra --emulator     (dry run)
 *   node scripts/export-hand-traces.mjs --course keperra --write
 *   node scripts/export-hand-traces.mjs --course keperra --key sa.json --write
 *
 * What it does with the data:
 *   1. Reads every users/{uid}/holeTraces/{course}-{hole} doc for the course
 *      (newest updatedAt wins if several golfers traced the same hole).
 *   2. Converts the Firestore-safe storage shape (geometry.ring, points as
 *      {lon, lat} maps — Firestore forbids arrays nested in arrays) back to
 *      real GeoJSON: geometry.coordinates = [ring], ring closed.
 *   3. Re-validates the caps the client enforces: <= 12 features per hole,
 *      <= 200 vertices per closed ring, polygon rings only. A doc that fails
 *      is reported and skipped, never merged.
 *   4. --write merges the accepted traces into public/courses/<slug>.traced.json
 *      (creating the file from <slug>.json if it does not exist), marking each
 *      feature source: { provider: 'hand-trace', imagery }. The tracer's uid
 *      is never written: the course files are public, so provenance stays
 *      non-identifying (provider, imagery, tracedAt).
 *      Run scripts/validate-traced-holes.mjs and
 *      scripts/merge-traced-holes.mjs afterwards, exactly as for a model run.
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { golfTag } from '../src/golf-tags.js';
import { stripIdentity } from './strip-identity.mjs';
import { createRequire } from 'node:module';
import { checkSlug, fail, parseCli, readCourse } from './cli.mjs';

const { values, invalid } = parseCli(
    'Usage: node scripts/export-hand-traces.mjs --course <slug> (--emulator [--dry-run | --write] | --write [--key <sa.json>])\n'
    + 'Dry runs require the emulator at 127.0.0.1:8080. Only --write updates the traced file.\n'
    + 'Without --emulator, --write reads the owner project using --key or application defaults.',
    { strings: ['course', 'key'], flags: ['write', 'dry-run', 'emulator'] });
const { course, write, emulator, key } = values;
if (!course) invalid('--course is required');
checkSlug(course, invalid);
if (write && values['dry-run']) invalid('Choose either --dry-run or --write');
if (key && (emulator || !write)) invalid('--key requires --write without --emulator');
if (!write && !emulator) invalid('Use --emulator for a dry run');
const coursePath = path.resolve(`public/courses/${course}.json`);
const tracedPath = path.resolve(`public/courses/${course}.traced.json`);
const base = readCourse(coursePath);
const LIMITS = { maxFeatures: 12, maxVertices: 200 };

// ---- Firestore-safe -> GeoJSON -------------------------------------------
// Saved: { type:'Feature', properties:{golf}, geometry:{ type:'Polygon', ring:[{lon,lat},...] } }
// Export: { type:'Feature', properties:{golf, source}, geometry:{ type:'Polygon', coordinates:[ring] } }
function toGeoFeature(stored) {
    const ring = stored.geometry?.ring;
    if (!Array.isArray(ring) || ring.length < 4) return { error: `ring has ${ring?.length ?? 0} points (need >= 4)` };
    if (ring.length > LIMITS.maxVertices + 1) return { error: `ring has ${ring.length} points (cap ${LIMITS.maxVertices} + closure)` };
    for (const p of ring) {
        if (typeof p?.lon !== 'number' || typeof p?.lat !== 'number') return { error: 'ring point missing lon/lat' };
    }
    const closed = ring[0].lon === ring[ring.length - 1].lon && ring[0].lat === ring[ring.length - 1].lat;
    if (!closed) ring.push({ ...ring[0] }); // GeoJSON rings close
    return {
        type: 'Feature',
        properties: {
            // Older traces were saved as golf: 'water', which the course map
            // never drew; normalise to the OSM tag on the way out.
            golf: golfTag(stored.properties?.golf || 'unknown'),
            source: { provider: 'hand-trace', imagery: stored._imagery || null },
        },
        geometry: { type: 'Polygon', coordinates: [ring.map((p) => [p.lon, p.lat])] },
    };
}

// ---- load -----------------------------------------------------------------
async function loadTraces() {
    const require = createRequire(path.resolve('functions/package.json'));
    let admin;
    try { admin = require('firebase-admin'); }
    catch (error) {
        if (error.code === 'MODULE_NOT_FOUND') fail('Missing Firebase Admin SDK. Run npm ci --prefix functions from the repository root.');
        throw error;
    }
    const options = { projectId: 'golf-handicap-tracker-b677c' };
    if (emulator) {
        process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    } else if (key) {
        try { options.credential = admin.credential.cert(JSON.parse(fs.readFileSync(path.resolve(key), 'utf8'))); }
        catch { fail(`Cannot load --key file: ${key}. Check the path and JSON format.`); }
    } else {
        options.credential = admin.credential.applicationDefault();
    }
    admin.initializeApp(options);
    const db = admin.firestore();
    const users = await db.collection('users').listDocuments();
    const traces = [];
    for (const u of users) {
        const snap = await u.collection('holeTraces').where('features.meta.courseSlug', '==', course).get();
        for (const d of snap.docs) {
            traces.push({ uid: u.id, id: d.id, data: d.data() });
        }
    }
    return traces;
}

const traces = await loadTraces().catch(error => fail(`Could not load hand traces: ${error.message}`));

if (!traces.length) {
    console.log(`no hand traces for course "${course}"`);
    process.exit(0);
}

// ---- validate + convert ----------------------------------------------------
const byHole = {}; // holeNumber -> { trace, features }
let skipped = 0;
for (const t of traces) {
    const hole = String(t.data.features?.meta?.physicalHole ?? '');
    if (!hole) { console.error(`skip ${t.id}: no physicalHole`); skipped++; continue; }
    const fs_ = t.data.features?.features || [];
    if (fs_.length > LIMITS.maxFeatures) { console.error(`skip ${t.id}: ${fs_.length} features exceeds the cap`); skipped++; continue; }
    const features = [];
    let bad = null;
    for (const f of fs_) {
        const geo = toGeoFeature({ ...f, _imagery: t.data.source?.imagery || null });
        if (geo.error) { bad = geo.error; break; }
        features.push(geo);
    }
    if (bad) { console.error(`skip ${t.id}: ${bad}`); skipped++; continue; }
    const updatedAt = t.data.updatedAt || '';
    const prev = byHole[hole];
    if (!prev || updatedAt > prev.trace.data.updatedAt) {
        byHole[hole] = { trace: t, features };
    } else {
        console.log(`hole ${hole}: an older trace from ${t.uid} is superseded`);
    }
}

// ---- merge -----------------------------------------------------------------
let out;
if (fs.existsSync(tracedPath)) {
    out = readCourse(tracedPath);
} else {
    out = JSON.parse(JSON.stringify(base));
    out.source = {
        provider: 'hand-trace',
        tracedAt: new Date().toISOString(),
        licence: 'CC BY-SA',
        attribution: '© State of Queensland (Department of Natural Resources and Mines, Manufacturing and Regional and Rural Development) CC BY-SA',
    };
    out.notes = ['hand-traced holes via the Map this hole card (S6 Part 2)'];
}
out.holes = out.holes || {};
let merged = 0;
for (const [hole, { trace, features }] of Object.entries(byHole)) {
    const h = out.holes[hole];
    if (!h) { console.error(`hole ${hole}: not in ${course}.json, skipped`); skipped++; continue; }
    if (!write) {
        console.log(`[dry-run] hole ${hole}: would merge ${features.length} feature(s) from ${trace.uid}`);
        merged++;
        continue;
    }
    h.features = {
        type: 'FeatureCollection',
        source: {
            provider: 'hand-trace',
            imagery: trace.data.source?.imagery || null,
            tracedAt: trace.data.updatedAt,
        },
        features,
    };
    merged++;
}

if (write) {
    // Public file: drop any identity key, including ones an older export left.
    fs.writeFileSync(tracedPath, JSON.stringify(stripIdentity(out)));
    console.log(`wrote ${tracedPath} (${merged} hole(s) merged, ${skipped} skipped)`);
    console.log(`next: node scripts/validate-traced-holes.mjs "${tracedPath}"`);
    console.log(`then: node scripts/merge-traced-holes.mjs "${tracedPath}" --into "${coursePath}"`);
} else {
    console.log(`dry run: ${merged} hole(s) would merge, ${skipped} skipped. Pass --write to write.`);
}
