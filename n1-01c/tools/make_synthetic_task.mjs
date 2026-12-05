// Builds SYNTHETIC point clouds (+ ground truth) for the in-CVAT functional test of N1-01C.
// Output: <out>/pointcloud/scene_XX.pcd, <out>/gt.json, <out>/n101c_synthetic_task.zip (if `tar`/zip available)
// Usage: node n1-01c/tools/make_synthetic_task.mjs [outDir]

import fs from 'node:fs';
import path from 'node:path';
import { simulate, writePCD } from './lidar_sim.mjs';

const out = path.resolve(process.argv[2] || 'n1-01c/test-data/synthetic');
fs.mkdirSync(path.join(out, 'pointcloud'), { recursive: true });
const DEG = Math.PI / 180;
const size = {
    car: { l: 4.4, w: 1.85, h: 1.6 },
    truck: { l: 7.5, w: 2.5, h: 3.2 },
    bus: { l: 11.5, w: 2.9, h: 3.3 },
    pedestrian: { l: 0.6, w: 0.55, h: 1.75 },
};
const box = (id, label, cx, cy, yawDeg, testCase) => ({ id, label, cx, cy, yaw: yawDeg * DEG, testCase, ...size[label] });

const scenes = [
    {
        name: 'scene_00',
        opts: { seed: 101 },
        boxes: [
            box('A', 'car', 8, 6, 30, '1. Car (full)'),
            box('B', 'truck', -10, 10, -60, '2. Truck (full)'),
            box('C', 'bus', 4, -18, 5, '3. Bus'),
            box('D', 'pedestrian', 5, -4, 0, '4. Pedestrian'),
            box('E', 'car', 19, -0.2, 0, '5. Occluded car (behind F)'),
            box('F', 'car', 13, -1, 0, 'occluder'),
            box('G', 'car', 40, 26, 75, '6. Sparse car (48 m)'),
            box('H', 'car', -8, -6, 0, '7. Car next to car'),
            box('I', 'car', -8, -8.35, 0, '7. Car next to car'),
        ],
    },
    {
        name: 'scene_01',
        opts: { seed: 202, outlierRatio: 0.03 },
        boxes: [
            box('J', 'car', 10, 0, 0, '10. Yaw 0°'),
            box('K', 'car', 0, 12, 45, '10. Yaw 45° (+outliers)'),
            box('L', 'car', -11, 3, 90, '10. Yaw 90° (+outliers)'),
            box('M', 'car', -4, -12, 135, '10. Yaw 135° (+outliers)'),
            box('N', 'car', 9, -9, -30, '9./10. Yaw -30° with outliers'),
        ],
    },
];

const gt = { dataset: 'SYNTHETIC (n1-01c/tools/lidar_sim.mjs)', frames: [] };
for (const scene of scenes) {
    const sim = simulate({ boxes: scene.boxes }, scene.opts);
    fs.writeFileSync(path.join(out, 'pointcloud', `${scene.name}.pcd`), writePCD(sim.positions));
    gt.frames.push({
        name: scene.name,
        pcd: `pointcloud/${scene.name}.pcd`,
        boxes: sim.boxes.map((b, i) => ({
            ...b, points: Array.from(sim.owner).filter((o) => o === i).length,
        })),
    });
    console.log(`${scene.name}: ${sim.positions.length / 3} points`);
}
fs.writeFileSync(path.join(out, 'gt.json'), JSON.stringify(gt, null, 2));
console.log(`written to ${out}`);
