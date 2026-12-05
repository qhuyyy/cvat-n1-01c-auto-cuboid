// N1-01C offline evaluation of the auto-cuboid algorithm against ground-truth cuboids.
//
// The annotator click is SIMULATED: the object point (inside the GT box) closest in XY to the GT center,
// i.e. "the annotator clicks the visible point nearest to the middle of the object".
// The same algorithm code as in CVAT is used (cvat-canvas3d/src/typescript/autoCuboid.ts).
//
// Input: frames.json  {dataset, frames: [{name, bin | pcd, boxes: [{label, cx, cy, cz, l, w, h, yaw, num_lidar_pts?}]}]}
//   bin: float32 x y z (paths relative to frames.json); pcd: ascii / binary PCD.
// Usage:
//   node n1-01c/tools/eval_offline.mjs --frames <frames.json> --profile nuscenes [--priors priors_nuscenes.json]
//        [--classes car,truck,bus,pedestrian] [--out <dir>] [--tag name]
//        [--detections det.json --modes prior,detector [--det-thr 0.3]]
//   'detector' mode = click-to-select: the highest-scoring detection whose footprint contains the click
//   (same class first); if none, falls back to the geometric 'prior' estimate. Frames without detections
//   in det.json are skipped when --detections is given.

import fs from 'node:fs';
import path from 'node:path';
import {
    estimateCuboid, angularDistance, pickDetection, proposeFromDetection,
} from '../../cvat-canvas3d/src/typescript/autoCuboid.ts';
import { DIMENSION_PRIOR_PROFILES, canonicalClassName } from '../../cvat-ui/src/utils/auto-cuboid-priors.ts';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
    return acc;
}, []));
const framesPath = args.frames;
if (!framesPath) throw new Error('--frames is required');
const baseDir = path.dirname(path.resolve(framesPath));
const outDir = path.resolve(args.out || 'n1-01c/results');
const tag = args.tag || path.basename(baseDir);
const classes = (args.classes || 'car,truck,bus,pedestrian').split(',');
const DEG = 180 / Math.PI;

// ---------- priors
const profile = DIMENSION_PRIOR_PROFILES.find((p) => p.id === (args.profile || 'nuscenes'));
const priors = {};
for (const [cls, entry] of Object.entries(profile.classes)) {
    priors[cls] = { mean: entry.mean, range: entry.min && entry.max ? { min: entry.min, max: entry.max } : null };
}
let priorSource = `profile '${profile.id}' (cvat-ui/src/utils/auto-cuboid-priors.ts)`;
if (args.priors) {
    const stats = JSON.parse(fs.readFileSync(args.priors, 'utf8')).classes;
    for (const [cls, s] of Object.entries(stats)) {
        priors[cls] = { mean: s.mean, range: { min: s.p5, max: s.p95 } };
    }
    priorSource = `dataset statistics ${args.priors} (mean, p5/p95)`;
}

// ---------- point cloud readers
function readBin(file) {
    const buf = fs.readFileSync(file);
    return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}

function readPCD(file) {
    const buf = fs.readFileSync(file);
    const headerEnd = buf.indexOf('DATA');
    const lineEnd = buf.indexOf('\n', headerEnd);
    const header = buf.subarray(0, lineEnd).toString('ascii');
    const get = (k) => (header.match(new RegExp(`^${k} (.*)$`, 'm')) || [])[1]?.trim().split(/\s+/);
    const fields = get('FIELDS'); const size = get('SIZE').map(Number); const type = get('TYPE');
    const count = (get('COUNT') || fields.map(() => '1')).map(Number);
    const n = Number(get('POINTS')[0]); const data = get('DATA')[0];
    const out = new Float32Array(n * 3);
    const ix = ['x', 'y', 'z'].map((f) => fields.indexOf(f));
    if (data === 'ascii') {
        const lines = buf.subarray(lineEnd + 1).toString('ascii').split('\n');
        for (let i = 0; i < n; i++) {
            const v = lines[i].trim().split(/\s+/);
            for (let k = 0; k < 3; k++) out[i * 3 + k] = Number(v[ix[k]]);
        }
        return out;
    }
    if (data !== 'binary') throw new Error(`unsupported PCD DATA ${data}`);
    const offsets = []; let stride = 0;
    fields.forEach((_, i) => { offsets.push(stride); stride += size[i] * count[i]; });
    const view = new DataView(buf.buffer, buf.byteOffset + lineEnd + 1);
    for (let i = 0; i < n; i++) {
        for (let k = 0; k < 3; k++) {
            const f = ix[k];
            if (type[f] !== 'F' || size[f] !== 4) throw new Error('x/y/z must be float32');
            out[i * 3 + k] = view.getFloat32(i * stride + offsets[f], true);
        }
    }
    return out;
}

