#!/usr/bin/env node
// ==========================================
// scripts/merge-traced-holes.mjs — the human merge step for traced holes
// ==========================================
//
//   node scripts/merge-traced-holes.mjs public/courses/keperra.traced.json \
//        --into public/courses/keperra.json --kinds green,bunker --holes 10,15,24
//
// Copies the chosen feature kinds for the chosen holes from a traced file
// into the course file the app serves, replacing any existing features of
// those kinds on that hole. Never touches tee, green points, line or
// bearing in the target (those stay authoritative), and only merges into
// holes that already exist there unless --allow-new is given. Records
// per-feature provenance so the wizard's attribution line can say where a
// polygon came from.

import { readFileSync, writeFileSync } from 'node:fs';

function usage() {
    console.error('usage: merge-traced-holes.mjs <traced.json> --into <course.json> [--kinds green,bunker] [--holes 10,15] [--allow-new]');
    process.exit(2);
}

const [src, ...args] = process.argv.slice(2);
const options = new Map();
for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (options.has(flag) || !['--into', '--kinds', '--holes', '--allow-new'].includes(flag)) usage();
    if (flag === '--allow-new') options.set(flag, true);
    else {
        const value = args[++i];
        if (!value?.trim() || value.startsWith('--')) usage();
        options.set(flag, value);
    }
}
const into = options.get('--into');
if (!src || src.startsWith('--') || !into) usage();
const kinds = new Set((options.get('--kinds') ?? 'green').split(',').map(s => s.trim()));
const only = options.has('--holes') ? new Set(options.get('--holes').split(',').map(Number)) : null;
if (kinds.has('') || (only && [...only].some(n => !Number.isSafeInteger(n) || n < 1))) usage();
const allowNew = options.has('--allow-new');

const traced = JSON.parse(readFileSync(src, 'utf8'));
const course = JSON.parse(readFileSync(into, 'utf8'));
course.holes ||= {};
const report = [];
let changed = false;
for (const [k, th] of Object.entries(traced.holes || {})) {
    const n = Number(k);
    if (only && !only.has(n)) continue;
    if (!course.holes[n] && !allowNew) {
        report.push(`hole ${n}: not in target, skipped (use --allow-new to copy the whole hole)`);
        continue;
    }
    const incoming = (th.features?.features || []).filter(f => kinds.has(f.properties?.golf));
    const replacedKinds = new Set(incoming.map(f => f.properties.golf));
    const copyLine = kinds.has('fairwayLine') && Array.isArray(th.fairwayLine) && th.fairwayLine.length >= 3;
    if (!incoming.length && !copyLine) {
        report.push(`hole ${n}: no ${[...kinds].join('/')} in the traced file, skipped`);
        continue;
    }
    const ch = course.holes[n] ??= { ...th, features: { type: 'FeatureCollection', features: [] } };
    if (copyLine) {
        ch.fairwayLine = th.fairwayLine.map(p => ({ lat: p.lat, lon: p.lon, widthM: Number(p.widthM) || 35 }));
        replacedKinds.add('fairwayLine');
    }
    const existing = ch.features?.features || [];
    const kept = existing.filter(f => !replacedKinds.has(f.properties?.golf));
    const replaced = existing.length - kept.length;
    const stamped = incoming.map(f => ({
        ...f,
        properties: {
            ...f.properties,
            source: th.features?.source?.provider || traced.source?.provider || 'traced',
            model: th.features?.source?.model || traced.source?.model || undefined,
            tracedAt: traced.source?.tracedAt,
        },
    }));
    if (stamped.length) {
        ch.features ||= { type: 'FeatureCollection' };
        ch.features.features = [...kept, ...stamped];
    }
    changed = true;
    ch.featuresSource = { ...(ch.featuresSource || {}), traced: { provider: traced.source?.provider, licence: traced.source?.licence, attribution: traced.source?.attribution, kinds: [...replacedKinds], mergedAt: new Date().toISOString().slice(0, 10) } };
    report.push(`hole ${n}: +${stamped.length} ${[...replacedKinds].join('/')} (replaced ${replaced} existing)`);
}
if (!changed) {
    console.log([...report, 'No matching features. Course unchanged.'].join('\n'));
    process.exit(0);
}
course.attributions = Array.from(new Set([...(course.attributions || []), course.source?.attribution, traced.source?.attribution].filter(Boolean)));
writeFileSync(into, JSON.stringify(course));
console.log(report.join('\n'));
console.log(`wrote ${into} (${Math.round(JSON.stringify(course).length / 1024)} KB)`);
