// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

// N1-01C: class dimension priors for "click on an object -> cuboid with the class standard size".
// Length is along the heading (cuboid local +X = scale.x), width = scale.y, height = scale.z, meters.
// Values can be overridden per class by the annotator (stored in localStorage),
// so sizes can be changed without touching the estimation algorithm.

export interface CuboidDimensions {
    length: number;
    width: number;
    height: number;
}

export interface ClassDimensionPrior {
    mean: CuboidDimensions;
    // p5 / p95 of the dataset statistics, used by the "adapt to points" mode
    min?: CuboidDimensions;
    max?: CuboidDimensions;
    samples?: number;
    verified: boolean;
}

export interface DimensionPriorProfile {
    id: string;
    name: string;
    description: string;
    classes: Record<string, ClassDimensionPrior>;
}

const dims = (length: number, width: number, height: number): CuboidDimensions => ({ length, width, height });

// Other measured profiles (e.g. from a project's own annotations) can be added to this list.
// measured statistics: mean, p5, p95 as [length, width, height], number of samples
const stat = (mean: number[], p5: number[], p95: number[], samples: number): ClassDimensionPrior => ({
    mean: dims(mean[0], mean[1], mean[2]),
    min: dims(p5[0], p5[1], p5[2]),
    max: dims(p95[0], p95[1], p95[2]),
    samples,
    verified: true,
});

export const DIMENSION_PRIOR_PROFILES: DimensionPriorProfile[] = [
    {
        id: 'nuscenes',
        name: 'nuScenes v1.0-mini (measured)',
        description: 'Mean and p5/p95 of all sample_annotation sizes of nuScenes v1.0-mini (18,389 boxes, ' +
            'size [w,l,h] reordered to length/width/height), computed by n1-01c/tools/nuscenes_prepare.py ' +
            'on 2026-12-05. Mini is only 10 scenes: recompute on v1.0-trainval for production.',
        classes: {
            car: stat([4.62, 1.925, 1.69], [4.07, 1.644, 1.473], [5.159, 2.176, 2.037], 7619),
            truck: stat([6.498, 2.352, 2.623], [4.74, 1.879, 1.774], [10.107, 2.853, 3.964], 649),
            bus: stat([11.15, 2.937, 3.735], [7.407, 2.557, 2.811], [13.818, 3.523, 4.593], 410),
            trailer: stat([10.139, 2.278, 3.707], [1.787, 2.166, 3.314], [14.01, 2.33, 3.889], 60),
            construction_vehicle: stat([5.567, 2.581, 2.379], [3.715, 2.111, 2.033], [7.556, 3.342, 2.931], 196),
            bicycle: stat([1.825, 0.635, 1.394], [1.622, 0.458, 0.953], [2.072, 0.933, 1.932], 243),
            motorcycle: stat([1.952, 0.678, 1.473], [1.268, 0.47, 1.205], [2.612, 1.169, 1.776], 471),
            pedestrian: stat([0.734, 0.683, 1.758], [0.438, 0.496, 1.583], [1.027, 0.886, 1.95], 5040),
            traffic_cone: stat([0.448, 0.467, 0.778], [0.356, 0.356, 0.69], [0.566, 0.586, 1.043], 1378),
            barrier: stat([0.606, 2.324, 1.062], [0.413, 1.877, 0.91], [0.743, 3.28, 1.221], 2323),
        },
    },
];

export const DEFAULT_PROFILE_ID = 'nuscenes';

// used when a label matches no class of the profile
export const FALLBACK_DIMENSIONS: CuboidDimensions = dims(1, 1, 1);

// label name aliases -> canonical class name
const ALIASES: Record<string, string> = {
    'vehicle.car': 'car',
    'vehicle.truck': 'truck',
    'vehicle.trailer': 'trailer',
    'vehicle.bus.bendy': 'bus',
    'vehicle.bus.rigid': 'bus',
    'vehicle.construction': 'construction_vehicle',
    'vehicle.bicycle': 'bicycle',
    'vehicle.motorcycle': 'motorcycle',
    'movable_object.trafficcone': 'traffic_cone',
    'human.pedestrian.adult': 'pedestrian',
    'human.pedestrian.child': 'pedestrian',
    'human.pedestrian.construction_worker': 'pedestrian',
    'human.pedestrian.police_officer': 'pedestrian',
    person: 'pedestrian',
    people: 'pedestrian',
    van: 'car',
    sedan: 'car',
    motorbike: 'motorcycle',
    bike: 'bicycle',
};

export function canonicalClassName(labelName: string): string {
    const name = labelName.trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (ALIASES[name]) return ALIASES[name];
    if (name.startsWith('vehicle.bus')) return 'bus';
    if (name.startsWith('human.pedestrian')) return 'pedestrian';
    return name;
}

const STORAGE_KEY = 'cvat.n101c.autoCuboid';

export type HeadingMode = 'directed' | 'axis' | 'fixed';
// N1-01C F-10: Auto (click) creates shapes, or tracks (a keyframe of the track under the click, else a new track)
export type AutoObjectKind = 'shape' | 'track';
export type FrontAxis = 0 | 1 | 2 | 3; // quarter turns from +x: +x (red), +y (green), -x, -y

