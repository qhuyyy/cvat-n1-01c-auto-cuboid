// N1-01C F-8: updating CVAT tracks from the detector (nuScenes). Frame t is assumed annotated as tracks (its GT, one
// track per object). On frame t+step every track gets at most one detector box (associateTracks): is it the box of
// the same object, and how good is the update?
//   motion none       the track box of t as CVAT holds it (same sensor coordinates, no motion)
//   motion estimated  moved by estimateFrameMotion (detector boxes of both frames: what CVAT can do)
//   motion true       moved by the true ego motion (upper bound)
// Tracks: GT objects of t (car, truck, bus, pedestrian) within --max-range + 5 m. Evaluated: the tracks whose object
// is on t+step within --max-range with >= --min-points points ("visible"); the others ("gone": left, hidden) should
// get no update. Identity of a detector box: the GT object of t+step it matches (same class, greedy by score, center
// within 2 m); an update is right when the box is the one of the track's object.
//
// Usage: node n1-01c/tools/eval_tracks.mjs --frames ../data/nuscenes_eval/frames.json
//        --tracks ../data/nuscenes_eval/tracks.json --detections ../data/detector_out/det_minival_s10.json
//        [--step 1] [--max-range 30] [--min-points 5] [--out n1-01c/results] [--tag minival_s10]

import fs from 'node:fs';
import path from 'node:path';
import {
    associateTracks, estimateFrameMotion, bevIoU, angularDistance, HEADING_FROM_PREVIOUS_CLASSES,
} from '../../cvat-canvas3d/src/typescript/autoCuboid.ts';
import { canonicalClassName } from '../../cvat-ui/src/utils/auto-cuboid-priors.ts';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
    return acc;
}, []));
if (!args.frames || !args.tracks || !args.detections) throw new Error('--frames, --tracks and --detections are required');
const baseDir = path.dirname(path.resolve(args.frames));
const outDir = path.resolve(args.out || 'n1-01c/results');
const step = Number(args.step || 1);
const tag = (args.tag || path.basename(args.detections, '.json').replace(/^det_/, '')) + (step > 1 ? `_step${step}` : '');
const maxRange = Number(args['max-range'] || 30);
const minPoints = Number(args['min-points'] || 5);
const classes = ['car', 'truck', 'bus', 'pedestrian'];

const manifest = JSON.parse(fs.readFileSync(args.frames, 'utf8'));
const tracks = JSON.parse(fs.readFileSync(args.tracks, 'utf8')).samples;
const det = JSON.parse(fs.readFileSync(args.detections, 'utf8'));
const byToken = new Map(manifest.frames.map((f) => [f.sample_token, f]));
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
const toGlobal = (T, p) => T.rotation.map((row, i) => row[0] * p[0] + row[1] * p[1] + row[2] * p[2] + T.translation[i]);
const toLocal = (T, g) => {
    const d = g.map((v, i) => v - T.translation[i]);
    return [0, 1, 2].map((j) => T.rotation[0][j] * d[0] + T.rotation[1][j] * d[1] + T.rotation[2][j] * d[2]);
};
const yawToGlobal = (T, yaw) => Math.atan2(
    T.rotation[1][0] * Math.cos(yaw) + T.rotation[1][1] * Math.sin(yaw),
    T.rotation[0][0] * Math.cos(yaw) + T.rotation[0][1] * Math.sin(yaw),
);
const yawToLocal = (T, yaw) => {
    const v = [Math.cos(yaw), Math.sin(yaw), 0];
    const l = [0, 1].map((j) => T.rotation[0][j] * v[0] + T.rotation[1][j] * v[1] + T.rotation[2][j] * v[2]);
    return Math.atan2(l[1], l[0]);
};
const isDirected = (c) => HEADING_FROM_PREVIOUS_CLASSES.includes(c);

// variants: motion x association gate x size
const variants = [
    { name: 'no motion (CVAT track as is), gate 2 m', motion: 'none', opts: { scoreThreshold: 0.3 } },
    { name: 'estimated motion, gate 2 m', motion: 'est', opts: { scoreThreshold: 0.3 } },
    { name: 'estimated motion, overlap only', motion: 'est', opts: { maxDistance: 0, scoreThreshold: 0.3 } },
    { name: 'estimated motion, gate 4 m', motion: 'est', opts: { maxDistance: 4, scoreThreshold: 0.3 } },
    { name: 'estimated motion, gate 2 m, detector size', motion: 'est', opts: { keepSize: false, scoreThreshold: 0.3 } },
    { name: 'true ego motion, gate 2 m', motion: 'true', opts: { scoreThreshold: 0.3 } },
    { name: 'estimated motion + velocity, gate 2 m, score >= 0.3', motion: 'est', opts: { scoreThreshold: 0.3 }, velocity: true },
    { name: 'estimated motion + velocity, gate 4 m, score >= 0.3', motion: 'est', opts: { maxDistance: 4, scoreThreshold: 0.3 }, velocity: true },
    { name: 'estimated motion + velocity, gate 2 m, score >= 0.4', motion: 'est', opts: { scoreThreshold: 0.4, scoreByClass: {} }, velocity: true },
    { name: 'velocity, gate 2 m, score >= 0.5', motion: 'est', opts: { scoreThreshold: 0.5, scoreByClass: {} }, velocity: true },
    { name: 'score car/truck 0.4, others 0.5 (shipped)', motion: 'est', opts: {}, velocity: true },
    { name: 'shipped + pedestrian gate 1 m', motion: 'est', opts: { maxDistanceByClass: { pedestrian: 1 } }, velocity: true },
    { name: 'shipped + pedestrian gate 1.5 m', motion: 'est', opts: { maxDistanceByClass: { pedestrian: 1.5 } }, velocity: true },
    { name: 'shipped, detector size (keepSize off)', motion: 'est', opts: { keepSize: false }, velocity: true },
];
const previousOf = new Map();
for (const [tk, t] of Object.entries(tracks)) if (t.next) previousOf.set(t.next, tk);
const rec = variants.map(() => []);
const gone = variants.map(() => ({ tracks: 0, updated: 0 }));
let pairs = 0; let noEstimate = 0;

