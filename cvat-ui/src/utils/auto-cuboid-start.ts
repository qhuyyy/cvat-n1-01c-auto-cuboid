// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

// N1-01C: starts the auto cuboid (click object) mode of the 3D canvas for a label, with the settings of this
// browser (class size, size mode, heading convention, optional 3D detector). Used by the "Auto (click)" button
// of the Draw cuboid popover and by the auto cuboid shortcut.

import message from 'antd/lib/message';
import {
    Canvas3d, AutoCuboidBatchItem, selectBatchDetections, DEFAULT_BATCH_SELECTION,
} from 'cvat-canvas3d-wrapper';
import { ShapeType } from 'cvat-core-wrapper';
import {
    resolvePrior, isAdaptiveSize, resolveHeadingMode, getFrontAxis, findLabelForClass,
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

// N1-01C F9: review of all detector boxes of the frame (score >= 0.5, within 30 m, a class the job can label,
// not annotated yet), nearest first: the canvas proposes them one by one (Enter accepts, Esc skips, Y turns).
// Returns true when the review started.
export async function startDetectionReview(
    canvasInstance: Canvas3d, labelName: string, jobInstance: any, frame: number, states: any[],
    stillCurrent: () => boolean = () => true,
): Promise<boolean> {
    const key = 'cvat-auto-cuboid-status';
    const settings = getDetectorSettings();
    if (!jobInstance) return false;
    message.loading({ key, content: `Review detections: running the 3D detector "${settings.functionId}"...`, duration: 0 });
    let detections;
    try {
        detections = await getFrameDetections(jobInstance, frame, settings.functionId);
    } catch (error) {
        message.error({ key, content: `Review detections: the detector "${settings.functionId}" failed (${error})` });
        return false;
    }
    // another frame or another action in the meantime: no review
    if (!stillCurrent()) {
        message.destroy(key);
        return false;
    }
    const existing = states
        .filter((state) => state.shapeType === ShapeType.CUBOID && !state.outside && Array.isArray(state.points))
        .map((state) => state.points);
    const { selected, skipped } = selectBatchDetections(
        detections, existing, (cls) => !!findLabelForClass(jobInstance.labels, cls), DEFAULT_BATCH_SELECTION,
    );
    const details = `${detections.length} detector boxes: ${skipped.annotated} already annotated, ` +
        `${skipped.lowScore} score < ${DEFAULT_BATCH_SELECTION.minScore}, ${skipped.farAway} beyond ` +
        `${DEFAULT_BATCH_SELECTION.maxRange} m, ${skipped.noLabel} without a job label`;
    if (!selected.length) {
        message.info({ key, content: `Review detections: nothing to review (${details})`, duration: 6 });
        return false;
    }
    const batch: AutoCuboidBatchItem[] = selected.map((detection) => {
        const label = findLabelForClass(jobInstance.labels, detection.label) as any;
        return {
            detection,
            labelName: label.name,
            heading: { mode: resolveHeadingMode(label.name).mode, frontAxis: getFrontAxis() },
        };
    });
    message.destroy(key);
    canvasInstance.cancel();
    canvasInstance.draw({
        enabled: true,
        shapeType: ShapeType.CUBOID,
        autoCuboid: {
            ...autoCuboidLabelConfig(labelName),
            detector: {
                getDetections: () => Promise.resolve(detections),
                options: { scoreThreshold: DETECTOR_THRESHOLD },
            },
            batch,
        },
    });
    return true;
}
