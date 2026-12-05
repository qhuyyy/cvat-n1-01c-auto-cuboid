// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

// N1-01C: "Point color" selector of the Appearance block in the 3D workspace (display only).

import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import Select from 'antd/lib/select';
import Text from 'antd/lib/typography/Text';

import { CombinedState } from 'reducers';
import { Canvas3d, PointColorMode } from 'cvat-canvas3d-wrapper';
import CVATTooltip from 'components/common/cvat-tooltip';
import { getPointColorMode, setPointColorMode } from 'utils/point-color-settings';

const OPTIONS: { value: PointColorMode; label: string }[] = [
    { value: 'original', label: 'Original' },
    { value: 'height', label: 'Height (z)' },
    { value: 'distance', label: 'Distance from sensor' },
];

function PointColorSetting(): JSX.Element {
    const canvasInstance = useSelector((state: CombinedState) => state.annotation.canvas.instance);
    const [mode, setMode] = useState<PointColorMode>(getPointColorMode());

    const onChange = (value: PointColorMode): void => {
        setPointColorMode(value);
        setMode(value);
        if (canvasInstance instanceof Canvas3d) {
            canvasInstance.configure({ pointColorMode: value });
        }
    };

    return (
        <div className='cvat-appearance-point-color'>
            <CVATTooltip
                title={'Colors of the points: blue = low / near, green = middle, red = high / far. ' +
                    'Height: from the ground level to the top of the frame (2-98 percentiles). ' +
                    'Distance: horizontal range from the sensor origin. Display only.'}
            >
                <Text type='secondary'>Point color</Text>
            </CVATTooltip>
            <Select
                size='small'
                style={{ width: '100%' }}
                className='cvat-appearance-point-color-select'
                value={mode}
                onChange={onChange}
                options={OPTIONS}
            />
        </div>
    );
}

export default React.memo(PointColorSetting);