for (const [token, tr] of Object.entries(tracks)) {
    let nextToken = token;
    for (let i = 0; i < step && nextToken; i++) nextToken = tracks[nextToken]?.next ?? null;
    const next = nextToken && tracks[nextToken];
    const fa = byToken.get(token); const fb = nextToken && byToken.get(nextToken);
    if (!next || !fa || !fb || !det.detections[token] || !det.detections[nextToken]) continue;
    pairs++;
    const posB = readBin(fb.bin);
    const dets = det.detections[nextToken];
    // GT of t+step with identity and points
    const gtB = fb.boxes.map((g, i) => ({ ...g, cls: canonicalClassName(g.label), inst: next.instances[i] }))
        .filter((g) => classes.includes(g.cls))
        .map((g) => ({ ...g, pts: pointsInside(posB, g) }));
    const gtByInst = new Map(gtB.map((g) => [g.inst, g]));
    // identity of each detector box (same class, greedy by score, center <= 2 m)
    const identity = new Map();
    const taken = new Set();
    for (const d of [...dets].filter((d) => d.score >= 0.3).sort((a, b) => b.score - a.score)) {
        let best = null; let bd = 2;
        for (const g of gtB) {
            if (g.cls !== canonicalClassName(d.label) || taken.has(g.inst) || g.pts < 1) continue;
            const dist = Math.hypot(d.x - g.cx, d.y - g.cy);
            if (dist <= bd) { bd = dist; best = g; }
        }
        if (best) { identity.set(d, best.inst); taken.add(best.inst); }
    }
    // tracks of t
    const trackList = fa.boxes.map((a, i) => ({ a, cls: canonicalClassName(a.label), inst: tr.instances[i] }))
        .filter((t) => t.inst && classes.includes(t.cls) && Math.hypot(t.a.cx, t.a.cy) <= maxRange + 5)
        .map((t, id) => ({ ...t, id }));
    const est = estimateFrameMotion(det.detections[token], dets);
    if (!est) noEstimate++;
    // true motion as a FrameMotion (2D)
    const o = toLocal(next, toGlobal(tr, [0, 0, 0]));
    const trueMotion = { angle: yawToLocal(next, yawToGlobal(tr, 0)), tx: o[0], ty: o[1], inliers: 0 };
    const input = trackList.map((t) => ({
        id: t.id, className: t.cls, points: [t.a.cx, t.a.cy, t.a.cz, 0, 0, t.a.yaw, t.a.l, t.a.w, t.a.h],
    }));
    // velocity as CVAT can get it: the track on t-step moved by the motion estimated from the detector boxes
    // (t-step -> t), compared with the track on t; parked (< 0.3 m) counts as still
    let prevToken = token;
    for (let i = 0; i < step && prevToken; i++) prevToken = previousOf.get(prevToken) ?? null;
    const pv = prevToken && tracks[prevToken]; const fp = prevToken && byToken.get(prevToken);
    const velocities = new Map();
    const estPrev = pv && fp && det.detections[prevToken] ? estimateFrameMotion(det.detections[prevToken], det.detections[token]) : null;
    if (estPrev) {
        const c = Math.cos(estPrev.angle); const s = Math.sin(estPrev.angle);
        const prevByInst = new Map(fp.boxes.map((b, i) => [pv.instances[i], b]));
        for (const t of trackList) {
            const b = prevByInst.get(t.inst);
            if (!b) continue;
            const mx = c * b.cx - s * b.cy + estPrev.tx; const my = s * b.cx + c * b.cy + estPrev.ty;
            const v = [t.a.cx - mx, t.a.cy - my];
            if (Math.hypot(v[0], v[1]) >= 0.3) velocities.set(t.id, v);
        }
    }
    const inputWithVelocity = input.map((t) => (velocities.has(t.id) ? { ...t, velocity: velocities.get(t.id) } : t));
    variants.forEach((v, vi) => {
        const motion = v.motion === 'none' ? null : v.motion === 'true' ? trueMotion : est;
        // no estimate: CVAT has no motion to apply, the tracks are offered unmoved
        const { updates } = associateTracks(dets, v.velocity ? inputWithVelocity : input, motion, isDirected, 0, v.opts);
        const byId = new Map(updates.map((u) => [u.id, u]));
        for (const t of trackList) {
            const g = gtByInst.get(t.inst);
            const u = byId.get(t.id);
            const visible = g && g.pts >= minPoints && Math.hypot(g.cx, g.cy) <= maxRange;
            if (!visible) {
                if (!g || g.pts < 1) { gone[vi].tracks++; if (u) gone[vi].updated++; }
                continue;
            }
            const hasDet = [...identity.values()].includes(t.inst);
            const ga = toGlobal(tr, [t.a.cx, t.a.cy, t.a.cz]); const gb = toGlobal(next, [g.cx, g.cy, g.cz]);
            const moving = Math.hypot(ga[0] - gb[0], ga[1] - gb[1]) > 0.5 * step;
            let outcome = 'none'; let iou = 0; let flipped = false;
            if (u) {
                outcome = identity.get(u.source) === t.inst ? 'right' : 'wrong';
                const b = u.detection;
                iou = bevIoU({ x: b.x, y: b.y, yaw: b.yaw, l: b.l, w: b.w }, { x: g.cx, y: g.cy, yaw: g.yaw, l: g.l, w: g.w });
                flipped = outcome === 'right' && angularDistance(b.yaw, g.yaw, 2 * Math.PI) > Math.PI / 2;
            }
            rec[vi].push({ cls: t.cls, moving, hasDet, outcome, iou, flipped });
        }
    });
}

