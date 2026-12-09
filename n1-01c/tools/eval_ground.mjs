// N1-01C F2 offline evaluation: ground lock, against nuScenes ground truth.
//
// For every GT object (classes, max range, min points) three boxes are compared WITHOUT and WITH ground lock
// (groundLockCuboid of cvat-canvas3d/src/typescript/autoCuboid.ts, the same code as in CVAT):
//   - click: Auto (click) proposal at the object point nearest (XY) to the GT center (geometric, prior size);
//   - refit: refit of the perturbed box (same perturbation and seed as eval_refit.mjs);
//   - moved: the perturbed box itself (a box placed by hand and moved: ground lock on move).
// Bottom error = bottom of the box - bottom of the GT box (signed); floating: > +0.2 m, sunken: < -0.2 m.
// The ground lock is evaluated for several minimum supports (ground points needed to change the box).
//
// Usage:
//   node n1-01c/tools/eval_ground.mjs --frames ../data/nuscenes_eval/frames.json
//        [--classes car,truck,bus,pedestrian] [--max-range 50] [--min-points 5] [--frame-step 1]
//        [--seed 1] [--supports 10,30,60] [--out n1-01c/results] [--tag nuscenes_mini]

import fs from 'node:fs';
import path from 'node:path';
import {
    estimateCuboid, refitCuboid, groundLockCuboid, DEFAULT_GROUND_LOCK_OPTIONS,
} from '../../cvat-canvas3d/src/typescript/autoCuboid.ts';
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
const supports = (args.supports || '10,30,60').split(',').map(Number);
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


const manifest = JSON.parse(fs.readFileSync(args.frames, 'utf8'));
const records = [];
const t0 = Date.now();
const asBox = (p) => ({ x: p[0], y: p[1], z: p[2], yaw: p[5], l: p[6], w: p[7], h: p[8] });
for (const frame of manifest.frames.filter((_, i) => i % frameStep === 0)) {
    const positions = readBin(path.join(baseDir, frame.bin));
    const count = positions.length / 3;
    for (const gt of frame.boxes) {
        const cls = canonicalClassName(gt.label);
        if (!classes.includes(cls) || !priors[cls]) continue;
        const range = Math.hypot(gt.cx, gt.cy);
        if (range > maxRange) continue;
        const gtPoints = pointsInside(positions, gt);
        if (gtPoints < minPoints) continue;

        // same random draws, in the same order, as eval_refit.mjs
        const shift = 0.5 + rand() * 0.5; const dir = rand() * 2 * Math.PI;
        const before = {
            x: gt.cx + shift * Math.cos(dir), y: gt.cy + shift * Math.sin(dir), z: gt.cz + (rand() - 0.5) * 0.4,
            yaw: gt.yaw + (rand() * 30 - 15) / DEG,
            l: gt.l * (0.8 + rand() * 0.4), w: gt.w * (0.8 + rand() * 0.4), h: gt.h * (0.8 + rand() * 0.4),
        };
        const moved = [before.x, before.y, before.z, 0, 0, before.yaw, before.l, before.w, before.h];
        const params = { sizeMode: 'prior', dimensionRange: priors[cls].range };
        const refit = refitCuboid(positions, moved, priors[cls].mean, params, { mode: 'directed', frontAxis: 0 });

        // click: object point (inside the GT box) nearest (XY) to the GT center
        const c = Math.cos(-gt.yaw); const s = Math.sin(-gt.yaw);
        let seed = -1; let best = Infinity;
        for (let i = 0; i < count; i++) {
            const dx = positions[i * 3] - gt.cx; const dy = positions[i * 3 + 1] - gt.cy;
            const dz = positions[i * 3 + 2] - gt.cz;
            const lx = dx * c - dy * s; const ly = dx * s + dy * c;
            if (Math.abs(lx) <= gt.l / 2 && Math.abs(ly) <= gt.w / 2 && Math.abs(dz) <= gt.h / 2) {
                const d = Math.hypot(dx, dy);
                if (d < best) { best = d; seed = i; }
            }
        }
        const click = seed >= 0 ? estimateCuboid(positions, seed, priors[cls].mean, params) : null;

        const gtBottom = gt.cz - gt.h / 2;
        const rec = { frame: frame.name, cls, range, gtPoints, cases: {} };
        const cases = { click: click?.points ?? null, refit: refit.points ?? null, moved };
        for (const [name, pts] of Object.entries(cases)) {
            if (!pts) continue;
            const entry = { off: { bottom: pts[2] - pts[8] / 2 - gtBottom, centerZ: Math.abs(pts[2] - gt.cz) } };
            for (const minSupport of supports) {
                const lock = groundLockCuboid(positions, pts, { minSupport });
                entry[`s${minSupport}`] = {
                    applied: lock.applied, reason: lock.reason, support: lock.support,
                    bottom: lock.points[2] - lock.points[8] / 2 - gtBottom, centerZ: Math.abs(lock.points[2] - gt.cz),
                };
            }
            rec.cases[name] = entry;
        }
        records.push(rec);
    }
}

