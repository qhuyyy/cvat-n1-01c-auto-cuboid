// Copyright (C) 2021-2022 Intel Corporation
// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

import './styles.scss';
import React, { useCallback, useEffect, useRef } from 'react';
import { connect, useDispatch, useSelector } from 'react-redux';
import {
    ArrowDownOutlined, ArrowLeftOutlined, ArrowRightOutlined, ArrowUpOutlined,
} from '@ant-design/icons';
import Button from 'antd/lib/button';
import Spin from 'antd/lib/spin';
import message from 'antd/lib/message';

import {
    activateObject,
    confirmCanvasReadyAsync,
    createAnnotationsAsync,
    groupAnnotationsAsync,
    mergeAnnotationsAsync,
    resetCanvas,
    splitAnnotationsAsync,
    updateActiveControl as updateActiveControlAction,
    updateAnnotationsAsync,
    updateCanvasContextMenu,
    getDataFailed,
    canvasErrorOccurred,
    collapseObjectItems,
} from 'actions/annotation-actions';
import {
    ActiveControl,
    ColorBy, CombinedState, ContextMenuType, Workspace,
} from 'reducers';
import getHiddenZLayers from 'utils/get-hidden-z-layers';
import { shallowEqual } from 'utils/redux';
import {
    OrientationVisibility, CameraAction, Canvas3d, ViewsDOM,
} from 'cvat-canvas3d-wrapper';
import { prefetchDetections } from 'utils/auto-cuboid-detector';
import {
    currentTrackUpdate, currentReviewObjectType, findAutoTrackTarget, autoTrackKeyframeDone, AutoTrackTarget,
} from 'utils/auto-cuboid-start';

import CVATTooltip from 'components/common/cvat-tooltip';
import { EventScope } from 'cvat-logger';
import {
    getCore, ObjectState, ObjectType, Job,
} from 'cvat-core-wrapper';
import GlobalHotKeys from 'utils/mousetrap-react';
import { ShortcutScope } from 'utils/enums';
import { registerComponentShortcuts } from 'actions/shortcuts-actions';
import { subKeyMap } from 'utils/component-subkeymap';
import { scrollAndExpandState } from 'utils/objects-sidebar';
import { getPointColorMode } from 'utils/point-color-settings';
import { findLabelForClass } from 'utils/auto-cuboid-priors';

const cvat = getCore();

