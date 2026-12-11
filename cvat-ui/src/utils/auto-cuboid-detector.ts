// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

// N1-01C: optional 3D detector for the auto cuboid (click-to-select).
// The detector is a CVAT lambda function (nuclio), e.g. "n101c-centerpoint" (n1-01c/detector/nuclio).
// It runs once per frame; the boxes are kept in memory and in this browser (IndexedDB, so a reload does not run the
// detector again) and never saved to CVAT by themselves: a box becomes an annotation only after the annotator accepts
// the proposal (Enter / double click) and saves.

import { getCore, Job } from 'cvat-core-wrapper';
import type { AutoCuboidDetection } from 'cvat-canvas3d-wrapper';

const core = getCore();
const STORAGE_KEY = 'cvat.n101c.autoCuboidDetector';
// set once the annotator has used the detector in this browser (review or click with the detector): from then on
// the frames are detected in advance (prefetchDetections)
const USED_KEY = 'cvat.n101c.detectorUsed';
// frames kept in memory (the oldest are dropped): a few KB per frame, enough for a whole job
const CACHE_SIZE = 1000;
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

// N1-01C A3: the boxes of a frame also kept in this browser (IndexedDB), so that a reload or reopening the job does not
// run the detector again. Only the detector output (never annotations); entries older than STORE_DAYS are dropped.
// Any IndexedDB failure only means the detector runs again.
const DB_NAME = 'cvat-n101c';
const DB_STORE = 'detections';
const STORE_DAYS = 14;
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openStore(): Promise<IDBDatabase | null> {
    if (!dbPromise) {
        dbPromise = new Promise((resolve) => {
            try {
                const request = window.indexedDB.open(DB_NAME, 1);
                request.onupgradeneeded = () => {
                    request.result.createObjectStore(DB_STORE);
                };
                request.onsuccess = () => {
                    const db = request.result;
                    resolve(db);
                    // old entries out, once per page
                    try {
                        const limit = Date.now() - STORE_DAYS * 24 * 3600 * 1000;
                        const cursorRequest = db.transaction(DB_STORE, 'readwrite').objectStore(DB_STORE).openCursor();
                        cursorRequest.onsuccess = () => {
                            const cursor = cursorRequest.result;
                            if (!cursor) return;
                            if (!(cursor.value?.time > limit)) cursor.delete();
                            cursor.continue();
                        };
                    } catch { /* nothing to clean */ }
                };
                request.onerror = () => resolve(null);
                request.onblocked = () => resolve(null);
            } catch {
                resolve(null);
            }
        });
    }
    return dbPromise;
}

