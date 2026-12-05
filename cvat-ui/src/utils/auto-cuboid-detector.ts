// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

// N1-01C: optional 3D detector for the auto cuboid (click-to-select).
// The detector is a CVAT lambda function (nuclio), e.g. "n101c-centerpoint" (n1-01c/detector/nuclio).
// It runs once per frame; the boxes are kept in memory for the session and never saved by themselves:
// a box becomes an annotation only after the annotator accepts the proposal (Enter / double click) and saves.

import { getCore, Job } from 'cvat-core-wrapper';
import type { AutoCuboidDetection } from 'cvat-canvas3d-wrapper';

const core = getCore();
const STORAGE_KEY = 'cvat.n101c.autoCuboidDetector';
export const DEFAULT_DETECTOR_FUNCTION = 'n101c-centerpoint';
export const DETECTOR_THRESHOLD = 0.3;

interface DetectorSettings {
    enabled: boolean;
    functionId: string;
}

export function getDetectorSettings(): DetectorSettings {
    try {
        const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
        return {
            enabled: !!parsed.enabled,
            functionId: typeof parsed.functionId === 'string' && parsed.functionId ?
                parsed.functionId : DEFAULT_DETECTOR_FUNCTION,
        };
    } catch {
        return { enabled: false, functionId: DEFAULT_DETECTOR_FUNCTION };
    }
}

export function setDetectorSettings(settings: Partial<DetectorSettings>): void {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...getDetectorSettings(), ...settings }));
}

// cuboid "points" returned by the function: [cx, cy, cz, rx, ry, rz, l, w, h, score, ...]
// (the CVAT lambda layer keeps only label / type / points, so the score travels in points[9])
function toDetection(shape: any, labelNames: Map<number, string>): AutoCuboidDetection | null {
    const { points } = shape;
    if (shape.type !== 'cuboid' || !Array.isArray(points) || points.length < 10) return null;
    return {
        x: points[0],
        y: points[1],
        z: points[2],
        yaw: points[5],
        l: points[6],
        w: points[7],
        h: points[8],
        score: points[9],
        label: labelNames.get(shape.label_id) ?? '',
    };
}

const cache = new Map<string, Promise<AutoCuboidDetection[]>>();

export function getFrameDetections(job: Job, frame: number, functionId: string): Promise<AutoCuboidDetection[]> {
    const key = `${functionId}:${job.id}:${frame}`;
    let request = cache.get(key);
    if (!request) {
        const labelNames = new Map<number, string>(job.labels.map((label) => [label.id as number, label.name]));
        request = core.lambda.call(
            job.taskId,
            { id: functionId, kind: 'detector' } as any,
            { frame, job: job.id, threshold: DETECTOR_THRESHOLD },
        ).then((result: any) => (
            (result?.shapes ?? [])
                .map((shape: any) => toDetection(shape, labelNames))
                .filter((det: AutoCuboidDetection | null): det is AutoCuboidDetection => det !== null)
        ));
        // a failed request is not kept: the next click asks again
        request.catch(() => cache.delete(key));
        cache.set(key, request);
    }
    return request;
}
