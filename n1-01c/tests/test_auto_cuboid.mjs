// N1-01C algorithm tests on SYNTHETIC LiDAR scenes (known ground truth).
// Run: node n1-01c/tests/test_auto_cuboid.mjs   (Node >= 23.6, TypeScript type stripping)
// Results are written to n1-01c/results/synthetic_eval.{json,md}. These numbers are synthetic, not nuScenes.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    estimateCuboid, angularDistance, pickDetection, proposeFromDetection,
    rotateProposal, turnProposalManually, applyHeadingConvention, selectBatchDetections, matchDetectionToCuboid, bevIoU,
    matchProposalToTrack, trackKeyframeFromProposal,
    estimateFrameMotion, applyFrameMotion, alignHeadingsToPrevious, associateTracks,
} from '../../cvat-canvas3d/src/typescript/autoCuboid.ts';
import { computePointColors, valueRange, rainbow } from '../../cvat-canvas3d/src/typescript/pointColors.ts';
import { simulate, clickNearCenter, mulberry32 } from '../tools/lidar_sim.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, '..', 'results');
fs.mkdirSync(outDir, { recursive: true });

// provisional nuScenes-like priors (see proposal 5.A) — the GT boxes below are deliberately different
const PRIORS = {
    car: { length: 4.61, width: 1.95, height: 1.72 },
    truck: { length: 6.74, width: 2.46, height: 2.73 },
    bus: { length: 11.0, width: 2.95, height: 3.5 },
    pedestrian: { length: 0.73, width: 0.66, height: 1.75 },
};
const GT_SIZE = {
    car: { l: 4.4, w: 1.85, h: 1.6 },
    truck: { l: 7.5, w: 2.5, h: 3.2 },
    bus: { l: 11.5, w: 2.9, h: 3.3 },
    pedestrian: { l: 0.6, w: 0.55, h: 1.75 },
};
const DEG = Math.PI / 180;

function box(label, cx, cy, yawDeg) {
    return { label, cx, cy, yaw: yawDeg * DEG, ...GT_SIZE[label] };
}

function evaluate(result, gt, groundZ) {
    if (!result.points) return null;
    const [x, y, z, , , yaw, l, w, h] = result.points;
    const gz = groundZ + gt.h / 2;
    return {
        yawErr180: angularDistance(yaw, gt.yaw, Math.PI) / DEG,
        yawErr360: angularDistance(yaw, gt.yaw, 2 * Math.PI) / DEG,
        centerErrXY: Math.hypot(x - gt.cx, y - gt.cy),
        centerErrZ: Math.abs(z - gz),
        dimAbs: { l: Math.abs(l - gt.l), w: Math.abs(w - gt.w), h: Math.abs(h - gt.h) },
        dimRel: { l: Math.abs(l - gt.l) / gt.l, w: Math.abs(w - gt.w) / gt.w, h: Math.abs(h - gt.h) / gt.h },
    };
}

const rows = [];
let failures = 0;
function record(name, expected, result, metrics, pass, note = '') {
    if (!pass) failures++;
    rows.push({
        name,
        expected,
        status: result.status,
        confidence: result.confidence,
        clusterSize: result.clusterSize,
        warnings: result.warnings.join(','),
        yawErr180: metrics ? +metrics.yawErr180.toFixed(2) : null,
        centerErrXY: metrics ? +metrics.centerErrXY.toFixed(3) : null,
        centerErrZ: metrics ? +metrics.centerErrZ.toFixed(3) : null,
        dimAbs: metrics ? metrics.dimAbs : null,
        ms: +result.diagnostics.elapsedMs.toFixed(1),
        pass,
        note,
    });
    const tag = pass ? 'PASS' : 'FAIL';
    console.log(`${tag}  ${name.padEnd(38)} ${result.status.padEnd(20)} conf=${result.confidence.padEnd(6)} n=${String(result.clusterSize).padStart(4)}`
        + (metrics ? ` yawErr=${metrics.yawErr180.toFixed(1)}° cXY=${metrics.centerErrXY.toFixed(2)}m` : '')
        + ` [${result.warnings.join(',')}] ${note}`);
}

function runSingle(name, label, gtBox, extraBoxes = [], simOpts = {}, check = null, expected = 'Cuboid generated') {
    const scene = { boxes: [gtBox, ...extraBoxes], cylinders: [] };
    const sim = simulate(scene, simOpts);
    const seed = clickNearCenter(sim, 0);
    const result = estimateCuboid(sim.positions, seed, PRIORS[label]);
    const metrics = evaluate(result, sim.boxes[0], sim.groundZ);
    const pass = check ? check(result, metrics) : (!!result.points && metrics.yawErr180 <= 5 && metrics.centerErrXY <= 0.6);
    record(name, expected, result, metrics, pass, `gtPoints=${Array.from(sim.owner).filter((o) => o === 0).length}`);
    return { result, metrics };
}