async function readStored(key: string): Promise<AutoCuboidDetection[] | null> {
    const db = await openStore();
    if (!db) return null;
    return new Promise((resolve) => {
        try {
            const request = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(key);
            request.onsuccess = () => resolve(Array.isArray(request.result?.detections) ? request.result.detections : null);
            request.onerror = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
}

async function writeStored(key: string, detections: AutoCuboidDetection[]): Promise<void> {
    const db = await openStore();
    if (!db) return;
    try {
        db.transaction(DB_STORE, 'readwrite').objectStore(DB_STORE).put({ detections, time: Date.now() }, key);
    } catch { /* not kept: the detector runs again next time */ }
}

function isDetectorUsed(): boolean {
    try {
        return window.localStorage.getItem(USED_KEY) === 'true';
    } catch {
        return false;
    }
}

function cacheKey(job: Job, frame: number, functionId: string): string {
    // the threshold is part of the key: boxes of another threshold are another result
    return `${functionId}:${DETECTOR_THRESHOLD}:${job.id}:${frame}`;
}

// N1-01C: is the detector function deployed in this CVAT? A machine without an NVIDIA GPU has none (the detector
// does not run on the CPU). Checked with the function list, no frame is sent. A found function is remembered for the
// page; a missing one is checked again after MISSING_RECHECK_MS (it may be deployed meanwhile). Without it, Review /
// Snap say so instead of a failed request, and nothing is detected in advance.
const MISSING_RECHECK_MS = 30000;
let deployed: { functionId: string; found: boolean; at: number } | null = null;

export async function isDetectorDeployed(functionId: string): Promise<boolean> {
    if (deployed && deployed.functionId === functionId &&
        (deployed.found || Date.now() - deployed.at < MISSING_RECHECK_MS)) {
        return deployed.found;
    }
    try {
        const { models } = await core.lambda.list();
        const found = models.some((model) => String(model.id) === functionId);
        deployed = { functionId, found, at: Date.now() };
        return found;
    } catch {
        // the list itself failed (e.g. nuclio not running): the request reports the problem
        return true;
    }
}

export function noDetectorText(functionId: string): string {
    return `no 3D detector in this CVAT ("${functionId}" is not deployed; it needs an NVIDIA GPU, ` +
        'see n1-01c/README.md section 5). Auto (click) works without it (geometric estimate).';
}

// prefetch: a request made in advance, not by the annotator (does not mark the detector as used)
export function getFrameDetections(
    job: Job, frame: number, functionId: string, prefetch = false,
): Promise<AutoCuboidDetection[]> {
    if (!prefetch && !isDetectorUsed()) {
        try { window.localStorage.setItem(USED_KEY, 'true'); } catch { /* storage unavailable: no prefetch */ }
    }
    const key = cacheKey(job, frame, functionId);
    let request = cache.get(key);
    if (request) {
        // most recently used last
        cache.delete(key);
        cache.set(key, request);
    } else {
        const labelNames = new Map<number, string>(job.labels.map((label) => [label.id as number, label.name]));
        request = readStored(key).then((stored) => {
            if (stored) return stored;
            return core.lambda.call(
                job.taskId,
                { id: functionId, kind: 'detector' } as any,
                { frame, job: job.id, threshold: DETECTOR_THRESHOLD },
            ).then((result: any) => {
                const detections = (result?.shapes ?? [])
                    .map((shape: any) => toDetection(shape, labelNames))
                    .filter((det: AutoCuboidDetection | null): det is AutoCuboidDetection => det !== null);
                writeStored(key, detections);
                return detections;
            });
        });
        // a failed request is not kept: the next click asks again
        request.catch(() => cache.delete(key));
        cache.set(key, request);
        while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string);
    }
    return request;
}

function isKnown(job: Job, frame: number, functionId: string): boolean {
    return cache.has(cacheKey(job, frame, functionId));
}

// N1-01C A2: detection in advance, once the detector has been used in this browser (or "Use 3D detector" is on):
// the shown frame, the next one, then the rest of the job (forward from the shown frame, then the frames before it),
// one request at a time. It hides the request time of a frame (~1.3 s on the GPU, 2-3 s with the transfer) wherever
// the annotator goes, and the start of the function. The boxes stay in memory and in this browser (never saved to
// CVAT). A failed request stops the pass until the next frame change (the function may be down: no flood of errors).
const PREFETCH_FRAMES = 200;
let prefetchTarget: { job: Job; frame: number; functionId: string; generation: number } | null = null;
let prefetchGeneration = 0;
let prefetchRunning = false;

function nextPrefetchFrame(target: NonNullable<typeof prefetchTarget>): number | null {
    const { job, frame, functionId } = target;
    const order: number[] = [];
    for (let f = frame; f <= job.stopFrame; f++) order.push(f);
    for (let f = frame - 1; f >= job.startFrame; f--) order.push(f);
    // a long job: the frames around the shown one only (the memory cache holds CACHE_SIZE frames)
    return order.slice(0, PREFETCH_FRAMES).find((f) => !isKnown(job, f, functionId)) ?? null;
}

async function runPrefetch(): Promise<void> {
    if (prefetchRunning) return;
    prefetchRunning = true;
    try {
        // no detector in this CVAT: nothing to detect in advance (no requests that can only fail)
        if (prefetchTarget && !(await isDetectorDeployed(prefetchTarget.functionId))) {
            prefetchTarget = null;
            return;
        }
        while (prefetchTarget) {
            const target = prefetchTarget;
            const next = nextPrefetchFrame(target);
            if (next === null) break;
            try {
                await getFrameDetections(target.job, next, target.functionId, true);
            } catch {
                // stop until the next frame change
                if (prefetchTarget?.generation === target.generation) prefetchTarget = null;
            }
        }
    } finally {
        prefetchRunning = false;
    }
}

export function prefetchDetections(job: Job | null | undefined, frame: number): void {
    const settings = getDetectorSettings();
    if (!job || !(settings.enabled || isDetectorUsed())) return;
    if (frame < job.startFrame || frame > job.stopFrame) return;
    prefetchGeneration += 1;
    prefetchTarget = { job, frame, functionId: settings.functionId, generation: prefetchGeneration };
    runPrefetch();
}
