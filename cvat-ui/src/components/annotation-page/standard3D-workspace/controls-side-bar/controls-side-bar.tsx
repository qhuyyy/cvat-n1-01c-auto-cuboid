// Copyright (C) 2021-2022 Intel Corporation
// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

import React, { useRef } from 'react';
import Layout from 'antd/lib/layout';
import message from 'antd/lib/message';
import { ActiveControl } from 'reducers';
import { Label, LabelType } from 'cvat-core-wrapper';
import { Canvas3d as Canvas } from 'cvat-canvas3d-wrapper';
import MoveControl, {
    Props as MoveControlProps,
} from 'components/annotation-page/standard-workspace/controls-side-bar/move-control';
import CursorControl, {
    Props as CursorControlProps,
} from 'components/annotation-page/standard-workspace/controls-side-bar/cursor-control';
import DrawCuboidControl, {
    Props as DrawCuboidControlProps,
} from 'components/annotation-page/standard-workspace/controls-side-bar/draw-cuboid-control';
import GroupControl, {
    Props as GroupControlProps,
} from 'components/annotation-page/standard-workspace/controls-side-bar/group-control';
import MergeControl, {
    Props as MergeControlProps,
} from 'components/annotation-page/standard-workspace/controls-side-bar/merge-control';
import SplitControl, {
    Props as SplitControlProps,
} from 'components/annotation-page/standard-workspace/controls-side-bar/split-control';
import GlobalHotKeys, { KeyMap, KeyMapItem } from 'utils/mousetrap-react';
import ControlVisibilityObserver from 'components/annotation-page/standard-workspace/controls-side-bar/control-visibility-observer';
import { filterApplicableForType } from 'utils/filter-applicable-labels';
import { subKeyMap } from 'utils/component-subkeymap';
import { ShortcutScope } from 'utils/enums';
import { registerComponentShortcuts } from 'actions/shortcuts-actions';
import { startAutoCuboid, startDetectionReview, snapToDetector } from 'utils/auto-cuboid-start';

interface Props {
    keyMap: KeyMap;
    canvasInstance: Canvas;
    activeControl: ActiveControl;
    normalizedKeyMap: Record<string, string>;
    labels: Label[];
    jobInstance: any;
    activeLabelID: number | null;
    states: any[];
    frame: number;
    activatedStateID: number | null;
    repeatDrawShape(): void;
    redrawShape(): void;
    pasteShape(): void;
    resetGroup(): void;
    updateActiveControl(activeControl: ActiveControl): void;
    onAutoCuboidStart(labelID: number): void;
    onCreateAnnotations(states: any[]): Promise<unknown>;
}

