// N1-01C F9 offline evaluation: all detector boxes of a frame proposed one by one (Enter accepts, Esc skips).
//
// Uses the stored outputs of the CVAT detector function (n1-01c/detector/detect_nuscenes.py, CenterPoint, all
// boxes with score >= 0.05) on nuScenes mini_val (the scenes the checkpoint was not trained on), and the GT of
// frames.json. For a score threshold and a max range, the proposals of a frame are the detections of the
// evaluated classes; they are matched to GT objects of the same class (greedy by score, center distance <= 2 m,
// as the nuScenes detection metric). Reported per threshold:
//   - proposals per frame, precision (proposals worth accepting), duplicates (a 2nd box on a matched object);
//   - recall: GT objects (>= 1 / >= 5 LiDAR points, within range) that get a proposal;
//   - quality of the matched proposals (what Enter would save): BEV IoU, center XY / Z, yaw, size errors.
//
// Usage:
//   node n1-01c/tools/eval_batch.mjs --frames ../data/nuscenes_eval/frames.json
//        --detections ../data/detector_out/det_minival_s10.json [--max-range 30] [--thresholds 0.3,0.4,0.5,0.6]
//        [--classes car,truck,bus,pedestrian] [--out n1-01c/results] [--tag minival_s10]

import fs from 'node:fs';
import path from 'node:path';
import { angularDistance } from '../../cvat-canvas3d/src/typescript/autoCuboid.ts';
import { canonicalClassName } from '../../cvat-ui/src/utils/auto-cuboid-priors.ts';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
    return acc;
}, []));
if (!args.frames || !args.detections) throw new Error('--frames and --detections are required');
const baseDir = path.dirname(path.resolve(args.frames));
const outDir = path.resolve(args.out || 'n1-01c/results');
const tag = args.tag || path.basename(args.detections, '.json');
const classes = (args.classes || 'car,truck,bus,pedestrian').split(',');
const maxRange = Number(args['max-range'] || 30);
const thresholds = (args.thresholds || '0.3,0.4,0.5,0.6').split(',').map(Number);
const DEG = 180 / Math.PI;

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
const det = JSON.parse(fs.readFileSync(args.detections, 'utf8'));
const frames = manifest.frames.filter((f) => det.detections[f.sample_token]);
const rangeOf = (o) => Math.hypot(o.x ?? o.cx, o.y ?? o.cy);

// GT of the evaluated frames (with point counts), once
const gtFrames = frames.map((frame) => {
    const positions = readBin(path.join(baseDir, frame.bin));
    const gts = [];
    for (const gt of frame.boxes) {
        const cls = canonicalClassName(gt.label);
        if (!classes.includes(cls) || rangeOf(gt) > maxRange) continue;
        gts.push({ ...gt, cls, points: pointsInside(positions, gt) });
    }
    return { frame, gts };
});

const stat = (values) => {
    if (!values.length) return null;
    const v = [...values].sort((a, b) => a - b);
    const q = (p) => v[Math.min(v.length - 1, Math.floor(p * (v.length - 1) + 0.5))];
    return { n: v.length, mean: v.reduce((a, b) => a + b, 0) / v.length, median: q(0.5), p90: q(0.9) };
};

