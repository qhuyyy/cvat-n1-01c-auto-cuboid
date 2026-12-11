// N1-01C user study: aggregates the packages of the annotators (study_export.mjs) and their tool test sheets
// (n1-01c/study/tool_test_template.csv) into tables. Read-only: nothing is sent to CVAT.
//
// Inputs, all in one folder (--in, default n1-01c-study-export):
//   TVx_<date>.zip (or the unpacked TVx_<date>/ folders)   from study_export.mjs
//   TVx_tool_test.csv                                       the filled tool test sheet of each member (optional)
// Ground truth: frames.json of nuscenes_prepare.py (nuScenes boxes in the LIDAR_TOP frame of the study PCD).
//
// Usage:
//   node n1-01c/tools/study_analyze.mjs --frames ../data/nuscenes_eval/frames.json [--in n1-01c-study-export]
//        [--out <in>/analysis] [--include-pilot]
//
// Per job (one frame): saved cuboids matched one-to-one with the GT boxes (BEV IoU >= 0.1 or centers <= 1.5 m,
// best IoU first). Targets = GT cars within 30 m of the sensor with >= 5 LiDAR points (the study rule); cars with
// 1-4 points are optional (counted when annotated, not missed when not). A "good" box: BEV IoU >= 0.5 and heading
// error <= 30 deg. Time: CVAT active working time of the job (send:working_time, idle excluded) and the session
// sheet (start / end) when given. Pilot packages (TV1) are left out of the method tables unless --include-pilot.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { bevIoU, angularDistance } from '../../cvat-canvas3d/src/typescript/autoCuboid.ts';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
    return acc;
}, []));
if (!args.frames || args.frames === 'true') {
    console.error('usage: node n1-01c/tools/study_analyze.mjs --frames <frames.json> [--in <folder>] [--include-pilot]');
    process.exit(2);
}
const inDir = path.resolve(args.in && args.in !== 'true' ? args.in : 'n1-01c-study-export');
const outDir = path.resolve(args.out && args.out !== 'true' ? args.out : path.join(inDir, 'analysis'));
const includePilot = Boolean(args['include-pilot']);

// study frames (make_nuscenes_task.py --study): set -> nuScenes sample token
const SET_TOKENS = {
    S1: '9e7683e8586542a1b6032980c45f15ce', // scene-0103 frame 6 (mini_val)
    S2: 'c5a8f6d7a0fe4858b318aeac2524098f', // scene-0655 frame 8 (mini_train: seen by the detector)
    S3: '61a7bd24f88a46c2963280d8b13ac675', // scene-0916 frame 3 (mini_val)
    practice: 'a5addc41b07842768a2183abdd01cff8', // scene-0757 frame 6
};
const RANGE = 30;
const MIN_POINTS = 5;
const MATCH_IOU = 0.1;
const MATCH_DIST = 1.5;
const GOOD_IOU = 0.5;
const GOOD_YAW = 30;
const DEG = 180 / Math.PI;

// ------------------------------------------------------------------ small helpers
function parseCsv(text) {
    const rows = [];
    let row = []; let cell = ''; let quoted = false;
    const s = text.replace(/^\uFEFF/, '');
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (quoted) {
            if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
        } else if (c === '"') quoted = true;
        else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
            if (c === '\r' && s[i + 1] === '\n') i++;
            row.push(cell); rows.push(row); row = []; cell = '';
        } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    const [head, ...body] = rows.filter((r) => r.some((v) => v.trim() !== ''));
    if (!head) return [];
    return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}
