// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

// N1-01C F2: ground lock of auto cuboid / refit proposals (off by default), kept in this browser.

const STORAGE_KEY = 'cvat.n101c.groundLock';

export function isGroundLockOn(): boolean {
    return window.localStorage.getItem(STORAGE_KEY) === 'true';
}

export function setGroundLock(value: boolean): void {
    window.localStorage.setItem(STORAGE_KEY, value ? 'true' : 'false');
}
