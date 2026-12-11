// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

// N1-01C: settings block of the "Draw cuboid" popover in 3D workspace:
// class size prior (editable), profile, size mode and the "Auto (click)" button.

import React, { useState } from 'react';
import { Row, Col } from 'antd/lib/grid';
import Button from 'antd/lib/button';
import InputNumber from 'antd/lib/input-number';
import Radio from 'antd/lib/radio';
import Select from 'antd/lib/select';
import Switch from 'antd/lib/switch';
import Text from 'antd/lib/typography/Text';

import CVATTooltip from 'components/common/cvat-tooltip';
import {
    DIMENSION_PRIOR_PROFILES, CuboidDimensions, resolvePrior, setOverride, setProfileId,
    isAdaptiveSize, setAdaptiveSize, resolveHeadingMode, setHeadingMode, getFrontAxis, setFrontAxis,
    HeadingMode, FrontAxis, getAutoObjectKind, setAutoObjectKind, AutoObjectKind,
} from 'utils/auto-cuboid-priors';
import { getDetectorSettings, setDetectorSettings } from 'utils/auto-cuboid-detector';

interface Props {
    labelName: string | null;
    onDrawAuto(): void;
    // N1-01C F-8: shape: new boxes as shapes (Shift+A); track: keyframes of the tracks, new boxes as tracks (Shift+T)
    onReviewDetections?(mode: 'shape' | 'track'): void;
}

const HEADING_OPTIONS: { value: HeadingMode; label: string }[] = [
    { value: 'directed', label: 'Front / back' },
    { value: 'axis', label: 'Axis only' },
    { value: 'fixed', label: 'None (yaw 0)' },
];

const FRONT_AXIS_OPTIONS: { value: FrontAxis; label: string }[] = [
    { value: 0, label: '+X (red)' },
    { value: 1, label: '+Y (green)' },
    { value: 2, label: '-X' },
    { value: 3, label: '-Y' },
];

const SOURCE_TEXT = {
    override: 'custom size (saved in this browser)',
    profile: 'profile value',
    fallback: 'class not in profile: 1×1×1 m, please set the size',
};