const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(1)}%` : '-');
const groups = [
    ['all', () => true], ['static', (r) => !r.moving], ['moving', (r) => r.moving],
    ['car', (r) => r.cls === 'car'], ['truck', (r) => r.cls === 'truck'], ['bus', (r) => r.cls === 'bus'],
    ['pedestrian', (r) => r.cls === 'pedestrian'],
];
const rows = [];
for (const [gname, f] of groups) {
    variants.forEach((v, vi) => {
        const rs = rec[vi].filter(f);
        const right = rs.filter((r) => r.outcome === 'right');
        const wrong = rs.filter((r) => r.outcome === 'wrong');
        const none = rs.filter((r) => r.outcome === 'none');
        rows.push({
            group: gname, variant: v.name, tracks: rs.length,
            right: right.length, wrong: wrong.length, none: none.length,
            noneWithDet: none.filter((r) => r.hasDet).length,
            iouRight: right.length ? right.reduce((s, r) => s + r.iou, 0) / right.length : null,
            iou05: right.filter((r) => r.iou >= 0.5).length,
            flipped: right.filter((r) => r.flipped).length,
        });
    });
}
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `tracks_${tag}.json`), JSON.stringify({ pairs, noEstimate, step, rows, gone: variants.map((v, i) => ({ variant: v.name, ...gone[i] })) }, null, 2));
const md = [
    `# Updating tracks from the detector, ${step} key frame(s) later (${tag})`,
    '',
    `- ${pairs} pairs of key frames ${step} apart (nuScenes mini_val, ${0.5 * step} s apart); motion estimate on ${pairs - noEstimate} pairs (without: the tracks are offered unmoved)`,
    `- Frame t annotated as tracks (GT). Evaluated: tracks whose object is on t+${step} within ${maxRange} m with ≥ ${minPoints} points. Right: the detector box of the same object; wrong: the box of another object or a false box; none: no update (the track keeps its box)`,
    '- None, detector had it: the object had a detector box that the track did not get. IoU / ≥ 0.5 / flipped: of the right updates, against the GT of t+step (flipped: heading > 90° off)',
    '',
    '| Group | Variant | Tracks | Right | Wrong | None | None, detector had it | IoU (right) | IoU ≥ 0.5 (right) | Flipped (right) |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...rows.map((r) => `| ${r.group} | ${r.variant} | ${r.tracks} | ${pct(r.right, r.tracks)} | ${pct(r.wrong, r.tracks)} | ${pct(r.none, r.tracks)} | ${pct(r.noneWithDet, r.tracks)} | ${r.iouRight == null ? '-' : r.iouRight.toFixed(2)} | ${pct(r.iou05, r.right)} | ${pct(r.flipped, r.right)} |`),
    '',
    '## Tracks whose object is gone on the next frame (left, or no LiDAR point): an update there is wrong',
    '',
    '| Variant | Tracks gone | Got an update |',
    '|---|---:|---:|',
    ...variants.map((v, i) => `| ${v.name} | ${gone[i].tracks} | ${pct(gone[i].updated, gone[i].tracks)} |`),
].join('\n');
fs.writeFileSync(path.join(outDir, `tracks_${tag}.md`), md + '\n');
console.log(md);
