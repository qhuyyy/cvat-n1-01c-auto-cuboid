// N1-01C user study: exports the measurements of one annotator from a LOCAL CVAT (read-only).
//
// Every team member runs CVAT on their own machine; this script collects, for the study jobs:
//   events.csv     CVAT client events of the jobs (ClickHouse), user name / e-mail / address removed
//   shapes.psv     saved cuboids of the jobs (frame|label|points), the input format of eval_cvat_task.mjs
//   jobs.json      job id -> task, frame range, scene (from the point cloud file name), set and method
//   manifest.json  code version, images, CVAT version, machine, detector waiting times, event counts per job
//   sheet.csv      the hand-written session sheet (copied if --sheet is given)
// and packs them into <member>_<date>.zip (or .tar.gz where tar cannot write zip).
//
// Nothing is written to CVAT: the database and ClickHouse are only queried (docker exec).
//
// Usage (study task made by make_nuscenes_task.py --study; <task> = its id in CVAT):
//   node n1-01c/tools/study_export.mjs --plan --member TV2 --task 5
//       prints the jobs of the member in working order, with the method to use in each
//   node n1-01c/tools/study_export.mjs --check --task 5 [--minutes 60]
//       smoke test: are all the required event types present for these jobs in the last N minutes?
//   node n1-01c/tools/study_export.mjs --member TV2 --task 5 [--sheet my_sheet.csv] [--out n1-01c-study-export]
//       export; the set (S1-S3) and the method of every job come from the study design below
// Any other jobs: --jobs 101:S1:manual,102:S2:geometric,103:S3:detector instead of --task
//   methods: manual | geometric | detector | practice
//   options: --db-container cvat_db --ch-container cvat_clickhouse --cvat-url http://localhost:8080

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
    return acc;
}, []));

const DB = args['db-container'] || 'cvat_db';
const CH = args['ch-container'] || 'cvat_clickhouse';
const CVAT_URL = args['cvat-url'] || 'http://localhost:8080';
const METHODS = ['manual', 'geometric', 'detector', 'practice', 'unused'];

// Study design (plan, section 3.4). The study task holds one frame per set (make_nuscenes_task.py --study).
const STUDY_SETS = { 'scene-0103': 'S1', 'scene-0655': 'S2', 'scene-0916': 'S3', 'scene-0757': 'practice' };
// TV2-TV5 annotate in the study; TV1 (team lead, wrote the tool) only runs the pilot, not counted
// v2.3 (2026-12-11): TV2 and TV3 have an NVIDIA GPU (3 jobs: manual, geometric, detector; detector on the mini_val
// sets S1 / S3 only), TV4 and TV5 have none (2 jobs: manual and geometric on S1 / S3, S2 unused). Every annotator does
// manual and geometric (within-person comparison); manual first for TV2 / TV4, geometric first for TV3 / TV5.
// Per set: S1 detector, manual x2, geometric; S2 manual, geometric; S3 detector, manual, geometric x2.
const STUDY_METHODS = { // member -> set -> method (null: job not used), and the order of the sets
    TV1: { S1: 'manual', S2: 'geometric', S3: 'detector', order: ['S1', 'S2', 'S3'], pilot: true, gpu: true },
    TV2: { S1: 'detector', S2: 'manual', S3: 'geometric', order: ['S1', 'S2', 'S3'], gpu: true },
    TV3: { S1: 'manual', S2: 'geometric', S3: 'detector', order: ['S2', 'S1', 'S3'], gpu: true },
    TV4: { S1: 'geometric', S2: null, S3: 'manual', order: ['S3', 'S1'], gpu: false },
    TV5: { S1: 'manual', S2: null, S3: 'geometric', order: ['S3', 'S1'], gpu: false },
};
const METHOD_HOWTO = {
    practice: 'practice: try Draw cuboid and Auto (click) freely, + detector if this machine has one (not counted)',
    manual: 'Draw cuboid (normal), Auto NOT used',
    geometric: 'Auto (click), "Use 3D detector" OFF',
    detector: 'Auto (click), "Use 3D detector" ON',
    unused: 'not used by this member: do not open',
};

function fail(message) {
    console.error(`ERROR: ${message}`);
    process.exit(2);
}