function AutoCuboidSettings(props: Props): JSX.Element {
    const { labelName, onDrawAuto, onReviewDetections } = props;
    // storage is the single source of truth; bump to re-read it after a change
    const [, setVersion] = useState(0);
    const refresh = (): void => setVersion((v) => v + 1);

    const prior = labelName ? resolvePrior(labelName) : null;
    const adaptive = isAdaptiveSize();
    const detector = getDetectorSettings();
    const heading = labelName ? resolveHeadingMode(labelName) : null;
    const frontAxis = getFrontAxis();
    const autoAs = getAutoObjectKind();

    const onChangeDimension = (key: keyof CuboidDimensions, value: number | string | null): void => {
        if (!labelName || !prior || value === null || !Number.isFinite(+value) || +value <= 0) return;
        setOverride(labelName, { ...prior.dimensions, [key]: +value });
        refresh();
    };

    let sourceText = '';
    if (prior) {
        sourceText = SOURCE_TEXT[prior.source];
        if (prior.source === 'profile') {
            sourceText = prior.verified ?
                `measured mean${prior.samples ? `, n=${prior.samples}` : ''}` :
                'provisional, not verified on data';
        }
    }

    return (
        <div className='cvat-auto-cuboid-settings'>
            <Row justify='start' style={{ marginTop: 8 }}>
                <Col>
                    <Text className='cvat-text-color' strong>Auto cuboid (click object)</Text>
                </Col>
            </Row>
            <Row justify='space-between' align='middle'>
                <Col span={8}>
                    <Text className='cvat-text-color'>Profile</Text>
                </Col>
                <Col span={16}>
                    <Select
                        size='small'
                        style={{ width: '100%' }}
                        className='cvat-auto-cuboid-profile'
                        value={prior?.profile.id}
                        getPopupContainer={(trigger: HTMLElement) => trigger.parentElement as HTMLElement}
                        onChange={(value: string) => { setProfileId(value); refresh(); }}
                        options={DIMENSION_PRIOR_PROFILES.map((profile) => ({
                            value: profile.id, label: profile.name,
                        }))}
                    />
                </Col>
            </Row>
            {prior && (
                <>
                    <Row justify='space-between' align='middle' gutter={4}>
                        {(['length', 'width', 'height'] as (keyof CuboidDimensions)[]).map((key) => (
                            <Col span={8} key={key}>
                                <CVATTooltip title={`${key} (m)${key === 'length' ? ', along the heading' : ''}`}>
                                    <InputNumber
                                        size='small'
                                        className={`cvat-auto-cuboid-${key}`}
                                        style={{ width: '100%' }}
                                        min={0.05}
                                        max={50}
                                        step={0.05}
                                        precision={2}
                                        prefix={key[0].toUpperCase()}
                                        value={prior.dimensions[key]}
                                        onChange={(value) => onChangeDimension(key, value)}
                                    />
                                </CVATTooltip>
                            </Col>
                        ))}
                    </Row>
                    <Row justify='space-between' align='middle'>
                        <Col>
                            <Text type={prior.source === 'fallback' ? 'danger' : 'secondary'} style={{ fontSize: 12 }}>
                                {`${prior.className}: ${sourceText}`}
                            </Text>
                        </Col>
                        {prior.source === 'override' && (
                            <Col>
                                <Button
                                    size='small'
                                    type='link'
                                    onClick={() => { setOverride(labelName as string, null); refresh(); }}
                                >
                                    Reset
                                </Button>
                            </Col>
                        )}
                    </Row>
                </>
            )}
            {heading && (
                <CVATTooltip
                    title={'Heading of this class. Front / back: the front axis points to the object front ' +
                        '(vehicles, people). Axis only: the direction along the object is enough (barrier). ' +
                        'None: yaw is set to 0 (traffic cone). While a proposal is shown: Y turns it by 180°, ' +
                        'Shift+Y by 90°.'}
                >
                    <Row justify='space-between' align='middle'>
                        <Col span={8}>
                            <Text className='cvat-text-color'>Heading</Text>
                        </Col>
                        <Col span={16}>
                            <Select
                                size='small'
                                style={{ width: '100%' }}
                                className='cvat-auto-cuboid-heading'
                                value={heading.mode}
                                getPopupContainer={(trigger: HTMLElement) => trigger.parentElement as HTMLElement}
                                onChange={(value: HeadingMode) => {
                                    setHeadingMode(labelName as string, value);
                                    refresh();
                                }}
                                options={HEADING_OPTIONS}
                            />
                        </Col>
                    </Row>
                </CVATTooltip>
            )}
            <CVATTooltip
                title={'Local axis of the cuboid that points to the object front (for all classes). ' +
                    'nuScenes / KITTI LiDAR: +X. Change it only if the annotation guideline uses another axis.'}
            >
                <Row justify='space-between' align='middle'>
                    <Col span={8}>
                        <Text className='cvat-text-color'>Front axis</Text>
                    </Col>
                    <Col span={16}>
                        <Select
                            size='small'
                            style={{ width: '100%' }}
                            className='cvat-auto-cuboid-front-axis'
                            value={frontAxis}
                            getPopupContainer={(trigger: HTMLElement) => trigger.parentElement as HTMLElement}
                            onChange={(value: FrontAxis) => { setFrontAxis(value); refresh(); }}
                            options={FRONT_AXIS_OPTIONS}
                        />
                    </Col>
                </Row>
            </CVATTooltip>
            <CVATTooltip title='Grow the size to the observed points, limited by the profile p5/p95 range (if any)'>
                <Row justify='space-between' align='middle'>
                    <Col>
                        <Text className='cvat-text-color'>Adapt size to points</Text>
                    </Col>
                    <Col>
                        <Switch
                            size='small'
                            className='cvat-auto-cuboid-adaptive'
                            checked={adaptive}
                            onChange={(value: boolean) => { setAdaptiveSize(value); refresh(); }}
                        />
                    </Col>
                </Row>
            </CVATTooltip>
            <CVATTooltip
                title={`Use the 3D detector function "${detector.functionId}" (CVAT Models): the click selects ` +
                    'the detected box under the cursor; without a box the geometric estimate is used'}
            >
                <Row justify='space-between' align='middle'>
                    <Col>
                        <Text className='cvat-text-color'>Use 3D detector</Text>
                    </Col>
                    <Col>
                        <Switch
                            size='small'
                            className='cvat-auto-cuboid-detector'
                            checked={detector.enabled}
                            onChange={(value: boolean) => { setDetectorSettings({ enabled: value }); refresh(); }}
                        />
                    </Col>
                </Row>
            </CVATTooltip>
            <CVATTooltip
                title={'What Auto (click) creates. Shape: a cuboid on this frame. Track: a new track, or a new ' +
                    'keyframe of the track the proposal lies on (same class, boxes overlapping). For a track ' +
                    'whose box is away from its object on this frame, select the track first, then Auto (click).'}
            >
                <Row justify='space-between' align='middle'>
                    <Col span={8}>
                        <Text className='cvat-text-color'>Create as</Text>
                    </Col>
                    <Col span={16}>
                        <Radio.Group
                            size='small'
                            className='cvat-auto-cuboid-object-kind'
                            optionType='button'
                            buttonStyle='solid'
                            style={{ width: '100%', display: 'flex' }}
                            value={autoAs}
                            onChange={(event) => { setAutoObjectKind(event.target.value as AutoObjectKind); refresh(); }}
                        >
                            <Radio.Button value='shape' style={{ flex: 1, textAlign: 'center' }}>Shape</Radio.Button>
                            <Radio.Button value='track' style={{ flex: 1, textAlign: 'center' }}>Track</Radio.Button>
                        </Radio.Group>
                    </Col>
                </Row>
            </CVATTooltip>
            <Row justify='space-around'>
                <Col span={24}>
                    <CVATTooltip
                        title={'Click on an object to get a proposed cuboid. Click again to re-estimate. ' +
                            'Y: turn 180°, Shift+Y: turn 90°. ' +
                            'Enter: accept and continue, double click: accept and finish, Esc: cancel.'}
                    >
                        <Button
                            className='cvat-draw-cuboid-auto-button'
                            type='primary'
                            disabled={!prior}
                            onClick={onDrawAuto}
                            style={{ width: '100%' }}
                        >
                            Auto (click)
                        </Button>
                    </CVATTooltip>
                </Col>
            </Row>
            {onReviewDetections && (
                <Row justify='space-between' gutter={4} style={{ marginTop: 4 }}>
                    <Col span={12}>
                        <CVATTooltip
                            title={`Run the 3D detector "${detector.functionId}" on this frame and propose its boxes ` +
                                'one by one, nearest first (score ≥ 0.4 for car and truck, 0.5 otherwise, ' +
                                'within 30 m, classes with a job label, ' +
                                'objects not annotated yet). Accepted boxes are shapes (this frame only). ' +
                                'Enter: accept (label of the detector class) and next, ' +
                                'Esc: skip, Y: turn 180°. Shortcut: Shift+A.'}
                        >
                            <Button
                                className='cvat-draw-cuboid-review-detections-button'
                                onClick={() => onReviewDetections('shape')}
                                style={{ width: '100%' }}
                            >
                                Review: Shape
                            </Button>
                        </CVATTooltip>
                    </Col>
                    <Col span={12}>
                        <CVATTooltip
                            title={'Tracks: first each track of this frame (without a keyframe here) gets the ' +
                                'detector box of its object as a new keyframe (Enter: keyframe, Esc: skip, ' +
                                'Y: turn 180°), the size of the track is kept; then the new detector boxes are ' +
                                'proposed and become tracks. Shortcut: Shift+T.'}
                        >
                            <Button
                                className='cvat-draw-cuboid-review-tracks-button'
                                onClick={() => onReviewDetections('track')}
                                style={{ width: '100%' }}
                            >
                                Review: Track
                            </Button>
                        </CVATTooltip>
                    </Col>
                </Row>
            )}
        </div>
    );
}

export default React.memo(AutoCuboidSettings);
