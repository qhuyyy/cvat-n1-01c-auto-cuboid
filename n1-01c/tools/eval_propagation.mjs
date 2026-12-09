// N1-01C F-6: is it worth carrying the boxes of a finished frame to the next key frame (nuScenes, 0.5 s later)?
// Frame t is assumed annotated correctly (its GT). On the next frame t+1, for each GT object (car / truck / bus /
// pedestrian, within --max-range m, >= --min-points LiDAR points) that was already annotated in t:
//   review       F9 Review detections as shipped (selectBatchDetections defaults), matched to the GT as eval_compare
//   copy         the box of t copied unchanged (same sensor coordinates)
//   ego_copy     the box of t moved by the ego motion (LiDAR t -> global -> LiDAR t+1; right for parked objects)
//   carry        review + the decision of t: the detector box on ego_copy (matchDetectionToCuboid, score >= 0.3)
//                with the size of t and the heading turned to agree with t (within 90°); without a detector box,
//                ego_copy (shown for checking)
//   review_heading  the review boxes unchanged, except the heading turned by 180° when it disagrees (> 90°) with
//                the ego-moved box of t it overlaps (matchDetectionToCuboid the other way round)
//   review_heading_est / review_smart_est  the same with the motion of the sensor estimated from the detector
//                boxes of both frames (estimateFrameMotion: what CVAT can do, it has no ego pose); no estimate:
//                the review boxes unchanged. review_heading_est is what CVAT does (alignHeadingsToPrevious, car,
//                truck and bus only)
//   review_smart review_heading, and where the detector box is within 0.5 m of the ego-moved box of t (a parked
//                object), the box of t (moved by the ego motion) instead of the detector box
// Moving = the object moved > 0.5 m in the world between t and t+1.
//
// Usage:
//   node n1-01c/tools/eval_propagation.mjs --frames ../data/nuscenes_eval/frames.json
//        --tracks ../data/nuscenes_eval/tracks.json --detections ../data/detector_out/det_minival_s10.json
//        [--max-range 30] [--min-points 5] [--step 1] [--max-shift 15] [--max-angle 30] [--out n1-01c/results]
//        [--tag minival_s10]
// --step k: pairs of key frames k apart (0.5 s x k; a CVAT task made of every k-th key frame).
// --max-shift / --max-angle (m / degrees): search range of estimateFrameMotion.

import fs from 'node:fs';
import path from 'node:path';
import {
    selectBatchDetections, matchDetectionToCuboid, bevIoU, angularDistance, estimateFrameMotion, applyFrameMotion,
    alignHeadingsToPrevious, HEADING_FROM_PREVIOUS_CLASSES,
} from '../../cvat-canvas3d/src/typescript/autoCuboid.ts';
import { canonicalClassName } from '../../cvat-ui/src/utils/auto-cuboid-priors.ts';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
    return acc;
}, []));
if (!args.frames || !args.tracks || !args.detections) throw new Error('--frames, --tracks and --detections are required');
const baseDir = path.dirname(path.resolve(args.frames));
const outDir = path.resolve(args.out || 'n1-01c/results');
const tag = (args.tag || path.basename(args.detections, '.json').replace(/^det_/, '')) +
    (Number(args.step || 1) > 1 ? `_step${args.step}` : '');