function run(cmd, cmdArgs, { allowFail = false } = {}) {
    const res = spawnSync(cmd, cmdArgs, { encoding: 'utf8', maxBuffer: 1 << 30 });
    if (res.error || res.status !== 0) {
        if (allowFail) return null;
        fail(`${cmd} ${cmdArgs.slice(0, 3).join(' ')} ... failed: ${res.error?.message || res.stderr}`);
    }
    return res.stdout;
}

const clickhouse = (query) => run('docker', ['exec', CH, 'clickhouse-client', '--query', query]);
const psql = (query) => run('docker', ['exec', DB, 'psql', '-U', 'root', '-d', 'cvat', '-tA', '-F', '|', '-c', query]);

// --jobs 101:S1:manual,102 -> [{ job: 101, set: 'S1', method: 'manual' }, { job: 102, set: null, method: null }]
function parseJobs(value) {
    if (!value || value === 'true') fail('--jobs is required');
    return value.split(',').map((item) => {
        const [job, set, method] = item.split(':');
        if (!/^\d+$/.test(job)) fail(`bad job id "${job}"`);
        if (method && !METHODS.includes(method)) fail(`bad method "${method}" (${METHODS.join(' | ')})`);
        return { job: Number(job), set: set || null, method: method || null };
    });
}

// jobs of a task, with the scene of each (from the point cloud file name of its first frame)
function taskJobs(task) {
    if (!/^\d+$/.test(String(task))) fail(`bad task id "${task}"`);
    const rows = psql(
        'select j.id, (select i.path from engine_image i where i.data_id = t.data_id and i.frame = s.start_frame) ' +
        'from engine_job j join engine_segment s on s.id = j.segment_id join engine_task t on t.id = s.task_id ' +
        `where s.task_id = ${task} and j.type = 'annotation' order by s.start_frame;`,
    ).split('\n').filter(Boolean).map((line) => {
        const [job, file] = line.split('|');
        return { job: Number(job), scene: (file || '').match(/scene-\d+/)?.[0] ?? null };
    });
    if (!rows.length) fail(`task ${task} has no jobs in this CVAT`);
    return rows;
}

// --task: set and method of every job from the study design
function studyJobs(task, member) {
    const design = member ? STUDY_METHODS[member] : null;
    if (member && !design) fail(`--member must be one of ${Object.keys(STUDY_METHODS).join(', ')} with --task`);
    return taskJobs(task).map(({ job, scene }) => {
        const set = STUDY_SETS[scene] ?? null;
        if (!set) fail(`job ${job} (${scene}) is not a study scene: was the task made with make_nuscenes_task.py --study?`);
        let method = design ? design[set] ?? 'unused' : null;
        if (set === 'practice') method = 'practice';
        return { job, scene, set, method };
    });
}

// one event = one row of cvat.events, payload parsed
function fetchEvents(jobIds, minutes = null) {
    const since = minutes ? ` AND timestamp > now() - INTERVAL ${Number(minutes)} MINUTE` : '';
    const out = clickhouse(
        'SELECT scope, obj_name, obj_id, obj_val, source, toString(timestamp) AS ts, count, duration, ' +
        'project_id, task_id, job_id, user_id, payload FROM cvat.events ' +
        `WHERE job_id IN (${jobIds.join(',')})${since} ORDER BY ts FORMAT JSONEachRow`,
    );
    return out.split('\n').filter(Boolean).map((line) => {
        const { ts, ...row } = JSON.parse(line);
        let payload = {};
        try { payload = row.payload ? JSON.parse(row.payload) : {}; } catch { payload = {}; }
        return { ...row, timestamp: ts, payload };
    });
}