const results = {};
for (const thr of thresholds) {
    const groups = {};
    const group = (k) => (groups[k] ??= {
        proposals: 0, tp: 0, dup: 0, fp: 0, gt1: 0, gt5: 0, found1: 0, found5: 0,
        iou: [], cXY: [], cZ: [], yaw: [], dL: [], dW: [], dH: [], scoresTP: [], scoresFP: [],
    });
    for (const { frame, gts } of gtFrames) {
        const dets = det.detections[frame.sample_token]
            .map((d) => ({ ...d, cls: canonicalClassName(d.label) }))
            .filter((d) => d.score >= thr && classes.includes(d.cls) && rangeOf(d) <= maxRange)
            .sort((a, b) => b.score - a.score);
        const matched = new Map();
        for (const d of dets) {
            for (const k of ['all', d.cls]) group(k).proposals++;
            // nearest unmatched GT of the same class within 2 m
            let best = null; let bd = 2.0;
            for (const g of gts) {
                if (g.cls !== d.cls || g.points < 1) continue;
                const dist = Math.hypot(d.x - g.cx, d.y - g.cy);
                if (dist <= bd && !matched.has(g)) { bd = dist; best = g; }
            }
            const nearMatched = !best && gts.some((g) => matched.has(g) && g.cls === d.cls &&
                Math.hypot(d.x - g.cx, d.y - g.cy) <= 2.0);
            for (const k of ['all', d.cls]) {
                const G = group(k);
                if (best) {
                    G.tp++;
                    G.scoresTP.push(d.score);
                    G.iou.push(bevIoU({ x: d.x, y: d.y, yaw: d.yaw, l: d.l, w: d.w }, { x: best.cx, y: best.cy, yaw: best.yaw, l: best.l, w: best.w }));
                    G.cXY.push(Math.hypot(d.x - best.cx, d.y - best.cy));
                    G.cZ.push(Math.abs(d.z - best.cz));
                    G.yaw.push(angularDistance(d.yaw, best.yaw, 2 * Math.PI) * DEG);
                    G.dL.push(Math.abs(d.l - best.l)); G.dW.push(Math.abs(d.w - best.w)); G.dH.push(Math.abs(d.h - best.h));
                } else if (nearMatched) {
                    G.dup++;
                    G.scoresFP.push(d.score);
                } else {
                    G.fp++;
                    G.scoresFP.push(d.score);
                }
            }
            if (best) matched.set(best, d);
        }
        for (const g of gts) {
            for (const k of ['all', g.cls]) {
                const G = group(k);
                if (g.points >= 1) { G.gt1++; if (matched.has(g)) G.found1++; }
                if (g.points >= 5) { G.gt5++; if (matched.has(g)) G.found5++; }
            }
        }
    }
    results[thr] = Object.fromEntries(Object.entries(groups).map(([k, G]) => [k, {
        proposals: G.proposals, perFrame: G.proposals / gtFrames.length, tp: G.tp, fp: G.fp, dup: G.dup,
        precision: G.proposals ? G.tp / G.proposals : null,
        gt1: G.gt1, recall1: G.gt1 ? G.found1 / G.gt1 : null, gt5: G.gt5, recall5: G.gt5 ? G.found5 / G.gt5 : null,
        iou: stat(G.iou), iouOver05: G.iou.length ? G.iou.filter((x) => x >= 0.5).length / G.iou.length : null,
        cXY: stat(G.cXY), cZ: stat(G.cZ), yaw: stat(G.yaw),
        yawWithin10: G.yaw.length ? G.yaw.filter((x) => x <= 10).length / G.yaw.length : null,
        flipped: G.yaw.length ? G.yaw.filter((x) => x > 90).length / G.yaw.length : null,
        dL: stat(G.dL), dW: stat(G.dW), dH: stat(G.dH),
    }]));
}

const summary = {
    tag, dataset: manifest.dataset, detections: { file: args.detections, ...det.meta }, frames: gtFrames.length,
    classes, maxRange, match: 'same class, center distance <= 2 m, greedy by score', results,
};
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `batch_${tag}.json`), JSON.stringify(summary, null, 2));
const pc = (x) => (x === null ? '-' : `${(x * 100).toFixed(0)}%`);
const f = (s, d = 2) => (s ? `${s.mean.toFixed(d)} / ${s.median.toFixed(d)} / ${s.p90.toFixed(d)}` : '-');
const lines = [
    `# F9 all detections of a frame — offline evaluation (${tag})`,
    '',
    `- Detector: ${det.meta.model} (${det.meta.sweeps} sweep(s), intensity ${det.meta.intensity}), stored outputs; ${gtFrames.length} frames of ${det.meta.scenes} (nuScenes mini_val, not in the training split)`,
    `- Proposals: detections of ${classes.join(', ')} with score ≥ threshold within ${maxRange} m of the sensor, one by one (Enter accepts, Esc skips)`,
    '- Match: same class, center distance ≤ 2 m (greedy by score). Duplicate = second box on an already matched object. Recall over GT objects within range with ≥ 1 / ≥ 5 LiDAR points',
    '- Quality of matched proposals (what Enter saves): mean / median / p90',
    '',
    '| Score ≥ | Group | Proposals (per frame) | Worth accepting | Wrong / duplicate | GT found (≥1 pt) | GT found (≥5 pts) | BEV IoU | IoU ≥ 0.5 | Center XY m | Center Z m | Yaw err ° | Yaw ≤10° | Flipped | |ΔL| m | |ΔW| m | |ΔH| m |',
    '|---|---|---|---:|---|---|---|---|---:|---|---|---|---:|---:|---|---|---|',
];
for (const thr of thresholds) {
    for (const k of ['all', ...classes]) {
        const r = results[thr][k];
        if (!r) continue;
        lines.push(`| ${thr} | ${k} | ${r.proposals} (${r.perFrame.toFixed(1)}) | ${pc(r.precision)} | ${r.fp} / ${r.dup} | ${pc(r.recall1)} of ${r.gt1} | ${pc(r.recall5)} of ${r.gt5} | ${f(r.iou)} | ${pc(r.iouOver05)} | ${f(r.cXY)} | ${f(r.cZ)} | ${f(r.yaw, 1)} | ${pc(r.yawWithin10)} | ${pc(r.flipped)} | ${f(r.dL)} | ${f(r.dW)} | ${f(r.dH)} |`);
    }
}
fs.writeFileSync(path.join(outDir, `batch_${tag}.md`), lines.join('\n') + '\n');
console.log(`${gtFrames.length} frames written to ${outDir}`);
