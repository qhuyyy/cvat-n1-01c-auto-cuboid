// N1-01C F1 offline evaluation: refit of a misplaced cuboid, against nuScenes ground truth.
//
// Every GT box (classes, max range, min points) is PERTURBED with a seeded random generator, as a roughly
// placed box of an annotator would be: center shifted 0.5-1 m (random direction), z ±0.2 m, yaw ±15°,
// each size ×0.8-1.2. The refit (cvat-canvas3d/src/typescript/autoCuboid.ts refitCuboid, the same code as in
// CVAT) runs on the points of the frame; the errors of the perturbed box ("before") and of the refit ("after")
// against the GT are compared. Objects for which the refit makes no proposal keep the perturbed box.
//
// Usage:
//   node n1-01c/tools/eval_refit.mjs --frames ../data/nuscenes_eval/frames.json
//        [--classes car,truck,bus,pedestrian] [--max-range 50] [--min-points 5] [--frame-step 1]
//        [--seed 1] [--pad 1.0] [--size-from prior|box] [--size-mode prior|adaptive] [--out n1-01c/results] [--tag nuscenes_mini]

import fs from 'node:fs';
import path from 'node:path';
import { refitCuboid, angularDistance } from '../../cvat-canvas3d/src/typescript/autoCuboid.ts';
import { DIMENSION_PRIOR_PROFILES, canonicalClassName } from '../../cvat-ui/src/utils/auto-cuboid-priors.ts';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
    return acc;
}, []));
if (!args.frames) throw new Error('--frames is required');
const baseDir = path.dirname(path.resolve(args.frames));
const outDir = path.resolve(args.out || 'n1-01c/results');
const tag = args.tag || 'nuscenes_mini';
const classes = (args.classes || 'car,truck,bus,pedestrian').split(',');
const maxRange = Number(args['max-range'] || 50);
const minPoints = Number(args['min-points'] || 5);
const frameStep = Number(args['frame-step'] || 1);
const pad = Number(args.pad || 1.0);
const sizeFrom = args['size-from'] || 'prior';
const sizeMode = args['size-mode'] || 'prior';
const DEG = 180 / Math.PI;

function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const rand = mulberry32(Number(args.seed || 1));

const profile = DIMENSION_PRIOR_PROFILES.find((p) => p.id === 'nuscenes');
const priors = {};
for (const [cls, entry] of Object.entries(profile.classes)) {
    priors[cls] = { mean: entry.mean, range: entry.min && entry.max ? { min: entry.min, max: entry.max } : null };
}

function readBin(file) {
    const buf = fs.readFileSync(file);
    return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}

function pointsInside(positions, box) {
    let n = 0;
    const c = Math.cos(-box.yaw); const s = Math.sin(-box.yaw);
    for (let i = 0; i < positions.length / 3; i++) {
        const dx = positions[i * 3] - box.cx; const dy = positions[i * 3 + 1] - box.cy;
        const dz = positions[i * 3 + 2] - box.cz;
        const lx = dx * c - dy * s; const ly = dx * s + dy * c;
        if (Math.abs(lx) <= box.l / 2 && Math.abs(ly) <= box.w / 2 && Math.abs(dz) <= box.h / 2) n++;
    }
    return n;
}

// bird's-eye IoU of two oriented rectangles (polygon clipping)
function corners(x, y, yaw, l, w) {
    const c = Math.cos(yaw); const s = Math.sin(yaw);
    return [[1, 1], [-1, 1], [-1, -1], [1, -1]]
        .map(([a, b]) => [x + (a * l / 2) * c - (b * w / 2) * s, y + (a * l / 2) * s + (b * w / 2) * c]);
}
function clip(subject, clipper) {
    let out = subject;
    for (let i = 0; i < clipper.length && out.length; i++) {
        const [ax, ay] = clipper[i]; const [bx, by] = clipper[(i + 1) % clipper.length];
        const side = ([px, py]) => (bx - ax) * (py - ay) - (by - ay) * (px - ax);
        const input = out; out = [];
        for (let k = 0; k < input.length; k++) {
            const p = input[k]; const q = input[(k + 1) % input.length];
            const sp = side(p); const sq = side(q);
            if (sp >= 0) out.push(p);
            if ((sp >= 0) !== (sq >= 0)) {
                const t = sp / (sp - sq);
                out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
            }
        }
    }
    return out;
}
function area(poly) {
    let a = 0;
    for (let i = 0; i < poly.length; i++) {
        const [x1, y1] = poly[i]; const [x2, y2] = poly[(i + 1) % poly.length];
        a += x1 * y2 - x2 * y1;
    }
    return Math.abs(a) / 2;
}
function bevIoU(a, b) {
    const pa = corners(a.x, a.y, a.yaw, a.l, a.w); const pb = corners(b.x, b.y, b.yaw, b.l, b.w);
    const inter = area(clip(pa, pb));
    return inter / (a.l * a.w + b.l * b.w - inter);
}

