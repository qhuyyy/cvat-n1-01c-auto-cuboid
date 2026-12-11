// Copyright (C) 2021-2022 Intel Corporation
// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

import {
    Canvas3d,
    MouseInteraction,
    ViewType,
    CameraAction,
    ViewsDOM,
    CanvasMode,
    selectBatchDetections,
    DEFAULT_BATCH_SELECTION,
    matchDetectionToCuboid,
    proposeFromDetection,
    applyHeadingConvention,
    estimateFrameMotion,
    HEADING_FROM_PREVIOUS_CLASSES,
    alignHeadingsToPrevious,
    associateTracks,
    applyFrameMotion,
    matchProposalToTrack,
    trackKeyframeFromProposal,
} from 'cvat-canvas3d/src/typescript/canvas3d';
import type {
    AutoCuboidDetection, AutoCuboidHeadingMode, PointColorMode, AutoCuboidBatchItem, FrameMotion,
    TrackOnPreviousFrame, TrackUpdate, ProposalTrack,
} from 'cvat-canvas3d/src/typescript/canvas3d';
import { OrientationVisibility } from 'cvat-canvas3d/src/typescript/canvas3dModel';

export {
    Canvas3d, MouseInteraction, ViewType, CameraAction, CanvasMode, selectBatchDetections, DEFAULT_BATCH_SELECTION,
    matchDetectionToCuboid, proposeFromDetection, applyHeadingConvention, estimateFrameMotion, alignHeadingsToPrevious,
    HEADING_FROM_PREVIOUS_CLASSES, associateTracks, applyFrameMotion, matchProposalToTrack, trackKeyframeFromProposal,
};

export type {
    ViewsDOM, OrientationVisibility, AutoCuboidDetection, AutoCuboidHeadingMode, PointColorMode, AutoCuboidBatchItem,
    FrameMotion, TrackOnPreviousFrame, TrackUpdate, ProposalTrack,
};