// 1-4. classes with fairly complete point clouds
runSingle('1. Car, 10 m, yaw 30°', 'car', box('car', 8, 6, 30));
runSingle('2. Truck, 14 m, yaw -60°', 'truck', box('truck', -10, 10, -60));
runSingle('3. Bus, 18 m, yaw 5°', 'bus', box('bus', 4, -18, 5));
runSingle('4. Pedestrian, 7 m', 'pedestrian', box('pedestrian', 5, 5, 40), [], {},
    (r, m) => !!r.points && !r.yawDefined && m.centerErrXY <= 0.4, 'Cuboid generated, yaw flagged undefined');

// 5. occlusion: a car hidden behind another car (only the top / one side visible)
runSingle('5. Car occluded by car in front', 'car', box('car', 14, 0.8, 0), [box('car', 9, 0, 0)], {},
    (r, m) => !!r.points && (r.confidence !== 'high' || (m.yawErr180 <= 10 && m.centerErrXY <= 1.0)),
    'Cuboid generated, accurate or flagged');

// 6. sparse point cloud: far away car
runSingle('6. Sparse: car at 48 m', 'car', box('car', 40, 26, 75), [], {},
    (r, m) => !!r.points && (r.confidence !== 'high' || (m.yawErr180 <= 10 && m.centerErrXY <= 1.0)),
    'Graceful: generated & flagged or accurate');
runSingle('6b. Very sparse: car at 65 m, 60% dropout', 'car', box('car', 0, 65, 20), [],
    { dropout: 0.6 },
    (r) => r.confidence === 'low' || r.status === 'insufficient_points',
    'Graceful fallback (low confidence)');

// 7. objects close to each other: two cars side by side, 0.5 m gap
runSingle('7. Car next to car (0.5 m gap)', 'car', box('car', 10, 3, 0), [box('car', 10, 0.65, 0)], {},
    (r, m) => !!r.points && m.centerErrXY <= 0.8 && m.yawErr180 <= 8, 'Not merged with neighbour');

// 8. empty click: no point hit / ground hit
{
    const sim = simulate({ boxes: [box('car', 10, 0, 0)] }, {});
    const r1 = estimateCuboid(sim.positions, -1, PRIORS.car);
    record('8a. Click on empty space (no point)', 'Error, no cuboid', r1, null, r1.status === 'no_point' && r1.points === null);
    // ground point far from any object
    let g = -1;
    for (let i = 0; i < sim.owner.length; i++) {
        const x = sim.positions[i * 3]; const y = sim.positions[i * 3 + 1];
        if (sim.owner[i] === -1 && Math.hypot(x + 10, y - 5) < 0.5) { g = i; break; }
    }
    const r2 = estimateCuboid(sim.positions, g, PRIORS.car);
    record('8b. Click on the road surface', 'Error, no cuboid', r2, null, r2.status === 'ground_click' && r2.points === null);
}

// 9. many outliers
runSingle('9. Car with 5% random outliers', 'car', box('car', -9, -4, 120), [], { outlierRatio: 0.05 });

// 10. different orientations: yaw sweep 0..170 deg at 12 m, several azimuths
const sweep = [];
const rand = mulberry32(7);
for (let yawDeg = 0; yawDeg < 180; yawDeg += 10) {
    const az = rand() * 2 * Math.PI;
    const gt = box('car', 12 * Math.cos(az), 12 * Math.sin(az), yawDeg);
    const sim = simulate({ boxes: [gt] }, { seed: yawDeg + 3 });
    const r = estimateCuboid(sim.positions, clickNearCenter(sim, 0), PRIORS.car);
    const m = evaluate(r, sim.boxes[0], sim.groundZ);
    sweep.push({ yawDeg, azimuthDeg: +(az / DEG).toFixed(1), yawErr180: +m.yawErr180.toFixed(2), centerErrXY: +m.centerErrXY.toFixed(3), confidence: r.confidence });
}
const sweepErr = sweep.map((s) => s.yawErr180).sort((a, b) => a - b);
const sweepPass = sweepErr[Math.floor(sweepErr.length * 0.9)] <= 5;
{
    const meanYaw = sweepErr.reduce((a, b) => a + b, 0) / sweepErr.length;
    const meanC = sweep.reduce((a, s) => a + s.centerErrXY, 0) / sweep.length;
    rows.push({
        name: '10. Yaw sweep 0..170° (18 cars)', expected: 'Yaw within 5° (p90)', status: 'sweep',
        confidence: '-', clusterSize: null, warnings: '', yawErr180: +meanYaw.toFixed(2), centerErrXY: +meanC.toFixed(3),
        centerErrZ: null, dimAbs: null, ms: null, pass: sweepPass, note: `p90 yaw err=${sweepErr[Math.floor(sweepErr.length * 0.9)]}°, max=${sweepErr[sweepErr.length - 1]}°`,
    });
    if (!sweepPass) failures++;
    console.log(`${sweepPass ? 'PASS' : 'FAIL'}  10. yaw sweep: mean ${meanYaw.toFixed(2)}°, p90 ${sweepErr[Math.floor(sweepErr.length * 0.9)]}°, max ${sweepErr[sweepErr.length - 1]}°, mean cXY ${meanC.toFixed(2)} m`);
}

