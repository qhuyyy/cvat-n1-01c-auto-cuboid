// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

// N1-01C: starts the auto cuboid (click object) mode of the 3D canvas for a label, with the settings of this
// browser (class size, size mode, heading convention, optional 3D detector). Used by the "Auto (click)" button
// of the Draw cuboid popover and by the auto cuboid shortcut.

import message from 'antd/lib/message';
import Modal from 'antd/lib/modal';
import {
    Canvas3d, AutoCuboidBatchItem, selectBatchDetections, DEFAULT_BATCH_SELECTION, matchDetectionToCuboid,
    proposeFromDetection, applyHeadingConvention, estimateFrameMotion, alignHeadingsToPrevious,
    HEADING_FROM_PREVIOUS_CLASSES,
} from 'cvat-canvas3d-wrapper';
import type { AutoCuboidDetection } from 'cvat-canvas3d-wrapper';
import {
    ShapeType, ObjectType, ObjectState, Source, getCore,
} from 'cvat-core-wrapper';
import { EventScope } from 'cvat-logger';
import {
    resolvePrior, isAdaptiveSize, resolveHeadingMode, getFrontAxis, findLabelForClass, canonicalClassName,
} from 'utils/auto-cuboid-priors';
import {
    getDetectorSettings, getFrameDetections, prefetchDetections, DETECTOR_THRESHOLD,
} from 'utils/auto-cuboid-detector';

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
// N1-01C F-6a: the detector boxes of the frame turned to agree with the cuboids of the previous frame of the job
// (front / back decided there by the annotator). The motion of the sensor between the two frames is estimated from
// the detector boxes of both frames (no ego pose in CVAT). Nothing is created or changed: only the proposals.
// Returns null when it does not apply (first frame, no cuboid on the previous frame, no motion estimate).
async function alignWithPreviousFrame(
    jobInstance: any, frame: number, detections: AutoCuboidDetection[], functionId: string,
): Promise<{ detections: AutoCuboidDetection[]; turned: Set<AutoCuboidDetection>; matched: number } | null> {
    const previousFrame = frame - 1;
    if (previousFrame < jobInstance.startFrame) return null;
    const states = (await jobInstance.annotations.get(previousFrame, false, []))
        .filter((state: any) => state.shapeType === ShapeType.CUBOID && !state.outside && Array.isArray(state.points));
    if (!states.length) return null;
    const previousDetections = await getFrameDetections(jobInstance, previousFrame, functionId);
    const motion = estimateFrameMotion(previousDetections, detections);
    if (!motion) return null;
    const aligned = alignHeadingsToPrevious(
        detections,
        states.map((state: any) => ({ points: state.points, className: canonicalClassName(state.label.name) })),
        motion,
        (className) => HEADING_FROM_PREVIOUS_CLASSES.includes(className) &&
            resolveHeadingMode(className).mode === 'directed',
        getFrontAxis(),
    );
    const turned = new Set(aligned.detections.filter((det, i) => aligned.turned[i]));
    return { detections: aligned.detections, turned, matched: aligned.matched.filter(Boolean).length };
}

// N1-01C F-4: boxes with score >= ACCEPT_ALL_SCORE can be added at once, after an explicit confirmation
// (the rest is reviewed one by one). On nuScenes mini_val (n1-01c/results/policy_minival_s10.md), >= 0.8:
// 10.9 boxes per frame, 0.01 wrong per frame, 8% with IoU < 0.5 and 1.5% turned the wrong way (unchecked).
export const ACCEPT_ALL_SCORE = 0.8;

function releaseFocus(): void {
    const active = document.activeElement as HTMLElement | null;
    if (active && active !== document.body) active.blur();
}

function askAcceptAll(confident: AutoCuboidBatchItem[], remaining: number): Promise<boolean> {
    const perClass = new Map<string, number>();
    for (const item of confident) perClass.set(item.labelName, (perClass.get(item.labelName) ?? 0) + 1);
    const classes = [...perClass.entries()].map(([name, n]) => `${n} ${name}`).join(', ');
    return new Promise((resolve) => {
        Modal.confirm({
            title: `Add ${confident.length} detector boxes with score ≥ ${ACCEPT_ALL_SCORE} at once?`,
            content: `${classes}. They are added without being reviewed (not saved until you press Save; ` +
                'about 1 in 12 is loose and 1 in 60 faces the wrong way, check them before saving). ' +
                (remaining ? `The other ${remaining} boxes are then reviewed one by one.` : 'No other box to review.'),
            okText: `Add ${confident.length} boxes`,
            cancelText: 'Review all one by one',
            // Enter keeps the safe choice
            autoFocusButton: 'cancel',
            // the keys go back to the workspace at once: CVAT ignores every shortcut while an .ant-modal is in the page
            // (utils/mousetrap-react.tsx), so no closing animation, and no focused button left behind
            transitionName: '',
            maskTransitionName: '',
            focusTriggerAfterClose: false,
            onOk: () => { releaseFocus(); resolve(true); },
            onCancel: () => { releaseFocus(); resolve(false); },
        });
    });
}

