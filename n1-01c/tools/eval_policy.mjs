// N1-01C: which detector boxes Review detections should propose (score thresholds per class, merging of close
// boxes of the same class), measured on the stored detector outputs of nuScenes mini_val.
// For each policy: proposals per frame, wrong boxes (no GT of the class within 2 m, or a 2nd box on a matched
// object = one Esc each), GT objects (>= 5 LiDAR points, within range) that get a box (one less box to draw).
// The shipped policy is selectBatchDetections with its defaults (cvat-canvas3d/src/typescript/autoCuboid.ts).
//
// Usage:
//   node n1-01c/tools/eval_policy.mjs --frames ../data/nuscenes_eval/frames.json
//        --detections ../data/detector_out/det_minival_s10.json [--max-range 30] [--out n1-01c/results] [--tag minival_s10]

import fs from 'node:fs';
import path from 'node:path';
import {
    selectBatchDetections, DEFAULT_BATCH_SELECTION, bevIoU, angularDistance,
} from '../../cvat-canvas3d/src/typescript/autoCuboid.ts';
import { canonicalClassName } from '../../cvat-ui/src/utils/auto-cuboid-priors.ts';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
    return acc;
}, []));
if (!args.frames || !args.detections) throw new Error('--frames and --detections are required');
const baseDir = path.dirname(path.resolve(args.frames));
const outDir = path.resolve(args.out || 'n1-01c/results');
const tag = args.tag || path.basename(args.detections, '.json').replace(/^det_/, '');
const maxRange = Number(args['max-range'] || 30);
const classes = ['car', 'truck', 'bus', 'pedestrian'];

const manifest = JSON.parse(fs.readFileSync(args.frames, 'utf8'));
const det = JSON.parse(fs.readFileSync(args.detections, 'utf8'));
const readBin = (f) => {
    const b = fs.readFileSync(path.join(baseDir, f));
    return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
};
const pointsInside = (p, g) => {
    let n = 0;
    const c = Math.cos(-g.yaw); const s = Math.sin(-g.yaw);
    for (let i = 0; i < p.length / 3; i++) {
        const dx = p[i * 3] - g.cx; const dy = p[i * 3 + 1] - g.cy; const dz = p[i * 3 + 2] - g.cz;
        const lx = dx * c - dy * s; const ly = dx * s + dy * c;
        if (Math.abs(lx) <= g.l / 2 && Math.abs(ly) <= g.w / 2 && Math.abs(dz) <= g.h / 2) n++;
    }
    return n;
};
const frames = manifest.frames.filter((f) => det.detections[f.sample_token]).map((f) => {
    const pos = readBin(f.bin);
    const gts = f.boxes
        .map((g) => ({ ...g, cls: canonicalClassName(g.label) }))
        .filter((g) => classes.includes(g.cls) && Math.hypot(g.cx, g.cy) <= maxRange)
        .map((g) => ({ ...g, pts: pointsInside(pos, g) }));
    return { dets: det.detections[f.sample_token].filter((d) => classes.includes(d.label)), gts };
});

// merge: drop a box closer than r (m) to a higher-score box of the same class
function evaluate(options, merge = null) {
    const g = Object.fromEntries(['all', ...classes].map((c) => [c, { prop: 0, tp: 0, fp: 0, dup: 0, gt5: 0, found5: 0 }]));
    for (const fr of frames) {
        let props = selectBatchDetections(fr.dets, [], () => true, { ...options, maxRange }).selected;
        if (merge) {
            const kept = [];
            for (const d of [...props].sort((a, b) => b.score - a.score)) {
                const r = merge[d.label];
                if (!(r && kept.some((k) => k.label === d.label && Math.hypot(k.x - d.x, k.y - d.y) < r))) kept.push(d);
            }
            props = kept;
        }
        const matched = new Set();
        for (const d of [...props].sort((a, b) => b.score - a.score)) {
            let best = null; let bd = 2;
            for (const gt of fr.gts) {
                if (gt.cls !== d.label || gt.pts < 1 || matched.has(gt)) continue;
                const dist = Math.hypot(d.x - gt.cx, d.y - gt.cy);
                if (dist <= bd) { bd = dist; best = gt; }
            }
            const dup = !best && fr.gts.some((gt) => matched.has(gt) && gt.cls === d.label &&
                Math.hypot(d.x - gt.cx, d.y - gt.cy) <= 2);
            if (best) matched.add(best);
            for (const k of ['all', d.label]) {
                g[k].prop++;
                if (best) g[k].tp++; else if (dup) g[k].dup++; else g[k].fp++;
            }
        }
        for (const gt of fr.gts) {
            if (gt.pts < 5) continue;
            for (const k of ['all', gt.cls]) { g[k].gt5++; if (matched.has(gt)) g[k].found5++; }
        }
    }
    return g;
}