function errors(pred, gt) {
    return {
        centerXY: Math.hypot(pred.x - gt.cx, pred.y - gt.cy),
        centerZ: Math.abs(pred.z - gt.cz),
        yaw360: angularDistance(pred.yaw, gt.yaw, 2 * Math.PI) * DEG,
        dL: Math.abs(pred.l - gt.l), dW: Math.abs(pred.w - gt.w), dH: Math.abs(pred.h - gt.h),
        iou: bevIoU(pred, { x: gt.cx, y: gt.cy, yaw: gt.yaw, l: gt.l, w: gt.w }),
    };
}

function stats(values) {
    if (!values.length) return null;
    const v = [...values].sort((a, b) => a - b);
    const q = (p) => v[Math.min(v.length - 1, Math.floor(p * (v.length - 1) + 0.5))];
    return { n: v.length, mean: v.reduce((a, b) => a + b, 0) / v.length, median: q(0.5), p90: q(0.9) };
}

const manifest = JSON.parse(fs.readFileSync(args.frames, 'utf8'));
const records = [];
const t0 = Date.now();
for (const frame of manifest.frames.filter((_, i) => i % frameStep === 0)) {
    const positions = readBin(path.join(baseDir, frame.bin));
    for (const gt of frame.boxes) {
        const cls = canonicalClassName(gt.label);
        if (!classes.includes(cls) || !priors[cls]) continue;
        const range = Math.hypot(gt.cx, gt.cy);
        if (range > maxRange) continue;
        const gtPoints = pointsInside(positions, gt);
        if (gtPoints < minPoints) continue;

        const shift = 0.5 + rand() * 0.5; const dir = rand() * 2 * Math.PI;
        const before = {
            x: gt.cx + shift * Math.cos(dir), y: gt.cy + shift * Math.sin(dir), z: gt.cz + (rand() - 0.5) * 0.4,
            yaw: gt.yaw + (rand() * 30 - 15) / DEG,
            l: gt.l * (0.8 + rand() * 0.4), w: gt.w * (0.8 + rand() * 0.4), h: gt.h * (0.8 + rand() * 0.4),
        };
        const box = [before.x, before.y, before.z, 0, 0, before.yaw, before.l, before.w, before.h];
        const r = refitCuboid(positions, box, priors[cls].mean,
            { sizeMode, dimensionRange: priors[cls].range }, { mode: 'directed', frontAxis: 0 }, { pad, sizeFrom });
        const rec = {
            frame: frame.name, cls, range, gtPoints, status: r.status, confidence: r.confidence,
            ms: r.diagnostics.elapsedMs, before: errors(before, gt),
        };
        if (r.points) {
            const [x, y, z, , , yaw, l, w, h] = r.points;
            rec.after = errors({ x, y, z, yaw, l, w, h }, gt);
        }
        records.push(rec);
    }
}

const metricKeys = ['iou', 'centerXY', 'centerZ', 'yaw360', 'dL', 'dW', 'dH'];
function summarize(recs) {
    const proposed = recs.filter((r) => r.after);
    // "kept" = what the annotator ends with if every proposal is accepted (no proposal: the perturbed box stays)
    const kept = (r) => r.after ?? r.before;
    const out = {
        objects: recs.length,
        proposed: proposed.length,
        confidence: ['high', 'medium', 'low'].map((c) => [c, recs.filter((r) => r.confidence === c).length]),
        iouImproved: proposed.filter((r) => r.after.iou > r.before.iou).length,
        centerImproved: proposed.filter((r) => r.after.centerXY < r.before.centerXY).length,
        flipped: proposed.filter((r) => r.after.yaw360 > 90).length,
        ms: stats(recs.map((r) => r.ms)),
        before: {}, after: {}, acceptAll: {},
    };
    for (const k of metricKeys) {
        out.before[k] = stats(proposed.map((r) => r.before[k]));
        out.after[k] = stats(proposed.map((r) => r.after[k]));
        out.acceptAll[k] = stats(recs.map((r) => kept(r)[k]));
        out.before[`${k}_all`] = stats(recs.map((r) => r.before[k]));
    }
    return out;
}

