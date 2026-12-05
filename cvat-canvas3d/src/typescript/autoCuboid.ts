// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

// N1-01C: "click on an object -> cuboid with the class standard size".
// Pure geometry, no three.js dependency, so it can be unit-tested in Node.
//
// Verified CVAT 3D conventions (see n1-01c/N1-01C_TECHNICAL_PROPOSAL.md, section 2.3):
// - +Z is up, units are the units of the PCD file (meters for nuScenes);
// - points = [cx, cy, cz, rx, ry, rz, sx, sy, sz, 0 x 7], center is the geometric center;
// - rotation is a THREE Euler (XYZ order) in radians, yaw = rz;
// - scale.x = length (along the local +X / heading arrow), scale.y = width, scale.z = height.

export interface AutoCuboidDimensions {
    length: number;
    width: number;
    height: number;
}

export type AutoCuboidSizeMode = 'prior' | 'adaptive';

export interface AutoCuboidParams {
    // 'prior': the class size is used as is; 'adaptive': grow up to the observed extent, clamped by range
    sizeMode: AutoCuboidSizeMode;
    // optional min/max range (e.g. p5/p95 dataset statistics) used by the adaptive mode
    dimensionRange: { min: AutoCuboidDimensions; max: AutoCuboidDimensions } | null;
    // position of the sensor in the point cloud frame, used to anchor the box to the visible faces
    sensorOrigin: [number, number, number];
    // points lower than ground + groundTolerance are treated as ground
    groundTolerance: number;
    // below this number of object points nothing but the prior box at the click can be proposed
    minPoints: number;
    // below this number of object points the yaw is not estimated
    minYawPoints: number;
    // classes with length / width below this ratio are treated as rotation-symmetric (yaw undefined)
    minAspectForYaw: number;
    // max distance (XY) from the seed to a non-ground point if the click hits the ground
    groundSeedSearchRadius: number;
}

export const DEFAULT_AUTO_CUBOID_PARAMS: AutoCuboidParams = {
    sizeMode: 'prior',
    dimensionRange: null,
    sensorOrigin: [0, 0, 0],
    groundTolerance: 0.25,
    minPoints: 5,
    minYawPoints: 8,
    minAspectForYaw: 1.2,
    groundSeedSearchRadius: 1.0,
};

export type AutoCuboidStatus = 'ok' | 'low_confidence' | 'insufficient_points' | 'ground_click' | 'no_point';
export type AutoCuboidConfidence = 'high' | 'medium' | 'low' | 'none';

export type AutoCuboidWarning =
    'few_points' |
    'no_ground' |
    'possible_merge' |
    'larger_than_prior' |
    'yaw_undefined_symmetric' |
    'yaw_undefined_few_points' |
    'yaw_low_agreement' |
    'single_face' |
    'heading_ambiguous' |
    'merged_fragments' |
    'yaw_uncertain' |
    'partial_view' |
    // detector proposals (click-to-select)
    'detector_other_class' |
    // the detector is configured but gave no box at the click / failed: geometric estimate shown
    'detector_no_box' |
    'detector_unavailable';

export interface AutoCuboidResult {
    status: AutoCuboidStatus;
    confidence: AutoCuboidConfidence;
    // null when no cuboid can be proposed (no_point, ground_click)
    center: [number, number, number] | null;
    yaw: number;
    yawDefined: boolean;
    dimensions: AutoCuboidDimensions;
    // CVAT cuboid points (16 numbers) or null
    points: number[] | null;
    seed: [number, number, number] | null;
    clusterSize: number;
    groundZ: number | null;
    warnings: AutoCuboidWarning[];
    // 'geometric' (estimateCuboid) or 'detector' (box of a 3D detector selected by the click)
    source?: 'geometric' | 'detector';
    detector?: { score: number; label: string };
    // quarter turns applied by the annotator with the hotkeys (Y = 180°, Shift+Y = 90°), for the event log
    manualQuarterTurns?: number;
    diagnostics: {
        searchRadius: number;
        clusterEps: number;
        removedOutliers?: number;
        mergedComponents?: number;
        observedExtent: [number, number] | null; // along length / width axes
        lshapeYaw: number | null;
        lshapeInlierRatio: number | null;
        pcaYaw: number | null;
        pcaEigenRatio: number | null;
        yawAgreementDeg: number | null;
        elapsedMs: number;
    };
}

const HALF_PI = Math.PI / 2;

function now(): number {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
}