const componentShortcuts = {
    TILT_UP: {
        name: 'Camera Roll Angle Up',
        description: 'Increases camera roll angle',
        sequences: ['shift+up'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE'],
    },
    TILT_DOWN: {
        name: 'Camera Roll Angle Down',
        description: 'Decreases camera roll angle',
        sequences: ['shift+down'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE'],
    },
    ROTATE_LEFT: {
        name: 'Camera Pitch Angle Left',
        description: 'Decreases camera pitch angle',
        sequences: ['shift+left'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE'],
    },
    ROTATE_RIGHT: {
        name: 'Camera Pitch Angle Right',
        description: 'Increases camera pitch angle',
        sequences: ['shift+right'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE'],
    },
    MOVE_UP: {
        name: 'Camera Move Up',
        description: 'Move the camera up',
        sequences: ['alt+u'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE'],
    },
    MOVE_DOWN: {
        name: 'Camera Move Down',
        description: 'Move the camera down',
        sequences: ['alt+o'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE'],
    },
    MOVE_LEFT: {
        name: 'Camera Move Left',
        description: 'Move the camera left',
        sequences: ['alt+j'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE'],
    },
    MOVE_RIGHT: {
        name: 'Camera Move Right',
        description: 'Move the camera right',
        sequences: ['alt+l'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE'],
    },
    ZOOM_IN: {
        name: 'Camera Zoom In',
        description: 'Performs zoom in',
        sequences: ['alt+i'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE'],
    },
    ZOOM_OUT: {
        name: 'Camera Zoom Out',
        description: 'Performs zoom out',
        sequences: ['alt+k'],
        scope: ShortcutScope['3D_ANNOTATION_WORKSPACE'],
    },
    NEXT_OBJECT: {
        name: 'Next object',
        description: 'Go to the next object and center it on the canvas',
        sequences: ['tab'],
        scope: ShortcutScope.ANNOTATION_PAGE,
    },
    PREVIOUS_OBJECT: {
        name: 'Previous object',
        description: 'Go to the previous object and center it on the canvas',
        sequences: ['shift+tab'],
        scope: ShortcutScope.ANNOTATION_PAGE,
    },
};

registerComponentShortcuts(componentShortcuts);

interface StateToProps {
    opacity: number;
    selectedOpacity: number;
    outlined: boolean;
    outlineColor: string;
    colorBy: ColorBy;
    orientationVisibility: OrientationVisibility;
    controlPointsSize: number;
    focusedObjectPadding: number;
    frameFetching: boolean;
    canvasInstance: Canvas3d;
    jobInstance: Job;
    frameData: any;
    annotations: ObjectState[];
    hiddenZLayers: Set<number>;
    contextMenuVisibility: boolean;
    activeLabelID: number | null;
    activatedStateID: number | null;
    activeObjectType: ObjectType;
    workspace: Workspace;
    frame: number;
    resetZoom: boolean;
}

interface DispatchToProps {
    onSetupCanvas(): void;
    onResetCanvas(): void;
    onCreateAnnotations(states: ObjectState[]): void;
    onGroupAnnotations(states: ObjectState[]): void;
    onMergeAnnotations(states: ObjectState[]): void;
    onSplitAnnotations(state: ObjectState): void;
    onUpdateAnnotations(states: ObjectState[]): void;
    onActivateObject: (activatedStateID: number | null) => void;
    onExpandObject(objectState: ObjectState): void;
    updateActiveControl: (activeControl: ActiveControl) => void;
    onUpdateContextMenu(visible: boolean, left: number, top: number, type: ContextMenuType, pointID?: number): void;
    onGetDataFailed(error: Error): void;
    onCanvasErrorOccurred(error: Error): void;
}

function mapStateToProps(state: CombinedState): StateToProps {
    const {
        annotation: {
            canvas: {
                instance: canvasInstance,
                contextMenu: { visible: contextMenuVisibility },
            },
            drawing: { activeLabelID, activeObjectType },
            job: { instance: jobInstance },
            player: {
                frame: { data: frameData, number: frame, fetching: frameFetching },
            },
            annotations: {
                states: annotations,
                activatedStateID,
            },
            workspace,
        },
        settings: {
            player: {
                resetZoom,
            },
            workspace: {
                controlPointsSize,
                focusedObjectPadding,
            },
            shapes: {
                opacity, colorBy, selectedOpacity, outlined, outlineColor, orientationVisibility,
            },
        },
    } = state;

    return {
        canvasInstance: canvasInstance as Canvas3d,
        jobInstance: jobInstance as Job,
        frameData,
        contextMenuVisibility,
        annotations,
        hiddenZLayers: getHiddenZLayers(state),
        frameFetching,
        frame,
        opacity,
        colorBy,
        selectedOpacity,
        outlined,
        outlineColor,
        orientationVisibility,
        controlPointsSize,
        focusedObjectPadding,
        activeLabelID,
        activatedStateID,
        activeObjectType,
        resetZoom,
        workspace,
    };
}

function mapDispatchToProps(dispatch: any): DispatchToProps {
    return {
        onSetupCanvas(): void {
            dispatch(confirmCanvasReadyAsync());
        },
        onResetCanvas(): void {
            dispatch(resetCanvas());
        },
        onCreateAnnotations(states: ObjectState[]): void {
            dispatch(createAnnotationsAsync(states));
        },
        onGroupAnnotations(states: ObjectState[]): void {
            dispatch(groupAnnotationsAsync(states));
        },
        onMergeAnnotations(states: ObjectState[]): void {
            dispatch(mergeAnnotationsAsync(states));
        },
        onSplitAnnotations(state: ObjectState): void {
            dispatch(splitAnnotationsAsync(state));
        },
        onActivateObject(activatedStateID: number | null): void {
            if (activatedStateID === null) {
                dispatch(updateCanvasContextMenu(false, 0, 0));
            }

            dispatch(activateObject(activatedStateID, null, null));
        },
        onExpandObject(objectState: ObjectState): void {
            dispatch(collapseObjectItems([objectState], false));
        },
        onUpdateAnnotations(states: ObjectState[]): void {
            dispatch(updateAnnotationsAsync(states));
        },
        onUpdateContextMenu(
            visible: boolean,
            left: number,
            top: number,
            type: ContextMenuType,
            pointID?: number,
        ): void {
            dispatch(updateCanvasContextMenu(visible, left, top, pointID, type));
        },
        updateActiveControl(activeControl: ActiveControl): void {
            dispatch(updateActiveControlAction(activeControl));
        },
        onGetDataFailed(error: Error): void {
            dispatch(getDataFailed(error));
        },
        onCanvasErrorOccurred(error: Error): void {
            dispatch(canvasErrorOccurred(error));
        },
    };
}

type Props = StateToProps & DispatchToProps;

const Spinner = React.memo(() => (
    <div className='cvat-spinner-container'>
        <Spin className='cvat-spinner' />
    </div>
));

export const PerspectiveViewComponent = React.memo(
    (): JSX.Element => {
        const ref = useRef<HTMLDivElement>(null);
        const dispatch = useDispatch();
        const {
            canvas,
            canvasIsReady,
            keyMap,
            normalizedKeyMap,
            annotations,
            activatedStateID,
            hiddenZLayers,
        } = useSelector((state: CombinedState) => ({
            canvas: state.annotation.canvas.instance as Canvas3d,
            canvasIsReady: state.annotation.canvas.ready,
            keyMap: state.shortcuts.keyMap,
            normalizedKeyMap: state.shortcuts.normalizedKeyMap,
            annotations: state.annotation.annotations.states as ObjectState[],
            activatedStateID: state.annotation.annotations.activatedStateID,
            hiddenZLayers: getHiddenZLayers(state),
        }), shallowEqual);

        const screenKeyControl = (code: CameraAction, altKey: boolean, shiftKey: boolean): void => {
            canvas.keyControls(new KeyboardEvent('keydown', { code, altKey, shiftKey }));
        };

        const navigateObject = (step: number): void => {
            const filteredStates = annotations.filter(
                (state) => !state.outside && !state.hidden && !hiddenZLayers.has(state.zOrder),
            );

            if (!filteredStates.length) {
                return;
            }

            const currentIndex = filteredStates.findIndex((state) => state.clientID === activatedStateID);
            let nextIndex = currentIndex + step;

            if (nextIndex > filteredStates.length - 1) {
                nextIndex = 0;
            } else if (nextIndex < 0) {
                nextIndex = filteredStates.length - 1;
            }

            const nextState = filteredStates[nextIndex];

            if (!nextState || nextState.clientID === null || nextState.clientID === activatedStateID) {
                return;
            }

            dispatch(activateObject(nextState.clientID, null, null));
            canvas.activate(nextState.clientID);

            // Center camera on the selected object in 3D workspace
            canvas.focus(nextState.clientID);

            scrollAndExpandState(nextState, (state) => {
                dispatch(collapseObjectItems([state], false));
            });
        };

        const handlers: Record<keyof typeof componentShortcuts, (event?: KeyboardEvent) => void> = {
            TILT_UP: () => { }, // Handled by CVAT 3D Independently
            TILT_DOWN: () => { },
            ROTATE_LEFT: () => { },
            ROTATE_RIGHT: () => { },
            MOVE_UP: () => { },
            MOVE_DOWN: () => { },
            MOVE_LEFT: () => { },
            MOVE_RIGHT: () => { },
            ZOOM_IN: () => { },
            ZOOM_OUT: () => { },
            NEXT_OBJECT: (event?: KeyboardEvent) => {
                if (event) {
                    event.preventDefault();
                }
                navigateObject(1);
            },
            PREVIOUS_OBJECT: (event?: KeyboardEvent) => {
                if (event) {
                    event.preventDefault();
                }
                navigateObject(-1);
            },
        };

        function ArrowGroup(): JSX.Element {
            return (
                <div className='cvat-canvas3d-perspective-arrow-directions'>
                    <div>
                        <CVATTooltip title={normalizedKeyMap.TILT_UP} placement='topRight'>
                            <Button
                                size='small'
                                onClick={() => screenKeyControl(CameraAction.TILT_UP, false, true)}
                                className='cvat-canvas3d-perspective-arrow-directions-icons-up'
                            >
                                <ArrowUpOutlined className='cvat-canvas3d-perspective-arrow-directions-icons-color' />
                            </Button>
                        </CVATTooltip>
                    </div>
                    <div>
                        <CVATTooltip title={normalizedKeyMap.ROTATE_LEFT} placement='topRight'>
                            <Button
                                size='small'
                                onClick={() => screenKeyControl(CameraAction.ROTATE_LEFT, false, true)}
                                className='cvat-canvas3d-perspective-arrow-directions-icons-left'
                            >
                                <ArrowLeftOutlined className='cvat-canvas3d-perspective-arrow-directions-icons-color' />
                            </Button>
                        </CVATTooltip>
                        <CVATTooltip title={normalizedKeyMap.TILT_DOWN} placement='topRight'>
                            <Button
                                size='small'
                                onClick={() => screenKeyControl(CameraAction.TILT_DOWN, false, true)}
                                className='cvat-canvas3d-perspective-arrow-directions-icons-bottom'
                            >
                                <ArrowDownOutlined className='cvat-canvas3d-perspective-arrow-directions-icons-color' />
                            </Button>
                        </CVATTooltip>
                        <CVATTooltip title={normalizedKeyMap.ROTATE_RIGHT} placement='topRight'>
                            <Button
                                size='small'
                                onClick={() => screenKeyControl(CameraAction.ROTATE_RIGHT, false, true)}
                                className='cvat-canvas3d-perspective-arrow-directions-icons-right'
                            >
                                <ArrowRightOutlined className='cvat-canvas3d-perspective-arrow-directions-icons-color' />
                            </Button>
                        </CVATTooltip>
                    </div>
                </div>
            );
        }

        function ControlGroup(): JSX.Element {
            return (
                <span className='cvat-canvas3d-perspective-directions'>
                    <CVATTooltip title={normalizedKeyMap.MOVE_UP} placement='topLeft'>
                        <Button
                            size='small'
                            onClick={() => screenKeyControl(CameraAction.MOVE_UP, true, false)}
                            className='cvat-canvas3d-perspective-directions-icon cvat-canvas3d-perspective-shift-down'
                        >
                            U
                        </Button>
                    </CVATTooltip>
                    <CVATTooltip title={normalizedKeyMap.ZOOM_IN} placement='topLeft'>
                        <Button
                            size='small'
                            onClick={() => screenKeyControl(CameraAction.ZOOM_IN, true, false)}
                            className='cvat-canvas3d-perspective-directions-icon cvat-canvas3d-perspective-zoom-in'
                        >
                            I
                        </Button>
                    </CVATTooltip>
                    <CVATTooltip title={normalizedKeyMap.MOVE_DOWN} placement='topLeft'>
                        <Button
                            size='small'
                            onClick={() => screenKeyControl(CameraAction.MOVE_DOWN, true, false)}
                            className='cvat-canvas3d-perspective-directions-icon cvat-canvas3d-perspective-shift-up'
                        >
                            O
                        </Button>
                    </CVATTooltip>
                    <br />
                    <CVATTooltip title={normalizedKeyMap.MOVE_LEFT} placement='topLeft'>
                        <Button
                            size='small'
                            onClick={() => screenKeyControl(CameraAction.MOVE_LEFT, true, false)}
                            className='cvat-canvas3d-perspective-directions-icon cvat-canvas3d-perspective-shift-left'
                        >
                            J
                        </Button>
                    </CVATTooltip>
                    <CVATTooltip title={normalizedKeyMap.ZOOM_OUT} placement='topLeft'>
                        <Button
                            size='small'
                            onClick={() => screenKeyControl(CameraAction.ZOOM_OUT, true, false)}
                            className='cvat-canvas3d-perspective-directions-icon cvat-canvas3d-perspective-zoom-out'
                        >
                            K
                        </Button>
                    </CVATTooltip>
                    <CVATTooltip title={normalizedKeyMap.MOVE_RIGHT} placement='topLeft'>
                        <Button
                            size='small'
                            onClick={() => screenKeyControl(CameraAction.MOVE_RIGHT, true, false)}
                            className='cvat-canvas3d-perspective-directions-icon cvat-canvas3d-perspective-shift-right'
                        >
                            L
                        </Button>
                    </CVATTooltip>
                </span>
            );
        }

        useEffect(() => {
            if (ref.current) {
                ref.current.appendChild(canvas.html().perspective);
            }
        }, []);

        return (
            <div className='cvat-canvas3d-perspective'>
                {!canvasIsReady && <Spinner />}
                <div
                    className='cvat-canvas-container cvat-canvas-container-overflow'
                    ref={ref}
                />
                <GlobalHotKeys handlers={handlers} keyMap={subKeyMap(componentShortcuts, keyMap)} />
                <ArrowGroup />
                <ControlGroup />
            </div>
        );
    },
);

export const TopViewComponent = React.memo(
    (): JSX.Element => {
        const ref = useRef<HTMLDivElement>(null);
        const { canvas, canvasIsReady } = useSelector((state: CombinedState) => ({
            canvas: state.annotation.canvas.instance as Canvas3d,
            canvasIsReady: state.annotation.canvas.ready,
        }), shallowEqual);

        useEffect(() => {
            if (ref.current) {
                ref.current.appendChild(canvas.html().top);
            }
        }, []);

        return (
            <div className='cvat-canvas3d-orthographic-view cvat-canvas3d-topview'>
                {!canvasIsReady && <Spinner />}
                <div className='cvat-canvas3d-header'>Top</div>
                <div
                    className='cvat-canvas3d-fullsize'
                    ref={ref}
                />
            </div>
        );
    },
);

export const SideViewComponent = React.memo(
    (): JSX.Element => {
        const ref = useRef<HTMLDivElement>(null);
        const { canvas, canvasIsReady } = useSelector((state: CombinedState) => ({
            canvas: state.annotation.canvas.instance as Canvas3d,
            canvasIsReady: state.annotation.canvas.ready,
        }), shallowEqual);

        useEffect(() => {
            if (ref.current) {
                ref.current.appendChild(canvas.html().side);
            }
        }, []);

        return (
            <div className='cvat-canvas3d-orthographic-view cvat-canvas3d-sideview'>
                {!canvasIsReady && <Spinner />}
                <div className='cvat-canvas3d-header'>Side</div>
                <div
                    className='cvat-canvas3d-fullsize'
                    ref={ref}
                />
            </div>
        );
    },
);

export const FrontViewComponent = React.memo(
    (): JSX.Element => {
        const ref = useRef<HTMLDivElement>(null);
        const { canvas, canvasIsReady } = useSelector((state: CombinedState) => ({
            canvas: state.annotation.canvas.instance as Canvas3d,
            canvasIsReady: state.annotation.canvas.ready,
        }), shallowEqual);

        useEffect(() => {
            if (ref.current) {
                ref.current.appendChild(canvas.html().front);
            }
        }, []);

        return (
            <div className='cvat-canvas3d-orthographic-view cvat-canvas3d-frontview'>
                {!canvasIsReady && <Spinner />}
                <div className='cvat-canvas3d-header'>Front</div>
                <div
                    className='cvat-canvas3d-fullsize'
                    ref={ref}
                />
            </div>
        );
    },
);

const Canvas3DWrapperComponent = React.memo((props: Props): null => {
    const animateId = useRef(0);
    // N1-01C (event log for the user study): an auto cuboid proposal is shown and not yet accepted / cancelled
    const autoCuboidPending = useRef(false);
    const batchSummaryShown = useRef(false);

    const {
        opacity,
        outlined,
        outlineColor,
        orientationVisibility,
        controlPointsSize,
        focusedObjectPadding,
        selectedOpacity,
        colorBy,
        contextMenuVisibility,
        frameData,
        annotations,
        hiddenZLayers,
        frame,
        jobInstance,
        activeLabelID,
        activatedStateID,
        resetZoom,
        activeObjectType,
        onResetCanvas,
        onSetupCanvas,
        updateActiveControl,
        onCreateAnnotations,
        onMergeAnnotations,
        onSplitAnnotations,
        onGroupAnnotations,
        onGetDataFailed,
        onCanvasErrorOccurred,
        onActivateObject,
        onUpdateContextMenu,
    } = props;

    const { canvasInstance } = props as { canvasInstance: Canvas3d };

    const onCanvasSetup = (): void => {
        onSetupCanvas();
    };

    const onCanvasDragStart = (): void => {
        updateActiveControl(ActiveControl.DRAG_CANVAS);
    };

    const onCanvasDragDone = (): void => {
        updateActiveControl(ActiveControl.CURSOR);
    };

    const onCanvasErrorOccurrence = useCallback((event: any): void => {
        const { exception, domain } = event.detail;
        if (domain === 'data fetching') {
            onGetDataFailed(exception);
        } else {
            onCanvasErrorOccurred(exception);
        }
    }, [onGetDataFailed, onCanvasErrorOccurred]);

    const animateCanvas = (): void => {
        canvasInstance.render();
        animateId.current = requestAnimationFrame(animateCanvas);
    };

    const updateCanvas = (): void => {
        if (frameData !== null) {
            canvasInstance.setup(
                frameData,
                annotations.filter((state) => (
                    state.objectType !== ObjectType.TAG && !hiddenZLayers.has(state.zOrder)
                )),
            );
        }
    };

    const onCanvasCancel = (): void => {
        if (autoCuboidPending.current) {
            // N1-01C: a shown proposal was discarded (Esc or leaving the mode) without being accepted
            autoCuboidPending.current = false;
            jobInstance.logger.log(EventScope.debugInfo, {
                obj_name: 'auto_cuboid_proposal',
                obj_val: 'cancel',
                frame,
            });
        }
        // N1-01C F9: a review stopped midway keeps its summary (accepted / skipped) on screen
        if (!batchSummaryShown.current) message.destroy('cvat-auto-cuboid-status');
        batchSummaryShown.current = false;
        onResetCanvas();
    };

    const onCanvasShapeDrawn = (event: any): void => {
        if (!event.detail.continue) {
            updateActiveControl(ActiveControl.CURSOR);
        }

        const { state, duration, autoCuboid } = event.detail;
        if (autoCuboid) {
            // N1-01C: the proposal was accepted, its "Enter to accept" status is outdated
            message.destroy('cvat-auto-cuboid-status');
        }
        autoCuboidPending.current = false;
        // N1-01C F-10: Auto (click) as a track: the proposal on a track becomes a keyframe of that track
        const target = autoCuboid && !autoCuboid.batch && activeObjectType === ObjectType.TRACK ?
            autoTrackTargetOf(state.points, autoCuboid.labelName) : null;
        if (target) {
            const { onUpdateAnnotations } = props;
            jobInstance.logger.log(EventScope.debugInfo, {
                obj_name: 'auto_cuboid_proposal',
                obj_val: 'track_keyframe',
                source: autoCuboid.source ?? 'geometric',
                reason: target.reason,
                obj_id: target.state.clientID,
                server_id: target.state.serverID ?? null,
                label: target.state.label?.name ?? null,
                confidence: autoCuboid.confidence ?? null,
                quarterTurns: autoCuboid.manualQuarterTurns ?? 0,
                from: [...target.state.points],
                to: target.points,
                duration,
                frame,
            });
            autoTrackKeyframeDone(target.state.clientID);
            target.state.points = target.points;
            if (target.state.outside) target.state.outside = false;
            onUpdateAnnotations([target.state]);
            return;
        }
        const isDrawnFromScratch = !state.label;
        if (isDrawnFromScratch) {
            jobInstance.logger.log(EventScope.drawObject, {
                count: 1,
                duration,
                ...(autoCuboid ? {
                    autoCuboid: autoCuboid.confidence,
                    autoCuboidSource: autoCuboid.source ?? 'geometric',
                    ...(autoCuboid.batch ? { autoCuboidBatch: autoCuboid.batch.index } : {}),
                } : {}),
                // N1-01C: the drawn points link this event to the later edits of the same object (their "from")
                ...(Array.isArray(state.points) ? { points: [...state.points] } : {}),
                frame,
            });
        } else {
            jobInstance.logger.log(EventScope.pasteObject, { count: 1, duration });
        }

        state.objectType = state.objectType || activeObjectType;
        // N1-01C F-8: a reviewed detector box is a shape (Shift+A) or a track (Shift+T)
        if (autoCuboid?.batch) state.objectType = currentReviewObjectType();
        // N1-01C: an accepted detector box of another class gets the label of that class (if the job has it);
        // the selected label stays for the next objects
        const detectorLabel = autoCuboid?.source === 'detector' && autoCuboid.warnings?.includes('detector_other_class') ?
            findLabelForClass(jobInstance.labels, autoCuboid.detector?.label ?? '') : null;
        // N1-01C F9: a reviewed detector box gets the job label of its class (chosen when the review started)
        const batchLabel = autoCuboid?.batch ?
            jobInstance.labels.find((label: any) => label.name === autoCuboid.labelName) ?? null : null;
        state.label = state.label || batchLabel || detectorLabel ||
            jobInstance.labels.filter((label: any) => label.id === activeLabelID)[0];
        state.occluded = state.occluded || false;
        state.frame = frame;
        state.zOrder = 0;
        const objectState = new cvat.classes.ObjectState(state);
        onCreateAnnotations([objectState]);
    };

    // N1-01C F-10: the track that gets an Auto (click) proposal as its keyframe (Create as: Track), null: a new track
    const autoTrackTargetOf = (points: unknown, labelName?: string): AutoTrackTarget | null => {
        if (!Array.isArray(points)) return null;
        const name = labelName ?? jobInstance.labels.find((label: any) => label.id === activeLabelID)?.name ?? '';
        return findAutoTrackTarget(points, name, annotations, frame);
    };

    // N1-01C: status of the auto cuboid estimation
    const onCanvasAutoCuboid = (event: CustomEvent): void => {
        const detail = event.detail || {};
        const statusKey = 'cvat-auto-cuboid-status';
        // N1-01C F-3: the detector box proposed as a replacement of a cuboid (U): shown, turned, discarded
        if (detail.trigger === 'replace_cancel') {
            jobInstance.logger.log(EventScope.debugInfo, {
                obj_name: 'auto_cuboid_proposal',
                obj_val: 'cancel',
                source: 'replace',
                reason: detail.reason ?? null,
                obj_id: detail.clientID ?? null,
                label: detail.labelName ?? null,
                frame,
            });
            message.destroy(statusKey);
            return;
        }
        if (detail.replace) {
            jobInstance.logger.log(EventScope.debugInfo, {
                obj_name: 'auto_cuboid_proposal',
                obj_val: detail.trigger,
                ...(detail.trigger === 'turn' ? { source: 'replace' } : {}),
                confidence: detail.confidence,
                label: detail.labelName ?? null,
                obj_id: detail.clientID ?? null,
                score: detail.detector?.score ?? null,
                quarterTurns: detail.manualQuarterTurns ?? 0,
                from: detail.from ?? null,
                points: detail.points ?? null,
                frame,
            });
            const yawDeg = typeof detail.yaw === 'number' ? ((detail.yaw * 180) / Math.PI).toFixed(1) : '?';
            const d = detail.dimensions || {};
            const size = [d.length, d.width, d.height]
                .map((v: number) => (typeof v === 'number' ? v.toFixed(2) : '?')).join(' x ');
            const turned = detail.manualQuarterTurns ? `, turned ${detail.manualQuarterTurns * 90}° by hand` : '';
            // N1-01C F-8: a track update of Review detections (a new keyframe of the selected track)
            const trackUpdate = currentTrackUpdate();
            if (trackUpdate) {
                message.info({
                    key: statusKey,
                    duration: 0,
                    // N1-01C B4: short status, the keys at the end in the same order everywhere
                    content: `${trackUpdate} · ${size} m${turned}   —   Enter keyframe · Esc skip · Y turn`,
                });
                return;
            }
            message.info({
                key: statusKey,
                duration: 0,
                content: `Snap · ${detail.detector?.label ?? 'box'} ` +
                    `${typeof detail.detector?.score === 'number' ? detail.detector.score.toFixed(2) : '?'} · ` +
                    `${size} m · yaw ${yawDeg}°${turned}   —   Enter replace · Esc keep · Y turn`,
            });
            return;
        }
        // N1-01C F-5: Shift+Esc in the review: the last skipped box shown again
        if (detail.trigger === 'batch_back') {
            if (detail.status === 'nothing_skipped') {
                message.info({
                    key: statusKey, content: 'Review detections: no skipped box to go back to', duration: 2,
                });
                return;
            }
            jobInstance.logger.log(EventScope.debugInfo, {
                obj_name: 'auto_cuboid_proposal',
                obj_val: 'batch_back',
                label: detail.labelName ?? null,
                batchIndex: detail.batch?.index ?? null,
                score: detail.score ?? null,
                frame,
            });
            return;
        }
        // N1-01C F9: review of the detector boxes: skipped box, end of the review
        if (detail.trigger === 'batch_skip') {
            jobInstance.logger.log(EventScope.debugInfo, {
                obj_name: 'auto_cuboid_proposal',
                obj_val: 'cancel',
                source: 'batch',
                reason: 'skipped',
                label: detail.labelName ?? null,
                batchIndex: detail.batch?.index ?? null,
                score: detail.detector?.score ?? null,
                duration: detail.duration ?? null,
                points: detail.points ?? null,
                frame,
            });
            return;
        }
        if (detail.trigger === 'batch_done') {
            const b = detail.batch || {};
            // the review logged its own end: the shown box is not a separately cancelled proposal
            autoCuboidPending.current = false;
            jobInstance.logger.log(EventScope.debugInfo, {
                obj_name: 'auto_cuboid_proposal',
                obj_val: 'batch_done',
                reason: detail.reason,
                total: b.total ?? null,
                accepted: b.accepted ?? null,
                skipped: b.skipped ?? null,
                unseen: b.unseen ?? null,
                frame,
            });
            const summaryText = `Review detections: ${b.accepted} accepted, ${b.skipped} skipped` +
                `${b.unseen ? `, ${b.unseen} not reviewed` : ''} of ${b.total}`;
            if (detail.reason === 'done') {
                // all boxes seen: back to the cursor (as Esc would do outside the review)
                canvasInstance.cancel();
                message.success({ key: statusKey, content: `${summaryText}. Save to keep the accepted cuboids.`, duration: 6 });
            } else {
                batchSummaryShown.current = detail.reason === 'cancelled';
                message.info({ key: statusKey, content: summaryText, duration: 6 });
            }
            return;
        }
        if (detail.status === 'detecting') {
            // N1-01C: start of a detector request, the next 'click' proposal ends it (machine waiting time)
            jobInstance.logger.log(EventScope.debugInfo, {
                obj_name: 'auto_cuboid_proposal',
                obj_val: 'detecting',
                label: detail.labelName ?? null,
                frame,
            });
        } else if (detail.trigger === 'click' || detail.trigger === 'turn' || detail.trigger === 'batch') {
            // N1-01C: every proposal (click) and every manual turn (Y / Shift+Y) goes to the event log
            autoCuboidPending.current = Array.isArray(detail.points);
            jobInstance.logger.log(EventScope.debugInfo, {
                obj_name: 'auto_cuboid_proposal',
                obj_val: detail.trigger,
                status: detail.status,
                confidence: detail.confidence,
                source: detail.source ?? 'geometric',
                label: detail.labelName ?? null,
                clusterSize: detail.clusterSize ?? null,
                quarterTurns: detail.manualQuarterTurns ?? 0,
                warnings: detail.warnings ?? [],
                ...(detail.batch ? {
                    batchIndex: detail.batch.index,
                    batchTotal: detail.batch.total,
                    headingFromPrevious: !!detail.batch.headingFromPrevious,
                } : {}),
                points: detail.points ?? null,
                frame,
            });
        }
        const key = 'cvat-auto-cuboid-status';
        const warnings: string[] = detail.warnings || [];
        const notes: string[] = [];
        if (warnings.includes('heading_ambiguous')) notes.push('front/back (±180°) not determined');
        if (warnings.includes('yaw_undefined_symmetric')) notes.push('yaw undefined for this class');
        if (warnings.includes('yaw_undefined_few_points') || warnings.includes('few_points')) {
            notes.push('too few points: class size at the click, yaw not estimated');
        }
        if (warnings.includes('yaw_low_agreement')) notes.push('yaw is unreliable');
        if (warnings.includes('possible_merge')) notes.push('points may belong to several objects');
        if (warnings.includes('merged_fragments')) notes.push('object assembled from fragments');
        if (warnings.includes('single_face')) notes.push('only one side visible');
        if (warnings.includes('partial_view')) notes.push('object partly hidden, check its position');
        if (warnings.includes('no_ground')) notes.push('ground not found');
        if (warnings.includes('larger_than_prior')) notes.push('object larger than the class size');
        if (warnings.includes('detector_other_class')) {
            const matched = findLabelForClass(jobInstance.labels, detail.detector?.label ?? '');
            notes.push(matched ?
                `detector class: ${detail.detector?.label}, label will be "${matched.name}"` :
                `detector class: ${detail.detector?.label}, no such label: keeps "${detail.labelName}"`);
        }
        if (warnings.includes('detector_no_box')) notes.push('no detector box here, geometric estimate');
        if (warnings.includes('detector_unavailable')) notes.push('detector unavailable, geometric estimate');
        if (detail.heading?.mode === 'axis') notes.push('heading: axis only');
        if (detail.heading?.mode === 'fixed') notes.push('heading: none, yaw 0');
        if (detail.manualQuarterTurns) notes.push(`turned ${detail.manualQuarterTurns * 90}° by hand`);
        if (detail.batch?.headingFromPrevious) notes.push('heading turned to match the previous frame');
        // N1-01C F-10: Create as Track: what Enter will do
        if (!detail.batch && activeObjectType === ObjectType.TRACK && Array.isArray(detail.points)) {
            const target = autoTrackTargetOf(detail.points, detail.labelName);
            if (!target) {
                notes.push('Enter: new track');
            } else {
                const id = target.state.serverID ? `#${target.state.serverID}` : `(object ${target.state.clientID})`;
                notes.push(`Enter: keyframe of ${target.reason === 'selected' ? 'the selected ' : ''}track ` +
                    `${target.state.label?.name ?? ''} ${id}, track size kept`);
                if (target.oppositeHeading) notes.push('points the other way than the track, Y to turn');
            }
        }
        const yawDeg = typeof detail.yaw === 'number' ? ((detail.yaw * 180) / Math.PI).toFixed(1) : '?';
        const head = detail.source === 'detector' ?
            `${detail.labelName ?? 'Object'}: detector box (score ${detail.detector.score.toFixed(2)}), yaw ${yawDeg}°` :
            `${detail.labelName ?? 'Object'}: ${detail.clusterSize} pts, yaw ${yawDeg}°`;
        const tail = notes.length ? ` (${notes.join('; ')})` : '';

        if (detail.status === 'detecting') {
            message.loading({ key, content: 'Auto cuboid: running the 3D detector on this frame...', duration: 0 });
        } else if (detail.status === 'no_point') {
            message.error({ key, content: 'Auto cuboid: no point at the click position, click on the object points' });
        } else if (detail.status === 'ground_click') {
            message.warning({ key, content: 'Auto cuboid: the click is on the ground, click on the object' });
        } else if (detail.batch) {
            // N1-01C B4: short status: position, box, notes, then the keys
            const pos = Array.isArray(detail.points) ?
                ` · ${Math.hypot(detail.points[0], detail.points[1]).toFixed(1)} m` : '';
            const score = typeof detail.detector?.score === 'number' ? ` ${detail.detector.score.toFixed(2)}` : '';
            message.info({
                key,
                content: `Review ${detail.batch.index + 1}/${detail.batch.total} · ${detail.labelName ?? 'object'}` +
                    `${score}${pos} · yaw ${yawDeg}°${notes.length ? ` · ${notes.join('; ')}` : ''}` +
                    '   —   Enter accept · Esc skip · Shift+Esc back · Y turn',
                duration: 0,
            });
        } else if (detail.confidence === 'low') {
            message.warning({
                key,
                content: `Low confidence. ${head}${tail}. Check and adjust before accepting (Enter). Y: turn 180°`,
            });
        } else {
            message.success({
                key,
                content: `${detail.confidence === 'high' ? 'High' : 'Medium'} confidence. ${head}${tail}. ` +
                    'Y: turn 180°, Enter: accept',
            });
        }
    };

    const onCanvasClick = (e: MouseEvent): void => {
        if (contextMenuVisibility) {
            onUpdateContextMenu(false, e.clientX, e.clientY, ContextMenuType.CANVAS_SHAPE);
        }
    };

    const initialSetup = (): void => {
        const canvasInstanceDOM = canvasInstance.html() as ViewsDOM;
        canvasInstanceDOM.perspective.addEventListener('canvas.setup', () => {
            canvasInstance.fit();
        }, { once: true });
        canvasInstanceDOM.perspective.addEventListener('canvas.setup', onCanvasSetup);
        canvasInstanceDOM.perspective.addEventListener('canvas.canceled', onCanvasCancel);
        canvasInstanceDOM.perspective.addEventListener('canvas.dragstart', onCanvasDragStart);
        canvasInstanceDOM.perspective.addEventListener('canvas.dragstop', onCanvasDragDone);
    };

    const keyControlsKeyDown = (key: KeyboardEvent): void => {
        canvasInstance.keyControls(key);
    };

    const keyControlsKeyUp = (key: KeyboardEvent): void => {
        if (key.code === 'ControlLeft') {
            canvasInstance.keyControls(key);
        }
    };

    const onCanvasShapeSelected = (event: any): void => {
        const { clientID } = event.detail;
        onActivateObject(clientID);
        canvasInstance.activate(clientID);
    };

    const onCanvasShapeClicked = (event: CustomEvent<{ clientID: number | null }>): void => {
        const { onExpandObject } = props;
        const { clientID } = event.detail;

        if (clientID === null) {
            return;
        }

        const objectState = annotations.find((state) => state.clientID === clientID);

        if (!objectState) {
            return;
        }

        scrollAndExpandState(objectState, onExpandObject);
    };

    const onCanvasEditDone = (event: any): void => {
        const { onUpdateAnnotations } = props;
        const { state, points, replace } = event.detail;
        if (replace) {
            // N1-01C F-3: the detector box replaced the cuboid (Enter): accepted proposal, status message outdated
            message.destroy('cvat-auto-cuboid-status');
            jobInstance.logger.log(EventScope.debugInfo, {
                obj_name: 'auto_cuboid_proposal',
                obj_val: 'accept',
                source: 'replace',
                obj_id: state.clientID,
                label: replace.labelName ?? null,
                score: replace.detector?.score ?? null,
                quarterTurns: replace.manualQuarterTurns ?? 0,
                duration: replace.duration ?? null,
                frame,
            });
        }
        // N1-01C (event log for the user study): one event per edit of a cuboid in the 3D views,
        // classified by what changed (position, rotation, size); "from" / "to" link the edits of one object
        const previous: number[] = Array.isArray(state.points) ? [...state.points] : [];
        const changed = (first: number, last: number): boolean => {
            for (let i = first; i <= last; i++) {
                if (Math.abs((previous[i] ?? 0) - (points[i] ?? 0)) > 1e-6) return true;
            }
            return false;
        };
        const kinds = [
            ...(changed(0, 2) ? ['move'] : []),
            ...(changed(3, 5) ? ['rotate'] : []),
            ...(changed(6, 8) ? ['resize'] : []),
        ];
        if (kinds.length) {
            jobInstance.logger.log(kinds.length === 1 && kinds[0] === 'move' ?
                EventScope.dragObject : EventScope.resizeObject, {
                obj_name: 'cuboid3d',
                obj_id: state.clientID,
                server_id: state.serverID ?? null,
                kinds,
                from: previous,
                to: [...points],
                frame: state.frame,
            });
        }
        state.points = points;
        onUpdateAnnotations([state]);
    };

    useEffect(() => {
        const canvasInstanceDOM = canvasInstance.html();

        document.addEventListener('keydown', keyControlsKeyDown);
        document.addEventListener('keyup', keyControlsKeyUp);

        initialSetup();
        updateCanvas();
        animateCanvas();

        return () => {
            canvasInstanceDOM.perspective.removeEventListener('canvas.setup', onCanvasSetup);
            canvasInstanceDOM.perspective.removeEventListener('canvas.canceled', onCanvasCancel);
            canvasInstanceDOM.perspective.removeEventListener('canvas.dragstart', onCanvasDragStart);
            canvasInstanceDOM.perspective.removeEventListener('canvas.dragstop', onCanvasDragDone);
            document.removeEventListener('keydown', keyControlsKeyDown);
            document.removeEventListener('keyup', keyControlsKeyUp);
            cancelAnimationFrame(animateId.current);
        };
    }, []);

    useEffect(() => {
        const canvasInstanceDOM = canvasInstance.html();
        canvasInstanceDOM.perspective.addEventListener('canvas.error', onCanvasErrorOccurrence);

        return () => {
            canvasInstanceDOM.perspective.removeEventListener('canvas.error', onCanvasErrorOccurrence);
        };
    }, [onCanvasErrorOccurrence, canvasInstance]);

    useEffect(() => {
        canvasInstance.activate(activatedStateID);
    }, [activatedStateID]);

    // N1-01C: the shown frame and the next one are detected in advance (job opened, frame changed),
    // once the 3D detector has been used in this browser
    useEffect(() => {
        prefetchDetections(jobInstance, frame);
    }, [frame, jobInstance]);

    useEffect(() => {
        let listener: EventListener | null = null;
        if (resetZoom) {
            listener = () => canvasInstance.fit();
            canvasInstance.html().perspective.addEventListener('canvas.setup', listener);
        }

        return () => {
            if (listener) {
                canvasInstance.html().perspective.removeEventListener('canvas.setup', listener);
            }
        };
    }, [resetZoom]);

    const onContextMenu = (event: any): void => {
        onActivateObject(event.detail.clientID);
        onUpdateContextMenu(
            event.detail.clientID !== null,
            event.detail.clientX,
            event.detail.clientY,
            ContextMenuType.CANVAS_SHAPE,
        );
    };

    const onCanvasObjectsGrouped = (event: CustomEvent<{ states: ObjectState[] }>): void => {
        const { states } = event.detail;
        updateActiveControl(ActiveControl.CURSOR);
        onGroupAnnotations(states);
    };

    const onCanvasObjectsMerged = (event: CustomEvent<{ states: ObjectState[] }>): void => {
        const { states } = event.detail;
        onMergeAnnotations(states);
    };

    const onCanvasTrackSplitted = (event: CustomEvent<{ state: ObjectState }>): void => {
        const { state } = event.detail;
        onSplitAnnotations(state);
    };

    const onCanvasDoubleClicked = (event: CustomEvent<{ clientID: number | null }>): void => {
        const { clientID } = event.detail;

        if (clientID === null) {
            return;
        }

        onActivateObject(clientID);
        canvasInstance.activate(clientID);

        if (contextMenuVisibility) {
            onUpdateContextMenu(false, 0, 0, ContextMenuType.CANVAS_SHAPE);
        }
    };

    useEffect(() => {
        canvasInstance.configure({
            colorBy,
            shapeOpacity: opacity,
            selectedShapeOpacity: selectedOpacity,
            orientationVisibility,
            outlinedBorders: outlined ? outlineColor : false,
            controlPointsSize,
            focusedObjectPadding,
            pointColorMode: getPointColorMode(),
        });
    }, [
        opacity, outlined, outlineColor,
        selectedOpacity, colorBy, focusedObjectPadding,
        orientationVisibility, controlPointsSize,

    ]);

    useEffect(() => {
        const canvasInstanceDOM = canvasInstance.html() as ViewsDOM;
        updateCanvas();
        canvasInstanceDOM.perspective.addEventListener('canvas.drawn', onCanvasShapeDrawn);
        canvasInstanceDOM.perspective.addEventListener('canvas.selected', onCanvasShapeSelected);
        canvasInstanceDOM.perspective.addEventListener('canvas.clicked', onCanvasShapeClicked as EventListener);
        canvasInstanceDOM.perspective.addEventListener('canvas.edited', onCanvasEditDone);
        canvasInstanceDOM.perspective.addEventListener('canvas.contextmenu', onContextMenu);
        canvasInstanceDOM.perspective.addEventListener('click', onCanvasClick);
        canvasInstanceDOM.perspective.addEventListener('canvas.grouped', onCanvasObjectsGrouped as EventListener);
        canvasInstanceDOM.perspective.addEventListener('canvas.merged', onCanvasObjectsMerged as EventListener);
        canvasInstanceDOM.perspective.addEventListener('canvas.splitted', onCanvasTrackSplitted as EventListener);
        canvasInstanceDOM.perspective.addEventListener('canvas.doubleclicked', onCanvasDoubleClicked as EventListener);
        canvasInstanceDOM.perspective.addEventListener('canvas.autocuboid', onCanvasAutoCuboid as EventListener);

        return () => {
            canvasInstanceDOM.perspective.removeEventListener('canvas.drawn', onCanvasShapeDrawn);
            canvasInstanceDOM.perspective.removeEventListener('canvas.selected', onCanvasShapeSelected);
            canvasInstanceDOM.perspective.removeEventListener('canvas.clicked', onCanvasShapeClicked as EventListener);
            canvasInstanceDOM.perspective.removeEventListener('canvas.edited', onCanvasEditDone);
            canvasInstanceDOM.perspective.removeEventListener('canvas.contextmenu', onContextMenu);
            canvasInstanceDOM.perspective.removeEventListener('click', onCanvasClick);
            canvasInstanceDOM.perspective.removeEventListener('canvas.grouped', onCanvasObjectsGrouped as EventListener);
            canvasInstanceDOM.perspective.removeEventListener('canvas.merged', onCanvasObjectsMerged as EventListener);
            canvasInstanceDOM.perspective.removeEventListener('canvas.splitted', onCanvasTrackSplitted as EventListener);
            canvasInstanceDOM.perspective.removeEventListener('canvas.doubleclicked', onCanvasDoubleClicked as EventListener);
            canvasInstanceDOM.perspective.removeEventListener('canvas.autocuboid', onCanvasAutoCuboid as EventListener);
        };
    }, [frameData, annotations, hiddenZLayers, activeLabelID, contextMenuVisibility, activeObjectType]);

    return null;
});

export default connect(mapStateToProps, mapDispatchToProps)(Canvas3DWrapperComponent);
