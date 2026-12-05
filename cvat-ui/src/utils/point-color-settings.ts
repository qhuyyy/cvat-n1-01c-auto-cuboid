// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

// N1-01C: point cloud color mode of the 3D workspace (original / height / distance), kept in this browser.

import type { PointColorMode } from 'cvat-canvas3d-wrapper';

const STORAGE_KEY = 'cvat.n101c.pointColorMode';
const MODES: PointColorMode[] = ['original', 'height', 'distance'];

export function getPointColorMode(): PointColorMode {
    const stored = window.localStorage.getItem(STORAGE_KEY) as PointColorMode | null;
    return stored && MODES.includes(stored) ? stored : 'original';
}

export function setPointColorMode(mode: PointColorMode): void {
    window.localStorage.setItem(STORAGE_KEY, mode);
}