const maxRange = Number(args['max-range'] || 30);
const minPoints = Number(args['min-points'] || 5);
const classes = ['car', 'truck', 'bus', 'pedestrian'];
const step = Number(args.step || 1);
const motionOptions = {
    ...(args['max-shift'] ? { maxShift: Number(args['max-shift']) } : {}),
    ...(args['max-angle'] ? { maxAngle: (Number(args['max-angle']) * Math.PI) / 180 } : {}),
};
const DEG = 180 / Math.PI;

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
// LiDAR -> global and back (R 3x3 row-major, t)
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
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const methods = ['review', 'copy', 'ego_copy', 'carry', 'review_heading', 'review_smart', 'review_heading_est', 'review_smart_est'];
const motionErrors = [];
let noEstimate = 0;
const records = Object.fromEntries(methods.map((m) => [m, []]));
let pairs = 0;
for (const [token, tr] of Object.entries(tracks)) {
    let nextToken = token;
    for (let i = 0; i < step && nextToken; i++) nextToken = tracks[nextToken]?.next ?? null;
    const next = nextToken && tracks[nextToken];
    const fa = byToken.get(token); const fb = nextToken && byToken.get(nextToken);
    if (!next || !fa || !fb || !det.detections[token] || !det.detections[nextToken]) continue;
    pairs++;
    const posB = readBin(fb.bin);
    const prev = new Map();
    fa.boxes.forEach((g, i) => { if (tr.instances[i]) prev.set(tr.instances[i], g); });
    const dets = det.detections[nextToken];
    const gts = fb.boxes.map((g, i) => ({ ...g, cls: canonicalClassName(g.label), inst: next.instances[i] }))
        .filter((g) => classes.includes(g.cls) && Math.hypot(g.cx, g.cy) <= maxRange)
        .map((g) => ({ ...g, pts: pointsInside(posB, g) }));
    // review as shipped, matched to the GT (greedy by score, same class, center <= 2 m)
    const props = selectBatchDetections(dets, [], () => true, { maxRange }).selected
        .filter((d) => classes.includes(canonicalClassName(d.label))).sort((a, b) => b.score - a.score);
    const review = new Map();
    for (const d of props) {
        let best = null; let bd = 2;
        for (const g of gts) {
            if (g.cls !== canonicalClassName(d.label) || g.pts < 1 || review.has(g)) continue;
            const dist = Math.hypot(d.x - g.cx, d.y - g.cy);
            if (dist <= bd) { bd = dist; best = g; }
        }
        if (best) review.set(best, d);
    }
    // the boxes of t (all annotated objects) moved by the ego motion into t+1
    const egoAll = fa.boxes.map((a) => {
        const l = toLocal(next, toGlobal(tr, [a.cx, a.cy, a.cz]));
        return {
            cls: canonicalClassName(a.label), x: l[0], y: l[1], z: l[2], yaw: yawToLocal(next, yawToGlobal(tr, a.yaw)),
            l: a.l, w: a.w, h: a.h,
        };
    });
    // the motion estimated from the detector boxes, compared with the true one
    const est = estimateFrameMotion(det.detections[token], dets, motionOptions);
    const o = toLocal(next, toGlobal(tr, [0, 0, 0]));
    const trueAngle = yawToLocal(next, yawToGlobal(tr, 0));
    if (est) {
        motionErrors.push({
            shift: Math.hypot(o[0], o[1]),
            dt: Math.hypot(est.tx - o[0], est.ty - o[1]),
            dAngle: Math.abs(wrap(est.angle - trueAngle)) * DEG,
            inliers: est.inliers,
        });
    } else noEstimate++;
    // F-6a as in CVAT: all the detector boxes of t+1 aligned on the boxes of t
    const alignedIdx = new Map();
    if (est) {
        const aligned = alignHeadingsToPrevious(
            dets, fa.boxes.map((a) => ({ points: [a.cx, a.cy, a.cz, 0, 0, a.yaw, a.l, a.w, a.h], className: canonicalClassName(a.label) })),
            est, (c) => HEADING_FROM_PREVIOUS_CLASSES.includes(c), 0,
        );
        dets.forEach((d, i) => alignedIdx.set(d, aligned.detections[i]));
    }
    const estAll = est ? fa.boxes.map((a) => {
        const [x, y, yaw] = applyFrameMotion(est, a.cx, a.cy, a.yaw);
        return { cls: canonicalClassName(a.label), x, y, z: a.cz, yaw, l: a.l, w: a.w, h: a.h };
    }) : [];
    // the moved box of t on a detector box: the largest overlap of the same class (as matchDetectionToCuboid)
    const previousOf = (d, moved = egoAll) => {
        const cands = moved.filter((e) => e.cls === canonicalClassName(d.label))
            .map((e) => ({ ...e, score: 1, label: e.cls }));
        const m = matchDetectionToCuboid(cands, [d.x, d.y, d.z, 0, 0, d.yaw, d.l, d.w, d.h], canonicalClassName(d.label),
            { scoreThreshold: 0 });
        return m ? m.detection : null;
    };
    for (const g of gts) {
        const a = prev.get(g.inst);
        if (g.pts < minPoints || !a) continue;
        const ga = toGlobal(tr, [a.cx, a.cy, a.cz]);
        const gb = toGlobal(next, [g.cx, g.cy, g.cz]);
        const moving = Math.hypot(ga[0] - gb[0], ga[1] - gb[1]) > 0.5;
        const local = toLocal(next, ga);
        const egoCopy = {
            x: local[0], y: local[1], z: local[2], yaw: yawToLocal(next, yawToGlobal(tr, a.yaw)), l: a.l, w: a.w, h: a.h,
        };
        let carry = { ...egoCopy, carried: true };
        const m = matchDetectionToCuboid(dets, [egoCopy.x, egoCopy.y, egoCopy.z, 0, 0, egoCopy.yaw, a.l, a.w, a.h], g.cls);
        if (m) {
            const d = m.detection;
            const yaw = angularDistance(d.yaw, egoCopy.yaw, 2 * Math.PI) > Math.PI / 2 ? wrap(d.yaw + Math.PI) : d.yaw;
            carry = { x: d.x, y: d.y, z: d.z, yaw, l: a.l, w: a.w, h: a.h, carried: false };
        }
        const r = review.get(g);
        const decide = (moved) => {
            if (!r) return [null, null];
            const e = previousOf(r, moved);
            const yaw = e && angularDistance(r.yaw, e.yaw, 2 * Math.PI) > Math.PI / 2 ? wrap(r.yaw + Math.PI) : r.yaw;
            const h = { x: r.x, y: r.y, z: r.z, yaw, l: r.l, w: r.w, h: r.h };
            return [h, e && Math.hypot(e.x - r.x, e.y - r.y) <= 0.5 ?
                { x: e.x, y: e.y, z: e.z, yaw: e.yaw, l: e.l, w: e.w, h: e.h } : h];
        };
        const [heading, smart] = decide(egoAll);
        const [, smartEst] = decide(estAll);
        const ra = r && alignedIdx.get(r);
        const headingEst = r ? (ra ? { x: ra.x, y: ra.y, z: ra.z, yaw: ra.yaw, l: ra.l, w: ra.w, h: ra.h } :
            { x: r.x, y: r.y, z: r.z, yaw: r.yaw, l: r.l, w: r.w, h: r.h }) : null;
        const boxes = {
            review_heading_est: headingEst,
            review_smart_est: smartEst,
            review_heading: heading,
            review_smart: smart,
            review: r ? { x: r.x, y: r.y, z: r.z, yaw: r.yaw, l: r.l, w: r.w, h: r.h } : null,
            copy: { x: a.cx, y: a.cy, z: a.cz, yaw: a.yaw, l: a.l, w: a.w, h: a.h },
            ego_copy: egoCopy,
            carry,
        };
        for (const k of methods) {
            const p = boxes[k];
            records[k].push(p ? {
                cls: g.cls, moving, carried: !!p.carried,
                iou: bevIoU(p, { x: g.cx, y: g.cy, yaw: g.yaw, l: g.l, w: g.w }),
                flipped: angularDistance(p.yaw, g.yaw, 2 * Math.PI) > Math.PI / 2,
                yaw180: angularDistance(p.yaw, g.yaw, Math.PI) * DEG,
            } : { cls: g.cls, moving, none: true });
        }
    }
}