// edge click instead of center click (robustness to where the annotator clicks)
{
    const sim = simulate({ boxes: [box('car', 9, -7, -35)] }, { seed: 11 });
    const idx = []; for (let i = 0; i < sim.owner.length; i++) if (sim.owner[i] === 0) idx.push(i);
    const r = mulberry32(5);
    let worst = 0;
    for (let k = 0; k < 10; k++) {
        const seed = idx[Math.floor(r() * idx.length)];
        const res = estimateCuboid(sim.positions, seed, PRIORS.car);
        const m = evaluate(res, sim.boxes[0], sim.groundZ);
        worst = Math.max(worst, m.centerErrXY + m.yawErr180 / 100);
    }
    const res = estimateCuboid(sim.positions, idx[0], PRIORS.car);
    const m = evaluate(res, sim.boxes[0], sim.groundZ);
    record('11. Random click anywhere on car (10x)', 'Same cuboid', res, m, worst <= 0.6, `worst cXY+yaw/100=${worst.toFixed(2)}`);
}

// 12. regression (found in the CVAT UI test): a click on any return of the object, including a sparse face
// seen at a grazing angle, must use the object's points (the clicked return was dropped as an outlier before)
{
    const sim = simulate({ boxes: [box('car', 13, -1, 0)] }, { seed: 21 });
    const idx = []; for (let i = 0; i < sim.owner.length; i++) if (sim.owner[i] === 0) idx.push(i);
    let starved = 0; let worstRes = null;
    for (const seed of idx) {
        const res = estimateCuboid(sim.positions, seed, PRIORS.car);
        if (res.clusterSize < 5) { starved++; worstRes = res; }
    }
    const res = worstRes || estimateCuboid(sim.positions, idx[0], PRIORS.car);
    record('12. Click on every return of a car', 'Object points used for every click', res, evaluate(res, sim.boxes[0], sim.groundZ),
        starved === 0, `clicks=${idx.length}, clusters<5 pts=${starved}`);
}

// 13. regression (CVAT UI test, scene_00 car F): click on the sparse grazing side of a car with another car
// right behind it. The fragments may be assembled into the wrong object: then the result must not be trusted.
{
    const sim = simulate({ boxes: [box('car', 13, -1, 0), box('car', 19, -0.2, 0)] }, { seed: 31 });
    const side = []; for (let i = 0; i < sim.owner.length; i++) {
        if (sim.owner[i] === 0 && sim.positions[i * 3 + 1] > -0.3 && sim.positions[i * 3] > 11.5) side.push(i);
    }
    let bad = 0; let shown = null;
    for (const seed of side) {
        const res = estimateCuboid(sim.positions, seed, PRIORS.car);
        const m = evaluate(res, sim.boxes[0], sim.groundZ);
        const accurate = m && m.centerErrXY <= 1.0 && m.yawErr180 <= 10;
        if (!accurate && res.confidence !== 'low') bad++;
        if (!shown || !accurate) shown = { res, m };
    }
    record('13. Sparse side click, car behind', 'Accurate or flagged low', shown.res, shown.m,
        side.length > 0 && bad === 0, `side clicks=${side.length}, wrong & not low=${bad}`);
}

// 14. regression (CVAT UI test, scene_00 car E): rear face partly hidden by a car in front.
// Where the hidden part of the object lies is a guess: accurate or flagged low, for every click on the object.
{
    const sim = simulate({ boxes: [box('car', 19, -0.2, 0), box('car', 13, -1, 0)] }, { seed: 41 });
    const idx = []; for (let i = 0; i < sim.owner.length; i++) if (sim.owner[i] === 0) idx.push(i);
    let bad = 0; let shown = null;
    for (const seed of idx) {
        const res = estimateCuboid(sim.positions, seed, PRIORS.car);
        const m = evaluate(res, sim.boxes[0], sim.groundZ);
        const accurate = m && m.centerErrXY <= 0.6 && m.yawErr180 <= 10;
        if (!accurate && res.confidence !== 'low') bad++;
        if (!shown || !accurate) shown = { res, m };
    }
    record('14. Car partly hidden by car in front', 'Accurate or flagged low', shown.res, shown.m,
        idx.length > 0 && bad === 0, `clicks=${idx.length}, wrong & not low=${bad}`);
}

