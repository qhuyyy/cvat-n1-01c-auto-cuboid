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

// size, settings and heading convention of a label (the auto cuboid settings of this browser)
export function autoCuboidLabelConfig(labelName: string): {
    dimensions: { length: number; width: number; height: number };
    labelName: string;
    params: { sizeMode: 'adaptive' | 'prior'; dimensionRange: any };
    heading: { mode: ReturnType<typeof resolveHeadingMode>['mode']; frontAxis: ReturnType<typeof getFrontAxis> };
} {
    const prior = resolvePrior(labelName);
    return {
        dimensions: prior.dimensions,
        labelName,
        params: {
            sizeMode: isAdaptiveSize() ? 'adaptive' : 'prior',
            dimensionRange: prior.range,
        },
        heading: { mode: resolveHeadingMode(labelName).mode, frontAxis: getFrontAxis() },
    };
}

// N1-01C F1: refit of a cuboid (U): the settings of its label
export function refitAutoCuboid(canvasInstance: Canvas3d, clientID: number, labelName: string): void {
    canvasInstance.refitCuboid(clientID, autoCuboidLabelConfig(labelName));
}

export function startAutoCuboid(canvasInstance: Canvas3d, labelName: string, jobInstance: any): void {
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
            ...autoCuboidLabelConfig(labelName),
            detector,
        },
    });
}
