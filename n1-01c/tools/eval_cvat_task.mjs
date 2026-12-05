// N1-01C: compares cuboids SAVED in a CVAT job with the ground truth of the test scenes.
// The shapes are read from the CVAT database (read-only):
//   docker exec cvat_db psql -U root -d cvat -tA -F '|' -c "select s.frame, lower(l.name), s.points
//     from engine_labeledshape s join engine_label l on l.id = s.label_id
//     where s.job_id = <JOB> and s.type = 'cuboid' order by s.frame, s.id;" > shapes.psv
// Usage: node n1-01c/tools/eval_cvat_task.mjs --gt <gt.json> --shapes <shapes.psv> [--frames scene_00,scene_01]

import fs from 'node:fs';
import { angularDistance } from '../../cvat-canvas3d/src/typescript/autoCuboid.ts';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]]);
    return acc;
}, []));
const gt = JSON.parse(fs.readFileSync(args.gt, 'utf8'));
const frameNames = (args.frames || gt.frames.map((f) => f.name).join(',')).split(',');
const shapes = fs.readFileSync(args.shapes, 'utf8').trim().split('\n').filter(Boolean).map((line) => {
    const [frame, label, points] = line.split('|');
    return { frame: Number(frame), label, p: points.split(',').map(Number) };
});

const DEG = 180 / Math.PI;
const rows = [];
for (const shape of shapes) {
    const frame = gt.frames.find((f) => f.name === frameNames[shape.frame]);
    if (!frame) continue;
    const [x, y, z, , , yaw, l, w, h] = shape.p;
    let best = null; let bestD = Infinity;
    for (const b of frame.boxes) {
        const d = Math.hypot(x - b.cx, y - b.cy);
        if (d < bestD) { bestD = d; best = b; }
    }
    if (!best || bestD > 3) {
        rows.push({ frame: frame.name, label: shape.label, matched: null });
        continue;
    }
    const groundZ = -1.84;
    rows.push({
        frame: frame.name,
        label: shape.label,
        matched: `${best.id} (${best.testCase})`,
        yawErr180: +(angularDistance(yaw, best.yaw, Math.PI) * DEG).toFixed(2),
        yawErr360: +(angularDistance(yaw, best.yaw, 2 * Math.PI) * DEG).toFixed(2),
        centerXY: +bestD.toFixed(3),
        centerZ: +Math.abs(z - (groundZ + best.h / 2)).toFixed(3),
        dL: +(l - best.l).toFixed(2), dW: +(w - best.w).toFixed(2), dH: +(h - best.h).toFixed(2),
    });
}
console.log('| Frame | Label | Matched GT | Yaw err ° (mod 180) | Yaw err ° (mod 360) | Center XY m | Center Z m | ΔL | ΔW | ΔH |');
console.log('|---|---|---|---:|---:|---:|---:|---:|---:|---:|');
for (const r of rows) {
    console.log(r.matched ?
        `| ${r.frame} | ${r.label} | ${r.matched} | ${r.yawErr180} | ${r.yawErr360} | ${r.centerXY} | ${r.centerZ} | ${r.dL} | ${r.dW} | ${r.dH} |` :
        `| ${r.frame} | ${r.label} | no GT within 3 m | | | | | | | |`);
}