// 15. detector click-to-select (logic only, hand-made boxes): the click selects the box under it, the selected
// class wins over a higher score of another class, low scores are ignored, no box -> null
{
    const dets = [
        { x: 10, y: 0, z: -1, l: 4.6, w: 1.9, h: 1.6, yaw: Math.PI / 6, score: 0.8, label: 'car' },
        { x: 10.5, y: 0.3, z: -1, l: 6, w: 2.4, h: 2.5, yaw: Math.PI / 6, score: 0.9, label: 'truck' },
        { x: 20, y: 5, z: -1, l: 4.6, w: 1.9, h: 1.6, yaw: 0, score: 0.2, label: 'car' },
    ];
    const hitCar = pickDetection(dets, 11.5, 0.8, 'car');
    const hitTruckLabel = pickDetection(dets, 11.5, 0.8, 'truck');
    const lowScore = pickDetection(dets, 20, 5, 'car');
    const nothing = pickDetection(dets, -5, -5, 'car');
    const res = proposeFromDetection(hitCar, [11.5, 0.8, -1], 'car');
    const other = proposeFromDetection(hitTruckLabel, [11.5, 0.8, -1], 'car');
    const pass = hitCar === dets[0] && hitTruckLabel === dets[1] && lowScore === null && nothing === null
        && res.source === 'detector' && res.confidence === 'high' && res.points.length === 16
        && res.points[5] === Math.PI / 6 && res.points[6] === 4.6 && res.points[9] === 0
        && other.warnings.includes('detector_other_class');
    // near-square box (pedestrian): yaw undefined, confidence capped at medium even with a high score
    const ped = proposeFromDetection(
        { x: 5, y: 1, z: -1, l: 0.61, w: 0.65, h: 1.75, yaw: 1.2, score: 0.84, label: 'pedestrian' }, null, 'pedestrian',
    );
    const pedOk = ped.confidence === 'medium' && !ped.yawDefined && ped.warnings.includes('yaw_undefined_symmetric')
        && res.yawDefined && !res.warnings.includes('yaw_undefined_symmetric');
    record('15. Detector click-to-select (logic)', 'Box under the click, class first', res, null, pass && pedOk,
        `car=${hitCar?.label}, truck=${hitTruckLabel?.label}, low=${lowScore}, none=${nothing}, pedestrian=${ped.confidence}`);
}

// 16. heading: manual turns (Y / Shift+Y) and the heading convention keep the same footprint
{
    const base = proposeFromDetection(
        { x: 10, y: 2, z: -1, l: 4.6, w: 1.9, h: 1.6, yaw: Math.PI / 6, score: 0.8, label: 'car' }, null, 'car',
    );
    const corners = (r) => {
        const [x, y, , , , yaw, l, w] = r.points;
        const c = Math.cos(yaw); const s = Math.sin(yaw);
        return [[1, 1], [1, -1], [-1, -1], [-1, 1]]
            .map(([a, b]) => [x + (a * l / 2) * c - (b * w / 2) * s, y + (a * l / 2) * s + (b * w / 2) * c])
            .map(([px, py]) => `${px.toFixed(4)},${py.toFixed(4)}`).sort().join(' ');
    };
    const sameFootprint = (a, b) => corners(a) === corners(b);
    const flip = turnProposalManually(base, 2);
    const quarter = turnProposalManually(base, 1);
    const back = turnProposalManually(turnProposalManually(flip, 1), 1);
    const yAxis = applyHeadingConvention(base, { mode: 'directed', frontAxis: 1 });
    const axisOnly = applyHeadingConvention(rotateProposal(base, 2), { mode: 'axis', frontAxis: 0 });
    const fixed = applyHeadingConvention(
        proposeFromDetection({ x: 3, y: 3, z: -1, l: 0.4, w: 0.41, h: 0.8, yaw: 1.5, score: 0.6, label: 'traffic_cone' }, null),
        { mode: 'fixed' },
    );
    const front = (r, axis) => r.yaw + axis * Math.PI / 2; // direction of the local axis `axis` (quarter turns)
    const checks = {
        flip180: sameFootprint(base, flip) && angularDistance(flip.yaw, base.yaw + Math.PI, 2 * Math.PI) < 1e-9
            && flip.manualQuarterTurns === 2,
        quarterSwapsLW: sameFootprint(base, quarter) && quarter.dimensions.length === 1.9
            && quarter.dimensions.width === 4.6 && quarter.points[6] === 1.9,
        fullTurnBack: back.manualQuarterTurns === 0 && angularDistance(back.yaw, base.yaw, 2 * Math.PI) < 1e-9,
        frontAxisY: sameFootprint(base, yAxis) && angularDistance(front(yAxis, 1), base.yaw, 2 * Math.PI) < 1e-9
            && yAxis.points[7] === 4.6,
        axisFolded: sameFootprint(base, axisOnly) && Math.abs(axisOnly.yaw) <= Math.PI / 2
            && angularDistance(axisOnly.yaw, base.yaw, 2 * Math.PI) < 1e-9,
        fixedYaw0: fixed.points[5] === 0 && fixed.yaw === 0 && !fixed.yawDefined,
        noPoints: rotateProposal({ ...base, points: null }, 2).points === null,
        baseUnchanged: base.points[5] === Math.PI / 6 && base.manualQuarterTurns === undefined,
    };
    const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    record('16. Heading turns and convention (logic)', 'Same footprint, axis/front as configured', flip, null,
        failed.length === 0, failed.length ? `failed: ${failed.join(', ')}` : 'Y 180°, Shift+Y 90°, front +Y, axis, fixed');
}

