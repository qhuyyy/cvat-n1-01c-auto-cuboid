// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

// N1-01C: starts the auto cuboid (click object) mode of the 3D canvas for a label, with the settings of this
// browser (class size, size mode, heading convention, optional 3D detector). Used by the "Auto (click)" button
// of the Draw cuboid popover and by the auto cuboid shortcut.

import React from 'react';
import message from 'antd/lib/message';
import Modal from 'antd/lib/modal';
import Checkbox from 'antd/lib/checkbox';
import {
    Canvas3d, AutoCuboidBatchItem, selectBatchDetections, DEFAULT_BATCH_SELECTION, matchDetectionToCuboid,
    proposeFromDetection, applyHeadingConvention, estimateFrameMotion, alignHeadingsToPrevious,
    HEADING_FROM_PREVIOUS_CLASSES, associateTracks, applyFrameMotion, matchProposalToTrack, trackKeyframeFromProposal,
} from 'cvat-canvas3d-wrapper';
import type {
    AutoCuboidDetection, FrameMotion, TrackOnPreviousFrame, TrackUpdate,
} from 'cvat-canvas3d-wrapper';
import { getCVATStore } from 'cvat-store';
import { activateObject } from 'actions/annotation-actions';
import {
    ShapeType, ObjectType, ObjectState, Source, getCore,
} from 'cvat-core-wrapper';
import { EventScope } from 'cvat-logger';
import {
    resolvePrior, isAdaptiveSize, resolveHeadingMode, getFrontAxis, findLabelForClass, canonicalClassName,
    getAutoObjectKind,
} from 'utils/auto-cuboid-priors';
import {
    getDetectorSettings, getFrameDetections, prefetchDetections, DETECTOR_THRESHOLD,
    isDetectorDeployed, noDetectorText,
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

// N1-01C F-10: Auto (click) as a track. The track selected when Auto (click) starts gets the next accepted proposal
// as its keyframe (this frame only); without one, the track under the proposal (same class, boxes overlapping), else
// a new track.
let selectedTrack: { clientID: number; frame: number } | null = null;

export function autoObjectType(): ObjectType {
    return getAutoObjectKind() === 'track' ? ObjectType.TRACK : ObjectType.SHAPE;
}

const isEditableTrack = (state: any): boolean => state.objectType === ObjectType.TRACK &&
    state.shapeType === ShapeType.CUBOID && Array.isArray(state.points) && !state.lock && !state.hidden;

function rememberSelectedTrack(): void {
    selectedTrack = null;
    if (getAutoObjectKind() !== 'track') return;
    const { annotation } = getCVATStore().getState();
    const id = annotation.annotations.activatedStateID;
    const state = annotation.annotations.states.find((item: any) => item.clientID === id);
    if (state && isEditableTrack(state)) selectedTrack = { clientID: id, frame: annotation.player.frame.number };
}

export interface AutoTrackTarget {
    state: any;
    // selected: the track selected before the click; overlap: the track box under the proposal
    reason: 'selected' | 'overlap';
    points: number[];
    oppositeHeading: boolean;
}

// the track that gets the proposal (points: CVAT cuboid points) as its keyframe, null: the proposal is a new track
export function findAutoTrackTarget(
    proposal: ArrayLike<number>, labelName: string, states: any[], frame: number,
): AutoTrackTarget | null {
    const target = (state: any, reason: AutoTrackTarget['reason']): AutoTrackTarget => ({
        state, reason, ...trackKeyframeFromProposal(proposal, state.points),
    });
    if (selectedTrack && selectedTrack.frame === frame) {
        const { clientID } = selectedTrack;
        const state = states.find((item) => item.clientID === clientID);
        if (state && isEditableTrack(state)) return target(state, 'selected');
    }
    const tracks = states.filter((state) => isEditableTrack(state) && !state.outside);
    const match = matchProposalToTrack(proposal, canonicalClassName(labelName), tracks.map((state) => ({
        id: state.clientID, points: state.points, className: canonicalClassName(state.label.name),
    })));
    const state = match ? tracks.find((item) => item.clientID === match.id) : null;
    return state ? target(state, 'overlap') : null;
}

// after a keyframe of the selected track: the next proposals are matched again
export function autoTrackKeyframeDone(clientID: number): void {
    if (selectedTrack?.clientID === clientID) selectedTrack = null;
}

export function startAutoCuboid(canvasInstance: Canvas3d, labelName: string, jobInstance: any): void {
    rememberSelectedTrack();
    const detectorSettings = getDetectorSettings();
    const detector = detectorSettings.enabled && jobInstance ? {
        // no detector in this CVAT: no request (the click falls back to the geometric estimate)
        getDetections: async (frame: number) => {
            if (!(await isDetectorDeployed(detectorSettings.functionId))) {
                throw new Error(noDetectorText(detectorSettings.functionId));
            }
            return getFrameDetections(jobInstance, frame, detectorSettings.functionId);
        },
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

// N1-01C F-8: the tracks of the frame (cuboid tracks without a keyframe here, shown, not locked) get the detector box
// of their object as a new keyframe, one by one before the new boxes (Enter: keyframe, Esc: skip, Y: turn). The box
// of a track on the previous frame is moved by the motion of the sensor (estimated from the detector boxes, CVAT has
// no ego pose) and by the motion of the object over the frame before (constant velocity, when the track is there),
// then associated with the detector boxes of score >= 0.4 (car, truck) / 0.5 (associateTracks). nuScenes mini_val,
// 10 sweeps (n1-01c/results/tracks_minival_s10*.md): the track gets the box of its object 91.5% (0.5 s between
// frames) / 82.3% (2 s), another box 3.2% / 5.2%; a CVAT track left as is (no motion) 27.0% / 2.5%.
// Without a motion estimate (first frame, too few boxes) no update is offered: the held box is too far off.

interface TrackUpdateItem {
    update: TrackUpdate;
    clientID: number;
    labelName: string;
    serverID: number | null;
}

const isOpenTrack = (state: any): boolean => state.objectType === ObjectType.TRACK &&
    state.shapeType === ShapeType.CUBOID && !state.outside && Array.isArray(state.points);

async function frameMotion(
    jobInstance: any, from: number, to: number, toDetections: AutoCuboidDetection[] | null, functionId: string,
): Promise<FrameMotion | null> {
    if (from < jobInstance.startFrame) return null;
    const [a, b] = await Promise.all([
        getFrameDetections(jobInstance, from, functionId),
        toDetections ? Promise.resolve(toDetections) : getFrameDetections(jobInstance, to, functionId),
    ]);
    return estimateFrameMotion(a, b);
}

async function planTrackUpdates(
    jobInstance: any, frame: number, detections: AutoCuboidDetection[], states: any[], functionId: string,
): Promise<{
    items: TrackUpdateItem[]; tracks: number; noMotion: boolean; used: Set<AutoCuboidDetection>;
    predicted: number[][];
}> {
    const empty = {
        items: [], tracks: 0, noMotion: false, used: new Set<AutoCuboidDetection>(), predicted: [],
    };
    const here = states.filter((state) => isOpenTrack(state) && !state.keyframe && !state.lock && !state.hidden);
    if (!here.length || frame - 1 < jobInstance.startFrame) return { ...empty, tracks: here.length };
    const motion = await frameMotion(jobInstance, frame - 1, frame, detections, functionId);
    if (!motion) return { ...empty, tracks: here.length, noMotion: true };
    const previous = new Map<number, any>((await jobInstance.annotations.get(frame - 1, false, []))
        .filter(isOpenTrack).map((state: any) => [state.clientID, state]));
    // velocity of each track over the frame before (k-2 -> k-1), when it is on both frames
    const velocity = new Map<number, [number, number]>();
    if (frame - 2 >= jobInstance.startFrame) {
        try {
            const before = (await jobInstance.annotations.get(frame - 2, false, [])).filter(isOpenTrack);
            const motionBefore = before.length ? await frameMotion(jobInstance, frame - 2, frame - 1, null, functionId) : null;
            if (motionBefore) {
                for (const state of before) {
                    const prev = previous.get(state.clientID);
                    if (!prev) continue;
                    const [x, y] = applyFrameMotion(motionBefore, state.points[0], state.points[1], 0);
                    const v: [number, number] = [prev.points[0] - x, prev.points[1] - y];
                    // parked (less than 0.3 m): still
                    if (Math.hypot(v[0], v[1]) >= 0.3) velocity.set(state.clientID, v);
                }
            }
        } catch {
            velocity.clear();
        }
    }
    const input: (TrackOnPreviousFrame & { state: any })[] = here
        .filter((state) => previous.has(state.clientID))
        .map((state) => ({
            id: state.clientID,
            points: previous.get(state.clientID).points,
            className: canonicalClassName(state.label.name),
            ...(velocity.has(state.clientID) ? { velocity: velocity.get(state.clientID) } : {}),
            state,
        }));
    const { updates, used, predicted } = associateTracks(
        detections, input, motion,
        (className) => HEADING_FROM_PREVIOUS_CLASSES.includes(className) &&
            resolveHeadingMode(className).mode === 'directed',
        getFrontAxis(),
    );
    const byId = new Map(input.map((item) => [item.id, item.state]));
    return {
        items: updates.map((update) => {
            const state = byId.get(update.id);
            return {
                update, clientID: state.clientID, labelName: state.label.name, serverID: state.serverID ?? null,
            };
        }),
        tracks: here.length,
        noMotion: false,
        used,
        predicted: predicted.map((box) => [box.x, box.y, box.z, 0, 0, box.yaw, box.l, box.w, box.h]),
    };
}

// object type of the boxes accepted in the current review: shapes (Shift+A) or tracks (Shift+T)
let reviewObjectType: ObjectType = ObjectType.SHAPE;
export function currentReviewObjectType(): ObjectType {
    return reviewObjectType;
}

// the current track update (for the status line of the canvas), null: none
let trackUpdateStatus: string | null = null;
export function currentTrackUpdate(): string | null {
    return trackUpdateStatus;
}

// shows the updates one by one; resolves with the counts, stopped: the annotator left (frame change, other object)
async function reviewTrackUpdates(
    canvasInstance: Canvas3d, jobInstance: any, frame: number, items: TrackUpdateItem[],
    stillCurrent: () => boolean,
): Promise<{ accepted: number; skipped: number; stopped: boolean }> {
    const dom = canvasInstance.html().perspective;
    let accepted = 0; let skipped = 0;
    try {
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (!stillCurrent()) return { accepted, skipped, stopped: true };
            // the proposal is cleared when another object gets selected: select the track first
            (getCVATStore().dispatch as any)(activateObject(item.clientID, null, null));
            const moved = item.update.distance;
            trackUpdateStatus = `Track ${i + 1}/${items.length} · ${item.labelName}` +
                `${item.serverID ? ` #${item.serverID}` : ''} · box ${moved.toFixed(1)} m from the prediction` +
                `${item.update.turned ? ' · turned to the track heading' : ''}`;
            const outcome = new Promise<'accept' | 'skip' | 'stop'>((resolve) => {
                const finish = (result: 'accept' | 'skip' | 'stop'): void => {
                    dom.removeEventListener('canvas.edited', onEdited);
                    dom.removeEventListener('canvas.autocuboid', onCanceled);
                    resolve(result);
                };
                const onEdited = (event: Event): void => {
                    const { detail } = event as CustomEvent;
                    if (detail?.replace && detail.state?.clientID === item.clientID) finish('accept');
                };
                const onCanceled = (event: Event): void => {
                    const { detail } = event as CustomEvent;
                    if (detail?.trigger === 'replace_cancel' && detail.clientID === item.clientID) {
                        finish(detail.reason === 'escape' ? 'skip' : 'stop');
                    }
                };
                dom.addEventListener('canvas.edited', onEdited);
                dom.addEventListener('canvas.autocuboid', onCanceled);
                // the canvas may still be applying the previous keyframe: a few attempts
                let attempts = 0;
                const show = (): void => {
                    if (!stillCurrent()) { finish('stop'); return; }
                    const shown = canvasInstance.proposeReplacement(item.clientID, item.update.detection, {
                        ...autoCuboidLabelConfig(item.labelName),
                        detector: {
                            getDetections: () => Promise.resolve([item.update.detection]),
                            options: { scoreThreshold: DETECTOR_THRESHOLD },
                        },
                    });
                    if (!shown) {
                        if (++attempts < 20) setTimeout(show, 100); else finish('skip');
                    }
                };
                setTimeout(show, 0);
            });
            const result = await outcome;
            jobInstance.logger.log(EventScope.debugInfo, {
                obj_name: 'auto_cuboid_proposal',
                obj_val: `track_update_${result}`,
                obj_id: item.clientID,
                server_id: item.serverID,
                label: item.labelName,
                score: item.update.source.score,
                distance: item.update.distance,
                turned: item.update.turned,
                frame,
            });
            if (result === 'stop') return { accepted, skipped, stopped: true };
            if (result === 'accept') accepted++; else skipped++;
        }
        return { accepted, skipped, stopped: false };
    } finally {
        trackUpdateStatus = null;
    }
}

// N1-01C F-4: boxes with score >= ACCEPT_ALL_SCORE can be added at once, after an explicit confirmation
// (the rest is reviewed one by one). On nuScenes mini_val (n1-01c/results/policy_minival_s10.md), >= 0.8:
// 10.9 boxes per frame, 0.01 wrong per frame, 8% with IoU < 0.5 and 1.5% turned the wrong way (unchecked).
export const ACCEPT_ALL_SCORE = 0.8;

function releaseFocus(): void {
    const active = document.activeElement as HTMLElement | null;
    if (active && active !== document.body) active.blur();
}

// N1-01C B3: the answer of the dialog kept for the other frames of the job when the annotator ticks it (this page only:
// a reload asks again). Only the dialog is skipped: the boxes are still not saved until Save.
const acceptAllChoice = new Map<number, boolean>();

function askAcceptAll(
    jobID: number, confident: AutoCuboidBatchItem[], remaining: number,
): Promise<{ accepted: boolean; remembered: boolean }> {
    const kept = acceptAllChoice.get(jobID);
    if (kept !== undefined) return Promise.resolve({ accepted: kept, remembered: true });
    const perClass = new Map<string, number>();
    for (const item of confident) perClass.set(item.labelName, (perClass.get(item.labelName) ?? 0) + 1);
    const classes = [...perClass.entries()].map(([name, n]) => `${n} ${name}`).join(', ');
    let keep = false;
    const answer = (accepted: boolean): { accepted: boolean; remembered: boolean } => {
        if (keep) acceptAllChoice.set(jobID, accepted);
        return { accepted, remembered: false };
    };
    return new Promise((resolve) => {
        Modal.confirm({
            title: `Add ${confident.length} detector boxes with score ≥ ${ACCEPT_ALL_SCORE} at once?`,
            content: React.createElement(
                'div',
                null,
                React.createElement('div', null, `${classes}. They are added without being reviewed (not saved ` +
                    'until you press Save; about 1 in 12 is loose and 1 in 60 faces the wrong way, check them ' +
                    'before saving). ' +
                    (remaining ? `The other ${remaining} boxes are then reviewed one by one.` : 'No other box to review.')),
                React.createElement(Checkbox, {
                    className: 'cvat-auto-cuboid-accept-all-keep',
                    style: { marginTop: 8 },
                    onChange: (event: any) => { keep = !!event.target.checked; },
                }, 'Same answer for the other frames of this job (until the page is reloaded)'),
            ),
            okText: `Add ${confident.length} boxes`,
            cancelText: 'Review all one by one',
            // Enter keeps the safe choice
            autoFocusButton: 'cancel',
            // the keys go back to the workspace at once: CVAT ignores every shortcut while an .ant-modal is in the page
            // (utils/mousetrap-react.tsx), so no closing animation, and no focused button left behind
            transitionName: '',
            maskTransitionName: '',
            focusTriggerAfterClose: false,
            onOk: () => { releaseFocus(); resolve(answer(true)); },
            onCancel: () => { releaseFocus(); resolve(answer(false)); },
        });
    });
}

export async function startDetectionReview(
    canvasInstance: Canvas3d, labelName: string, jobInstance: any, frame: number, states: any[],
    stillCurrent: () => boolean = () => true,
    createStates: ((created: ObjectState[]) => Promise<unknown>) | null = null,
    // N1-01C F-8: shape (Shift+A): new boxes as shapes, the tracks are left as they are; track (Shift+T): the
    // tracks of the frame get a keyframe first, new boxes as tracks
    mode: 'shape' | 'track' = 'shape',
): Promise<boolean> {
    const key = 'cvat-auto-cuboid-status';
    const title = mode === 'track' ? 'Review tracks' : 'Review detections';
    const settings = getDetectorSettings();
    if (!jobInstance) return false;
    if (!(await isDetectorDeployed(settings.functionId))) {
        message.warning({ key, content: `${title}: ${noDetectorText(settings.functionId)}`, duration: 8 });
        return false;
    }
    message.loading({ key, content: `${title}: running the 3D detector "${settings.functionId}"...`, duration: 0 });
    let detections;
    try {
        detections = await getFrameDetections(jobInstance, frame, settings.functionId);
        // the next frame is detected while this one is reviewed
        prefetchDetections(jobInstance, frame);
    } catch (error) {
        message.error({ key, content: `${title}: the detector "${settings.functionId}" failed (${error})` });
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
    // F-8: the tracks of the frame first (a failure there only skips them)
    let tracks = {
        items: [] as TrackUpdateItem[], tracks: 0, noMotion: false, used: new Set<AutoCuboidDetection>(),
        predicted: [] as number[][],
    };
    try {
        tracks = await planTrackUpdates(jobInstance, frame, detections, states, settings.functionId);
    } catch {
        tracks.items = [];
    }
    if (!stillCurrent()) {
        message.destroy(key);
        return false;
    }
    let trackNote = '';
    if (mode === 'track' && tracks.items.length) {
        message.destroy(key);
        const reviewed = await reviewTrackUpdates(canvasInstance, jobInstance, frame, tracks.items, stillCurrent);
        trackNote = `tracks: ${reviewed.accepted} keyframes added, ${reviewed.skipped} skipped` +
            `${tracks.tracks > tracks.items.length ? `, ${tracks.tracks - tracks.items.length} without a box` : ''}`;
        if (reviewed.stopped || !stillCurrent()) {
            message.info({ key, content: `${title} stopped (${trackNote})`, duration: 4 });
            return false;
        }
    } else if (mode === 'track' && tracks.tracks) {
        trackNote = tracks.noMotion ?
            `${tracks.tracks} tracks not updated (no motion estimate from frame ${frame - 1})` :
            `${tracks.tracks} tracks without a detector box`;
    }
    if (trackNote) headingNote = `${headingNote}; ${trackNote}`;
    // the tracks without a keyframe here are where they are predicted, not where CVAT holds them
    const existing = [
        ...states
            .filter((state) => state.shapeType === ShapeType.CUBOID && !state.outside && Array.isArray(state.points))
            // without a prediction (no motion estimate) the held box is all there is
            .filter((state) => state.objectType !== ObjectType.TRACK || state.keyframe || !tracks.predicted.length)
            .map((state) => state.points),
        ...tracks.predicted,
    ];
    const { selected, skipped } = selectBatchDetections(
        detections.filter((detection) => !tracks.used.has(detection)), existing,
        (cls) => !!findLabelForClass(jobInstance.labels, cls), DEFAULT_BATCH_SELECTION,
    );
    const details = `${detections.length} detector boxes: ${skipped.annotated} already annotated, ` +
        `${skipped.lowScore} low score, ${skipped.farAway} beyond ` +
        `${DEFAULT_BATCH_SELECTION.maxRange} m, ${skipped.noLabel} without a job label`;
    if (!selected.length) {
        message.info({
            key,
            content: `${title}: no new box to review (${details}${trackNote ? `; ${trackNote}` : ''})`,
            duration: 6,
        });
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
        message.info({ key: 'cvat-auto-cuboid-heading', content: `${title}${headingNote}`, duration: 4 });
    }
    // F-4: the confident boxes at once (explicit confirmation), the rest one by one
    const confident = batch.filter((item) => item.detection.score >= ACCEPT_ALL_SCORE);
    if (createStates && confident.length) {
        const { accepted, remembered } = await askAcceptAll(
            jobInstance.id, confident, batch.length - confident.length,
        );
        if (!stillCurrent()) return false;
        jobInstance.logger.log(EventScope.debugInfo, {
            obj_name: 'auto_cuboid_proposal',
            obj_val: accepted ? 'accept_all' : 'accept_all_declined',
            count: confident.length,
            total: batch.length,
            threshold: ACCEPT_ALL_SCORE,
            remembered,
            frame,
        });
        if (accepted) {
            const created = confident.map((item) => {
                const result = applyHeadingConvention(
                    proposeFromDetection(item.detection, null, item.labelName), item.heading,
                );
                return new (getCore().classes.ObjectState)({
                    objectType: mode === 'track' ? ObjectType.TRACK : ObjectType.SHAPE,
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
                    content: `${title}: ${created.length} boxes added (score ≥ ${ACCEPT_ALL_SCORE}), ` +
                        'nothing else to review. Save to keep them.',
                    duration: 6,
                });
                return false;
            }
            message.info({
                key,
                content: `${title}: ${created.length} boxes added, reviewing the other ${batch.length}`,
                duration: 3,
            });
        }
    }
    reviewObjectType = mode === 'track' ? ObjectType.TRACK : ObjectType.SHAPE;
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
    if (!(await isDetectorDeployed(settings.functionId))) {
        message.warning({ key, content: `Snap to detector: ${noDetectorText(settings.functionId)}`, duration: 8 });
        return;
    }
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
