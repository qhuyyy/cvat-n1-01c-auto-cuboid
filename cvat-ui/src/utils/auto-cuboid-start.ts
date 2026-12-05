// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

// N1-01C: starts the auto cuboid (click object) mode of the 3D canvas for a label, with the settings of this
// browser (class size, size mode, heading convention, optional 3D detector). Used by the "Auto (click)" button
// of the Draw cuboid popover and by the auto cuboid shortcut.

import { Canvas3d } from 'cvat-canvas3d-wrapper';
import { ShapeType } from 'cvat-core-wrapper';
import {
    resolvePrior, isAdaptiveSize, resolveHeadingMode, getFrontAxis,
} from 'utils/auto-cuboid-priors';
import { getDetectorSettings, getFrameDetections, DETECTOR_THRESHOLD } from 'utils/auto-cuboid-detector';

export function startAutoCuboid(canvasInstance: Canvas3d, labelName: string, jobInstance: any): void {
    const prior = resolvePrior(labelName);
    const detectorSettings = getDetectorSettings();
    const detector = detectorSettings.enabled && jobInstance ? {
        getDetections: (frame: number) => getFrameDetections(jobInstance, frame, detectorSettings.functionId),
        options: { scoreThreshold: DETECTOR_THRESHOLD },
    } : undefined;
    canvasInstance.cancel();
    canvasInstance.draw({
        enabled: true,
        shapeType: ShapeType.CUBOID,
        autoCuboid: {
            dimensions: prior.dimensions,
            labelName,
            params: {
                sizeMode: isAdaptiveSize() ? 'adaptive' : 'prior',
                dimensionRange: prior.range,
            },
            detector,
            heading: { mode: resolveHeadingMode(labelName).mode, frontAxis: getFrontAxis() },
        },
    });
}