// 17. point colors (display): low / near points blue, high / far points red, robust range, valid RGB
{
    const pts = [];
    for (let i = 0; i <= 100; i++) pts.push(i * 0.5, 0, -1.8 + (i / 100) * 4); // x 0..50 m, z -1.8..2.2 m
    pts.push(500, 0, 80); // one outlier far and high
    const positions = Float32Array.from(pts);
    const hRange = valueRange(positions, 'height');
    const dRange = valueRange(positions, 'distance');
    const h = computePointColors(positions, 'height');
    const d = computePointColors(positions, 'distance');
    const rgb = (c, i) => [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]];
    const blueish = ([r, , b]) => b > r;
    const redish = ([r, , b]) => r > b;
    const checks = {
        validRgb: [...h, ...d].every((v) => v >= 0 && v <= 1) && h.length === positions.length,
        heightLowBlue: blueish(rgb(h, 0)),
        heightHighRed: redish(rgb(h, 100)),
        distanceNearBlue: blueish(rgb(d, 0)),
        distanceFarRed: redish(rgb(d, 100)),
        outlierIgnored: hRange.max < 10 && dRange.max < 100,
        rainbowEnds: rainbow(0).join() === '0,0,1' && rainbow(1).join() === '1,0,0' && rainbow(0.5).join() === '0,1,0',
    };
    const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    record('17. Point colors height / distance', 'Blue low/near, red high/far, outliers ignored',
        { status: 'ok', confidence: '-', clusterSize: 0, warnings: [], points: null, diagnostics: { elapsedMs: 0 } }, null, failed.length === 0,
        failed.length ? `failed: ${failed.join(', ')}` : `height ${hRange.min.toFixed(1)}..${hRange.max.toFixed(1)} m, distance 0..${dRange.max.toFixed(0)} m`);
}

// ---------- 18. F9 review of detector boxes: selection (logic) ----------
{
    const det = (x, y, score, label = 'car') => ({ x, y, z: -1, l: 4.5, w: 1.9, h: 1.6, yaw: 0, score, label });
    const dets = [
        det(20, 0, 0.9), // kept (3rd nearest)
        det(5, 1, 0.8, 'pedestrian'), // kept (nearest)
        det(8, 0, 0.45, 'pedestrian'), // pedestrian score < 0.5
        det(15, 1, 0.42), // car score >= 0.4: kept (4th)
        det(16, 0, 0.35), // car score < 0.4
        det(40, 0, 0.95), // beyond 30 m
        det(10, 3, 0.7, 'traffic_cone'), // no job label
        det(12, -6, 0.9), // already annotated (inside an existing footprint)
        det(-9, 2, 0.6, 'truck'), // kept (2nd nearest)
    ];
    const existing = [[12.8, -6.2, -1, 0, 0, 0.1, 4.6, 1.9, 1.6]];
    const jobLabels = ['car', 'truck', 'pedestrian'];
    const { selected, skipped } = selectBatchDetections(dets, existing, (cls) => jobLabels.includes(cls));
    const order = selected.map((d) => `${d.label}@${d.x}`).join(',');
    const pass = order === 'pedestrian@5,truck@-9,car@15,car@20' && skipped.lowScore === 2 && skipped.farAway === 1 &&
        skipped.noLabel === 1 && skipped.annotated === 1;
    record('18. Review detections: selection (logic)', 'Score/range/label/annotated filters, nearest first',
        { status: 'ok', confidence: 'high', clusterSize: 0, warnings: [], diagnostics: { elapsedMs: 0 } }, null, pass,
        `order=${order}, skipped=${JSON.stringify(skipped)}`);
}