function percentile(sortedValues: ArrayLike<number>, q: number): number {
    if (!sortedValues.length) return NaN;
    const pos = clamp(q, 0, 1) * (sortedValues.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return sortedValues[lo] + (sortedValues[hi] - sortedValues[lo]) * (pos - lo);
}

// normalizes an angle to (-PI/2, PI/2] (box yaw without heading)
export function normalizeHalfTurn(angle: number): number {
    let a = angle % Math.PI;
    if (a <= -HALF_PI) a += Math.PI;
    if (a > HALF_PI) a -= Math.PI;
    return a;
}

// absolute angular difference modulo `period`, in [0, period / 2]
export function angularDistance(a: number, b: number, period: number): number {
    let d = Math.abs(a - b) % period;
    if (d > period / 2) d = period - d;
    return d;
}

function emptyResult(
    status: AutoCuboidStatus, prior: AutoCuboidDimensions, start: number,
    seed: [number, number, number] | null = null,
): AutoCuboidResult {
    return {
        status,
        confidence: 'none',
        center: null,
        yaw: 0,
        yawDefined: false,
        dimensions: { ...prior },
        points: null,
        seed,
        clusterSize: 0,
        groundZ: null,
        warnings: [],
        diagnostics: {
            searchRadius: 0,
            clusterEps: 0,
            observedExtent: null,
            lshapeYaw: null,
            lshapeInlierRatio: null,
            pcaYaw: null,
            pcaEigenRatio: null,
            yawAgreementDeg: null,
            elapsedMs: now() - start,
        },
    };
}

// Anisotropic XY connectivity. LiDAR samples are dense along a ring (tangential direction) and
// sparse between rings (radial direction, especially on surfaces seen at grazing angles), so two points
// are connected if (dr / epsR)^2 + (dt / epsT)^2 <= 1, where dr / dt are the radial / tangential parts
// of their offset relative to the sensor.
interface Connectivity {
    epsR: number;
    epsT: number;
    ox: number;
    oy: number;
}

function isConnected(xs: number[], ys: number[], i: number, j: number, conn: Connectivity): boolean {
    const dx = xs[j] - xs[i];
    const dy = ys[j] - ys[i];
    let ux = xs[i] - conn.ox;
    let uy = ys[i] - conn.oy;
    const norm = Math.hypot(ux, uy);
    if (norm < 1e-6) return Math.hypot(dx, dy) <= conn.epsT;
    ux /= norm; uy /= norm;
    const dr = dx * ux + dy * uy;
    const dt = -dx * uy + dy * ux;
    return (dr / conn.epsR) ** 2 + (dt / conn.epsT) ** 2 <= 1;
}

interface Extent { min: number; max: number }

// robust extent of projections: ignores the 2% tails when enough points are available
function robustExtent(values: number[]): Extent {
    const sorted = Float64Array.from(values).sort();
    if (sorted.length >= 50) {
        return { min: percentile(sorted, 0.02), max: percentile(sorted, 0.98) };
    }
    return { min: sorted[0], max: sorted[sorted.length - 1] };
}

// L-shape fitting with the closeness criterion (Zhang et al., 2017).
// Returns the rectangle orientation in [0, PI/2) and the share of points close to the chosen edges.
function fitLShape(xs: number[], ys: number[]): { theta: number; inlierRatio: number } {
    const n = xs.length;
    const d0 = 0.05;
    const score = (theta: number): number => {
        const c = Math.cos(theta);
        const s = Math.sin(theta);
        let min1 = Infinity; let max1 = -Infinity; let min2 = Infinity; let max2 = -Infinity;
        const p1 = new Float64Array(n);
        const p2 = new Float64Array(n);
        for (let i = 0; i < n; i++) {
            p1[i] = xs[i] * c + ys[i] * s;
            p2[i] = -xs[i] * s + ys[i] * c;
            if (p1[i] < min1) min1 = p1[i];
            if (p1[i] > max1) max1 = p1[i];
            if (p2[i] < min2) min2 = p2[i];
            if (p2[i] > max2) max2 = p2[i];
        }
        // the edges closest to the points (the visible ones)
        let sumLo1 = 0; let sumHi1 = 0; let sumLo2 = 0; let sumHi2 = 0;
        for (let i = 0; i < n; i++) {
            sumLo1 += p1[i] - min1; sumHi1 += max1 - p1[i];
            sumLo2 += p2[i] - min2; sumHi2 += max2 - p2[i];
        }
        const useLo1 = sumLo1 <= sumHi1;
        const useLo2 = sumLo2 <= sumHi2;
        let beta = 0;
        for (let i = 0; i < n; i++) {
            const d1 = useLo1 ? p1[i] - min1 : max1 - p1[i];
            const d2 = useLo2 ? p2[i] - min2 : max2 - p2[i];
            beta += 1 / Math.max(Math.min(d1, d2), d0);
        }
        return beta;
    };

    let bestTheta = 0;
    let bestScore = -Infinity;
    const coarse = Math.PI / 180;
    for (let theta = 0; theta < HALF_PI; theta += coarse) {
        const value = score(theta);
        if (value > bestScore) { bestScore = value; bestTheta = theta; }
    }
    const fine = coarse / 8;
    const from = bestTheta - coarse;
    for (let theta = from; theta <= bestTheta + coarse; theta += fine) {
        const value = score(theta);
        if (value > bestScore) { bestScore = value; bestTheta = theta; }
    }
    bestTheta = ((bestTheta % HALF_PI) + HALF_PI) % HALF_PI;

    // inlier ratio: share of points within 0.15 m of the two visible edges
    const c = Math.cos(bestTheta);
    const s = Math.sin(bestTheta);
    const p1 = xs.map((x, i) => x * c + ys[i] * s);
    const p2 = xs.map((x, i) => -x * s + ys[i] * c);
    const e1 = robustExtent(p1);
    const e2 = robustExtent(p2);
    const sideLo1 = p1.reduce((acc, v) => acc + (v - e1.min), 0) <= p1.reduce((acc, v) => acc + (e1.max - v), 0);
    const sideLo2 = p2.reduce((acc, v) => acc + (v - e2.min), 0) <= p2.reduce((acc, v) => acc + (e2.max - v), 0);
    let inliers = 0;
    for (let i = 0; i < n; i++) {
        const d1 = Math.abs(sideLo1 ? p1[i] - e1.min : e1.max - p1[i]);
        const d2 = Math.abs(sideLo2 ? p2[i] - e2.min : e2.max - p2[i]);
        if (Math.min(d1, d2) <= 0.15) inliers++;
    }
    return { theta: bestTheta, inlierRatio: n ? inliers / n : 0 };
}

// principal axis on XY: returns the angle of the major axis and lambda_min / lambda_max
function pcaXY(xs: number[], ys: number[]): { angle: number; eigenRatio: number } {
    const n = xs.length;
    let mx = 0; let my = 0;
    for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
    mx /= n; my /= n;
    let cxx = 0; let cyy = 0; let cxy = 0;
    for (let i = 0; i < n; i++) {
        const dx = xs[i] - mx; const dy = ys[i] - my;
        cxx += dx * dx; cyy += dy * dy; cxy += dx * dy;
    }
    cxx /= n; cyy /= n; cxy /= n;
    const tr = cxx + cyy;
    const det = cxx * cyy - cxy * cxy;
    const disc = Math.sqrt(Math.max((tr * tr) / 4 - det, 0));
    const l1 = tr / 2 + disc;
    const l2 = tr / 2 - disc;
    return {
        angle: 0.5 * Math.atan2(2 * cxy, cxx - cyy),
        eigenRatio: l1 > 1e-12 ? Math.max(l2, 0) / l1 : 1,
    };
}

// connected components of all points (anisotropic XY connectivity); returns component id per point
function labelComponents(xs: number[], ys: number[], conn: Connectivity): Int32Array {
    const labels = new Int32Array(xs.length).fill(-1);
    const cell = Math.max(conn.epsR, conn.epsT);
    const grid = new Map<string, number[]>();
    const key = (gx: number, gy: number): string => `${gx}|${gy}`;
    for (let i = 0; i < xs.length; i++) {
        const k = key(Math.floor(xs[i] / cell), Math.floor(ys[i] / cell));
        const bucket = grid.get(k);
        if (bucket) bucket.push(i); else grid.set(k, [i]);
    }
    let next = 0;
    for (let s = 0; s < xs.length; s++) {
        if (labels[s] !== -1) continue;
        labels[s] = next;
        const queue = [s];
        for (let head = 0; head < queue.length; head++) {
            const i = queue[head];
            const gx = Math.floor(xs[i] / cell);
            const gy = Math.floor(ys[i] / cell);
            for (let dx = -1; dx <= 1; dx++) {
                for (let dy = -1; dy <= 1; dy++) {
                    const bucket = grid.get(key(gx + dx, gy + dy));
                    if (!bucket) continue;
                    for (const j of bucket) {
                        if (labels[j] === -1 && isConnected(xs, ys, i, j, conn)) {
                            labels[j] = next;
                            queue.push(j);
                        }
                    }
                }
            }
        }
        next++;
    }
    return labels;
}

// region growing from the seed (returns indices of its connected component)
function growRegion(xs: number[], ys: number[], seed: number, conn: Connectivity): number[] {
    const labels = labelComponents(xs, ys, conn);
    const out: number[] = [];
    for (let i = 0; i < labels.length; i++) if (labels[i] === labels[seed]) out.push(i);
    // keep the seed first
    const seedPos = out.indexOf(seed);
    if (seedPos > 0) [out[0], out[seedPos]] = [out[seedPos], out[0]];
    return out;
}

// does the XY footprint of the points fit into the class footprint (in any length/width assignment)?
function footprintFits(xs: number[], ys: number[], prior: AutoCuboidDimensions, tolerance = 1.15): boolean {
    if (xs.length < 3) return true;
    const { theta } = fitLShape(xs, ys);
    const c = Math.cos(theta); const s = Math.sin(theta);
    const a = robustExtent(xs.map((x, i) => x * c + ys[i] * s));
    const b = robustExtent(xs.map((x, i) => -x * s + ys[i] * c));
    const la = a.max - a.min; const lb = b.max - b.min;
    // instances vary more in length than in width (e.g. trucks), so the width check is stricter
    const L = prior.length * tolerance + 0.2;
    const W = prior.width * (1 + (tolerance - 1) * 0.66) + 0.1;
    return (la <= L && lb <= W) || (lb <= L && la <= W);
}

function mergeFittingComponents(
    xs: number[], ys: number[], cluster: number[], conn: Connectivity, prior: AutoCuboidDimensions,
    wideGap = false,
): { indices: number[]; mergedComponents: number } {
    const labels = labelComponents(xs, ys, conn);
    const members = new Map<number, number[]>();
    for (let i = 0; i < labels.length; i++) {
        const list = members.get(labels[i]);
        if (list) list.push(i); else members.set(labels[i], [i]);
    }
    const diag = Math.hypot(prior.length, prior.width);
    // wideGap: the clicked fragment alone is too small (e.g. a few returns on a side seen at a grazing
    // angle): the rest of the object may be up to about its length away along the line of sight
    const maxGap = wideGap ? clamp(diag * 0.85, 1.0, 5.0) : clamp(diag * 0.5, 1.0, 2.5);
    // large gaps are only accepted along the line of sight (between LiDAR rings)
    const mergeConn: Connectivity = { ...conn, epsR: maxGap, epsT: conn.epsT * 1.5 };
    const merged = new Set<number>(cluster.map((i) => labels[i]));
    const rejected = new Set<number>();
    let current = [...cluster];

    for (;;) {
        // grid of the current cluster for gap queries
        const grid = new Map<string, number[]>();
        const key = (gx: number, gy: number): string => `${gx}|${gy}`;
        for (const i of current) {
            const k = key(Math.floor(xs[i] / maxGap), Math.floor(ys[i] / maxGap));
            const bucket = grid.get(k);
            if (bucket) bucket.push(i); else grid.set(k, [i]);
        }
        const gapTo = new Map<number, number>();
        for (const [id, pts] of members) {
            if (merged.has(id) || rejected.has(id)) continue;
            let gap = Infinity;
            for (const j of pts) {
                const gx = Math.floor(xs[j] / maxGap); const gy = Math.floor(ys[j] / maxGap);
                for (let dx = -1; dx <= 1; dx++) {
                    for (let dy = -1; dy <= 1; dy++) {
                        const bucket = grid.get(key(gx + dx, gy + dy));
                        if (!bucket) continue;
                        for (const i of bucket) {
                            if (isConnected(xs, ys, i, j, mergeConn)) {
                                gap = Math.min(gap, Math.hypot(xs[i] - xs[j], ys[i] - ys[j]));
                            }
                        }
                    }
                }
            }
            if (Number.isFinite(gap)) gapTo.set(id, gap);
        }
        if (!gapTo.size) break;
        const [bestId] = [...gapTo.entries()].sort((a, b) => a[1] - b[1])[0];
        const union = current.concat(members.get(bestId));
        if (footprintFits(union.map((i) => xs[i]), union.map((i) => ys[i]), prior)) {
            merged.add(bestId);
            current = union;
        } else {
            rejected.add(bestId);
        }
    }
    return { indices: current, mergedComponents: merged.size - 1 };
}

// drops isolated points (outliers): a LiDAR return on a real surface has neighbours along its ring
function removeIsolated(
    xs: number[], ys: number[], zs: number[], radius: number, minNeighbours: number,
    isProtected: (i: number) => boolean = () => false,
): number[] {
    const grid = new Map<string, number[]>();
    const key = (gx: number, gy: number, gz: number): string => `${gx}|${gy}|${gz}`;
    const cell = (v: number): number => Math.floor(v / radius);
    for (let i = 0; i < xs.length; i++) {
        const k = key(cell(xs[i]), cell(ys[i]), cell(zs[i]));
        const bucket = grid.get(k);
        if (bucket) bucket.push(i); else grid.set(k, [i]);
    }
    const r2 = radius * radius;
    const keep: number[] = [];
    for (let i = 0; i < xs.length; i++) {
        if (isProtected(i)) {
            keep.push(i);
            continue;
        }
        let found = 0;
        const gx = cell(xs[i]); const gy = cell(ys[i]); const gz = cell(zs[i]);
        for (let dx = -1; dx <= 1 && found < minNeighbours; dx++) {
            for (let dy = -1; dy <= 1 && found < minNeighbours; dy++) {
                for (let dz = -1; dz <= 1 && found < minNeighbours; dz++) {
                    const bucket = grid.get(key(gx + dx, gy + dy, gz + dz));
                    if (!bucket) continue;
                    for (const j of bucket) {
                        if (j === i) continue;
                        const ex = xs[j] - xs[i]; const ey = ys[j] - ys[i]; const ez = zs[j] - zs[i];
                        if (ex * ex + ey * ey + ez * ez <= r2) {
                            found++;
                            if (found >= minNeighbours) break;
                        }
                    }
                }
            }
        }
        if (found >= minNeighbours) keep.push(i);
    }
    return keep;
}

export function makeCuboidPoints(
    center: [number, number, number], yaw: number, dims: AutoCuboidDimensions,
): number[] {
    return [
        center[0], center[1], center[2],
        0, 0, yaw,
        dims.length, dims.width, dims.height,
        0, 0, 0, 0, 0, 0, 0,
    ];
}

function estimateCuboidCore(
    positions: ArrayLike<number>,
    seedIndex: number,
    prior: AutoCuboidDimensions,
    userParams: Partial<AutoCuboidParams> = {},
): AutoCuboidResult {
    const start = now();
    const params: AutoCuboidParams = { ...DEFAULT_AUTO_CUBOID_PARAMS, ...userParams };
    const count = Math.floor(positions.length / 3);
    if (!Number.isInteger(seedIndex) || seedIndex < 0 || seedIndex >= count) {
        return emptyResult('no_point', prior, start);
    }

    const seed: [number, number, number] = [
        positions[seedIndex * 3], positions[seedIndex * 3 + 1], positions[seedIndex * 3 + 2],
    ];
    if (!seed.every(Number.isFinite)) {
        return emptyResult('no_point', prior, start);
    }

    const [ox, oy] = params.sensorOrigin;
    const range = Math.hypot(seed[0] - ox, seed[1] - oy);
    const diag = Math.hypot(prior.length, prior.width);
    // the click can be anywhere on the object: the object can extend up to its diagonal from the seed
    const searchRadius = diag + 0.5;
    const groundRadius = searchRadius + 2;

    // 1. collect the neighborhood (single pass over the cloud)
    const nx: number[] = []; const ny: number[] = []; const nz: number[] = [];
    const g2 = groundRadius * groundRadius;
    for (let i = 0; i < count; i++) {
        const x = positions[i * 3]; const y = positions[i * 3 + 1]; const z = positions[i * 3 + 2];
        const dx = x - seed[0]; const dy = y - seed[1];
        if (dx * dx + dy * dy <= g2 && Number.isFinite(z)) {
            nx.push(x); ny.push(y); nz.push(z);
        }
    }

    // 2. local ground height (5th percentile of z in the neighborhood)
    const sortedZ = Float64Array.from(nz).sort();
    const zLow = percentile(sortedZ, 0.05);
    let groundBand = 0;
    for (const z of nz) if (Math.abs(z - zLow) <= 0.2) groundBand++;
    const groundFound = groundBand >= 10;
    const groundZ = groundFound ? zLow : null;
    const zMin = groundFound ? zLow + params.groundTolerance : -Infinity;
    const zMax = (groundFound ? zLow : seed[2]) + Math.max(1.5 * prior.height, prior.height + 1.0);

    // 3. candidates: non-ground points under the height cap, inside the search radius
    let cx: number[] = []; let cy: number[] = []; let cz: number[] = [];
    const r2 = searchRadius * searchRadius;
    for (let i = 0; i < nx.length; i++) {
        const dx = nx[i] - seed[0]; const dy = ny[i] - seed[1];
        if (dx * dx + dy * dy <= r2 && nz[i] > zMin && nz[i] < zMax) {
            cx.push(nx[i]); cy.push(ny[i]); cz.push(nz[i]);
        }
    }

    // connectivity: radial gaps grow with range, the tangential spacing along a ring is small
    const baseConn: Connectivity = {
        epsR: clamp(0.35 + 0.01 * range, 0.35, 0.9),
        epsT: clamp(0.25 + 0.005 * range, 0.25, 0.5),
        ox,
        oy,
    };

    // 3b. outlier removal: isolated returns (no neighbour on the same surface)
    const isolationRadius = Math.max(0.3, baseConn.epsT * 1.5);
    // the clicked return and its immediate surroundings are never outliers: the user chose them
    // (sparse faces seen at a grazing angle have returns far apart in z)
    const isProtected = (i: number): boolean => (
        Math.hypot(cx[i] - seed[0], cy[i] - seed[1], cz[i] - seed[2]) <= baseConn.epsR
    );
    const kept = removeIsolated(cx, cy, cz, isolationRadius, 2, isProtected);
    const removedOutliers = cx.length - kept.length;
    cx = kept.map((i) => cx[i]); cy = kept.map((i) => cy[i]); cz = kept.map((i) => cz[i]);

    // 4. seed inside candidates (the click may hit the ground next to the object)
    let seedCandidate = -1;
    let best = Infinity;
    const seedOnGround = groundFound && seed[2] <= zMin;
    // a click on the ground under a large vehicle (high chassis) may be far from its lowest points
    const seedRadius = seedOnGround ? Math.max(params.groundSeedSearchRadius, 0.25 * diag) : baseConn.epsR;
    for (let i = 0; i < cx.length; i++) {
        const d = Math.hypot(cx[i] - seed[0], cy[i] - seed[1]);
        if (d < best && d <= seedRadius) { best = d; seedCandidate = i; }
    }

    if (seedCandidate === -1 && seedOnGround) {
        const res = emptyResult('ground_click', prior, start, seed);
        res.groundZ = groundZ;
        return res;
    }

    // 5. region growing
    let conn = baseConn;
    let cluster: number[] = seedCandidate >= 0 ? growRegion(cx, cy, seedCandidate, conn) : [];
    const seedComponentSize = cluster.length;
    const warnings: AutoCuboidWarning[] = [];
    if (!groundFound) warnings.push('no_ground');

    const fits = (idx: number[], tolerance: number): boolean => footprintFits(
        idx.map((i) => cx[i]), idx.map((i) => cy[i]), prior, tolerance,
    );
    if (cluster.length >= 3 && !fits(cluster, 1.5)) {
        // probably connected to something else: retry once with a tighter connectivity
        conn = { ...baseConn, epsR: baseConn.epsR * 0.6, epsT: baseConn.epsT * 0.6 };
        cluster = growRegion(cx, cy, seedCandidate, conn);
        if (!fits(cluster, 1.5)) warnings.push('possible_merge');
    }

    // LiDAR rings on surfaces seen at grazing angles (roofs, far faces) are separated by gaps larger
    // than epsR, so one object may be split into several components. Merge nearby components
    // as long as the union still fits the class footprint (prior-guided merging).
    let mergedComponents = 0;
    if (cluster.length && !warnings.includes('possible_merge')) {
        const merged = mergeFittingComponents(cx, cy, cluster, conn, prior, cluster.length < params.minPoints);
        cluster = merged.indices;
        mergedComponents = merged.mergedComponents;
        if (mergedComponents > 0 && seedComponentSize < 30) warnings.push('merged_fragments');
    }

    const clusterSize = cluster.length;
    const bottomZ = (): number => {
        if (groundZ !== null) return groundZ;
        let m = seed[2];
        for (const i of cluster) m = Math.min(m, cz[i]);
        return m;
    };

    // 6. not enough points: prior box at the click, honestly flagged
    if (clusterSize < params.minPoints) {
        const dims = { ...prior };
        const center: [number, number, number] = [seed[0], seed[1], bottomZ() + dims.height / 2];
        const res = emptyResult('insufficient_points', prior, start, seed);
        res.confidence = 'low';
        res.center = center;
        res.points = makeCuboidPoints(center, 0, dims);
        res.clusterSize = clusterSize;
        res.groundZ = groundZ;
        res.warnings = [...warnings, 'few_points', 'yaw_undefined_few_points'];
        res.diagnostics.searchRadius = searchRadius;
        res.diagnostics.clusterEps = conn.epsR;
        res.diagnostics.elapsedMs = now() - start;
        return res;
    }

    const px = cluster.map((i) => cx[i]);
    const py = cluster.map((i) => cy[i]);
    const pz = cluster.map((i) => cz[i]);

    // 7. yaw
    const aspect = prior.length / Math.max(prior.width, 1e-6);
    let yaw = 0;
    let yawDefined = false;
    let lshapeYaw: number | null = null;
    let lshapeInlierRatio: number | null = null;
    let pcaYaw: number | null = null;
    let pcaEigenRatio: number | null = null;
    let yawAgreementDeg: number | null = null;
    let yawQualityLow = false;
    let yawQualityUncertain = false;

    let theta = 0; // rectangle orientation, mod PI/2
    if (clusterSize >= params.minYawPoints) {
        const lshape = fitLShape(px, py);
        const pca = pcaXY(px, py);
        theta = lshape.theta;
        lshapeYaw = lshape.theta;
        lshapeInlierRatio = lshape.inlierRatio;
        pcaYaw = normalizeHalfTurn(pca.angle);
        pcaEigenRatio = pca.eigenRatio;
        yawAgreementDeg = (angularDistance(lshape.theta, pca.angle, HALF_PI) * 180) / Math.PI;
        // thresholds calibrated on local human-annotated cuboids (see n1-01c/N1-01C_FINAL_REPORT.md):
        // L-shape inlier ratio < 0.2 or > 30 deg between L-shape and PCA -> yaw unreliable
        yawQualityLow = lshape.inlierRatio < 0.2 || yawAgreementDeg > 30;
        yawQualityUncertain = !yawQualityLow && lshape.inlierRatio < 0.3;
    } else {
        warnings.push('yaw_undefined_few_points');
    }

    // observed extents along the two rectangle axes
    const axisA = theta;
    const axisB = theta + HALF_PI;
    const project = (angle: number): number[] => {
        const c = Math.cos(angle); const s = Math.sin(angle);
        return px.map((x, i) => x * c + py[i] * s);
    };
    const extA = robustExtent(project(axisA));
    const extB = robustExtent(project(axisB));
    const lenA = extA.max - extA.min;
    const lenB = extB.max - extB.min;

    let lengthAxis = axisA;
    if (clusterSize >= params.minYawPoints && aspect >= params.minAspectForYaw) {
        const exceed = (lAlong: number, wAlong: number): number => (
            Math.max(0, lAlong - prior.length * 1.1) + Math.max(0, wAlong - prior.width * 1.1)
        );
        const exceedA = exceed(lenA, lenB);
        const exceedB = exceed(lenB, lenA);
        if (Math.abs(exceedA - exceedB) > 0.2) {
            lengthAxis = exceedA < exceedB ? axisA : axisB;
        } else if (Math.max(lenA, lenB) > prior.width * 1.2) {
            lengthAxis = lenA >= lenB ? axisA : axisB;
        } else {
            // only a short face is visible: the length goes along the line of sight
            const mxc = px.reduce((a, v) => a + v, 0) / px.length - ox;
            const myc = py.reduce((a, v) => a + v, 0) / py.length - oy;
            const view = Math.atan2(myc, mxc);
            lengthAxis = angularDistance(view, axisA, Math.PI) <= angularDistance(view, axisB, Math.PI) ?
                axisA : axisB;
            warnings.push('single_face');
        }
        yaw = normalizeHalfTurn(lengthAxis);
        yawDefined = true;
        warnings.push('heading_ambiguous');
        if (yawQualityLow) warnings.push('yaw_low_agreement');
        if (yawQualityUncertain) warnings.push('yaw_uncertain');
    } else if (clusterSize >= params.minYawPoints) {
        warnings.push('yaw_undefined_symmetric');
        lengthAxis = 0;
        yaw = 0;
    } else {
        lengthAxis = 0;
        yaw = 0;
    }

    // 8. extents in the final box frame
    const e1 = robustExtent(project(yaw));
    const e2 = robustExtent(project(yaw + HALF_PI));
    const observed: [number, number] = [e1.max - e1.min, e2.max - e2.min];
    let zTop = -Infinity;
    for (const z of pz) zTop = Math.max(zTop, z);
    const bottom = bottomZ();
    const observedHeight = zTop - bottom;

    const dims: AutoCuboidDimensions = { ...prior };
    if (params.sizeMode === 'adaptive' && !warnings.includes('possible_merge')) {
        const bounds = params.dimensionRange;
        dims.length = Math.max(prior.length, observed[0]);
        dims.width = Math.max(prior.width, observed[1]);
        dims.height = Math.max(prior.height, observedHeight);
        if (bounds) {
            dims.length = clamp(dims.length, bounds.min.length, bounds.max.length);
            dims.width = clamp(dims.width, bounds.min.width, bounds.max.width);
            dims.height = clamp(dims.height, bounds.min.height, bounds.max.height);
        }
    }
    if (observed[0] > dims.length * 1.15 || observed[1] > dims.width * 1.15) {
        warnings.push('larger_than_prior');
    }
    // a single (short) face seen much narrower than the object: it is partly hidden (occlusion),
    // the side where the rest of the object lies is a guess
    if (warnings.includes('single_face') && observed[1] < 0.6 * dims.width) {
        warnings.push('partial_view');
    }

    // 9. anchor the box to the faces visible from the sensor
    const anchor = (ext: Extent, size: number, angle: number): number => {
        const sensorProj = ox * Math.cos(angle) + oy * Math.sin(angle);
        if (ext.max - ext.min >= size) return (ext.min + ext.max) / 2;
        if (sensorProj <= ext.min) return ext.min + size / 2;
        if (sensorProj >= ext.max) return ext.max - size / 2;
        return (ext.min + ext.max) / 2;
    };
    const c1 = anchor(e1, dims.length, yaw);
    const c2 = anchor(e2, dims.width, yaw + HALF_PI);
    const cosY = Math.cos(yaw); const sinY = Math.sin(yaw);
    const center: [number, number, number] = [
        c1 * cosY - c2 * sinY,
        c1 * sinY + c2 * cosY,
        bottom + dims.height / 2,
    ];

    // 10. confidence
    let confidence: AutoCuboidConfidence = 'high';
    const severe = warnings.some((w) => [
        'possible_merge', 'yaw_undefined_few_points', 'yaw_low_agreement', 'partial_view',
    ].includes(w));
    const moderate = warnings.some((w) => [
        'no_ground', 'single_face', 'larger_than_prior', 'merged_fragments', 'yaw_uncertain',
    ].includes(w));
    // the clicked fragment alone had too few points: which fragments belong to the clicked object is a guess
    const guessedObject = seedComponentSize < params.minPoints && mergedComponents > 0;
    if (severe || guessedObject || clusterSize < 15) confidence = 'low';
    else if (moderate || clusterSize < 40) confidence = 'medium';

    return {
        status: confidence === 'low' ? 'low_confidence' : 'ok',
        confidence,
        center,
        yaw,
        yawDefined,
        dimensions: dims,
        points: makeCuboidPoints(center, yaw, dims),
        seed,
        clusterSize,
        groundZ,
        warnings,
        diagnostics: {
            searchRadius,
            clusterEps: conn.epsR,
            removedOutliers,
            mergedComponents,
            observedExtent: observed,
            lshapeYaw,
            lshapeInlierRatio,
            pcaYaw,
            pcaEigenRatio,
            yawAgreementDeg,
            elapsedMs: now() - start,
        },
    };
}

/**
 * Estimates a cuboid for the object around the seed point.
 * @param positions flat xyz array of the point cloud (as in THREE.BufferAttribute)
 * @param seedIndex index of the clicked point (vertex index, not array offset)
 * @param prior class dimension prior (length along heading, width, height)
 */
export function estimateCuboid(
    positions: ArrayLike<number>,
    seedIndex: number,
    prior: AutoCuboidDimensions,
    userParams: Partial<AutoCuboidParams> = {},
): AutoCuboidResult {
    // classes whose heading is across the long side (e.g. nuScenes barrier: length 0.61, width 2.32):
    // estimate with the long side as "length", then turn the result by 90 degrees
    if (prior.width > prior.length) {
        const swap = (d: AutoCuboidDimensions): AutoCuboidDimensions => ({
            length: d.width, width: d.length, height: d.height,
        });
        const range = userParams.dimensionRange;
        const result = estimateCuboidCore(positions, seedIndex, swap(prior), {
            ...userParams,
            dimensionRange: range ? { min: swap(range.min), max: swap(range.max) } : range,
        });
        result.dimensions = swap(result.dimensions);
        if (result.yawDefined) result.yaw = normalizeHalfTurn(result.yaw + HALF_PI);
        if (result.points && result.center) {
            result.points = makeCuboidPoints(result.center, result.yaw, result.dimensions);
        }
        return result;
    }
    return estimateCuboidCore(positions, seedIndex, prior, userParams);
}

// ---------------------------------------------------------------------------------------------
// N1-01C: click-to-select from 3D detector boxes (e.g. CenterPoint served as a CVAT/nuclio function).
// The detector runs once per frame; a click selects the box whose footprint contains the clicked point.

export interface AutoCuboidDetection {
    // box center, size (length along yaw, width, height) and yaw around +z, in the point cloud frame
    x: number; y: number; z: number;
    l: number; w: number; h: number;
    yaw: number;
    score: number;
    label: string;
}

export interface AutoCuboidDetectionOptions {
    scoreThreshold: number; // detections below are ignored
    highScore: number; // score >= highScore -> confidence 'high', otherwise 'medium'
    margin: number; // footprint tolerance around the box (m)
    // footprint with long side / short side below this ratio (pedestrian, cone): the heading of the box is
    // not reliable, so the proposal is marked yaw undefined and its confidence is at most 'medium'
    symmetricRatio: number;
}

export const DEFAULT_DETECTION_OPTIONS: AutoCuboidDetectionOptions = {
    scoreThreshold: 0.3, highScore: 0.5, margin: 0.3, symmetricRatio: 1.3,
};

function sameClass(a: string | undefined, b: string): boolean {
    if (!a) return false;
    const norm = (v: string): string => v.trim().toLowerCase().replace(/[\s-]+/g, '_');
    return norm(a) === norm(b);
}

// highest-scoring detection containing (px, py) in its footprint; detections of the selected class first
export function pickDetection(
    detections: AutoCuboidDetection[], px: number, py: number, labelName?: string,
    options: Partial<AutoCuboidDetectionOptions> = {},
): AutoCuboidDetection | null {
    const opts = { ...DEFAULT_DETECTION_OPTIONS, ...options };
    let best: AutoCuboidDetection | null = null;
    let bestKey = -Infinity;
    for (const det of detections) {
        if (det.score < opts.scoreThreshold) continue;
        const dx = px - det.x; const dy = py - det.y;
        const lx = dx * Math.cos(det.yaw) + dy * Math.sin(det.yaw);
        const ly = -dx * Math.sin(det.yaw) + dy * Math.cos(det.yaw);
        if (Math.abs(lx) > det.l / 2 + opts.margin || Math.abs(ly) > det.w / 2 + opts.margin) continue;
        const key = (sameClass(labelName, det.label) ? 10 : 0) + det.score;
        if (key > bestKey) { best = det; bestKey = key; }
    }
    return best;
}

export function proposeFromDetection(
    det: AutoCuboidDetection, seed: [number, number, number] | null, labelName?: string,
    options: Partial<AutoCuboidDetectionOptions> = {},
): AutoCuboidResult {
    const opts = { ...DEFAULT_DETECTION_OPTIONS, ...options };
    const dims = { length: det.l, width: det.w, height: det.h };
    const center: [number, number, number] = [det.x, det.y, det.z];
    const warnings: AutoCuboidWarning[] = [];
    if (labelName && !sameClass(labelName, det.label)) warnings.push('detector_other_class');
    const symmetric = Math.max(det.l, det.w) < opts.symmetricRatio * Math.min(det.l, det.w);
    if (symmetric) warnings.push('yaw_undefined_symmetric');
    return {
        status: 'ok',
        confidence: det.score >= opts.highScore && !symmetric ? 'high' : 'medium',
        center,
        yaw: det.yaw,
        yawDefined: !symmetric,
        dimensions: dims,
        points: makeCuboidPoints(center, det.yaw, dims),
        seed,
        clusterSize: 0,
        groundZ: null,
        warnings,
        source: 'detector',
        detector: { score: det.score, label: det.label },
        diagnostics: {
            searchRadius: 0,
            clusterEps: 0,
            observedExtent: null,
            lshapeYaw: null,
            lshapeInlierRatio: null,
            pcaYaw: null,
            pcaEigenRatio: null,
            yawAgreementDeg: null,
            elapsedMs: 0,
        },
    };
}

// ---------------------------------------------------------------------------------------------------------------
// Heading convention (which local axis is the "front" and whether a heading is needed at all) and manual turns.
// Internally a proposal always has its front along local +x (red arrow) at angle `yaw`, length along +x.

// 'directed': front/back matters (vehicles, pedestrians); 'axis': only the axis matters (barrier), yaw is folded
// to (-90°, 90°]; 'fixed': no meaningful heading (traffic cone), yaw is snapped to 0 (L/W swapped if needed)
export type AutoCuboidHeadingMode = 'directed' | 'axis' | 'fixed';

export interface AutoCuboidHeadingConvention {
    mode: AutoCuboidHeadingMode;
    // local axis that must point to the object front, in quarter turns from +x: 0 = +x (red), 1 = +y (green),
    // 2 = -x, 3 = -y
    frontAxis: 0 | 1 | 2 | 3;
}

export const DEFAULT_HEADING_CONVENTION: AutoCuboidHeadingConvention = { mode: 'directed', frontAxis: 0 };

// normalizes an angle to (-PI, PI]
function normalizeFullTurn(angle: number): number {
    let a = angle % (2 * Math.PI);
    if (a <= -Math.PI) a += 2 * Math.PI;
    if (a > Math.PI) a -= 2 * Math.PI;
    return a;
}

// sets a new yaw (and possibly swapped length/width) on a proposal; the box footprint is unchanged by the caller
function withYaw(result: AutoCuboidResult, yaw: number, swap: boolean): AutoCuboidResult {
    if (!result.points || !result.center) return result;
    const dims = swap ? {
        length: result.dimensions.width,
        width: result.dimensions.length,
        height: result.dimensions.height,
    } : { ...result.dimensions };
    const points = [...result.points];
    points[5] = yaw;
    points[6] = dims.length;
    points[7] = dims.width;
    return {
        ...result, yaw, dimensions: dims, points, warnings: [...result.warnings],
    };
}

// rotates the proposal about its vertical axis by quarterTurns × 90° (same footprint: L/W swap on odd turns)
export function rotateProposal(result: AutoCuboidResult, quarterTurns: number): AutoCuboidResult {
    const k = ((Math.round(quarterTurns) % 4) + 4) % 4;
    if (!result.points || k === 0) return result;
    return withYaw(result, normalizeFullTurn(result.yaw + k * HALF_PI), k % 2 === 1);
}

// the same, counted as a manual correction by the annotator
export function turnProposalManually(result: AutoCuboidResult, quarterTurns: number): AutoCuboidResult {
    const turned = rotateProposal(result, quarterTurns);
    if (turned === result) return result;
    const total = ((((result.manualQuarterTurns ?? 0) + quarterTurns) % 4) + 4) % 4;
    return { ...turned, manualQuarterTurns: total };
}

export function applyHeadingConvention(
    result: AutoCuboidResult,
    convention: Partial<AutoCuboidHeadingConvention> = {},
): AutoCuboidResult {
    const conv = { ...DEFAULT_HEADING_CONVENTION, ...convention };
    if (!result.points) return result;
    if (conv.mode === 'fixed') {
        // the nearest quarter turn that brings the yaw to 0, then exactly 0
        const k = Math.round(-result.yaw / HALF_PI);
        const turned = rotateProposal(result, k);
        return { ...withYaw(turned, 0, false), yawDefined: false };
    }
    // the local axis `frontAxis` points where +x pointed: rotate by -frontAxis quarter turns
    const turned = rotateProposal(result, -conv.frontAxis);
    if (conv.mode === 'axis') {
        return withYaw(turned, normalizeHalfTurn(turned.yaw), false);
    }
    return turned;
}