const summarize = (values) => {
    const n = values.length;
    if (!n) return null;
    const abs = values.map((v) => Math.abs(v.bottom)).sort((a, b) => a - b);
    const cz = values.map((v) => v.centerZ).sort((a, b) => a - b);
    const q = (a, p) => a[Math.min(a.length - 1, Math.floor(p * (a.length - 1) + 0.5))];
    return {
        n,
        centerZ: { mean: cz.reduce((a, b) => a + b, 0) / n, median: q(cz, 0.5), p90: q(cz, 0.9) },
        bottomAbs: { mean: abs.reduce((a, b) => a + b, 0) / n, median: q(abs, 0.5), p90: q(abs, 0.9) },
        floating: values.filter((v) => v.bottom > 0.2).length / n,
        sunken: values.filter((v) => v.bottom < -0.2).length / n,
        applied: values.filter((v) => v.applied).length / n,
    };
};
const groupsOf = (r) => ['all', r.cls, r.range < 20 ? 'range<20' : r.range < 35 ? 'range 20-35' : 'range>=35'];
const variants = ['off', ...supports.map((s) => `s${s}`)];
const summary = {
    tag, dataset: manifest.dataset, frames: manifest.frames.length, frameStep, seed: Number(args.seed || 1),
    filter: { classes, maxRange, minPoints }, lockOptions: DEFAULT_GROUND_LOCK_OPTIONS, supports,
    elapsedSec: (Date.now() - t0) / 1000, cases: {},
};
for (const name of ['click', 'refit', 'moved']) {
    summary.cases[name] = {};
    const groups = ['all', ...classes, 'range<20', 'range 20-35', 'range>=35'];
    for (const g of groups) {
        const recs = records.filter((r) => r.cases[name] && groupsOf(r).includes(g));
        summary.cases[name][g] = Object.fromEntries(variants.map((v) => [v, summarize(recs.map((r) => r.cases[name][v]))]));
    }
}

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `ground_${tag}.json`), JSON.stringify(summary, null, 2));
const f = (s) => (s ? `${s.mean.toFixed(2)} / ${s.median.toFixed(2)} / ${s.p90.toFixed(2)}` : '-');
const pc = (x) => `${(x * 100).toFixed(0)}%`;
const lines = [
    `# F2 ground lock — offline evaluation on ${manifest.dataset} (${tag})`,
    '',
    `- Objects: classes ${classes.join(', ')}, range ≤ ${maxRange} m, ≥ ${minPoints} LiDAR points in the GT box; every ${frameStep} frame(s) of ${manifest.frames.length}`,
    '- Boxes: **click** = Auto (click) proposal (geometric, prior size) at the object point nearest the GT center; **refit** = F1 refit of the perturbed box; **moved** = the perturbed box itself (hand-placed box, ground lock on move). Perturbation as eval_refit.mjs (seed 1).',
    `- Ground lock: ring ${DEFAULT_GROUND_LOCK_OPTIONS.ringInner}-${DEFAULT_GROUND_LOCK_OPTIONS.ringOuter} m outside the footprint, histogram peak ±${DEFAULT_GROUND_LOCK_OPTIONS.groundBand} m, max shift ${DEFAULT_GROUND_LOCK_OPTIONS.maxShift} m; "lock sN" = needs ≥ N ground points, else the box is kept.`,
    '- Bottom error = box bottom − GT bottom. Floating: > +0.2 m, sunken: < −0.2 m. Values: mean / median / p90 (m). Heights stay as they are: center Z also contains the height error.',
    '',
    '| Box | Group | Objects | Variant | Changed | Center Z m | |Bottom| m | Floating | Sunken |',
    '|---|---|---:|---|---:|---|---|---:|---:|',
];
for (const [name, groups] of Object.entries(summary.cases)) {
    for (const [g, vs] of Object.entries(groups)) {
        for (const [v, s] of Object.entries(vs)) {
            if (!s) continue;
            lines.push(`| ${name} | ${g} | ${s.n} | ${v === 'off' ? 'off' : `lock ${v}`} | ${v === 'off' ? '-' : pc(s.applied)} | ${f(s.centerZ)} | ${f(s.bottomAbs)} | ${pc(s.floating)} | ${pc(s.sunken)} |`);
        }
    }
}
fs.writeFileSync(path.join(outDir, `ground_${tag}.md`), lines.join('\n') + '\n');
if (args.dump) fs.writeFileSync(args.dump, JSON.stringify(records));
console.log(`${records.length} objects, ${summary.elapsedSec.toFixed(1)} s`);
