// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

// N1-01C: point cloud coloring by height (z) or by horizontal distance from the sensor origin.
// Display only: the PCD data and the annotations are not changed.

export type PointColorMode = 'original' | 'height' | 'distance';

export const POINT_COLOR_MODES: PointColorMode[] = ['original', 'height', 'distance'];

export interface PointColorRange {
    min: number;
    max: number;
}

// bright rainbow (hue 240° blue -> 0° red, full saturation and value): readable on the black background
// of the 3D view, unlike colormaps that start near black
export function rainbow(t: number): [number, number, number] {
    const x = Math.min(Math.max(t, 0), 1);
    const h = (1 - x) * 4; // hue / 60°, 4 = blue, 0 = red
    const c = 1 - Math.abs((h % 2) - 1);
    if (h >= 3) return [0, c, 1]; // blue .. cyan
    if (h >= 2) return [0, 1, c]; // cyan .. green
    if (h >= 1) return [c, 1, 0]; // green .. yellow
    return [1, c, 0]; // yellow .. red
}

function pointValue(positions: ArrayLike<number>, i: number, mode: PointColorMode): number {
    if (mode === 'height') return positions[i * 3 + 2];
    return Math.hypot(positions[i * 3], positions[i * 3 + 1]);
}

// robust range of the values (percentiles on a sample), so that a few outliers do not flatten the colors
export function valueRange(positions: ArrayLike<number>, mode: PointColorMode): PointColorRange {
    const count = Math.floor(positions.length / 3);
    if (!count || mode === 'original') return { min: 0, max: 1 };
    const step = Math.max(1, Math.floor(count / 20000));
    const sample: number[] = [];
    for (let i = 0; i < count; i += step) {
        const v = pointValue(positions, i, mode);
        if (Number.isFinite(v)) sample.push(v);
    }
    if (!sample.length) return { min: 0, max: 1 };
    sample.sort((a, b) => a - b);
    const at = (q: number): number => sample[Math.min(sample.length - 1, Math.floor(q * (sample.length - 1)))];
    // height: ground (p2) .. tall objects (p98); distance: the sensor (0) .. p95 of the ranges
    const min = mode === 'height' ? at(0.02) : 0;
    let max = mode === 'height' ? at(0.98) : at(0.95);
    if (!(max > min)) max = min + 1;
    return { min, max };
}

// RGB in [0, 1] for every point
export function computePointColors(
    positions: ArrayLike<number>,
    mode: PointColorMode,
    range: PointColorRange = valueRange(positions, mode),
): Float32Array {
    const count = Math.floor(positions.length / 3);
    const colors = new Float32Array(count * 3);
    const span = range.max - range.min;
    for (let i = 0; i < count; i++) {
        const [r, g, b] = rainbow((pointValue(positions, i, mode) - range.min) / span);
        colors[i * 3] = r;
        colors[i * 3 + 1] = g;
        colors[i * 3 + 2] = b;
    }
    return colors;
}
