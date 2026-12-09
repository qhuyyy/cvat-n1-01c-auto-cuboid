// N1-01C: comparison of the ways to get a cuboid, on the SAME objects (nuScenes mini_val frames with stored
// detector outputs, GT objects of car / truck / bus / pedestrian within --max-range m with >= --min-points
// LiDAR points in the GT box):
//   click          the default auto cuboid click (geometric estimate, class prior size, heading 'directed');
//                  (the estimator speed-up of F1 is kept: identical results, faster)
//   click_detector the click with "Use 3D detector" (detection under the click, score >= 0.3, else geometric)
//   click_u        F-3: the click (detector off) then U: the cuboid replaced by the matching detector box
//                  (matchDetectionToCuboid, score >= 0.3), kept when there is none
//   rough / rough_u a rough box drawn by hand, simulated (GT + center offset up to 0.5 m per axis, yaw up to
//                  15°, size x 0.8-1.2, seeded), and the same box after U
//   review         F9 Review detections: detector boxes with score >= --score within --max-range m, matched to the
//                  GT (same class, center <= 2 m, greedy by score); an object without a matched box has no cuboid
// The click is simulated as in eval_offline.mjs: the object point nearest (XY) to the GT center.
// IoU "over all" counts an object without a cuboid as 0 (it has to be drawn by hand).
//
// Usage:
//   node n1-01c/tools/eval_compare.mjs --frames ../data/nuscenes_eval/frames.json
//        --detections ../data/detector_out/det_minival_s10.json [--max-range 30] [--min-points 5] [--score 0.5]
//        [--out n1-01c/results] [--tag minival_s10]

import fs from 'node:fs';
import path from 'node:path';
import {
    estimateCuboid, angularDistance, pickDetection, proposeFromDetection, applyHeadingConvention,
    matchDetectionToCuboid,
} from '../../cvat-canvas3d/src/typescript/autoCuboid.ts';
import { DIMENSION_PRIOR_PROFILES, canonicalClassName } from '../../cvat-ui/src/utils/auto-cuboid-priors.ts';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
    return acc;
}, []));
if (!args.frames || !args.detections) throw new Error('--frames and --detections are required');
const baseDir = path.dirname(path.resolve(args.frames));
const outDir = path.resolve(args.out || 'n1-01c/results');
const tag = args.tag || path.basename(args.detections, '.json').replace(/^det_/, '');
const classes = ['car', 'truck', 'bus', 'pedestrian'];
const maxRange = Number(args['max-range'] || 30);
const minPoints = Number(args['min-points'] || 5);
const reviewScore = Number(args.score || 0.5);
const DEG = 180 / Math.PI;