// ---------- helpers
function insideBox(positions, box, margin = 0.1) {
    const idx = [];
    const c = Math.cos(-box.yaw); const s = Math.sin(-box.yaw);
    for (let i = 0; i < positions.length / 3; i++) {
        const dx = positions[i * 3] - box.cx; const dy = positions[i * 3 + 1] - box.cy;
        const dz = positions[i * 3 + 2] - box.cz;
        const lx = dx * c - dy * s; const ly = dx * s + dy * c;
        if (Math.abs(lx) <= box.l / 2 + margin && Math.abs(ly) <= box.w / 2 + margin && Math.abs(dz) <= box.h / 2) {
            idx.push(i);
        }
    }
    return idx;
}

function stats(values) {
    if (!values.length) return null;
    const v = [...values].sort((a, b) => a - b);
    const q = (p) => v[Math.min(v.length - 1, Math.floor(p * (v.length - 1) + 0.5))];
    return { n: v.length, mean: v.reduce((a, b) => a + b, 0) / v.length, median: q(0.5), p90: q(0.9) };
}

// ---------- run
const manifest = JSON.parse(fs.readFileSync(framesPath, 'utf8'));
const detFile = args.detections ? JSON.parse(fs.readFileSync(args.detections, 'utf8')) : null;
const detThr = Number(args['det-thr'] || 0.3);

const records = [];
let notClickable = 0;
const t0 = Date.now();
const frameStep = Number(args['frame-step'] || 1);
const sizeModes = (args.modes || 'prior,adaptive').split(',');
for (const frame of manifest.frames.filter((_, i) => i % frameStep === 0)) {
    if (detFile && !detFile.detections[frame.sample_token]) continue;
    const positions = frame.bin ? readBin(path.join(baseDir, frame.bin)) : readPCD(path.join(baseDir, frame.pcd));
    for (const box of frame.boxes) {
        const cls = canonicalClassName(box.label);
        if (!classes.includes(cls) || !priors[cls]) continue;
        const inside = insideBox(positions, box);
        if (!inside.length) { notClickable++; continue; }
        let seed = inside[0]; let best = Infinity;
        for (const i of inside) {
            const d = Math.hypot(positions[i * 3] - box.cx, positions[i * 3 + 1] - box.cy);
            if (d < best) { best = d; seed = i; }
        }
        for (const sizeMode of sizeModes) {
            let r; let source = 'geometric';
            const det = sizeMode === 'detector' ? pickDetection(
                detFile.detections[frame.sample_token], positions[seed * 3], positions[seed * 3 + 1], cls,
                { scoreThreshold: detThr },
            ) : null;
            if (det) {
                source = 'detector';
                r = proposeFromDetection(det, null, cls);
                r.detScore = det.score; r.detLabel = det.label;
            } else {
                r = estimateCuboid(positions, seed, priors[cls].mean, {
                    sizeMode: sizeMode === 'detector' ? 'prior' : sizeMode, dimensionRange: priors[cls].range,
                });
            }
            const rec = {
                frame: frame.name, cls, sizeMode, gt: box, gtPoints: inside.length, numLidarPts: box.num_lidar_pts ?? null,
                range: Math.hypot(box.cx, box.cy), status: r.status, confidence: r.confidence, warnings: r.warnings,
                ms: r.diagnostics.elapsedMs, source, detScore: r.detScore ?? null, detLabel: r.detLabel ?? null,
            };
            if (r.points) {
                const [x, y, z, , , yaw, l, w, h] = r.points;
                // center error in the GT box frame (along / across the GT heading)
                const ex = x - box.cx; const ey = y - box.cy;
                Object.assign(rec, {
                    pred: { x, y, z, yaw, l, w, h },
                    errAlong: ex * Math.cos(box.yaw) + ey * Math.sin(box.yaw),
                    errAcross: -ex * Math.sin(box.yaw) + ey * Math.cos(box.yaw),
                    yawErr180: angularDistance(yaw, box.yaw, Math.PI) * DEG,
                    yawErr360: angularDistance(yaw, box.yaw, 2 * Math.PI) * DEG,
                    yawDefined: r.yawDefined,
                    centerXY: Math.hypot(x - box.cx, y - box.cy),
                    centerZ: Math.abs(z - box.cz),
                    dL: Math.abs(l - box.l), dW: Math.abs(w - box.w), dH: Math.abs(h - box.h),
                    rL: Math.abs(l - box.l) / box.l, rW: Math.abs(w - box.w) / box.w, rH: Math.abs(h - box.h) / box.h,
                    // reference: the default CVAT "Draw cuboid" box (1 x 1 x 1 m, yaw 0) placed at the same click
                    baseYawErr180: angularDistance(0, box.yaw, Math.PI) * DEG,
                    baseDL: Math.abs(1 - box.l), baseDW: Math.abs(1 - box.w), baseDH: Math.abs(1 - box.h),
                    baseRL: Math.abs(1 - box.l) / box.l, baseRW: Math.abs(1 - box.w) / box.w, baseRH: Math.abs(1 - box.h) / box.h,
                });
            }
            records.push(rec);
        }
    }
}