const share = (v, f) => (v.length ? v.filter(f).length / v.length : null);
const results = {};
for (const m of methods) {
    results[m] = {};
    for (const grp of ['all', 'static', 'moving', ...classes]) {
        const list = records[m].filter((r) => grp === 'all' || (grp === 'static' ? !r.moving : grp === 'moving' ? r.moving : r.cls === grp));
        if (!list.length) continue;
        const ok = list.filter((r) => !r.none);
        const oriented = ok.filter((r) => r.cls !== 'pedestrian');
        const peds = ok.filter((r) => r.cls === 'pedestrian');
        results[m][grp] = {
            objects: list.length,
            withBox: ok.length / list.length,
            iouMeanAll: list.reduce((s, r) => s + (r.none ? 0 : r.iou), 0) / list.length,
            iouOver05All: share(list, (r) => !r.none && r.iou >= 0.5),
            flipped: share(oriented, (r) => r.flipped),
            flippedPedestrian: share(peds, (r) => r.flipped),
            carried: share(ok, (r) => r.carried),
        };
    }
}
const q = (v, p) => { const a = [...v].sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(p * (a.length - 1) + 0.5))] : null; };
const motion = {
    pairs, estimated: motionErrors.length, noEstimate,
    shiftMedian: q(motionErrors.map((e) => e.shift), 0.5),
    dtMedian: q(motionErrors.map((e) => e.dt), 0.5), dtP95: q(motionErrors.map((e) => e.dt), 0.95),
    dtMax: Math.max(...motionErrors.map((e) => e.dt)),
    dAngleMedian: q(motionErrors.map((e) => e.dAngle), 0.5), dAngleP95: q(motionErrors.map((e) => e.dAngle), 0.95),
    dAngleMax: Math.max(...motionErrors.map((e) => e.dAngle)),
    inliersMedian: q(motionErrors.map((e) => e.inliers), 0.5),
};
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `propagation_${tag}.json`), JSON.stringify({
    tag, pairs, objects: records.review.length, maxRange, minPoints, motion, results,
}, null, 2));
const pc = (x) => (x === null || x === undefined ? '-' : `${(x * 100).toFixed(0)}%`);
const names = {
    review: 'Review detections (as shipped)',
    copy: 'Copy of frame t (unchanged)',
    ego_copy: 'Copy of frame t moved by the ego motion',
    carry: 'Review + carry the box of t (fill when no detector box)',
    review_heading: 'Review + heading from t (F-6a)',
    review_smart: 'Review + heading from t, parked objects keep the box of t (F-6b)',
    review_heading_est: 'F-6a, motion estimated from the detector boxes',
    review_smart_est: 'F-6b, motion estimated from the detector boxes',
};
const lines = [
    `# Carrying boxes to the next frame, ${step} key frame(s) later (${tag})`,
    '',
    `- ${pairs} pairs of key frames ${step} apart (nuScenes mini_val, ${(0.5 * step).toFixed(1)} s apart), ${records.review.length} objects of frame t+1 already annotated in t (${classes.join(', ')}, within ${maxRange} m, ≥ ${minPoints} LiDAR points)`,
    '- Frame t is taken as annotated correctly (its GT). IoU: bird\'s-eye with the GT of t+1, an object without a box counts 0. Flipped: heading off by > 90° (car / truck / bus). Carried: the box comes from frame t only (no detector box)',
    '- Moving: the object moved > 0.5 m in the world between the two frames',
    `- Sensor motion estimated from the detector boxes (estimateFrameMotion): ${motion.estimated} of ${pairs} pairs (no estimate: ${motion.noEstimate}); true shift median ${motion.shiftMedian?.toFixed(2)} m; error of the shift median ${motion.dtMedian?.toFixed(3)} m, p95 ${motion.dtP95?.toFixed(3)} m, max ${motion.dtMax.toFixed(3)} m; error of the rotation median ${motion.dAngleMedian?.toFixed(2)}°, p95 ${motion.dAngleP95?.toFixed(2)}°, max ${motion.dAngleMax.toFixed(2)}°; matched boxes median ${motion.inliersMedian}`,
    '',
    '| Method | Group | Objects | With box | IoU mean | IoU ≥ 0.5 | Flipped (vehicles) | Flipped (pedestrians) | Carried only |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|',
];
for (const grp of ['all', 'static', 'moving', ...classes]) {
    for (const m of methods) {
        const r = results[m][grp];
        if (!r) continue;
        lines.push(`| ${names[m]} | ${grp} | ${r.objects} | ${pc(r.withBox)} | ${r.iouMeanAll.toFixed(2)} | ${pc(r.iouOver05All)} | ${pc(r.flipped)} | ${pc(r.flippedPedestrian)} | ${pc(r.carried)} |`);
    }
}
fs.writeFileSync(path.join(outDir, `propagation_${tag}.md`), lines.join('\n') + '\n');
console.log(`${pairs} pairs, ${records.review.length} objects written to ${outDir}`);