// ---------- 19. F-3 snap to detector: the detector box matched to an existing cuboid (logic) ----------
{
    const d = (x, y, l, w, score, label, yaw = 0) => ({ x, y, z: -1, l, w, h: 1.6, yaw, score, label });
    const dets = [
        d(10.4, 0.3, 4.6, 1.9, 0.8, 'car', 0.05), // the car under the cuboid
        d(10.2, -0.2, 0.7, 0.7, 0.9, 'pedestrian'), // a pedestrian next to it (other class)
        d(9.8, 0.1, 4.5, 1.9, 0.2, 'car'), // overlapping but score < 0.3
        d(30, 0, 4.5, 1.9, 0.95, 'car'), // elsewhere
    ];
    const cuboid = [10, 0, -1, 0, 0, 0.2, 4.0, 1.8, 1.5];
    const car = matchDetectionToCuboid(dets, cuboid, 'car');
    const ped = matchDetectionToCuboid(dets, [10.2, -0.2, -1, 0, 0, 0, 0.6, 0.6, 1.7], 'pedestrian');
    const none = matchDetectionToCuboid(dets, [0, 20, -1, 0, 0, 0, 4, 1.8, 1.5], 'car');
    const same = bevIoU({ x: 1, y: 2, yaw: 0.3, l: 4, w: 2 }, { x: 1, y: 2, yaw: 0.3, l: 4, w: 2 });
    const half = bevIoU({ x: 0, y: 0, yaw: 0, l: 2, w: 2 }, { x: 1, y: 0, yaw: 0, l: 2, w: 2 });
    const pass = car?.detection.x === 10.4 && ped?.detection.label === 'pedestrian' && none === null &&
        Math.abs(same - 1) < 1e-9 && Math.abs(half - 1 / 3) < 1e-9;
    record('19. Snap to detector: matching (logic)', 'Same class first, score >= 0.3, overlap or center inside; BEV IoU',
        { status: 'ok', confidence: 'high', clusterSize: 0, warnings: [], diagnostics: { elapsedMs: 0 } }, null, pass,
        `car=${car?.detection.x}@iou${car?.iou.toFixed(2)}, ped=${ped?.detection.label}, none=${none}, iou=${same.toFixed(3)}/${half.toFixed(3)}`);
}

// ---------- 20. F-6 motion between two frames from the detector boxes (logic) ----------
{
    const d = (x, y, yaw, label = 'car', score = 0.8) => ({ x, y, z: -1, l: 4.5, w: 1.9, h: 1.6, yaw, score, label });
    const prev = [
        d(10, 3, 0.1), d(15, 3.2, 0.12), d(-8, -4, 3.1), d(20, -6, 1.6), d(5, 12, 0.05, 'barrier'),
        d(-12, 7, 1.5, 'truck'), d(7, -9, 0.4), // the last car drives off (moving)
        d(3, 2, 0, 'pedestrian'),
    ];
    const truth = { angle: 0.06, tx: -4.2, ty: 0.5, inliers: 0 };
    const next = prev.map((p, i) => {
        const [x, y, yaw] = applyFrameMotion(truth, p.x, p.y, p.yaw);
        // moving car and pedestrian: 3 m further, plus small detector noise everywhere
        const extra = i >= 6 ? 3 : 0;
        return { ...p, x: x + extra + 0.05 * Math.sin(i), y: y + 0.05 * Math.cos(i), yaw };
    });
    const m = estimateFrameMotion(prev, next, { minInliers: 4 });
    const none = estimateFrameMotion(prev.slice(0, 2), next.slice(0, 2), { minInliers: 4 });
    const pass = !!m && Math.abs(m.angle - truth.angle) < 0.01 && Math.hypot(m.tx - truth.tx, m.ty - truth.ty) < 0.15 &&
        m.inliers === 6 && none === null;
    record('20. Frame motion from detector boxes (logic)', 'RANSAC on box pairs, moving objects left out, null if too few',
        { status: 'ok', confidence: 'high', clusterSize: 0, warnings: [], diagnostics: { elapsedMs: 0 } }, null, pass,
        `angle=${m?.angle.toFixed(4)}, t=(${m?.tx.toFixed(3)}, ${m?.ty.toFixed(3)}), inliers=${m?.inliers}, fewBoxes=${none}`);
}

// ---------- 21. F-6a headings of the review boxes from the cuboids of the previous frame (logic) ----------
{
    const d = (x, y, yaw, label = 'car') => ({ x, y, z: -1, l: 4.5, w: 1.9, h: 1.6, yaw, score: 0.8, label });
    const motion = { angle: 0.05, tx: -3, ty: 0.4, inliers: 20 };
    // previous cuboids (CVAT convention, front axis 1: yaw = detector yaw - 90°)
    const prevDet = [d(10, 3, 0.1), d(-8, -4, 3.1), d(5, 5, 0.2, 'pedestrian')];
    const previous = prevDet.map((p) => ({ points: [p.x, p.y, p.z, 0, 0, p.yaw - Math.PI / 2, p.l, p.w, p.h], className: p.label }));
    const moved = prevDet.map((p) => applyFrameMotion(motion, p.x, p.y, p.yaw));
    const dets = [
        d(moved[0][0] + 0.2, moved[0][1], moved[0][2] + Math.PI + 0.03), // flipped by the detector: turned
        d(moved[1][0], moved[1][1] - 0.1, moved[1][2] - 0.02), // right: kept
        d(moved[2][0], moved[2][1], moved[2][2] + Math.PI, 'pedestrian'), // not directed: kept
        d(30, 30, 1.0), // new object: kept
    ];
    const r = alignHeadingsToPrevious(dets, previous, motion, (c) => c !== 'pedestrian', 1);
    const pass = r.turned.join() === 'true,false,false,false' && r.matched.join() === 'true,true,false,false' &&
        Math.abs(angularDistance(r.detections[0].yaw, moved[0][2], 2 * Math.PI)) < 0.05 && r.detections[1] === dets[1];
    record('21. Heading from the previous frame (logic)', 'Flipped box turned, right / undirected / new boxes kept',
        { status: 'ok', confidence: 'high', clusterSize: 0, warnings: [], diagnostics: { elapsedMs: 0 } }, null, pass,
        `turned=${r.turned.join()}, matched=${r.matched.join()}`);
}