const groups = {};
for (const cls of ['all', ...classes]) {
    const recs = records.filter((r) => cls === 'all' || r.cls === cls);
    if (recs.length) groups[cls] = summarize(recs);
}
for (const [lo, hi] of [[5, 10], [10, 30], [30, 100], [100, Infinity]]) {
    const recs = records.filter((r) => r.gtPoints >= lo && r.gtPoints < hi);
    if (recs.length) groups[`points=${lo}-${hi === Infinity ? '' : hi - 1}`] = summarize(recs);
}
for (const conf of ['high', 'medium', 'low']) {
    const recs = records.filter((r) => r.confidence === conf);
    if (recs.length) groups[`confidence=${conf}`] = summarize(recs);
}

const summary = {
    tag, dataset: manifest.dataset, frames: Math.ceil(manifest.frames.length / frameStep), frameStep,
    filter: { classes, maxRange, minPoints }, pad, sizeFrom, sizeMode, seed: Number(args.seed || 1),
    perturbation: 'center shift 0.5-1 m (random direction), z ±0.2 m, yaw ±15°, L/W/H ×0.8-1.2 (uniform)',
    elapsedSec: (Date.now() - t0) / 1000, groups,
};
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `refit_${tag}.json`), JSON.stringify(summary, null, 2));

const f = (s, d = 2) => (s ? `${s.mean.toFixed(d)} / ${s.median.toFixed(d)} / ${s.p90.toFixed(d)}` : '-');
const ba = (g, k, d = 2) => `${f(g.before[k], d)} → ${f(g.after[k], d)}`;
const md = [
    `# F1 refit — offline evaluation on ${manifest.dataset} (${tag})`, '',
    `- Objects: classes ${classes.join(', ')}, range ≤ ${maxRange} m, ≥ ${minPoints} LiDAR points in the GT box; ` +
        `every ${frameStep} frame(s) of ${manifest.frames.length}`,
    `- Perturbation of the GT box ("before"): ${summary.perturbation}; seed ${summary.seed}`,
    `- Refit: refitCuboid (size from ${sizeFrom === 'box' ? 'the perturbed box' : 'the class prior (nuScenes profile)'}, size mode ${sizeMode}, heading 'directed'), footprint pad ${pad} m`,
    '- Before → after over the objects with a proposal: mean / median / p90. Yaw error over 360° (heading).',
    '- "Accept all": every proposal accepted, the perturbed box kept when there is none (all objects).', '',
    '| Group | Objects | Proposed | Conf. H/M/L | BEV IoU ↑ improved | Center XY ↓ improved | Flipped >90° | BEV IoU before → after | Center XY m | Center Z m | Yaw err ° | |ΔL| m | |ΔW| m | |ΔH| m | Accept all: IoU | ms |',
    '|---|---:|---:|---|---:|---:|---:|---|---|---|---|---|---|---|---|---:|',
    ...Object.entries(groups).map(([k, g]) => `| ${k} | ${g.objects} | ${g.proposed} | ` +
        `${g.confidence.map((c) => c[1]).join('/')} | ${g.iouImproved} (${(100 * g.iouImproved / Math.max(1, g.proposed)).toFixed(0)}%) | ` +
        `${g.centerImproved} (${(100 * g.centerImproved / Math.max(1, g.proposed)).toFixed(0)}%) | ${g.flipped} | ` +
        `${ba(g, 'iou')} | ${ba(g, 'centerXY')} | ${ba(g, 'centerZ')} | ${ba(g, 'yaw360', 1)} | ${ba(g, 'dL')} | ${ba(g, 'dW')} | ${ba(g, 'dH')} | ` +
        `${f(g.before.iou_all)} → ${f(g.acceptAll.iou)} | ${g.ms ? g.ms.mean.toFixed(1) : '-'} |`),
].join('\n');
fs.writeFileSync(path.join(outDir, `refit_${tag}.md`), `${md}\n`);
if (args.dump) fs.writeFileSync(args.dump, JSON.stringify(records));
console.log(md);
console.log(`\n${records.length} objects, ${summary.elapsedSec.toFixed(1)} s`);