const policies = [
    ['score ≥ 0.5 (all classes)', { minScore: 0.5, minScoreByClass: {} }],
    ['shipped: car, truck ≥ 0.4, others ≥ 0.5', {}],
    ['car, truck, pedestrian ≥ 0.4, bus ≥ 0.5', { minScore: 0.4, minScoreByClass: { bus: 0.5 } }],
    ['pedestrian ≥ 0.6, others ≥ 0.5', { minScore: 0.5, minScoreByClass: { pedestrian: 0.6 } }],
    ['score ≥ 0.5 + merge pedestrians < 0.5 m', { minScore: 0.5, minScoreByClass: {} }, { pedestrian: 0.5 }],
    ['score ≥ 0.5 + merge pedestrians < 0.7 m', { minScore: 0.5, minScoreByClass: {} }, { pedestrian: 0.7 }],
    ['score ≥ 0.5 + merge pedestrians < 1.0 m', { minScore: 0.5, minScoreByClass: {} }, { pedestrian: 1.0 }],
];
// F-4 "accept all >= T": the boxes accepted without being looked at. Wrong ones must be found and deleted later;
// a correct box can still be poor (IoU < 0.5) or turned the wrong way (heading off by > 90°, car / truck / bus)
function acceptAll(threshold) {
    const a = { accepted: 0, wrong: 0, dup: 0, poor: 0, flipped: 0, oriented: 0, gt5: 0, found5: 0 };
    for (const fr of frames) {
        const props = selectBatchDetections(fr.dets, [], () => true, { maxRange, minScore: threshold, minScoreByClass: {} })
            .selected.sort((x, y) => y.score - x.score);
        const matched = new Map();
        for (const d of props) {
            a.accepted++;
            let best = null; let bd = 2;
            for (const gt of fr.gts) {
                if (gt.cls !== d.label || gt.pts < 1 || matched.has(gt)) continue;
                const dist = Math.hypot(d.x - gt.cx, d.y - gt.cy);
                if (dist <= bd) { bd = dist; best = gt; }
            }
            if (!best) {
                const dup = fr.gts.some((gt) => matched.has(gt) && gt.cls === d.label &&
                    Math.hypot(d.x - gt.cx, d.y - gt.cy) <= 2);
                if (dup) a.dup++; else a.wrong++;
                continue;
            }
            matched.set(best, d);
            if (bevIoU(d, { x: best.cx, y: best.cy, yaw: best.yaw, l: best.l, w: best.w }) < 0.5) a.poor++;
            if (d.label !== 'pedestrian') {
                a.oriented++;
                if (angularDistance(d.yaw, best.yaw, 2 * Math.PI) > Math.PI / 2) a.flipped++;
            }
        }
        for (const gt of fr.gts) if (gt.pts >= 5) { a.gt5++; if (matched.has(gt)) a.found5++; }
    }
    return a;
}
const acceptAllResults = [0.6, 0.7, 0.8, 0.9].map((t) => ({ threshold: t, ...acceptAll(t) }));

const results = policies.map(([name, options, merge]) => ({ name, options, merge: merge ?? null, groups: evaluate(options, merge) }));
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `policy_${tag}.json`), JSON.stringify({
    tag, frames: frames.length, maxRange, shipped: DEFAULT_BATCH_SELECTION, results, acceptAll: acceptAllResults,
}, null, 2));
const pc = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : '-');
const lines = [
    `# Review detections: which boxes to propose (${tag})`,
    '',
    `- ${frames.length} frames (nuScenes mini_val, stored detector outputs ${det.meta.sweeps} sweep(s)), within ${maxRange} m`,
    '- Wrong = no GT of the class within 2 m, or a 2nd box on a matched object (one Esc each). Found = GT objects with ≥ 5 LiDAR points that get a box (one less to draw by hand)',
    '',
    '| Policy | Group | Boxes / frame | Worth accepting | Wrong (no object / duplicate) | Objects found (≥ 5 pts) |',
    '|---|---|---:|---:|---|---|',
];
for (const r of results) {
    for (const k of ['all', ...classes]) {
        const x = r.groups[k];
        lines.push(`| ${r.name} | ${k} | ${(x.prop / frames.length).toFixed(1)} | ${pc(x.tp, x.prop)} | ${x.fp + x.dup} (${x.fp} / ${x.dup}) | ${x.found5} of ${x.gt5} (${pc(x.found5, x.gt5)}) |`);
    }
}
lines.push('', '## "Accept all ≥ T" (F-4): boxes accepted without being looked at', '',
    '- Wrong: no object of the class, or a 2nd box on one (to be found and deleted later). Poor: IoU < 0.5 with the GT. Flipped: heading off by > 90° (car / truck / bus). Objects found: GT ≥ 5 points that get a box this way',
    '',
    '| T | Accepted / frame | Wrong / frame (no object + duplicate) | Poor (IoU < 0.5) | Flipped heading | Objects found (≥ 5 pts) |',
    '|---:|---:|---:|---:|---:|---:|');
for (const a of acceptAllResults) {
    const right = a.accepted - a.wrong - a.dup;
    lines.push(`| ${a.threshold} | ${(a.accepted / frames.length).toFixed(1)} | ${((a.wrong + a.dup) / frames.length).toFixed(2)} (${a.wrong} + ${a.dup}) | ${pc(a.poor, right)} | ${pc(a.flipped, a.oriented)} | ${a.found5} of ${a.gt5} (${pc(a.found5, a.gt5)}) |`);
}
fs.writeFileSync(path.join(outDir, `policy_${tag}.md`), lines.join('\n') + '\n');
console.log(`${frames.length} frames written to ${outDir}`);