interface StoredSettings {
    profileId: string;
    adaptive: boolean;
    overrides: Record<string, CuboidDimensions>; // key: canonical class name
    headingModes: Record<string, HeadingMode>; // key: canonical class name, only the changed ones
    frontAxis: FrontAxis;
    // N1-01C F-10: what Auto (click) creates
    autoAs: AutoObjectKind;
}

function readSettings(): StoredSettings {
    try {
        const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
        return {
            profileId: typeof parsed.profileId === 'string' ? parsed.profileId : DEFAULT_PROFILE_ID,
            adaptive: !!parsed.adaptive,
            overrides: parsed.overrides && typeof parsed.overrides === 'object' ? parsed.overrides : {},
            headingModes: parsed.headingModes && typeof parsed.headingModes === 'object' ? parsed.headingModes : {},
            frontAxis: [0, 1, 2, 3].includes(parsed.frontAxis) ? parsed.frontAxis : 0,
            autoAs: parsed.autoAs === 'track' ? 'track' : 'shape',
        };
    } catch {
        return {
            profileId: DEFAULT_PROFILE_ID, adaptive: false, overrides: {}, headingModes: {}, frontAxis: 0, autoAs: 'shape',
        };
    }
}

function writeSettings(settings: StoredSettings): void {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

export function getProfile(id?: string): DimensionPriorProfile {
    const profileId = id ?? readSettings().profileId;
    return DIMENSION_PRIOR_PROFILES.find((profile) => profile.id === profileId) ?? DIMENSION_PRIOR_PROFILES[0];
}

export function setProfileId(id: string): void {
    writeSettings({ ...readSettings(), profileId: id });
}

export function isAdaptiveSize(): boolean {
    return readSettings().adaptive;
}

export function setAdaptiveSize(adaptive: boolean): void {
    writeSettings({ ...readSettings(), adaptive });
}

export type PriorSource = 'override' | 'profile' | 'fallback';

export interface ResolvedPrior {
    className: string;
    dimensions: CuboidDimensions;
    range: { min: CuboidDimensions; max: CuboidDimensions } | null;
    source: PriorSource;
    verified: boolean;
    samples?: number;
    profile: DimensionPriorProfile;
}

export function resolvePrior(labelName: string): ResolvedPrior {
    const settings = readSettings();
    const profile = getProfile(settings.profileId);
    const className = canonicalClassName(labelName);
    const entry = profile.classes[className];
    const override = settings.overrides[className];
    const range = entry?.min && entry?.max ? { min: entry.min, max: entry.max } : null;
    if (override) {
        return {
            className, dimensions: { ...override }, range, source: 'override', verified: true, profile,
        };
    }
    if (entry) {
        return {
            className,
            dimensions: { ...entry.mean },
            range,
            source: 'profile',
            verified: entry.verified,
            samples: entry.samples,
            profile,
        };
    }
    return {
        className, dimensions: { ...FALLBACK_DIMENSIONS }, range: null, source: 'fallback', verified: false, profile,
    };
}

export function setOverride(labelName: string, dimensions: CuboidDimensions | null): void {
    const settings = readSettings();
    const className = canonicalClassName(labelName);
    const overrides = { ...settings.overrides };
    if (dimensions) overrides[className] = { ...dimensions }; else delete overrides[className];
    writeSettings({ ...settings, overrides });
}

// Heading convention. Defaults follow nuScenes: a heading for vehicles and people, only the axis for barriers
// (the nuScenes orientation error of barriers is measured modulo 180°), none for traffic cones.
const DEFAULT_HEADING_MODES: Record<string, HeadingMode> = {
    barrier: 'axis',
    traffic_cone: 'fixed',
};

export function resolveHeadingMode(labelName: string): { mode: HeadingMode; custom: boolean } {
    const className = canonicalClassName(labelName);
    const stored = readSettings().headingModes[className];
    if (stored === 'directed' || stored === 'axis' || stored === 'fixed') return { mode: stored, custom: true };
    return { mode: DEFAULT_HEADING_MODES[className] ?? 'directed', custom: false };
}

export function setHeadingMode(labelName: string, mode: HeadingMode | null): void {
    const settings = readSettings();
    const className = canonicalClassName(labelName);
    const headingModes = { ...settings.headingModes };
    if (mode) headingModes[className] = mode; else delete headingModes[className];
    writeSettings({ ...settings, headingModes });
}

export function getFrontAxis(): FrontAxis {
    return readSettings().frontAxis;
}

export function setFrontAxis(frontAxis: FrontAxis): void {
    writeSettings({ ...readSettings(), frontAxis });
}

export function getAutoObjectKind(): AutoObjectKind {
    return readSettings().autoAs;
}

export function setAutoObjectKind(autoAs: AutoObjectKind): void {
    writeSettings({ ...readSettings(), autoAs });
}

// N1-01C: label of the job matching a detector class (same canonical class name, e.g. "bus" or "vehicle.bus"),
// used when the accepted detector box has another class than the selected label
export function findLabelForClass<T extends { name: string }>(labels: T[], className: string): T | null {
    const target = canonicalClassName(className);
    return labels.find((label) => canonicalClassName(label.name) === target) ?? null;
}
