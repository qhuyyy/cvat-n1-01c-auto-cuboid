// Synthetic LiDAR scene generator for N1-01C tests.
// SYNTHETIC DATA ONLY: used to unit-test the geometry, not a substitute for nuScenes.
//
// Sensor at the origin, ground plane at z = groundZ (nuScenes LIDAR_TOP is ~1.84 m above the road).
// 32 beams (HDL-32E-like elevation -30.67..+10.67 deg), configurable azimuth step.
// Objects are oriented boxes standing on the ground, plus optional cylinders (poles / trees) and walls.

export function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function gauss(rand) {
    const u = Math.max(rand(), 1e-12);
    const v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// ray (origin o, unit dir d) vs oriented box {cx, cy, cz(center), l, w, h, yaw}
function rayBox(o, d, box) {
    const c = Math.cos(-box.yaw); const s = Math.sin(-box.yaw);
    const ox = o[0] - box.cx; const oy = o[1] - box.cy; const oz = o[2] - box.cz;
    const lo = [ox * c - oy * s, ox * s + oy * c, oz];
    const ld = [d[0] * c - d[1] * s, d[0] * s + d[1] * c, d[2]];
    const half = [box.l / 2, box.w / 2, box.h / 2];
    let tmin = -Infinity; let tmax = Infinity;
    for (let k = 0; k < 3; k++) {
        if (Math.abs(ld[k]) < 1e-12) {
            if (lo[k] < -half[k] || lo[k] > half[k]) return Infinity;
        } else {
            let t1 = (-half[k] - lo[k]) / ld[k];
            let t2 = (half[k] - lo[k]) / ld[k];
            if (t1 > t2) [t1, t2] = [t2, t1];
            tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
            if (tmin > tmax) return Infinity;
        }
    }
    return tmin > 1e-6 ? tmin : Infinity;
}

// vertical cylinder {cx, cy, r, z0, z1}
function rayCylinder(o, d, cyl) {
    const ox = o[0] - cyl.cx; const oy = o[1] - cyl.cy;
    const a = d[0] * d[0] + d[1] * d[1];
    if (a < 1e-12) return Infinity;
    const b = 2 * (ox * d[0] + oy * d[1]);
    const cc = ox * ox + oy * oy - cyl.r * cyl.r;
    const disc = b * b - 4 * a * cc;
    if (disc < 0) return Infinity;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    if (t <= 1e-6) return Infinity;
    const z = o[2] + t * d[2];
    return z >= cyl.z0 && z <= cyl.z1 ? t : Infinity;
}

/**
 * @param scene {boxes: [{l,w,h,cx,cy,yaw,label}], cylinders: [], groundZ, maxRange}
 * @param opts {azimuthStepDeg, rangeNoise, dropout, outlierRatio, seed, beams}
 * @returns {positions: Float32Array, owner: Int32Array} owner = box index or -1 (ground) / -2 (other) / -3 (outlier)
 */
export function simulate(scene, opts = {}) {
    const {
        azimuthStepDeg = 0.33, rangeNoise = 0.02, dropout = 0.05, outlierRatio = 0, seed = 1, beams = 32,
    } = opts;
    const rand = mulberry32(seed);
    const groundZ = scene.groundZ ?? -1.84;
    const maxRange = scene.maxRange ?? 70;
    const boxes = (scene.boxes || []).map((b) => ({ ...b, cz: groundZ + b.h / 2 }));
    const cylinders = scene.cylinders || [];
    const o = [0, 0, 0];
    const xyz = [];
    const owner = [];
    const elevMin = -30.67; const elevMax = 10.67;
    for (let bIdx = 0; bIdx < beams; bIdx++) {
        const elev = ((elevMin + (elevMax - elevMin) * bIdx / (beams - 1)) * Math.PI) / 180;
        for (let az = 0; az < 360; az += azimuthStepDeg) {
            if (rand() < dropout) continue;
            const a = ((az + rand() * 0.02) * Math.PI) / 180;
            const d = [Math.cos(elev) * Math.cos(a), Math.cos(elev) * Math.sin(a), Math.sin(elev)];
            let best = Infinity; let who = -2;
            if (d[2] < -1e-6) {
                const t = (groundZ - o[2]) / d[2];
                if (t > 0) { best = t; who = -1; }
            }
            boxes.forEach((box, i) => {
                const t = rayBox(o, d, box);
                if (t < best) { best = t; who = i; }
            });
            for (const cyl of cylinders) {
                const t = rayCylinder(o, d, cyl);
                if (t < best) { best = t; who = -2; }
            }
            if (best > maxRange) continue;
            const r = best + gauss(rand) * rangeNoise;
            xyz.push(d[0] * r, d[1] * r, d[2] * r);
            owner.push(who);
        }
    }
    const nOut = Math.round(owner.length * outlierRatio);
    for (let i = 0; i < nOut; i++) {
        const rr = 3 + rand() * 40; const aa = rand() * 2 * Math.PI;
        xyz.push(rr * Math.cos(aa), rr * Math.sin(aa), groundZ + rand() * 4);
        owner.push(-3);
    }
    return { positions: Float32Array.from(xyz), owner: Int32Array.from(owner), boxes, groundZ };
}

// the visible point an annotator would click when aiming at the box center (nearest in XY)
export function clickNearCenter(sim, boxIndex) {
    const box = sim.boxes[boxIndex];
    let best = -1; let bestD = Infinity;
    for (let i = 0; i < sim.owner.length; i++) {
        if (sim.owner[i] !== boxIndex) continue;
        const d = Math.hypot(sim.positions[i * 3] - box.cx, sim.positions[i * 3 + 1] - box.cy);
        if (d < bestD) { bestD = d; best = i; }
    }
    return best;
}

export function writePCD(positions) {
    const n = positions.length / 3;
    const header = [
        '# .PCD v0.7 - Point Cloud Data file format',
        'VERSION 0.7', 'FIELDS x y z', 'SIZE 4 4 4', 'TYPE F F F', 'COUNT 1 1 1',
        `WIDTH ${n}`, 'HEIGHT 1', 'VIEWPOINT 0 0 0 1 0 0 0', `POINTS ${n}`, 'DATA ascii',
    ].join('\n');
    const lines = [];
    for (let i = 0; i < n; i++) {
        lines.push(`${positions[i * 3].toFixed(4)} ${positions[i * 3 + 1].toFixed(4)} ${positions[i * 3 + 2].toFixed(4)}`);
    }
    return `${header}\n${lines.join('\n')}\n`;
}