const componentShortcuts: Record<string, KeyMapItem> = {
    PASTE_SHAPE: {
        name: 'Paste shape',
        description: 'Paste a shape from internal CVAT clipboard',
        sequences: ['ctrl+v', 'command+v'],
        scope: ShortcutScope.OBJECTS_SIDEBAR,
    },
    SWITCH_DRAW_MODE_STANDARD_3D_CONTROLS: {
        name: 'Draw mode',
        description:
            'Repeat the latest procedure of drawing with the same parameters',
        sequences: ['n'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE_CONTROLS'],
    },
    // N1-01C
    SWITCH_AUTO_CUBOID_MODE_STANDARD_3D_CONTROLS: {
        name: 'Auto cuboid mode',
        description: 'Start (or stop) drawing a cuboid by clicking on the object, ' +
            'with the latest used label and the auto cuboid settings of the Draw cuboid popover',
        sequences: ['a'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE_CONTROLS'],
    },
    // N1-01C F9
    REVIEW_DETECTIONS_STANDARD_3D_CONTROLS: {
        name: 'Review detections',
        description: 'Run the 3D detector on the frame and propose its boxes one by one (score >= 0.4 car / truck, ' +
            '0.5 others, within 30 m, not annotated yet): Enter accepts, Esc skips, Shift+Esc goes back, ' +
            'Y turns 180°',
        sequences: ['shift+a'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE_CONTROLS'],
    },
    // N1-01C F-8
    REVIEW_TRACKS_STANDARD_3D_CONTROLS: {
        name: 'Review detections as tracks',
        description: 'Each track of the frame (without a keyframe here) gets the 3D detector box of its object as a ' +
            'new keyframe (Enter: keyframe, Esc: skip, Y: turn 180°), then the new detector boxes are proposed ' +
            'one by one and become tracks',
        sequences: ['shift+t'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE_CONTROLS'],
    },
    // N1-01C F-3
    SNAP_TO_DETECTOR_STANDARD_3D_CONTROLS: {
        name: 'Snap cuboid to detector',
        description: 'Propose the 3D detector box on the selected cuboid as its replacement: ' +
            'Enter replaces the cuboid (Ctrl+Z undoes), Esc keeps it, Y turns 180°',
        sequences: ['u'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE_CONTROLS'],
    },
    SWITCH_REDRAW_MODE_STANDARD_3D_CONTROLS: {
        name: 'Redraw shape',
        description: 'Remove selected shape and redraw it from scratch',
        sequences: ['shift+n'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE_CONTROLS'],
    },
    SWITCH_GROUP_MODE_STANDARD_3D_CONTROLS: {
        name: 'Group mode',
        description: 'Activate or deactivate mode to grouping shapes',
        sequences: ['g'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE_CONTROLS'],
    },
    RESET_GROUP_STANDARD_3D_CONTROLS: {
        name: 'Reset group',
        description: 'Reset group for selected shapes (in group mode)',
        sequences: ['shift+g'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE_CONTROLS'],
    },
    SWITCH_MERGE_MODE_STANDARD_3D_CONTROLS: {
        name: 'Merge mode',
        description: 'Activate or deactivate mode to merging shapes',
        sequences: ['m'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE_CONTROLS'],
    },
    SWITCH_SPLIT_MODE_STANDARD_3D_CONTROLS: {
        name: 'Split mode',
        description: 'Activate or deactivate mode to splitting shapes',
        sequences: ['alt+m'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE_CONTROLS'],
    },
};

registerComponentShortcuts(componentShortcuts);

const ObservedCursorControl = ControlVisibilityObserver<CursorControlProps>(CursorControl, 'CursorControl');
const ObservedMoveControl = ControlVisibilityObserver<MoveControlProps>(MoveControl, 'MoveControl');
const ObservedDrawCuboidControl = ControlVisibilityObserver<DrawCuboidControlProps>(DrawCuboidControl, 'DrawCuboidControl');
const ObservedGroupControl = ControlVisibilityObserver<GroupControlProps>(GroupControl, 'GroupControl');
const ObservedMergeControl = ControlVisibilityObserver<MergeControlProps>(MergeControl, 'MergeControl');
const ObservedSplitControl = ControlVisibilityObserver<SplitControlProps>(SplitControl, 'SplitControl');

export default function ControlsSideBarComponent(props: Props): JSX.Element {
    const {
        canvasInstance,
        pasteShape,
        activeControl,
        normalizedKeyMap,
        keyMap,
        labels,
        jobInstance,
        activeLabelID,
        states,
        frame,
        activatedStateID,
        onAutoCuboidStart,
        onCreateAnnotations,
        redrawShape,
        repeatDrawShape,
        updateActiveControl,
        resetGroup,
    } = props;

    const applicableLabels = filterApplicableForType(LabelType.CUBOID, labels);
    const preventDefault = (event: KeyboardEvent | undefined): void => {
        if (event) {
            event.preventDefault();
        }
    };

    const handleDrawMode = (event: KeyboardEvent | undefined, action: 'draw' | 'redraw'): void => {
        preventDefault(event);
        const drawing = [ActiveControl.DRAW_CUBOID].includes(activeControl);
        if (!drawing) {
            canvasInstance.cancel();
            if (action === 'draw') {
                repeatDrawShape();
            } else {
                redrawShape();
            }
        } else {
            canvasInstance.draw({ enabled: false });
        }
    };

    // N1-01C: auto cuboid with the latest used cuboid label (else the first one); pressed while drawing: stop
    const handleAutoCuboidMode = (event: KeyboardEvent | undefined): void => {
        preventDefault(event);
        if (activeControl === ActiveControl.DRAW_CUBOID) {
            // the 3D canvas ignores draw({ enabled: false }) while drawing: cancel, as Esc does
            canvasInstance.cancel();
            return;
        }
        const label = applicableLabels.find((item) => item.id === activeLabelID) ?? applicableLabels[0];
        if (!label || typeof label.id !== 'number') return;
        startAutoCuboid(canvasInstance, label.name, jobInstance);
        onAutoCuboidStart(label.id);
    };

    // N1-01C F9: review of the detector boxes of the frame (pressed while drawing: stop, as Esc would)
    const frameRef = useRef(frame);
    frameRef.current = frame;
    const reviewPending = useRef(false);
    // N1-01C F-3: the detector box as a replacement of the selected cuboid (the canvas shows it, Enter / Esc decide)
    const snapPending = useRef(false);
    const handleSnapToDetector = (event: KeyboardEvent | undefined): void => {
        preventDefault(event);
        if (activeControl !== ActiveControl.CURSOR || snapPending.current) return;
        const state = states.find((item: any) => item.clientID === activatedStateID);
        if (!state || state.shapeType !== 'cuboid') {
            message.info({ key: 'cvat-auto-cuboid-status', content: 'Snap to detector: select a cuboid first (U)' });
            return;
        }
        const startFrame = frame;
        snapPending.current = true;
        snapToDetector(canvasInstance, jobInstance, frame, state, () => frameRef.current === startFrame)
            .finally(() => {
                snapPending.current = false;
            });
    };

    const handleReviewDetections = (event: KeyboardEvent | undefined, mode: 'shape' | 'track' = 'shape'): void => {
        preventDefault(event);
        if (activeControl === ActiveControl.DRAW_CUBOID) {
            // N1-01C B2: during a review the key stops it; after the review ended (all boxes seen, or another frame)
            // the leftover draw mode is left and the review of this frame starts with the same key press
            const reviewing = canvasInstance.isReviewActive();
            canvasInstance.cancel();
            if (reviewing) return;
        } else if (activeControl !== ActiveControl.CURSOR) {
            return;
        }
        if (reviewPending.current) return;
        const label = applicableLabels.find((item) => item.id === activeLabelID) ?? applicableLabels[0];
        if (!label || typeof label.id !== 'number') return;
        const labelID = label.id;
        const startFrame = frame;
        reviewPending.current = true;
        startDetectionReview(
            canvasInstance, label.name, jobInstance, frame, states, () => frameRef.current === startFrame,
            onCreateAnnotations, mode,
        ).then((started) => {
            if (started) onAutoCuboidStart(labelID);
        }).finally(() => {
            reviewPending.current = false;
        });
    };

    const dynamicMergeIconProps =
        activeControl === ActiveControl.MERGE ?
            {
                className: 'cvat-merge-control cvat-active-canvas-control',
                onClick: (): void => {
                    canvasInstance.merge({ enabled: false });
                    updateActiveControl(ActiveControl.CURSOR);
                },
            } :
            {
                className: 'cvat-merge-control',
                onClick: (): void => {
                    canvasInstance.cancel();
                    canvasInstance.merge({ enabled: true });
                    updateActiveControl(ActiveControl.MERGE);
                },
            };

    const dynamicGroupIconProps =
        activeControl === ActiveControl.GROUP ?
            {
                className: 'cvat-group-control cvat-active-canvas-control',
                onClick: (): void => {
                    canvasInstance.group({ enabled: false });
                    updateActiveControl(ActiveControl.CURSOR);
                },
            } :
            {
                className: 'cvat-group-control',
                onClick: (): void => {
                    canvasInstance.cancel();
                    canvasInstance.group({ enabled: true });
                    updateActiveControl(ActiveControl.GROUP);
                },
            };

    const dynamicTrackIconProps = activeControl === ActiveControl.SPLIT ?
        {
            className: 'cvat-split-track-control cvat-active-canvas-control',
            onClick: (): void => {
                canvasInstance.split({ enabled: false });
            },
        } :
        {
            className: 'cvat-split-track-control',
            onClick: (): void => {
                canvasInstance.cancel();
                canvasInstance.split({ enabled: true });
                updateActiveControl(ActiveControl.SPLIT);
            },
        };

    let handlers: any = {
        SWITCH_GROUP_MODE_STANDARD_3D_CONTROLS: (event: KeyboardEvent | undefined): void => {
            if (event) event.preventDefault();
            dynamicGroupIconProps.onClick();
        },
        RESET_GROUP_STANDARD_3D_CONTROLS: (event: KeyboardEvent | undefined): void => {
            if (event) event.preventDefault();
            const grouping = activeControl === ActiveControl.GROUP;
            if (!grouping) {
                return;
            }
            resetGroup();
            canvasInstance.group({ enabled: false });
            updateActiveControl(ActiveControl.CURSOR);
        },
        SWITCH_MERGE_MODE_STANDARD_3D_CONTROLS: (event: KeyboardEvent | undefined): void => {
            if (event) event.preventDefault();
            dynamicMergeIconProps.onClick();
        },
        SWITCH_SPLIT_MODE_STANDARD_3D_CONTROLS: (event: KeyboardEvent | undefined) => {
            if (event) event.preventDefault();
            dynamicTrackIconProps.onClick();
        },
    };

    handlers = applicableLabels.length ? {
        ...handlers,
        PASTE_SHAPE: (event: KeyboardEvent | undefined) => {
            preventDefault(event);
            canvasInstance.cancel();
            pasteShape();
        },
        SWITCH_DRAW_MODE_STANDARD_3D_CONTROLS: (event: KeyboardEvent | undefined) => {
            handleDrawMode(event, 'draw');
        },
        SWITCH_REDRAW_MODE_STANDARD_3D_CONTROLS: (event: KeyboardEvent | undefined) => {
            handleDrawMode(event, 'redraw');
        },
        SWITCH_AUTO_CUBOID_MODE_STANDARD_3D_CONTROLS: (event: KeyboardEvent | undefined) => {
            handleAutoCuboidMode(event);
        },
        REVIEW_DETECTIONS_STANDARD_3D_CONTROLS: (event: KeyboardEvent | undefined) => {
            handleReviewDetections(event, 'shape');
        },
        REVIEW_TRACKS_STANDARD_3D_CONTROLS: (event: KeyboardEvent | undefined) => {
            handleReviewDetections(event, 'track');
        },
        SNAP_TO_DETECTOR_STANDARD_3D_CONTROLS: (event: KeyboardEvent | undefined) => {
            handleSnapToDetector(event);
        },
    } : { ...handlers };

    const controlsDisabled = !applicableLabels.length;
    return (
        <Layout.Sider className='cvat-canvas-controls-sidebar' theme='light' width={44}>
            <GlobalHotKeys
                keyMap={applicableLabels.length ? subKeyMap(componentShortcuts, keyMap) : {}}
                handlers={handlers}
            />
            <ObservedCursorControl
                cursorShortkey={normalizedKeyMap.CANCEL}
                canvasInstance={canvasInstance}
                activeControl={activeControl}
            />
            <ObservedMoveControl canvasInstance={canvasInstance} activeControl={activeControl} />
            <ObservedDrawCuboidControl
                canvasInstance={canvasInstance}
                isDrawing={activeControl === ActiveControl.DRAW_CUBOID}
                disabled={controlsDisabled}
            />

            <hr />

            <ObservedMergeControl
                canvasInstance={canvasInstance}
                dynamicIconProps={dynamicMergeIconProps}
                disabled={controlsDisabled}
            />
            <ObservedGroupControl
                canvasInstance={canvasInstance}
                dynamicIconProps={dynamicGroupIconProps}
                disabled={controlsDisabled}
            />
            <ObservedSplitControl
                canvasInstance={canvasInstance}
                dynamicIconProps={dynamicTrackIconProps}
                disabled={controlsDisabled}
            />
        </Layout.Sider>
    );
}