const profile = DIMENSION_PRIOR_PROFILES.find((p) => p.id === 'nuscenes');
const priors = {};
for (const [cls, e] of Object.entries(profile.classes)) {
    priors[cls] = { mean: e.mean, range: e.min && e.max ? { min: e.min, max: e.max } : null };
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


const rangeOf = (o) => Math.hypot(o.x ?? o.cx, o.y ?? o.cy);
const manifest = JSON.parse(fs.readFileSync(args.frames, 'utf8'));
const det = JSON.parse(fs.readFileSync(args.detections, 'utf8'));
const frames = manifest.frames.filter((f) => det.detections[f.sample_token]);
const methods = ['click', 'click_detector', 'click_u', 'rough', 'rough_u', 'review'];
let seedState = 12345;
const rand = () => { seedState = (seedState * 1103515245 + 12345) % 2147483648; return seedState / 2147483648; };
const uni = (a) => (rand() * 2 - 1) * a;
// U: the cuboid replaced by the matching detector box (heading convention as the click), else kept
const applyU = (box, frameDets, cls) => {
    if (!box) return null;
    const m = matchDetectionToCuboid(frameDets, [box.x, box.y, box.z, 0, 0, box.yaw, box.l, box.w, box.h], cls);
    return m ? toBox(applyHeadingConvention(proposeFromDetection(m.detection, null, cls), { mode: 'directed' })) : box;
};
const records = Object.fromEntries(methods.map((m) => [m, []]));
const toBox = (r) => (r?.points ? {
    x: r.points[0], y: r.points[1], z: r.points[2], yaw: r.points[5], l: r.points[6], w: r.points[7], h: r.points[8],
} : null);

for (const frame of frames) {
    const pos = readBin(path.join(baseDir, frame.bin));
    const gts = [];
    for (const g of frame.boxes) {
        const cls = canonicalClassName(g.label);
        if (!classes.includes(cls) || rangeOf(g) > maxRange) continue;
        const pts = pointsInside(pos, g);
        if (pts >= minPoints) gts.push({ ...g, cls, pts });
    }
    // F9 review: proposals of the frame matched to the GT (as eval_batch.mjs)
    const frameDets = det.detections[frame.sample_token];
    const proposals = frameDets.map((d) => ({ ...d, cls: canonicalClassName(d.label) }))
        .filter((d) => d.score >= reviewScore && classes.includes(d.cls) && rangeOf(d) <= maxRange)
        .sort((a, b) => b.score - a.score);
    const review = new Map();
    for (const d of proposals) {
        let best = null; let bd = 2;
        for (const g of gts) {
            if (g.cls !== d.cls || review.has(g)) continue;
            const dist = Math.hypot(d.x - g.cx, d.y - g.cy);
            if (dist <= bd) { bd = dist; best = g; }
        }
        if (best) review.set(best, d);
    }
    for (const g of gts) {
        // simulated click: object point nearest (XY) to the GT center (box + 0.1 m), as eval_offline.mjs
        const c = Math.cos(-g.yaw); const s = Math.sin(-g.yaw);
        let seed = -1; let bd = Infinity;
        for (let i = 0; i < pos.length / 3; i++) {
            const dx = pos[i * 3] - g.cx; const dy = pos[i * 3 + 1] - g.cy; const dz = pos[i * 3 + 2] - g.cz;
            const lx = dx * c - dy * s; const ly = dx * s + dy * c;
            if (Math.abs(lx) <= g.l / 2 + 0.1 && Math.abs(ly) <= g.w / 2 + 0.1 && Math.abs(dz) <= g.h / 2) {
                const d = Math.hypot(dx, dy);
                if (d < bd) { bd = d; seed = i; }
            }
        }
        const rough = {
            x: g.cx + uni(0.5), y: g.cy + uni(0.5), z: g.cz + uni(0.2), yaw: g.yaw + uni(15 / DEG),
            l: g.l * (1 + uni(0.2)), w: g.w * (1 + uni(0.2)), h: g.h * (1 + uni(0.2)),
        };
        const boxes = {
            click: null, click_detector: null, click_u: null, rough, rough_u: applyU(rough, frameDets, g.cls),
            review: review.get(g) ?? null,
        };
        if (seed >= 0) {
            const geo = applyHeadingConvention(estimateCuboid(pos, seed, priors[g.cls].mean, {
                sizeMode: 'prior', dimensionRange: priors[g.cls].range,
            }), { mode: 'directed' });
            boxes.click = toBox(geo);
            const d = pickDetection(frameDets, pos[seed * 3], pos[seed * 3 + 1], g.cls, { scoreThreshold: 0.3 });
            boxes.click_detector = d ?
                toBox(applyHeadingConvention(proposeFromDetection(d, null, g.cls), { mode: 'directed' })) : boxes.click;
            boxes.click_u = applyU(boxes.click, frameDets, g.cls);
        }
        for (const m of methods) {
            const p = boxes[m];
            records[m].push(p ? {
                cls: g.cls,
                iou: bevIoU(p, { x: g.cx, y: g.cy, yaw: g.yaw, l: g.l, w: g.w }),
                cXY: Math.hypot(p.x - g.cx, p.y - g.cy),
                cZ: Math.abs(p.z - g.cz),
                yaw180: angularDistance(p.yaw, g.yaw, Math.PI) * DEG,
                yaw360: angularDistance(p.yaw, g.yaw, 2 * Math.PI) * DEG,
            } : { cls: g.cls, none: true });
        }
    }
}

const median = (v) => {
    if (!v.length) return null;
    const a = [...v].sort((x, y) => x - y);
    return a[Math.min(a.length - 1, Math.floor(0.5 * (a.length - 1) + 0.5))];
};
const share = (v, f) => (v.length ? v.filter(f).length / v.length : null);
const results = {};
for (const m of methods) {
    results[m] = {};
    for (const grp of ['all', ...classes]) {
        const list = records[m].filter((r) => grp === 'all' || r.cls === grp);
        if (!list.length) continue;
        const ok = list.filter((r) => !r.none);
        const iouAll = list.map((r) => (r.none ? 0 : r.iou));
        const oriented = ok.filter((r) => r.cls !== 'pedestrian');
        results[m][grp] = {
            objects: list.length,
            withCuboid: ok.length / list.length,
            iouMeanAll: iouAll.reduce((a, b) => a + b, 0) / iouAll.length,
            iouOver05All: share(iouAll, (x) => x >= 0.5),
            iouOver07All: share(iouAll, (x) => x >= 0.7),
            iouMedian: median(ok.map((r) => r.iou)),
            cXYMedian: median(ok.map((r) => r.cXY)),
            cZMedian: median(ok.map((r) => r.cZ)),
            yawWithin10: share(oriented, (r) => r.yaw180 <= 10),
            flipped: share(oriented, (r) => r.yaw360 > 90),
        };
    }
}

const summary = {
    tag, dataset: manifest.dataset, detections: { file: args.detections, ...det.meta }, frames: frames.length,
    objects: records.click.length, classes, maxRange, minPoints, reviewScore, methods, results,
};
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `compare_${tag}.json`), JSON.stringify(summary, null, 2));
const pc = (x) => (x === null || x === undefined ? '-' : `${(x * 100).toFixed(0)}%`);
const n2 = (x) => (x === null || x === undefined ? '-' : x.toFixed(2));
const names = {
    click: 'Click (default)',
    click_detector: 'Click + "Use 3D detector"',
    click_u: 'Click, then U (F-3)',
    rough: 'Rough box by hand (simulated)',
    rough_u: 'Rough box, then U (F-3)',
    review: `Review detections (F9, score ≥ ${reviewScore})`,
};
const lines = [
    `# Ways to get a cuboid, compared on the same objects (${tag})`,
    '',
    `- ${records.click.length} GT objects (${classes.join(', ')}) within ${maxRange} m with ≥ ${minPoints} LiDAR points, ${frames.length} frames (nuScenes mini_val, scenes ${det.meta.scenes})`,
    `- Detector: ${det.meta.model} (${det.meta.sweeps} sweep(s)), stored outputs. Click estimate on the point cloud of frames.json (key frame sweep)`,
    '- Click: simulated, the object point nearest (XY) to the GT center (an ideal click)',
    '- IoU over all: bird\'s-eye IoU with the GT, an object without a cuboid counts 0 (drawn by hand). Medians over the objects with a cuboid',
    '- Yaw ≤ 10°: modulo 180° (front / back not checked), without pedestrians; Flipped: heading off by > 90° (Y to turn)',
    '',
    '| Method | Group | Objects | With cuboid | IoU mean (all) | IoU ≥ 0.5 (all) | IoU ≥ 0.7 (all) | IoU median | Center XY median m | Center Z median m | Yaw ≤ 10° | Flipped |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
];
for (const grp of ['all', ...classes]) {
    for (const m of methods) {
        const r = results[m][grp];
        if (!r) continue;
        lines.push(`| ${names[m]} | ${grp} | ${r.objects} | ${pc(r.withCuboid)} | ${n2(r.iouMeanAll)} | ${pc(r.iouOver05All)} | ${pc(r.iouOver07All)} | ${n2(r.iouMedian)} | ${n2(r.cXYMedian)} | ${n2(r.cZMedian)} | ${pc(r.yawWithin10)} | ${pc(r.flipped)} |`);
    }
}
fs.writeFileSync(path.join(outDir, `compare_${tag}.md`), lines.join('\n') + '\n');
console.log(`${frames.length} frames, ${records.click.length} objects written to ${outDir}`);