const median = (values) => {
    const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
    if (!v.length) return null;
    const m = Math.floor(v.length / 2);
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const sum = (values) => values.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
const fmt = (v, digits = 2) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(digits));
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(0)}%` : '—');
const toMs = (ts) => Date.parse(`${ts.replace(' ', 'T')}Z`);

// minutes between two clock times of the sheet (HH:MM or HH:MM:SS, also "2026-12-12 14:05")
function sheetMinutes(start, end) {
    const parse = (t) => {
        const m = String(t || '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*$/);
        return m ? Number(m[1]) * 60 + Number(m[2]) + Number(m[3] || 0) / 60 : null;
    };
    const a = parse(start); const b = parse(end);
    if (a === null || b === null) return null;
    return b >= a ? b - a : b + 24 * 60 - a;
}

// 3D IoU of two boxes with a yaw (BEV polygon overlap x height overlap)
function iou3d(a, b) {
    const bev = bevIoU(a, b);
    const areaA = a.l * a.w; const areaB = b.l * b.w;
    const inter = (bev * (areaA + areaB)) / (1 + bev);
    const dz = Math.max(0, Math.min(a.z + a.h / 2, b.z + b.h / 2) - Math.max(a.z - a.h / 2, b.z - b.h / 2));
    const interV = inter * dz;
    return interV / (areaA * a.h + areaB * b.h - interV);
}

// ------------------------------------------------------------------ inputs
if (!fs.existsSync(inDir)) { console.error(`no folder ${inDir}`); process.exit(2); }
const gtFrames = JSON.parse(fs.readFileSync(path.resolve(args.frames), 'utf8')).frames;
const gtOf = (set) => gtFrames.find((f) => f.sample_token === SET_TOKENS[set]) ?? null;
for (const set of Object.keys(SET_TOKENS)) {
    if (!gtOf(set)) console.warn(`WARNING: no GT for ${set} in ${args.frames} (nuscenes_prepare.py on v1.0-mini?)`);
}

// packages: unpack every zip next to it (once), then read every folder holding a manifest.json
const unpackDir = path.join(inDir, '_unpacked');
for (const file of fs.readdirSync(inDir).filter((f) => /\.(zip|tar\.gz)$/i.test(f))) {
    const target = path.join(unpackDir, file.replace(/\.(zip|tar\.gz)$/i, ''));
    if (fs.existsSync(target)) continue;
    fs.mkdirSync(target, { recursive: true });
    const winTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    const tar = process.platform === 'win32' && fs.existsSync(winTar) ? winTar : 'tar';
    const res = spawnSync(tar, ['-xf', path.join(inDir, file), '-C', target], { encoding: 'utf8' });
    if (res.status !== 0) console.warn(`WARNING: cannot unpack ${file}: ${res.stderr || res.error?.message}`);
}
function findPackages(dir, depth = 0) {
    if (depth > 3 || !fs.existsSync(dir)) return [];
    if (fs.existsSync(path.join(dir, 'manifest.json'))) return [dir];
    return fs.readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && d.name !== 'analysis')
        .flatMap((d) => findPackages(path.join(dir, d.name), depth + 1));
}
const packageDirs = [...new Set(findPackages(inDir).map((d) => path.resolve(d)))];
// the same package unpacked twice (zip + folder): keep one per member + export time
const seen = new Set();
const packages = [];
for (const dir of packageDirs) {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    const key = `${manifest.member}|${manifest.exportedAt}`;
    if (seen.has(key)) continue;
    seen.add(key);
    packages.push({ dir, manifest });
}
if (!packages.length) console.warn(`WARNING: no package (TVx_<date>.zip) in ${inDir}`);

// ------------------------------------------------------------------ per job
const jobRows = [];
const boxRows = [];
for (const { dir, manifest } of packages) {
    const member = manifest.member;
    const jobs = JSON.parse(fs.readFileSync(path.join(dir, 'jobs.json'), 'utf8'));
    const events = parseCsv(fs.readFileSync(path.join(dir, 'events.csv'), 'utf8')).map((e) => {
        let payload = {};
        try { payload = e.payload ? JSON.parse(e.payload) : {}; } catch { payload = {}; }
        return { ...e, payload };
    });
    const shapes = fs.readFileSync(path.join(dir, 'shapes.psv'), 'utf8').split('\n').filter(Boolean).map((line) => {
        const [job, frame, label, points] = line.split('|');
        return { job: Number(job), frame: Number(frame), label, p: points.split(',').map(Number) };
    });
    const sheetFile = path.join(dir, 'sheet.csv');
    const sheet = fs.existsSync(sheetFile) ? parseCsv(fs.readFileSync(sheetFile, 'utf8')) : [];

    for (const job of jobs) {
        if (job.method === 'unused') continue;
        const ev = events.filter((e) => Number(e.job_id) === job.job);
        const client = ev.filter((e) => e.source === 'client');
        const is = (val) => (e) => e.obj_name === 'auto_cuboid_proposal' && e.obj_val === val;
        const draws = ev.filter((e) => e.scope === 'draw:object');
        const edits = ev.filter((e) => e.obj_name === 'cuboid3d' && ['drag:object', 'resize:object'].includes(e.scope));
        // detector waiting: from 'detecting' to the next 'click' proposal of the same client
        const waits = [];
        const open = new Map();
        for (const e of ev) {
            const c = e.payload.client_id ?? 'unknown';
            if (is('detecting')(e)) open.set(c, toMs(e.timestamp));
            else if (is('click')(e) && open.has(c)) { waits.push(toMs(e.timestamp) - open.get(c)); open.delete(c); }
        }
        const sheetRow = sheet.find((r) => Number(r.job) === job.job);
        const row = {
            member,
            pilot: Boolean(manifest.pilot),
            gpu: manifest.gpu ?? (manifest.machine?.gpu ? true : null),
            job: job.job,
            set: job.set,
            scene: job.scene,
            method: job.method ?? '?',
            activeMin: sum(ev.filter((e) => e.scope === 'send:working_time')
                .map((e) => Number(e.payload.working_time))) / 60000,
            sheetMin: sheetRow ? sheetMinutes(sheetRow.start_local, sheetRow.end_local) : null,
            spanMin: client.length ? (toMs(client[client.length - 1].timestamp) - toMs(client[0].timestamp)) / 60000 : null,
            incidents: sheetRow?.incidents || '',
            autoClicks: ev.filter(is('click')).length,
            reviewProposals: ev.filter(is('batch')).length,
            turns: ev.filter(is('turn')).length,
            cancels: ev.filter(is('cancel')).length,
            detectorRequests: ev.filter(is('detecting')).length,
            detectorWaitMedianS: waits.length ? median(waits) / 1000 : null,
            trackKeyframes: ev.filter(is('track_keyframe')).length,
            drawnAuto: draws.filter((e) => e.payload.autoCuboid).length,
            drawnAutoDetector: draws.filter((e) => e.payload.autoCuboidSource === 'detector').length,
            drawnManual: draws.filter((e) => !e.payload.autoCuboid).length,
            edits: edits.length,
            undos: ev.filter((e) => e.scope === 'action:undo').length,
            deletes: ev.filter((e) => e.scope === 'delete:object').length,
            saves: ev.filter((e) => e.scope === 'save:job').length,
        };

        // accuracy against the GT of the frame
        const gt = gtOf(job.set);
        const saved = shapes.filter((s) => s.job === job.job);
        row.saved = saved.length;
        if (gt) {
            const gtBoxes = gt.boxes.map((b, i) => ({
                i, ...b, x: b.cx, y: b.cy, z: b.cz, range: Math.hypot(b.cx, b.cy),
            })).filter((b) => b.range <= RANGE + 5);
            const isTarget = (b) => b.label === 'car' && b.range <= RANGE && b.num_lidar_pts >= MIN_POINTS;
            const boxes = saved.map((s, k) => ({
                k, label: s.label, x: s.p[0], y: s.p[1], z: s.p[2], yaw: s.p[5], l: s.p[6], w: s.p[7], h: s.p[8],
            }));
            const pairs = [];
            for (const s of boxes) {
                for (const b of gtBoxes) {
                    const iou = bevIoU(s, b);
                    const dist = Math.hypot(s.x - b.x, s.y - b.y);
                    if (iou >= MATCH_IOU || dist <= MATCH_DIST) pairs.push({ s, b, iou, dist });
                }
            }
            pairs.sort((a, b) => (b.iou - a.iou) || (a.dist - b.dist));
            const usedS = new Set(); const usedB = new Set(); const matches = [];
            for (const p of pairs) {
                if (usedS.has(p.s.k) || usedB.has(p.b.i)) continue;
                usedS.add(p.s.k); usedB.add(p.b.i); matches.push(p);
            }
            const targets = gtBoxes.filter(isTarget);
            const matchedTargets = matches.filter((m) => isTarget(m.b));
            for (const m of matches) {
                const yawErr = angularDistance(m.s.yaw, m.b.yaw, 2 * Math.PI) * DEG;
                const box = {
                    member, job: job.job, set: job.set, method: row.method,
                    gtClass: m.b.label, gtPoints: m.b.num_lidar_pts, range: m.b.range,
                    kind: isTarget(m.b) ? 'target' : (m.b.label === 'car' ? 'car_optional' : 'other_class'),
                    iouBev: m.iou, iou3d: iou3d(m.s, m.b), centerErr: m.dist, yawErr,
                    yawErrAxis: angularDistance(m.s.yaw, m.b.yaw, Math.PI) * DEG,
                    dL: m.s.l - m.b.l, dW: m.s.w - m.b.w, dH: m.s.h - m.b.h,
                };
                box.good = box.iouBev >= GOOD_IOU && box.yawErr <= GOOD_YAW;
                boxRows.push(box);
            }
            const t = boxRows.filter((b) => b.job === job.job && b.member === member && b.kind === 'target');
            Object.assign(row, {
                targets: targets.length,
                found: matchedTargets.length,
                recall: targets.length ? matchedTargets.length / targets.length : null,
                good: t.filter((b) => b.good).length,
                optionalFound: matches.filter((m) => !isTarget(m.b) && m.b.label === 'car').length,
                otherClass: matches.filter((m) => m.b.label !== 'car').length,
                falsePositives: boxes.length - matches.length,
                iouBevMedian: median(t.map((b) => b.iouBev)),
                iou3dMedian: median(t.map((b) => b.iou3d)),
                centerErrMedian: median(t.map((b) => b.centerErr)),
                yawOk: t.filter((b) => b.yawErr <= GOOD_YAW).length,
                headingFlipped: t.filter((b) => b.yawErr > 150).length,
            });
        }
        row.minPerGoodBox = row.good ? row.activeMin / row.good : null;
        // the method was followed? (from the events of the job)
        const flags = [];
        if (row.method === 'manual' && (row.autoClicks || row.reviewProposals || row.drawnAuto)) flags.push('Auto used in a manual job');
        if (row.method === 'geometric' && (row.detectorRequests || row.drawnAutoDetector)) flags.push('detector used in a geometric job');
        if (row.method === 'detector' && !row.detectorRequests && !row.drawnAutoDetector) flags.push('no detector call in a detector job');
        if (row.method !== 'practice' && !row.saves) flags.push('no Save event');
        if (row.method !== 'practice' && !row.saved) flags.push('no saved cuboid');
        row.flags = flags.join('; ');
        jobRows.push(row);
    }
}

// ------------------------------------------------------------------ tool test sheets
const testFiles = [];
(function collect(dir, depth) {
    if (depth > 3 || !fs.existsSync(dir)) return;
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, d.name);
        if (d.isDirectory() && d.name !== 'analysis') collect(full, depth + 1);
        else if (/tool_test.*\.csv$/i.test(d.name) && !/template/i.test(d.name)) testFiles.push(full);
    }
}(inDir, 0));
const tests = testFiles.flatMap((file) => parseCsv(fs.readFileSync(file, 'utf8')).map((r) => ({ ...r, file })));
const RESULT = (v) => {
    const s = v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
    if (/^khong ap dung|^n\/?a|^skip/.test(s)) return 'N/A';
    if (/^khong dat|^fail/.test(s)) return 'FAIL';
    if (/^dat|^pass|^ok/.test(s)) return 'PASS';
    return s ? '?' : '';
};

// ------------------------------------------------------------------ tables
const counted = jobRows.filter((r) => !['practice', 'unused'].includes(r.method) && (includePilot || !r.pilot));
const methods = [...new Set(counted.map((r) => r.method))].sort((a, b) => ['manual', 'geometric', 'detector'].indexOf(a) -
    ['manual', 'geometric', 'detector'].indexOf(b));
const md = [];
md.push('# N1-01C user study: results');
md.push('');
md.push(`Generated ${new Date().toISOString()} from ${packages.length} package(s) in \`${inDir}\`` +
    `${includePilot ? ' (pilot included)' : ''}. Targets: GT cars within ${RANGE} m with >= ${MIN_POINTS} LiDAR points. ` +
    `Good box: BEV IoU >= ${GOOD_IOU} and heading error <= ${GOOD_YAW}°. Time: CVAT active working time.`);