// ---------- 22. F-8 tracks: each track gets the detector box of its object on the next frame (logic) ----------
{
    const d = (x, y, yaw, label = 'car', extra = {}) => ({ x, y, z: -1, l: 4.5, w: 1.9, h: 1.6, yaw, score: 0.8, label, ...extra });
    const motion = { angle: 0.05, tx: -3, ty: 0.4, inliers: 20 };
    // tracks on the previous frame (CVAT convention, front axis 0); track 2 drives 6 m per frame along x
    const tracks = [
        { id: 1, className: 'car', points: [10, 3, -1, 0, 0, 0.1, 4.2, 1.8, 1.5] },
        { id: 2, className: 'car', points: [-8, -6, -1, 0, 0, 0, 4.4, 1.9, 1.6], velocity: [6, 0] },
        { id: 3, className: 'car', points: [20, -10, -1, 0, 0, 0, 4.4, 1.9, 1.6] }, // gone: no box
        { id: 4, className: 'pedestrian', points: [5, 5, -1, 0, 0, 0, 0.7, 0.7, 1.7] },
    ];
    const at = (t, dx = 0, dy = 0) => applyFrameMotion(motion, t.points[0] + dx, t.points[1] + dy, t.points[5]);
    const m1 = at(tracks[0]); const m2 = at(tracks[1], 6, 0); const m4 = at(tracks[3]);
    const dets = [
        d(m1[0] + 0.3, m1[1], m1[2] + Math.PI, 'car', { l: 4.8, h: 1.7 }), // track 1, flipped by the detector
        d(m2[0], m2[1] + 0.2, m2[2]), // track 2 where its velocity puts it
        d(m1[0] + 6, m1[1] + 3, 0.5), // a new car
        d(m4[0] + 0.4, m4[1], m4[2] + Math.PI, 'pedestrian', { l: 0.6, w: 0.6, h: 1.8 }), // track 4, undirected
        d(m2[0] - 3, m2[1], 0, 'car', { score: 0.2 }), // low score
    ];
    const r = associateTracks(dets, tracks, motion, (c) => c !== 'pedestrian', 0);
    const u = new Map(r.updates.map((x) => [x.id, x]));
    const noVelocity = associateTracks(dets, tracks.map(({ velocity, ...t }) => t), motion, (c) => c !== 'pedestrian', 0);
    const pass = u.get(1)?.source === dets[0] && u.get(1).turned && Math.abs(u.get(1).detection.l - 4.2) < 1e-9 &&
        Math.abs(u.get(1).detection.z - (dets[0].z - 1.7 / 2 + 1.5 / 2)) < 1e-9 &&
        angularDistance(u.get(1).detection.yaw, m1[2], 2 * Math.PI) < 0.05 &&
        u.get(2)?.source === dets[1] && !u.get(2).turned && !u.has(3) && u.get(4)?.source === dets[3] && !u.get(4).turned &&
        r.unmatched.join() === '3' && !r.used.has(dets[2]) && r.predicted.length === 4 &&
        !noVelocity.updates.some((x) => x.id === 2);
    record('22. Tracks: update from the detector (logic)',
        'Each track its own box (velocity, size kept, heading of the track); gone track and new car not used',
        { status: 'ok', confidence: 'high', clusterSize: 0, warnings: [], diagnostics: { elapsedMs: 0 } }, null, pass,
        `updates=${r.updates.map((x) => `${x.id}:${dets.indexOf(x.source)}${x.turned ? 't' : ''}`).join(' ')}, unmatched=${r.unmatched.join()}`);
}