// the event types the study relies on
const CATEGORIES = [
    { key: 'auto_click', required: true, test: (e) => e.obj_name === 'auto_cuboid_proposal' && e.obj_val === 'click' },
    { key: 'auto_turn_Y', required: true, test: (e) => e.obj_name === 'auto_cuboid_proposal' && e.obj_val === 'turn' },
    { key: 'auto_cancel_Esc', required: true, test: (e) => e.obj_name === 'auto_cuboid_proposal' && e.obj_val === 'cancel' },
    { key: 'detector_request', required: false, test: (e) => e.obj_name === 'auto_cuboid_proposal' && e.obj_val === 'detecting' },
    { key: 'draw_object', required: true, test: (e) => e.scope === 'draw:object' },
    { key: 'edit_move', required: true, test: (e) => e.scope === 'drag:object' && e.obj_name === 'cuboid3d' },
    {
        key: 'edit_resize',
        required: true,
        test: (e) => e.obj_name === 'cuboid3d' && (e.payload.kinds || []).includes('resize'),
    },
    {
        key: 'edit_rotate',
        required: true,
        test: (e) => e.obj_name === 'cuboid3d' && (e.payload.kinds || []).includes('rotate'),
    },
    { key: 'save_job', required: true, test: (e) => e.scope === 'save:job' },
];

function countCategories(events) {
    return Object.fromEntries(CATEGORIES.map((c) => [c.key, events.filter(c.test).length]));
}

// detector waiting time: from a 'detecting' event to the next 'click' proposal of the same client
function detectorWaits(events) {
    const waits = [];
    const open = new Map();
    for (const e of events) {
        if (e.obj_name !== 'auto_cuboid_proposal') continue;
        const client = e.payload.client_id ?? 'unknown';
        if (e.obj_val === 'detecting') open.set(client, Date.parse(`${e.timestamp}Z`));
        else if (e.obj_val === 'click' && open.has(client)) {
            waits.push(Date.parse(`${e.timestamp}Z`) - open.get(client));
            open.delete(client);
        }
    }
    const sorted = [...waits].sort((a, b) => a - b);
    return {
        count: waits.length,
        firstMs: waits[0] ?? null,
        medianMs: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null,
        maxMs: sorted.length ? sorted[sorted.length - 1] : null,
    };
}

