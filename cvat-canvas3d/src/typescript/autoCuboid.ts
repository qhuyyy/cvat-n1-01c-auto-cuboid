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
    // N1-01C F1 (refit): yaw of the previous box; the length goes along the fitted axis closest to it
    // (mod 180°) instead of being guessed from the observed extents. null: no hint (a click)
    lengthAxisHint: number | null;
    // N1-01C F1 (refit): XY center of the previous box. Along an axis where the points cover less than the
    // box size, the box goes as close to it as the points allow (instead of away from the sensor)
    centerHint: [number, number] | null;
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
    lengthAxisHint: null,
    centerHint: null,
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
    // F2 ground lock of the proposal (only when the ground lock is on)
    groundLock?: {
        applied: boolean; reason: GroundLockReason; dz: number; groundZ: number | null; support: number;
    };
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

// connected components of all points (anisotropic XY connectivity); returns component id per point.
// A point j is added from i when isConnected(i, j); a component is the set of points reachable from its first
// point, which does not depend on the order of the tests. Candidates j of a point i: with r, az the range
// and azimuth from the sensor, isConnected needs |r_j * sin(az_j - az_i)| <= epsT and
// |r_j - r_i| <= max(epsR, epsT), so a polar index (azimuth bins sorted by range) gives them; close to the
// sensor (wide wedge) a square grid is used. Both only skip pairs that cannot be connected.
// the last result is kept: region growing and fragment merging label the same points with the same connectivity
let lastLabels: { xs: number[]; ys: number[]; conn: Connectivity; labels: Int32Array } | null = null;

function labelComponents(xs: number[], ys: number[], conn: Connectivity): Int32Array {
    if (lastLabels && lastLabels.xs === xs && lastLabels.ys === ys && lastLabels.conn.epsR === conn.epsR &&
        lastLabels.conn.epsT === conn.epsT && lastLabels.conn.ox === conn.ox && lastLabels.conn.oy === conn.oy) {
        return lastLabels.labels;
    }
    const labels = computeComponents(xs, ys, conn);
    lastLabels = { xs, ys, conn: { ...conn }, labels };
    return labels;
}