// ---------- 23. F-10 Auto (click) as a track: the proposal matched to the track it lies on (logic) ----------
{
    // track boxes on this frame: car 1 at (10, 0), car 2 at (10, 3.5) (side by side), pedestrian 3 at (12, 0)
    const tracks = [
        { id: 1, points: [10, 0, -1, 0, 0, 0, 4.6, 1.9, 1.7], className: 'car' },
        { id: 2, points: [10, 3.5, -1, 0, 0, 0, 4.6, 1.9, 1.7], className: 'car' },
        { id: 3, points: [12, 0, -1, 0, 0, 0, 0.7, 0.7, 1.8], className: 'pedestrian' },
    ];
    const onCar1 = matchProposalToTrack([10.6, 0.3, -1.1, 0, 0, 0.1, 4.4, 1.8, 1.5], 'car', tracks);
    const onCar2 = matchProposalToTrack([9.5, 3.2, -1.1, 0, 0, 0, 4.4, 1.8, 1.5], 'car', tracks);
    const between = matchProposalToTrack([10, 1.75, -1.1, 0, 0, 0, 1, 0.5, 1.5], 'car', tracks);
    const far = matchProposalToTrack([20, 0, -1, 0, 0, 0, 4.4, 1.8, 1.5], 'car', tracks);
    const otherClass = matchProposalToTrack([12, 0, -1, 0, 0, 0, 0.7, 0.7, 1.8], 'car', [tracks[2]]);
    const ped = matchProposalToTrack([12.3, 0.1, -1, 0, 0, 0, 0.7, 0.7, 1.8], 'pedestrian', tracks);
    // keyframe: position / heading of the proposal, size of the track, bottom of the proposal kept
    const kf = trackKeyframeFromProposal([10.6, 0.3, -1.1, 0, 0, 0.1, 4.4, 1.8, 1.5, 0, 0], tracks[0].points);
    const bottom = -1.1 - 1.5 / 2;
    const kfOk = kf.points[0] === 10.6 && kf.points[1] === 0.3 && Math.abs(kf.points[2] - (bottom + 1.7 / 2)) < 1e-9 &&
        kf.points[5] === 0.1 && kf.points[6] === 4.6 && kf.points[7] === 1.9 && kf.points[8] === 1.7 &&
        kf.points.length === 9 && !kf.oppositeHeading;
    const back = trackKeyframeFromProposal([10, 0, -1, 0, 0, Math.PI - 0.1, 4.4, 1.8, 1.5], tracks[0].points);
    const pass = onCar1?.id === 1 && onCar2?.id === 2 && far === null && otherClass === null && ped?.id === 3 &&
        (between === null || between.id === 1 || between.id === 2) && kfOk && back.oppositeHeading;
    record('23. Auto track: proposal on a track (logic)',
        'Proposal on car 1 / car 2 -> that track; far or other class -> new track; keyframe keeps the track size',
        { status: 'ok', confidence: 'high', clusterSize: 0, warnings: [], diagnostics: { elapsedMs: 0 } }, null, pass,
        `car1=${onCar1?.id} car2=${onCar2?.id} between=${between?.id ?? '-'} far=${far?.id ?? '-'} ` +
        `other=${otherClass?.id ?? '-'} ped=${ped?.id} kf=${kfOk} opposite=${back.oppositeHeading}`);
}

const summary = { generatedAt: new Date().toISOString(), dataset: 'SYNTHETIC (lidar_sim.mjs)', priors: PRIORS, gtSizes: GT_SIZE, rows, sweep, failures };
fs.writeFileSync(path.join(outDir, 'synthetic_eval.json'), JSON.stringify(summary, null, 2));

const md = [
    '# N1-01C — synthetic algorithm test results',
    '',
    `Generated: ${summary.generatedAt}. **Dataset: SYNTHETIC** (simulated 32-beam LiDAR, \`n1-01c/tools/lidar_sim.mjs\`). Not nuScenes.`,
    '',
    '| Test | Expected | Status | Conf. | Points | Yaw err (°, mod 180) | Center err XY (m) | Center err Z (m) | |ΔL|,|ΔW|,|ΔH| (m) | Pass |',
    '|---|---|---|---|---:|---:|---:|---:|---|---|',
    ...rows.map((r) => `| ${r.name} | ${r.expected} | ${r.status} | ${r.confidence} | ${r.clusterSize ?? ''} | ${r.yawErr180 ?? ''} | ${r.centerErrXY ?? ''} | ${r.centerErrZ ?? ''} | ${r.dimAbs ? `${r.dimAbs.l.toFixed(2)}, ${r.dimAbs.w.toFixed(2)}, ${r.dimAbs.h.toFixed(2)}` : ''} | ${r.pass ? 'PASS' : 'FAIL'} ${r.note ? `(${r.note})` : ''} |`),
    '',
    'Dimension errors come only from the prior vs the GT size (prior mode). Warnings per case are in the JSON file.',
].join('\n');
fs.writeFileSync(path.join(outDir, 'synthetic_eval.md'), md + '\n');

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`} — written to ${outDir}`);
process.exitCode = failures ? 1 : 0;