function containerStatus(names) {
    const out = run('docker', ['ps', '-a', '--format', '{{.Names}}\t{{.Status}}\t{{.Image}}'], { allowFail: true }) || '';
    const rows = Object.fromEntries(out.split('\n').filter(Boolean).map((l) => {
        const [name, status, image] = l.split('\t');
        return [name, { status, image }];
    }));
    return Object.fromEntries(names.map((n) => [n, rows[n] || { status: 'missing', image: null }]));
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const git = (gitArgs) => (run('git', ['-C', repoRoot, ...gitArgs], { allowFail: true }) || '').trim() || null;

const useTask = args.task && args.task !== 'true';
const jobs = useTask ? studyJobs(args.task, args.member && args.member !== 'true' ? args.member : null) :
    parseJobs(args.jobs);
// jobs a member does not use are not exported
const jobIds = jobs.filter((j) => j.method !== 'unused').map((j) => j.job);

// ------------------------------------------------------------------ plan mode (what to do in which job)
if (args.plan) {
    if (!useTask || !STUDY_METHODS[args.member]) fail('--plan needs --member TV1..TV5 and --task <id>');
    const order = ['practice', ...STUDY_METHODS[args.member].order];
    console.log(`${args.member}, task ${args.task}: do the jobs in this order, Save after each frame` +
        `${STUDY_METHODS[args.member].pilot ? ' (PILOT: not counted in the results)' : ''}`);
    order.forEach((set, i) => {
        const j = jobs.find((x) => x.set === set);
        if (!j) fail(`no job for ${set} in task ${args.task}`);
        console.log(`  ${i}. job ${String(j.job).padEnd(5)} ${set.padEnd(8)} ${j.scene}  ${CVAT_URL}/tasks/${args.task}/jobs/${j.job}`);
        console.log(`       ${METHOD_HOWTO[j.method]}`);
    });
    for (const j of jobs.filter((x) => x.method === 'unused')) {
        console.log(`  -  job ${String(j.job).padEnd(5)} ${j.set.padEnd(8)} ${j.scene}  ${METHOD_HOWTO.unused}`);
    }
    if (!STUDY_METHODS[args.member].gpu) console.log('  (no NVIDIA GPU: no detector job)');
    process.exit(0);
}

// ------------------------------------------------------------------ check mode (smoke test)
if (args.check) {
    const minutes = Number(args.minutes || 60);
    const events = fetchEvents(jobIds, minutes);
    const counts = countCategories(events);
    const services = containerStatus(['cvat_ui', 'cvat_server', 'cvat_vector', 'cvat_clickhouse', 'traefik', 'nuclio']);
    console.log(`Code: ${git(['describe', '--tags', '--always', '--dirty'])}  (commit ${git(['rev-parse', '--short', 'HEAD'])})`);
    console.log('Containers:');
    for (const [name, s] of Object.entries(services)) {
        console.log(`  ${s.status.startsWith('Up') ? 'ok     ' : 'PROBLEM'} ${name.padEnd(16)} ${s.status}`);
    }
    console.log(`Events of job(s) ${jobIds.join(', ')} in the last ${minutes} min: ${events.length}`);
    let missing = 0;
    for (const c of CATEGORIES) {
        const n = counts[c.key];
        const state = n > 0 ? 'ok     ' : (c.required ? 'MISSING' : 'warning');
        if (!n && c.required) missing++;
        console.log(`  ${state} ${c.key.padEnd(18)} ${n}${!n && !c.required ? ' (only when the 3D detector is used)' : ''}`);
    }
    const waits = detectorWaits(events);
    if (waits.count) console.log(`Detector waiting: first ${waits.firstMs} ms, median ${waits.medianMs} ms (n=${waits.count})`);
    if (!events.length) {
        console.log('No events: is cvat_vector running? Events are sent every ~2 min and on Save; wait and run again.');
    }
    console.log(missing ? `\nSMOKE TEST FAILED: ${missing} required event type(s) missing` : '\nSMOKE TEST PASSED');
    process.exit(missing ? 1 : 0);
}

// ------------------------------------------------------------------ export mode
const member = args.member;
if (!member || member === 'true' || !/^[A-Za-z0-9_-]+$/.test(member)) fail('--member (letters, digits, _ or -) is required');

const date = new Date().toISOString().slice(0, 10);
const outRoot = path.resolve(args.out || 'n1-01c-study-export');
const name = `${member}_${date}`;
const dir = path.join(outRoot, name);
fs.mkdirSync(dir, { recursive: true });

// jobs.json: task, frames and scene of every job (scene = point cloud file name of the first frame)
const jobRows = psql(
    'select j.id, s.task_id, s.start_frame, s.stop_frame, ' +
    '(select string_agg(i.path, \',\' order by i.frame) from engine_image i ' +
    'where i.data_id = t.data_id and i.frame between s.start_frame and s.stop_frame) ' +
    'from engine_job j join engine_segment s on s.id = j.segment_id join engine_task t on t.id = s.task_id ' +
    `where j.id in (${jobIds.join(',')}) order by j.id;`,
).split('\n').filter(Boolean).map((line) => {
    const [job, task, start, stop, paths] = line.split('|');
    const files = (paths || '').split(',').filter(Boolean);
    const scene = (files[0] || '').match(/scene-\d+/)?.[0] ?? null;
    const spec = jobs.find((j) => j.job === Number(job));
    return {
        job: Number(job), task: Number(task), startFrame: Number(start), stopFrame: Number(stop),
        scene, set: spec.set, method: spec.method, files,
    };
});
const foundJobs = new Set(jobRows.map((r) => r.job));
for (const id of jobIds) if (!foundJobs.has(id)) fail(`job ${id} not found in this CVAT`);
fs.writeFileSync(path.join(dir, 'jobs.json'), JSON.stringify(jobRows, null, 2));

// shapes.psv: saved cuboids (task frame | label | points), as in eval_cvat_task.mjs; one file, with the job id first
const shapes = psql(
    'select s.job_id, s.frame, lower(l.name), s.points from engine_labeledshape s ' +
    'join engine_label l on l.id = s.label_id ' +
    `where s.job_id in (${jobIds.join(',')}) and s.type = 'cuboid' order by s.job_id, s.frame, s.id;`,
);
fs.writeFileSync(path.join(dir, 'shapes.psv'), shapes);

// events.csv: personal fields are not exported; the member code replaces the user name
const events = fetchEvents(jobIds);
const csvCell = (v) => {
    if (v === null || v === undefined) return '';
    const s = typeof v === 'string' ? v : JSON.stringify(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const columns = ['member', 'timestamp', 'scope', 'obj_name', 'obj_id', 'obj_val', 'source', 'count', 'duration',
    'task_id', 'job_id', 'user_id', 'payload'];
const lines = [columns.join(',')];
for (const e of events) {
    const { request, ...payload } = e.payload; // drop the request block (user agent)
    lines.push([member, e.timestamp, e.scope, e.obj_name, e.obj_id, e.obj_val, e.source, e.count, e.duration,
        e.task_id, e.job_id, e.user_id, payload].map(csvCell).join(','));
}
fs.writeFileSync(path.join(dir, 'events.csv'), `${lines.join('\n')}\n`);

if (args.sheet && args.sheet !== 'true') fs.copyFileSync(path.resolve(args.sheet), path.join(dir, 'sheet.csv'));

// manifest.json
let cvatVersion = null;
try {
    const about = await (await fetch(`${CVAT_URL}/api/server/about`)).json();
    cvatVersion = about.version;
} catch { cvatVersion = null; }
const gpu = (run('nvidia-smi', ['--query-gpu=name,driver_version,memory.total', '--format=csv,noheader'],
    { allowFail: true }) || '').trim() || null;
const perJob = Object.fromEntries(jobRows.map((r) => {
    const ev = events.filter((e) => Number(e.job_id) === r.job);
    return [r.job, {
        scene: r.scene, set: r.set, method: r.method, events: ev.length, counts: countCategories(ev),
        savedCuboids: shapes.split('\n').filter((l) => l.startsWith(`${r.job}|`)).length,
        firstEvent: ev[0]?.timestamp ?? null, lastEvent: ev[ev.length - 1]?.timestamp ?? null,
    }];
}));
const manifest = {
    member,
    pilot: Boolean(STUDY_METHODS[member]?.pilot),
    gpu: STUDY_METHODS[member]?.gpu ?? null,
    exportedAt: new Date().toISOString(),
    timestampsAre: 'UTC',
    code: {
        describe: git(['describe', '--tags', '--always', '--dirty']),
        commit: git(['rev-parse', 'HEAD']),
        branch: git(['rev-parse', '--abbrev-ref', 'HEAD']),
    },
    cvatVersion,
    containers: containerStatus(['cvat_ui', 'cvat_server', 'cvat_vector', 'nuclio-nuclio-n101c-centerpoint']),
    // exact build of the UI that produced the events (same tag, different builds -> different ids)
    uiImageId: (run('docker', ['inspect', '--format', '{{.Image}}', 'cvat_ui'], { allowFail: true }) || '').trim() || null,
    machine: {
        os: `${os.platform()} ${os.release()}`,
        cpu: os.cpus()[0]?.model ?? null,
        cpuCount: os.cpus().length,
        ramGB: Math.round(os.totalmem() / 2 ** 30),
        gpu,
    },
    detectorWaiting: detectorWaits(events),
    jobs: perJob,
};
fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));

// pack: on Windows the system bsdtar writes a .zip (the tar of Git Bash is GNU tar, it cannot);
// elsewhere a .tar.gz. Relative paths only (GNU tar reads "C:..." as a remote host).
function pack() {
    const winTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    const useZip = process.platform === 'win32' && fs.existsSync(winTar);
    const file = `${name}.${useZip ? 'zip' : 'tar.gz'}`;
    const res = spawnSync(useZip ? winTar : 'tar', [useZip ? '-a' : '-z', '-cf', file, name], {
        cwd: outRoot, encoding: 'utf8',
    });
    const full = path.join(outRoot, file);
    return res.status === 0 && fs.existsSync(full) && fs.statSync(full).size > 0 ? full : null;
}
const archive = pack();
const packed = archive !== null;

console.log(`Code ${manifest.code.describe}; ${events.length} events; ${perJob ? Object.keys(perJob).length : 0} job(s)`);
for (const [job, s] of Object.entries(perJob)) {
    console.log(`  job ${job} ${s.scene ?? '?'} ${s.set ?? '-'} ${s.method ?? '-'}: ${s.events} events, ` +
        `${s.savedCuboids} saved cuboids`);
}
if (manifest.code.describe?.endsWith('-dirty')) console.log('WARNING: the working tree has local changes');
console.log(packed ? `Written: ${archive}` : `Written (not packed): ${dir}`);