md.push('');
md.push('## Packages');
md.push('');
md.push('| Member | Pilot | GPU | Code | Exported | Jobs | Events |');
md.push('|---|---|---|---|---|---:|---:|');
for (const { manifest } of packages) {
    const jobs = Object.values(manifest.jobs || {});
    md.push(`| ${manifest.member} | ${manifest.pilot ? 'yes' : ''} | ${manifest.gpu ?? (manifest.machine?.gpu ? 'yes' : '?')} | ` +
        `${manifest.code?.describe ?? '?'} | ${manifest.exportedAt?.slice(0, 16) ?? '?'} | ${jobs.length} | ` +
        `${sum(jobs.map((j) => j.events))} |`);
}
md.push('');
md.push('## By method');
md.push('');
md.push('| Method | Jobs | Members | Active min / frame (median) | Recall (median) | Good boxes | Heading ok | ' +
    'BEV IoU (median) | 3D IoU (median) | Min / good box (median) | Edits / saved box | False pos. | Detector wait s (median) |');
md.push('|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
for (const m of methods) {
    const rows = counted.filter((r) => r.method === m);
    const boxes = boxRows.filter((b) => b.method === m && b.kind === 'target' && rows.some((r) => r.job === b.job && r.member === b.member));
    md.push(`| ${m} | ${rows.length} | ${[...new Set(rows.map((r) => r.member))].join(' ')} | ` +
        `${fmt(median(rows.map((r) => r.activeMin)), 1)} | ${fmt(median(rows.map((r) => r.recall)))} | ` +
        `${pct(boxes.filter((b) => b.good).length, sum(rows.map((r) => r.targets)))} | ` +
        `${pct(boxes.filter((b) => b.yawErr <= GOOD_YAW).length, boxes.length)} | ` +
        `${fmt(median(boxes.map((b) => b.iouBev)))} | ${fmt(median(boxes.map((b) => b.iou3d)))} | ` +
        `${fmt(median(rows.map((r) => r.minPerGoodBox)), 2)} | ` +
        `${fmt(sum(rows.map((r) => r.edits)) / Math.max(1, sum(rows.map((r) => r.saved))), 2)} | ` +
        `${sum(rows.map((r) => r.falsePositives))} | ${fmt(median(rows.map((r) => r.detectorWaitMedianS)), 1)} |`);
}
if (!methods.length) md.push('| (no job yet) | | | | | | | | | | | | |');
md.push('');
md.push('Recall and good boxes are per frame of the job (one frame per job). n is small (4 annotators): report the values ' +
    'per person below, not a significance test. S2 (scene-0655) is in nuScenes mini_train: the detector saw it in training.');
md.push('');
md.push('## Within person: geometric vs manual');
md.push('');
md.push('| Member | Manual (set, min, recall, good) | Geometric (set, min, recall, good) | Time geometric / manual |');
md.push('|---|---|---|---:|');
for (const member of [...new Set(counted.map((r) => r.member))]) {
    const a = counted.find((r) => r.member === member && r.method === 'manual');
    const b = counted.find((r) => r.member === member && r.method === 'geometric');
    const cell = (r) => (r ? `${r.set}, ${fmt(r.activeMin, 1)}, ${fmt(r.recall)}, ${r.good ?? '—'}/${r.targets ?? '—'}` : '—');
    md.push(`| ${member} | ${cell(a)} | ${cell(b)} | ${a && b && a.activeMin ? fmt(b.activeMin / a.activeMin, 2) : '—'} |`);
}
md.push('');
md.push('## Jobs');
md.push('');
md.push('| Member | Job | Set | Method | Active min | Sheet min | Saved | Targets found | Good | Heading flipped | ' +
    'False pos. | Auto clicks | Review proposals | Manual draws | Edits | Undo | Check |');
md.push('|---|---:|---|---|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---|');
for (const r of jobRows) {
    md.push(`| ${r.member}${r.pilot ? ' (pilot)' : ''} | ${r.job} | ${r.set} | ${r.method} | ${fmt(r.activeMin, 1)} | ` +
        `${fmt(r.sheetMin, 0)} | ${r.saved} | ${r.found ?? '—'}/${r.targets ?? '—'} | ${r.good ?? '—'} | ` +
        `${r.headingFlipped ?? '—'} | ${r.falsePositives ?? '—'} | ${r.autoClicks} | ${r.reviewProposals} | ` +
        `${r.drawnManual} | ${r.edits} | ${r.undos} | ${r.flags || 'ok'}${r.incidents ? `; sheet: ${r.incidents}` : ''} |`);
}
md.push('');
md.push('## Tool test (v2.3, STUDY.md section T)');
md.push('');
if (!tests.length) {
    md.push('No TVx_tool_test.csv yet.');
} else {
    const members = [...new Set(tests.map((t) => t.member))];
    const steps = [...new Set(tests.map((t) => t.step))];
    md.push(`| Step | Check | ${members.map((m) => `${m} (GPU: ${tests.find((t) => t.member === m)?.gpu || '?'})`).join(' | ')} |`);
    md.push(`|---|---|${members.map(() => '---').join('|')}|`);
    for (const step of steps) {
        const check = tests.find((t) => t.step === step)?.check ?? '';
        md.push(`| ${step} | ${check} | ${members.map((m) => {
            const t = tests.find((x) => x.member === m && x.step === step);
            if (!t) return '';
            return step === 'TIME' ? `${t.minutes || '—'} min` : (RESULT(t.result) || '(empty)');
        }).join(' | ')} |`);
    }
    const fails = tests.filter((t) => RESULT(t.result) === 'FAIL');
    md.push('');
    md.push(`PASS ${tests.filter((t) => RESULT(t.result) === 'PASS').length}, FAIL ${fails.length}, ` +
        `N/A ${tests.filter((t) => RESULT(t.result) === 'N/A').length}, empty ${tests.filter((t) => t.step !== 'TIME' && !RESULT(t.result)).length}.`);
    for (const f of fails) md.push(`- FAIL ${f.member} ${f.step}: ${f.note || '(no note)'}${f.screenshot ? ` [${f.screenshot}]` : ''}`);
}

fs.mkdirSync(outDir, { recursive: true });
const toCsv = (rows) => {
    if (!rows.length) return '';
    const cols = Object.keys(rows[0]);
    const cell = (v) => {
        const s = v === null || v === undefined ? '' : (typeof v === 'number' ? String(+v.toFixed(4)) : String(v));
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return `${[cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n')}\n`;
};
fs.writeFileSync(path.join(outDir, 'study_results.md'), `${md.join('\n')}\n`);
fs.writeFileSync(path.join(outDir, 'jobs.csv'), toCsv(jobRows));
fs.writeFileSync(path.join(outDir, 'boxes.csv'), toCsv(boxRows));
console.log(md.join('\n'));
console.log(`\nWritten: ${path.join(outDir, 'study_results.md')}, jobs.csv, boxes.csv`);