const summarize = (recs) => {
    const ok = recs.filter((r) => typeof r.yawErr180 === 'number');
    const yawRecs = ok.filter((r) => r.yawDefined);
    const pick = (k, list = ok) => stats(list.map((r) => r[k]));
    return {
        objects: recs.length,
        proposed: ok.length,
        noCuboid: recs.length - ok.length,
        confidence: ['high', 'medium', 'low', 'none'].map((c) => [c, recs.filter((r) => r.confidence === c).length]),
        yawErr180: pick('yawErr180', yawRecs),
        yawErr360: pick('yawErr360', yawRecs),
        yawWithin10: yawRecs.length ? yawRecs.filter((r) => r.yawErr180 <= 10).length / yawRecs.length : null,
        centerXY: pick('centerXY'), centerZ: pick('centerZ'),
        dL: pick('dL'), dW: pick('dW'), dH: pick('dH'), rL: pick('rL'), rW: pick('rW'), rH: pick('rH'),
        baseYawErr180: pick('baseYawErr180', yawRecs), baseDL: pick('baseDL'), baseDW: pick('baseDW'), baseDH: pick('baseDH'),
        baseRL: pick('baseRL'), baseRW: pick('baseRW'), baseRH: pick('baseRH'),
        ms: pick('ms', recs),
    };
};

const summary = { tag, frameStep, detections: detFile ? { file: args.detections, thr: detThr, ...detFile.meta } : null, dataset: manifest.dataset, priorSource, clickModel: 'simulated: object point nearest (XY) to the GT center', notClickable, elapsedSec: (Date.now() - t0) / 1000, groups: {} };
for (const sizeMode of sizeModes) {
    for (const cls of ['all', ...classes]) {
        const recs = records.filter((r) => r.sizeMode === sizeMode && (cls === 'all' || r.cls === cls));
        if (recs.length) summary.groups[`${sizeMode}/${cls}`] = summarize(recs);
    }
    // stratified by the number of LiDAR points of the object (inside the GT box)
    for (const [lo, hi] of [[1, 10], [10, 30], [30, 100], [100, Infinity]]) {
        const recs = records.filter((r) => r.sizeMode === sizeMode && r.gtPoints >= lo && r.gtPoints < hi);
        if (recs.length) summary.groups[`${sizeMode}/points=${lo}-${hi === Infinity ? '' : hi - 1}`] = summarize(recs);
    }
    for (const src of ['detector', 'geometric']) {
        const recs = records.filter((r) => r.sizeMode === sizeMode && r.source === src);
        if (sizeMode === 'detector' && recs.length) summary.groups[`${sizeMode}/source=${src}`] = summarize(recs);
    }
    for (const conf of ['high', 'medium', 'low']) {
        const recs = records.filter((r) => r.sizeMode === sizeMode && r.confidence === conf);
        if (recs.length) summary.groups[`${sizeMode}/confidence=${conf}`] = summarize(recs);
    }
}

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `offline_${tag}.json`), JSON.stringify(summary, null, 2));
const f = (s, d = 2) => (s ? `${s.mean.toFixed(d)} / ${s.median.toFixed(d)} / ${s.p90.toFixed(d)}` : '-');
const pct = (s) => (s ? `${(s.mean * 100).toFixed(1)}%` : '-');
const md = [
    `# Offline evaluation — ${manifest.dataset} (${tag})`, '',
    `- Priors: ${priorSource}`,
    `- Frames: every ${frameStep} frame(s) of ${manifest.frames.length}`,
    `- Click: ${summary.clickModel}; GT objects with no point inside the box are not clickable (${notClickable} skipped)`,
    '- Errors: mean / median / p90. Yaw error modulo 180° (heading not estimated) over objects with a defined yaw.',
    '- "Default box" = CVAT standard Draw cuboid (1×1×1 m, yaw 0) at the same click, for reference.', '',
    '| Group | Objects | Proposed | Conf. H/M/L | Yaw err ° | Yaw ≤10° | Center XY m | Center Z m | |ΔL| m | |ΔW| m | |ΔH| m | rel L/W/H | Default box: yaw err ° | Default box: rel L/W/H | ms |',
    '|---|---:|---:|---|---|---:|---|---|---|---|---|---|---|---|---|',
    ...Object.entries(summary.groups).map(([k, g]) => `| ${k} | ${g.objects} | ${g.proposed} | ${g.confidence.slice(0, 3).map((c) => c[1]).join('/')} | ${f(g.yawErr180, 1)} | ${g.yawWithin10 === null ? '-' : `${(g.yawWithin10 * 100).toFixed(0)}%`} | ${f(g.centerXY)} | ${f(g.centerZ)} | ${f(g.dL)} | ${f(g.dW)} | ${f(g.dH)} | ${pct(g.rL)} / ${pct(g.rW)} / ${pct(g.rH)} | ${f(g.baseYawErr180, 1)} | ${pct(g.baseRL)} / ${pct(g.baseRW)} / ${pct(g.baseRH)} | ${g.ms ? g.ms.mean.toFixed(1) : '-'} |`),
].join('\n');
fs.writeFileSync(path.join(outDir, `offline_${tag}.md`), `${md}\n`);
// --dump <file>: per-object records (for diagnostics)
if (args.dump) fs.writeFileSync(args.dump, JSON.stringify(records));
console.log(md);