export async function startDetectionReview(
    canvasInstance: Canvas3d, labelName: string, jobInstance: any, frame: number, states: any[],
    stillCurrent: () => boolean = () => true,
    createStates: ((created: ObjectState[]) => Promise<unknown>) | null = null,
): Promise<boolean> {
    const key = 'cvat-auto-cuboid-status';
    const settings = getDetectorSettings();
    if (!jobInstance) return false;
    message.loading({ key, content: `Review detections: running the 3D detector "${settings.functionId}"...`, duration: 0 });
    let detections;
    try {
        detections = await getFrameDetections(jobInstance, frame, settings.functionId);
        // the next frame is detected while this one is reviewed
        prefetchDetections(jobInstance, frame);
    } catch (error) {
        message.error({ key, content: `Review detections: the detector "${settings.functionId}" failed (${error})` });
        return false;
    }
    // another frame or another action in the meantime: no review
    if (!stillCurrent()) {
        message.destroy(key);
        return false;
    }
    // F-6a: headings from the previous frame (a failure there only skips it)
    let headingNote = '';
    let turnedFromPrevious = new Set<AutoCuboidDetection>();
    try {
        const aligned = await alignWithPreviousFrame(jobInstance, frame, detections, settings.functionId);
        if (aligned) {
            detections = aligned.detections;
            turnedFromPrevious = aligned.turned;
            headingNote = `; heading from frame ${frame - 1}: ${aligned.matched} boxes matched, ` +
                `${aligned.turned.size} turned`;
            jobInstance.logger.log(EventScope.debugInfo, {
                obj_name: 'auto_cuboid_proposal',
                obj_val: 'heading_from_previous',
                matched: aligned.matched,
                turned: aligned.turned.size,
                frame,
            });
        }
    } catch {
        headingNote = '';
    }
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
        `${skipped.lowScore} low score, ${skipped.farAway} beyond ` +
        `${DEFAULT_BATCH_SELECTION.maxRange} m, ${skipped.noLabel} without a job label`;
    if (!selected.length) {
        message.info({ key, content: `Review detections: nothing to review (${details})`, duration: 6 });
        return false;
    }
    let batch: AutoCuboidBatchItem[] = selected.map((detection) => {
        const label = findLabelForClass(jobInstance.labels, detection.label) as any;
        return {
            detection,
            labelName: label.name,
            heading: { mode: resolveHeadingMode(label.name).mode, frontAxis: getFrontAxis() },
            headingFromPrevious: turnedFromPrevious.has(detection),
        };
    });
    message.destroy(key);
    if (headingNote) {
        message.info({ key: 'cvat-auto-cuboid-heading', content: `Review detections${headingNote}`, duration: 4 });
    }
    // F-4: the confident boxes at once (explicit confirmation), the rest one by one
    const confident = batch.filter((item) => item.detection.score >= ACCEPT_ALL_SCORE);
    if (createStates && confident.length) {
        const accepted = await askAcceptAll(confident, batch.length - confident.length);
        if (!stillCurrent()) return false;
        jobInstance.logger.log(EventScope.debugInfo, {
            obj_name: 'auto_cuboid_proposal',
            obj_val: accepted ? 'accept_all' : 'accept_all_declined',
            count: confident.length,
            total: batch.length,
            threshold: ACCEPT_ALL_SCORE,
            frame,
        });
        if (accepted) {
            const created = confident.map((item) => {
                const result = applyHeadingConvention(
                    proposeFromDetection(item.detection, null, item.labelName), item.heading,
                );
                return new (getCore().classes.ObjectState)({
                    objectType: ObjectType.SHAPE,
                    shapeType: ShapeType.CUBOID,
                    source: Source.AUTO,
                    frame,
                    points: [...(result.points as number[])],
                    label: jobInstance.labels.find((label: any) => label.name === item.labelName),
                    occluded: false,
                    zOrder: 0,
                });
            });
            await createStates(created);
            batch = batch.filter((item) => item.detection.score < ACCEPT_ALL_SCORE);
            if (!batch.length) {
                message.success({
                    key,
                    content: `Review detections: ${created.length} boxes added (score ≥ ${ACCEPT_ALL_SCORE}), ` +
                        'nothing else to review. Save to keep them.',
                    duration: 6,
                });
                return false;
            }
            message.info({
                key,
                content: `Review detections: ${created.length} boxes added, reviewing the other ${batch.length}`,
                duration: 3,
            });
        }
    }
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

// N1-01C F-3: U on a selected cuboid: the detector box on it (score >= 0.3, overlapping it or containing its
// center, same class first) is shown as a replacement; Enter replaces the cuboid (undo with Ctrl+Z), Esc keeps it.
// On nuScenes mini_val (n1-01c/results/compare_minival_s10.md), a rough box drawn by hand: IoU >= 0.5 65% -> 86%.
export async function snapToDetector(
    canvasInstance: Canvas3d, jobInstance: any, frame: number, state: any,
    stillCurrent: () => boolean = () => true,
): Promise<void> {
    const key = 'cvat-auto-cuboid-status';
    const settings = getDetectorSettings();
    if (!jobInstance) return;
    message.loading({
        key, content: `Snap to detector: running the 3D detector "${settings.functionId}"...`, duration: 0,
    });
    let detections;
    try {
        detections = await getFrameDetections(jobInstance, frame, settings.functionId);
        prefetchDetections(jobInstance, frame);
    } catch (error) {
        message.error({ key, content: `Snap to detector: the detector "${settings.functionId}" failed (${error})` });
        return;
    }
    if (!stillCurrent()) {
        message.destroy(key);
        return;
    }
    const labelName = state.label.name;
    const match = matchDetectionToCuboid(detections, state.points, labelName, { scoreThreshold: DETECTOR_THRESHOLD });
    if (!match) {
        message.info({
            key,
            content: 'Snap to detector: no detector box on this cuboid (score >= 0.3), the cuboid is kept',
            duration: 5,
        });
        return;
    }
    const shown = canvasInstance.proposeReplacement(state.clientID, match.detection, {
        ...autoCuboidLabelConfig(labelName),
        detector: { getDetections: () => Promise.resolve(detections), options: { scoreThreshold: DETECTOR_THRESHOLD } },
    });
    if (!shown) {
        message.warning({
            key,
            content: 'Snap to detector: not available now (the cuboid is locked, hidden or another action is running)',
        });
    }
}