function computeComponents(xs: number[], ys: number[], conn: Connectivity): Int32Array {
    const labels = new Int32Array(xs.length).fill(-1);
    const cell = Math.max(conn.epsR, conn.epsT);
    const grid = new Map<string, number[]>();
    const key = (gx: number, gy: number): string => `${gx}|${gy}`;
    for (let i = 0; i < xs.length; i++) {
        const k = key(Math.floor(xs[i] / cell), Math.floor(ys[i] / cell));
        const bucket = grid.get(k);
        if (bucket) bucket.push(i); else grid.set(k, [i]);
    }
    const binWidth = (0.25 * Math.PI) / 180;
    const binCount = Math.ceil((2 * Math.PI) / binWidth);
    const wrap = (b: number): number => ((b % binCount) + binCount) % binCount;
    const ranges = new Float64Array(xs.length);
    const bins = new Map<number, number[]>();
    for (let i = 0; i < xs.length; i++) {
        ranges[i] = Math.hypot(xs[i] - conn.ox, ys[i] - conn.oy);
        const b = wrap(Math.floor((Math.atan2(ys[i] - conn.oy, xs[i] - conn.ox) + Math.PI) / binWidth));
        const bin = bins.get(b);
        if (bin) bin.push(i); else bins.set(b, [i]);
    }
    for (const bin of bins.values()) bin.sort((a, b) => ranges[a] - ranges[b]);
    const near = cell * 2.05;
    const window = cell * 1.001 + 1e-9;

    let next = 0;
    for (let s = 0; s < xs.length; s++) {
        if (labels[s] !== -1) continue;
        labels[s] = next;
        const queue = [s];
        const visit = (i: number, j: number): void => {
            if (labels[j] === -1 && isConnected(xs, ys, i, j, conn)) {
                labels[j] = next;
                queue.push(j);
            }
        };
        for (let head = 0; head < queue.length; head++) {
            const i = queue[head];
            const ri = ranges[i];
            if (ri <= near) {
                // close to the sensor: square grid (any direction)
                const gx = Math.floor(xs[i] / cell);
                const gy = Math.floor(ys[i] / cell);
                for (let dx = -1; dx <= 1; dx++) {
                    for (let dy = -1; dy <= 1; dy++) {
                        const bucket = grid.get(key(gx + dx, gy + dy));
                        if (bucket) for (const j of bucket) visit(i, j);
                    }
                }
                continue;
            }
            // j is at least ri - window from the sensor: |sin(az_j - az_i)| <= epsT / (ri - window)
            const w = Math.asin(Math.min(1, (conn.epsT * 1.001) / (ri - window))) + 1e-9;
            const azi = Math.atan2(ys[i] - conn.oy, xs[i] - conn.ox);
            const first = Math.floor((azi - w + Math.PI) / binWidth);
            const last = Math.floor((azi + w + Math.PI) / binWidth);
            for (let k = first; k <= last; k++) {
                const bin = bins.get(wrap(k));
                if (!bin) continue;
                let lo = 0; let hi = bin.length;
                while (lo < hi) {
                    const mid = (lo + hi) >> 1;
                    if (ranges[bin[mid]] < ri - window) lo = mid + 1; else hi = mid;
                }
                for (let n = lo; n < bin.length && ranges[bin[n]] <= ri + window; n++) visit(i, bin[n]);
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

    // Gap of every candidate component to the cluster: the smallest distance between a cluster point i and
    // a component point j connected by mergeConn (isConnected(i, j)). The gap to a union is the minimum of
    // the gaps to its parts, so the gaps are computed once against the clicked cluster and then only
    // updated with the points of each merged component (the result is the same as recomputing them all).
    const key = (gx: number, gy: number): string => `${gx}|${gy}`;
    const gaps = new Map<number, number>();
    // Candidate pairs are found with a polar index instead of testing every point within maxGap
    // (dense clouds: thousands of cluster points). For a cluster point i and a point j, isConnected uses the
    // offset across the line of sight of i: dt = r_j * sin(az_j - az_i) (r, az: range and azimuth from the
    // sensor), and connected points have |dt| <= epsT and |r_i - r_j| <= distance <= maxGap (mergeConn:
    // epsR = maxGap >= epsT). Only the cluster points in that azimuth wedge and range window are tested,
    // with the same isConnected test, so the gaps are the same as with the full search.
    const { ox: sx, oy: sy } = mergeConn;
    const binWidth = (0.25 * Math.PI) / 180;
    const binCount = Math.ceil((2 * Math.PI) / binWidth);
    const binOf = (az: number): number => ((Math.floor((az + Math.PI) / binWidth) % binCount) + binCount) % binCount;
    // bounding boxes: a component (or point) farther than maxGap from the added points cannot be connected
    interface Box2 { x0: number; y0: number; x1: number; y1: number }
    const boxOf = (idx: number[]): Box2 => {
        const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
        for (const i of idx) {
            b.x0 = Math.min(b.x0, xs[i]); b.x1 = Math.max(b.x1, xs[i]);
            b.y0 = Math.min(b.y0, ys[i]); b.y1 = Math.max(b.y1, ys[i]);
        }
        return b;
    };
    const boxGap = (a: Box2, b: Box2): number => Math.hypot(
        Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1),
    );
    const memberBoxes = new Map<number, Box2>();
    for (const [id, pts] of members) memberBoxes.set(id, boxOf(pts));
    const updateGaps = (added: number[]): void => {
        const addedBox = boxOf(added);
        const bins = new Map<number, { r: number; i: number }[]>();
        const nearSensor: number[] = [];
        for (const i of added) {
            const r = Math.hypot(xs[i] - sx, ys[i] - sy);
            if (r < 1e-3) { nearSensor.push(i); continue; }
            const b = binOf(Math.atan2(ys[i] - sy, xs[i] - sx));
            const bin = bins.get(b);
            if (bin) bin.push({ r, i }); else bins.set(b, [{ r, i }]);
        }
        for (const bin of bins.values()) bin.sort((a, b) => a.r - b.r);
        // square grid (cells of maxGap) for the points close to the sensor
        const grid = new Map<string, number[]>();
        for (const i of added) {
            const k = key(Math.floor(xs[i] / maxGap), Math.floor(ys[i] / maxGap));
            const bucket = grid.get(k);
            if (bucket) bucket.push(i); else grid.set(k, [i]);
        }
        for (const [id, pts] of members) {
            if (merged.has(id) || rejected.has(id)) continue;
            if (boxGap(memberBoxes.get(id), addedBox) > maxGap) continue;
            let gap = gaps.get(id) ?? Infinity;
            const test = (i: number, j: number): void => {
                const d = Math.hypot(xs[i] - xs[j], ys[i] - ys[j]);
                if (d < gap && isConnected(xs, ys, i, j, mergeConn)) gap = d;
            };
            for (const j of pts) {
                const outside = Math.hypot(
                    Math.max(0, addedBox.x0 - xs[j], xs[j] - addedBox.x1),
                    Math.max(0, addedBox.y0 - ys[j], ys[j] - addedBox.y1),
                );
                if (outside > maxGap) continue;
                const rj = Math.hypot(xs[j] - sx, ys[j] - sy);
                if (rj <= maxGap * 1.05) {
                    // close to the sensor the wedge is wide (and the opposite side is reachable): square grid
                    const gx = Math.floor(xs[j] / maxGap); const gy = Math.floor(ys[j] / maxGap);
                    for (let dx = -1; dx <= 1; dx++) {
                        for (let dy = -1; dy <= 1; dy++) {
                            const bucket = grid.get(key(gx + dx, gy + dy));
                            if (bucket) for (const i of bucket) test(i, j);
                        }
                    }
                    continue;
                }
                for (const i of nearSensor) test(i, j);
                const azj = Math.atan2(ys[j] - sy, xs[j] - sx);
                const w = Math.asin(Math.min(1, (mergeConn.epsT * 1.001) / rj)) + 1e-9;
                const first = Math.floor((azj - w + Math.PI) / binWidth);
                const last = Math.floor((azj + w + Math.PI) / binWidth);
                for (let k = first; k <= last; k++) {
                    const bin = bins.get(((k % binCount) + binCount) % binCount);
                    if (!bin) continue;
                    // from the first point with r >= rj outwards (nearest range first), within rj ± window;
                    // the window shrinks when a closer connected point is found (|r_i - r_j| <= distance)
                    const window = (): number => Math.min(gap, maxGap) * 1.001 + 1e-9;
                    let lo = 0; let hi = bin.length;
                    while (lo < hi) {
                        const mid = (lo + hi) >> 1;
                        if (bin[mid].r < rj) lo = mid + 1; else hi = mid;
                    }
                    let up = lo; let down = lo - 1;
                    for (;;) {
                        const upOk = up < bin.length && bin[up].r - rj <= window();
                        const downOk = down >= 0 && rj - bin[down].r <= window();
                        if (!upOk && !downOk) break;
                        if (upOk && (!downOk || bin[up].r - rj <= rj - bin[down].r)) {
                            test(bin[up].i, j); up++;
                        } else {
                            test(bin[down].i, j); down--;
                        }
                    }
                }
            }
            if (Number.isFinite(gap)) gaps.set(id, gap);
        }
    };
    updateGaps(current);

    for (;;) {
        // candidates in the order of the components (ties: the first one, as a stable sort would give)
        let bestId = -1;
        let bestGap = Infinity;
        for (const id of members.keys()) {
            if (merged.has(id) || rejected.has(id)) continue;
            const gap = gaps.get(id);
            if (gap !== undefined && gap < bestGap) {
                bestGap = gap;
                bestId = id;
            }
        }
        if (bestId === -1) break;
        const added = members.get(bestId);
        const union = current.concat(added);
        if (footprintFits(union.map((i) => xs[i]), union.map((i) => ys[i]), prior)) {
            merged.add(bestId);
            current = union;
            updateGaps(added);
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
        const hint = params.lengthAxisHint;
        if (hint !== null && Number.isFinite(hint)) {
            lengthAxis = angularDistance(hint, axisA, Math.PI) <= angularDistance(hint, axisB, Math.PI) ? axisA : axisB;
        } else if (Math.abs(exceedA - exceedB) > 0.2) {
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
    const hint = params.centerHint;
    // alongLength: the hint decides where a partly seen object lies along its length (an end may be hidden);
    // across, the visible side faces the sensor and the rest of the object is behind it (sensor rule)
    const anchor = (ext: Extent, size: number, angle: number, alongLength: boolean): number => {
        const sensorProj = ox * Math.cos(angle) + oy * Math.sin(angle);
        if (hint && Number.isFinite(hint[0]) && Number.isFinite(hint[1])) {
            const hintProj = hint[0] * Math.cos(angle) + hint[1] * Math.sin(angle);
            const span = ext.max - ext.min;
            // points narrower than the box: all of them inside, the center as close to the hint as possible
            if (span < size && alongLength) return clamp(hintProj, ext.max - size / 2, ext.min + size / 2);
            // points much wider than the box (merged with a neighbour): the box inside them, closest to the hint
            if (span > size * 1.25) return clamp(hintProj, ext.min + size / 2, ext.max - size / 2);
        }
        if (ext.max - ext.min >= size) return (ext.min + ext.max) / 2;
        if (sensorProj <= ext.min) return ext.min + size / 2;
        if (sensorProj >= ext.max) return ext.max - size / 2;
        return (ext.min + ext.max) / 2;
    };
    const c1 = anchor(e1, dims.length, yaw, true);
    const c2 = anchor(e2, dims.width, yaw + HALF_PI, false);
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
            // the long side is estimated as "length": the hint (yaw of the class length) turns with it
            ...(typeof userParams.lengthAxisHint === 'number' ?
                { lengthAxisHint: userParams.lengthAxisHint - HALF_PI } : {}),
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

// ---------------------------------------------------------------------------------------------
// N1-01C F1: refit an existing cuboid (drawn by hand, by auto cuboid or from a detector box).
// The object points are looked for inside the cuboid footprint (enlarged by `pad`), the estimation is the
// one of a click on these points, and the heading of the previous cuboid is kept when the new yaw is only
// known modulo 180° (the annotator may already have set the front of the object).

export interface RefitOptions {
    // footprint enlargement (m) when looking for the object points: the previous box may be misplaced
    pad: number;
    // footprint enlargement relative to the box length / width (the larger of the two enlargements is used)
    relativePad: number;
    // vertical enlargement (m) of the previous box when looking for the object points
    zPad: number;
    // the ground is kept for the ground estimate: points down to this depth (m) below the box
    groundDepth: number;
    // width (m) of the ring around the enlarged box whose ground points are kept
    groundRing: number;
    // in the ring, points up to this height (m) above the ring ground are ground points
    groundBand: number;
    // yaw error (rad) of the previous box that the crop tolerates: the ends of a long box move sideways
    yawTolerance: number;
    // size of the refitted box: the class prior (as a click), or the size of the previous box
    sizeFrom: 'prior' | 'box';
}

export const DEFAULT_REFIT_OPTIONS: RefitOptions = {
    pad: 1.0, relativePad: 0.2, zPad: 0.5, groundDepth: 1.0, groundRing: 3.0, groundBand: 0.2,
    yawTolerance: (15 * Math.PI) / 180,
    sizeFrom: 'prior',
};

/**
 * Points the refit sees: every point of the enlarged previous box, and only the ground points of a wider ring
 * around it (for the ground estimate; the ground under an object is hidden by the object). The refit can
 * neither move to a neighbouring object nor grow over it.
 */
export function cropToBox(
    positions: ArrayLike<number>,
    box: ArrayLike<number>,
    options: Partial<RefitOptions> = {},
): Float32Array {
    const opts = { ...DEFAULT_REFIT_OPTIONS, ...options };
    const [cx, cy, cz, , , yaw] = [box[0], box[1], box[2], box[3], box[4], box[5]];
    const length = Math.abs(box[6]); const width = Math.abs(box[7]); const height = Math.abs(box[8]);
    if (![cx, cy, cz, yaw, length, width, height].every(Number.isFinite)) return new Float32Array();
    const turn = Math.sin(Math.abs(opts.yawTolerance));
    const halfL = length / 2 + Math.max(opts.pad, opts.relativePad * length) + (width / 2) * turn;
    const halfW = width / 2 + Math.max(opts.pad, opts.relativePad * width) + (length / 2) * turn;
    const ring = opts.groundRing;
    const zLow = cz - height / 2 - opts.groundDepth;
    const zHigh = cz + height / 2 + opts.zPad;
    const c = Math.cos(yaw); const s = Math.sin(yaw);
    const inBox: number[] = [];
    const inRing: number[] = [];
    const ringZ: number[] = [];
    for (let i = 0; i + 2 < positions.length; i += 3) {
        const x = positions[i]; const y = positions[i + 1]; const z = positions[i + 2];
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || z < zLow || z > zHigh) continue;
        const dx = x - cx; const dy = y - cy;
        const u = Math.abs(dx * c + dy * s); const v = Math.abs(-dx * s + dy * c);
        if (u <= halfL && v <= halfW) {
            inBox.push(x, y, z);
        } else if (u <= halfL + ring && v <= halfW + ring) {
            inRing.push(x, y, z);
            ringZ.push(z);
        }
    }
    // ground of the ring: its low z percentile; only the points near it are kept
    const out = inBox;
    if (ringZ.length) {
        const ground = percentile(Float64Array.from(ringZ).sort(), 0.05);
        for (let k = 0; k < ringZ.length; k++) {
            if (ringZ[k] <= ground + opts.groundBand) out.push(inRing[k * 3], inRing[k * 3 + 1], inRing[k * 3 + 2]);
        }
    }
    return Float32Array.from(out);
}

/**
 * Index of the point used as the click of a refit, or -1 if the previous box holds no object point:
 * among the non-ground points inside the enlarged box, the one closest (XY) to the box center.
 * @param box CVAT cuboid points [cx, cy, cz, rx, ry, rz, length, width, height, ...]
 */
export function refitSeedIndex(
    positions: ArrayLike<number>,
    box: ArrayLike<number>,
    groundTolerance = DEFAULT_AUTO_CUBOID_PARAMS.groundTolerance,
    options: Partial<RefitOptions> = {},
): number {
    return refitSeedCandidates(positions, box, groundTolerance, options)[0] ?? -1;
}

// non-ground points inside the enlarged box, closest (XY) to the box center first
export function refitSeedCandidates(
    positions: ArrayLike<number>,
    box: ArrayLike<number>,
    groundTolerance = DEFAULT_AUTO_CUBOID_PARAMS.groundTolerance,
    options: Partial<RefitOptions> = {},
): number[] {
    const { pad, zPad } = { ...DEFAULT_REFIT_OPTIONS, ...options };
    const [cx, cy, cz] = [box[0], box[1], box[2]];
    const yaw = box[5];
    const halfL = Math.abs(box[6]) / 2 + pad;
    const halfW = Math.abs(box[7]) / 2 + pad;
    const halfH = Math.abs(box[8]) / 2;
    if (![cx, cy, cz, yaw, halfL, halfW, halfH].every(Number.isFinite)) return [];
    const c = Math.cos(yaw); const s = Math.sin(yaw);
    const count = Math.floor(positions.length / 3);

    // points of the enlarged footprint; their low z percentile is the local ground (as in estimateCuboid)
    const inside: number[] = [];
    const zs: number[] = [];
    for (let i = 0; i < count; i++) {
        const x = positions[i * 3]; const y = positions[i * 3 + 1]; const z = positions[i * 3 + 2];
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
        const dx = x - cx; const dy = y - cy;
        const u = dx * c + dy * s;
        const v = -dx * s + dy * c;
        if (Math.abs(u) <= halfL && Math.abs(v) <= halfW && Math.abs(z - cz) <= halfH + zPad) {
            inside.push(i);
            zs.push(z);
        }
    }
    if (!inside.length) return [];
    const sortedZ = Float64Array.from(zs).sort();
    const zLow = percentile(sortedZ, 0.05);
    let groundBand = 0;
    for (const z of zs) if (Math.abs(z - zLow) <= 0.2) groundBand++;
    const zMin = groundBand >= 10 ? zLow + groundTolerance : -Infinity;

    const kept: { i: number; d: number }[] = [];
    for (let k = 0; k < inside.length; k++) {
        if (zs[k] <= zMin) continue;
        const i = inside[k];
        kept.push({ i, d: Math.hypot(positions[i * 3] - cx, positions[i * 3 + 1] - cy) });
    }
    return kept.sort((a, b) => a.d - b.d).map((item) => item.i);
}

/**
 * Keeps the heading of the previous cuboid: if the new yaw is defined only modulo 180° (geometric estimate),
 * the proposal is turned by 180° when that brings it closer to the previous yaw. Without a defined yaw
 * (too few points, near-square class), the previous yaw is kept (same footprint center).
 */
export function alignToPreviousYaw(result: AutoCuboidResult, previousYaw: number): AutoCuboidResult {
    if (!result.points || !result.center || !Number.isFinite(previousYaw)) return result;
    if (!result.yawDefined) {
        // no yaw from the points (too few, or a near-square class such as pedestrian): the previous one stays
        return withYaw(result, normalizeFullTurn(previousYaw), false);
    }
    const flipped = normalizeFullTurn(result.yaw + Math.PI);
    const keep = angularDistance(result.yaw, previousYaw, 2 * Math.PI) <=
        angularDistance(flipped, previousYaw, 2 * Math.PI);
    return keep ? result : rotateProposal(result, 2);
}

/**
 * Refit of a cuboid: the estimation of a click on the object points found inside the previous box,
 * with the heading convention applied and the previous heading kept (see alignToPreviousYaw).
 * status 'no_point' (points null) when the previous box holds no object point.
 */
export function refitCuboid(
    positions: ArrayLike<number>,
    box: ArrayLike<number>,
    prior: AutoCuboidDimensions,
    userParams: Partial<AutoCuboidParams> = {},
    heading: Partial<AutoCuboidHeadingConvention> = {},
    options: Partial<RefitOptions> = {},
): AutoCuboidResult {
    const groundTolerance = userParams.groundTolerance ?? DEFAULT_AUTO_CUBOID_PARAMS.groundTolerance;
    const opts = { ...DEFAULT_REFIT_OPTIONS, ...options };
    const boxSize = { length: Math.abs(box[6]), width: Math.abs(box[7]), height: Math.abs(box[8]) };
    const size = opts.sizeFrom === 'box' && Object.values(boxSize).every((v) => Number.isFinite(v) && v > 0) ?
        boxSize : prior;
    const cropped = cropToBox(positions, box, opts);
    // seeds: inside the previous box with the absolute pad only (the relative pad is for the object extent)
    const candidates = refitSeedCandidates(cropped, box, groundTolerance, opts);
    // a few seeds spread over the points of the box (closest to the center, then further): the estimation
    // from a single point of a sparse face can be wrong; the best one is kept (confidence, then the
    // closest to the previous box, which the annotator placed roughly right)
    const seeds = candidates.length ?
        [...new Set([0, 1 / 3, 2 / 3].map((f) => candidates[Math.floor(f * candidates.length)]))] : [-1];
    const confidenceRank: Record<string, number> = { high: 3, medium: 2, low: 1 };
    let estimated: AutoCuboidResult | null = null;
    let bestScore = -Infinity;
    for (const seed of seeds) {
        const result: AutoCuboidResult = {
            ...estimateCuboid(cropped, seed, size, {
                ...userParams,
                lengthAxisHint: box[5],
                centerHint: [box[0], box[1]],
                // the size of the previous box is kept as it is
                ...(size === prior ? {} : { sizeMode: 'prior' as const }),
            }),
            source: 'geometric',
        };
        const score = !result.points || !result.center ? -Infinity :
            10 * (confidenceRank[result.confidence] ?? 0) -
            Math.hypot(result.center[0] - box[0], result.center[1] - box[1]) -
            2 * (result.yawDefined ? angularDistance(result.yaw, box[5], Math.PI) : 0);
        if (!estimated || score > bestScore) {
            estimated = result;
            bestScore = score;
        }
    }
    if (!estimated?.points) return estimated as AutoCuboidResult;
    if (estimated.warnings.includes('few_points')) {
        // a class-size box at one or two points says nothing about the object: no proposal
        return { ...estimated, status: 'insufficient_points', points: null, center: null };
    }
    const conventional = applyHeadingConvention(estimated, heading);
    // 'axis' (yaw mod 180°) and 'fixed' (yaw 0) classes: the convention decides, not the previous box
    const mode = heading.mode ?? DEFAULT_HEADING_CONVENTION.mode;
    return mode === 'directed' ? alignToPreviousYaw(conventional, box[5]) : conventional;
}

// ---------------------------------------------------------------------------------------------------------------
// N1-01C F2: ground lock. The bottom of a cuboid is put on the local ground next to it.
// The ground under an object is hidden by the object, so it is measured on a close ring around the footprint:
// the most frequent height (histogram peak, 5 cm bins) among the lower half of the ring points, refined by the
// mean of the points within ±groundBand of the peak. The ground is reliable only with enough points at that height
// (sparse ring = far objects, occlusion: the peak may be a car body or a wall); otherwise nothing is changed.

export interface GroundLockOptions {
    // ring around the footprint (m, distance outside the footprint)
    ringInner: number;
    ringOuter: number;
    // points within this height (m) of the peak are ground points
    groundBand: number;
    // minimum number of ground points for a reliable ground
    minSupport: number;
    // the cuboid is not moved by more than this (m): a larger change is most likely a wrong ground
    maxShift: number;
    // cuboids tilted by more than this (rad, roll or pitch) are not changed
    maxTilt: number;
}

// minSupport 10: on nuScenes mini (n1-01c/results/ground_nuscenes_mini.md) the best of 10 / 30 / 60 for proposals
export const DEFAULT_GROUND_LOCK_OPTIONS: GroundLockOptions = {
    ringInner: 0.2, ringOuter: 1.5, groundBand: 0.1, minSupport: 10, maxShift: 1.0, maxTilt: (5 * Math.PI) / 180,
};

export type GroundLockReason = 'applied' | 'unchanged' | 'few_ground_points' | 'too_far' | 'tilted' | 'invalid';

export interface GroundLockResult {
    // the cuboid points with the bottom on the ground (a copy of the input when not applied)
    points: number[];
    applied: boolean;
    reason: GroundLockReason;
    groundZ: number | null;
    // ground points at the peak height, and all points of the ring
    support: number;
    ringPoints: number;
    // change of the center z (m), 0 when not applied
    dz: number;
}

export function estimateGroundNearBox(
    positions: ArrayLike<number>,
    box: ArrayLike<number>,
    options: Partial<GroundLockOptions> = {},
): { groundZ: number | null; support: number; ringPoints: number } {
    const opts = { ...DEFAULT_GROUND_LOCK_OPTIONS, ...options };
    const [cx, cy, cz] = [box[0], box[1], box[2]];
    const yaw = box[5];
    const [length, width, height] = [box[6], box[7], box[8]];
    const cos = Math.cos(-yaw); const sin = Math.sin(-yaw);
    const reach = Math.hypot(length, width) / 2 + opts.ringOuter;
    // the ground is searched from 2 m below the bottom to 0.5 m above the top of the cuboid
    const zLow = cz - height / 2 - 2.0;
    const zHigh = cz + height / 2 + 0.5;
    const ring: number[] = [];
    const count = Math.floor(positions.length / 3);
    for (let i = 0; i < count; i++) {
        const dx = positions[i * 3] - cx; const dy = positions[i * 3 + 1] - cy; const z = positions[i * 3 + 2];
        if (Math.abs(dx) > reach || Math.abs(dy) > reach || !(z >= zLow && z <= zHigh)) continue;
        const lx = Math.abs(dx * cos - dy * sin) - length / 2;
        const ly = Math.abs(dx * sin + dy * cos) - width / 2;
        const outside = Math.hypot(Math.max(0, lx), Math.max(0, ly));
        if (outside > opts.ringInner && outside <= opts.ringOuter) ring.push(z);
    }
    if (ring.length < 3) return { groundZ: null, support: 0, ringPoints: ring.length };
    ring.sort((a, b) => a - b);
    const lowest = ring[0];
    const half = ring[Math.floor((ring.length - 1) / 2)];
    const bins = new Map<number, number>();
    for (const z of ring) {
        if (z > half) break;
        const b = Math.floor((z - lowest) / 0.05);
        bins.set(b, (bins.get(b) ?? 0) + 1);
    }
    let peakBin = 0; let peakCount = -1;
    for (const b of [...bins.keys()].sort((a, c) => a - c)) {
        const v = (bins.get(b - 1) ?? 0) + (bins.get(b) ?? 0) + (bins.get(b + 1) ?? 0);
        if (v > peakCount) { peakCount = v; peakBin = b; }
    }
    const peak = lowest + (peakBin + 0.5) * 0.05;
    let sum = 0; let support = 0;
    for (const z of ring) {
        if (Math.abs(z - peak) <= opts.groundBand) { sum += z; support++; }
    }
    return { groundZ: support ? sum / support : null, support, ringPoints: ring.length };
}

// the cuboid with its bottom on the ground next to it (center z = ground + height / 2), x, y, size and yaw kept
export function groundLockCuboid(
    positions: ArrayLike<number>,
    box: ArrayLike<number>,
    options: Partial<GroundLockOptions> = {},
): GroundLockResult {
    const opts = { ...DEFAULT_GROUND_LOCK_OPTIONS, ...options };
    const points = Array.from(box);
    const result = (reason: GroundLockReason, extra: Partial<GroundLockResult> = {}): GroundLockResult => ({
        points, applied: false, reason, groundZ: null, support: 0, ringPoints: 0, dz: 0, ...extra,
    });
    if (points.length < 9 || points.slice(0, 9).some((v) => !Number.isFinite(v)) || points[8] <= 0) {
        return result('invalid');
    }
    if (Math.abs(points[3]) > opts.maxTilt || Math.abs(points[4]) > opts.maxTilt) return result('tilted');
    const ground = estimateGroundNearBox(positions, points, opts);
    const info = { groundZ: ground.groundZ, support: ground.support, ringPoints: ground.ringPoints };
    if (ground.groundZ === null || ground.support < opts.minSupport) return result('few_ground_points', info);
    const z = ground.groundZ + points[8] / 2;
    const dz = z - points[2];
    if (Math.abs(dz) > opts.maxShift) return result('too_far', info);
    if (Math.abs(dz) < 0.005) return result('unchanged', info);
    const moved = [...points];
    moved[2] = z;
    return { ...info, points: moved, applied: true, reason: 'applied', dz };
}

// a proposal with its bottom on the ground next to it (F2, ground lock of proposals); the proposal is kept when
// the ground is not reliable, with the reason in result.groundLock
export function groundLockProposal(
    positions: ArrayLike<number>,
    result: AutoCuboidResult,
    options: Partial<GroundLockOptions> = {},
): AutoCuboidResult {
    if (!result.points) return result;
    const lock = groundLockCuboid(positions, result.points, options);
    const groundLock = {
        applied: lock.applied, reason: lock.reason, dz: lock.dz, groundZ: lock.groundZ, support: lock.support,
    };
    if (!lock.applied) return { ...result, groundLock };
    const points = [...result.points];
    points[2] = lock.points[2];
    const center: [number, number, number] | null = result.center ?
        [result.center[0], result.center[1], lock.points[2]] : null;
    return { ...result, points, center, groundLock };
}

// ---------------------------------------------------------------------------------------------------------------
// N1-01C F9: the detector boxes of a frame proposed one by one. Selection: score, range from the sensor, a class
// the job can label, and no cuboid already on the object (its center in an existing footprint + margin, or within
// minDistance of an existing center). Nearest first. On nuScenes mini_val (n1-01c/results/batch_minival_s10.md):
// score >= 0.5 within 30 m: 92% of the boxes are worth accepting, 96% of the objects (>= 5 points) get one.

export interface BatchSelectionOptions {
    minScore: number;
    maxRange: number;
    sensorOrigin: [number, number];
    margin: number;
    minDistance: number;
}

export const DEFAULT_BATCH_SELECTION: BatchSelectionOptions = {
    minScore: 0.5, maxRange: 30, sensorOrigin: [0, 0], margin: 0.5, minDistance: 1.0,
};

export interface BatchSelection {
    selected: AutoCuboidDetection[];
    skipped: { lowScore: number; farAway: number; noLabel: number; annotated: number };
}

export function selectBatchDetections(
    detections: AutoCuboidDetection[],
    existing: ArrayLike<number>[],
    hasLabel: (detectorClass: string) => boolean,
    options: Partial<BatchSelectionOptions> = {},
): BatchSelection {
    const opts = { ...DEFAULT_BATCH_SELECTION, ...options };
    const [ox, oy] = opts.sensorOrigin;
    const skipped = { lowScore: 0, farAway: 0, noLabel: 0, annotated: 0 };
    const covered = (d: AutoCuboidDetection): boolean => existing.some((b) => {
        const dx = d.x - b[0]; const dy = d.y - b[1];
        if (Math.hypot(dx, dy) <= opts.minDistance) return true;
        const c = Math.cos(-b[5]); const s = Math.sin(-b[5]);
        return Math.abs(dx * c - dy * s) <= b[6] / 2 + opts.margin && Math.abs(dx * s + dy * c) <= b[7] / 2 + opts.margin;
    });
    const selected: AutoCuboidDetection[] = [];
    for (const d of detections) {
        if (!(d.score >= opts.minScore)) { skipped.lowScore++; continue; }
        if (Math.hypot(d.x - ox, d.y - oy) > opts.maxRange) { skipped.farAway++; continue; }
        if (!hasLabel(d.label)) { skipped.noLabel++; continue; }
        if (covered(d)) { skipped.annotated++; continue; }
        selected.push(d);
    }
    selected.sort((a, b) => Math.hypot(a.x - ox, a.y - oy) - Math.hypot(b.x - ox, b.y - oy));
    return { selected, skipped };
}
