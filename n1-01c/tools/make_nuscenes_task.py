"""N1-01C: build a CVAT 3D task zip from nuScenes v1.0-mini for manual testing of auto cuboid.

Picks N key frames per scene (evenly spaced), writes binary PCD (LIDAR_TOP, sensor frame) and the
camera images of the same sample as related images (Supervisely point cloud layout):

  pointcloud/<name>.pcd
  related_images/<name>_pcd/CAM_FRONT.jpg          (--cameras front, default)
  related_images/<name>_pcd/CAM_*.jpg               (--cameras all: the 6 cameras)

The images are shown next to the point cloud in CVAT for reference only (CVAT does not project cuboids).

--sweeps N (N > 1) merges the key frame with the N-1 previous LiDAR sweeps in the key frame (as nuScenes
detectors are trained) and --intensity keeps the intensity; both write the PCD fields "x y z intensity t"
(t = time lag in s). The geometric auto cuboid uses x y z only; the CenterPoint function uses all fields.

Frame names start with the scene index, so with segment_size = frames-per-scene every job is one scene.
No annotations are included: the task starts empty.

--only scene-0103:6,... keeps only these frames (index in the per-scene grid); the names stay those of the full
task, so a frame can be matched with the same frame of the full task and of nuscenes_prepare.py.

--study builds the user-study task (plan, section 3.4): 10 sweeps + intensity, 6 cameras, one frame per set,
chosen so that each set has 15-17 cars with >= 5 LiDAR points within 30 m (nuScenes GT, daytime scenes):
  S1 scene-0103 frame 6, S2 scene-0655 frame 8, S3 scene-0916 frame 3, practice scene-0757 frame 6.
Create the CVAT task with Segment size = 1 (one job per frame).

Usage:
  python n1-01c/tools/make_nuscenes_task.py --root D:/Datasets/nuscenes-mini --out ../data/n101c_study --study
  python n1-01c/tools/make_nuscenes_task.py --root D:/Datasets/nuscenes-mini --out ../data/nuscenes_task --per-scene 10
  python n1-01c/tools/make_nuscenes_task.py --root D:/Datasets/nuscenes-mini --out ../data/nuscenes_task_s10 \
      --per-scene 10 --sweeps 10 --intensity --zip-name n101c_nuscenes_mini_s10_task.zip
  python n1-01c/tools/make_nuscenes_task.py --root D:/Datasets/nuscenes-mini --out ../data/nuscenes_task_s10_6cam \
      --per-scene 10 --sweeps 10 --intensity --cameras all --zip-name n101c_nuscenes_mini_s10_6cam_task.zip
"""

import argparse
import json
import os
import sys
import zipfile
from collections import defaultdict

import numpy as np

# user study frames: scene -> index in the grid of 10 frames per scene (see --study)
STUDY_FRAMES = "scene-0103:6,scene-0655:8,scene-0757:6,scene-0916:3"

CAMERAS_ALL = ["CAM_FRONT_LEFT", "CAM_FRONT", "CAM_FRONT_RIGHT", "CAM_BACK_LEFT", "CAM_BACK", "CAM_BACK_RIGHT"]


def check_layout(root, version, sweeps):
    """Stops with a clear message when the nuScenes folders are not where the script reads them:
    <root>/<version>/*.json, <root>/samples, and <root>/sweeps when --sweeps > 1 (maps are not used)."""
    root = os.path.abspath(root)
    problems, hints = [], []
    if not os.path.isdir(root):
        problems.append(f"--root does not exist: {root}")
    else:
        meta = os.path.join(root, version)
        if not os.path.isfile(os.path.join(meta, "scene.json")):
            problems.append(f"missing {os.path.join(meta, 'scene.json')}")
            if os.path.isfile(os.path.join(root, "scene.json")):
                hints.append(f"--root points at the {version} folder itself: use its parent, "
                             f"--root {os.path.dirname(root)}")
            nested = [d for d in os.listdir(root) if os.path.isfile(os.path.join(root, d, version, "scene.json"))]
            if nested:
                hints.append(f"the data is one level deeper: --root {os.path.join(root, nested[0])}")
        needed = ["samples"] + (["sweeps"] if sweeps > 1 else [])
        for folder in needed:
            if not os.path.isdir(os.path.join(root, folder)):
                problems.append(f"missing folder {os.path.join(root, folder)}")
                if os.path.isdir(os.path.join(meta, folder)):
                    hints.append(f"'{folder}' is inside {meta}: move it up next to {version} "
                                 f"(the archive was unpacked into the {version} folder)")
    if problems:
        layout = (f"expected layout:\n  {root}\\{version}\\scene.json (and the other .json files)\n"
                  f"  {root}\\samples\\LIDAR_TOP\\...\n  {root}\\sweeps\\LIDAR_TOP\\... (needed for --sweeps > 1)")
        sys.exit("nuScenes folder layout is wrong:\n  - " + "\n  - ".join(problems) +
                 ("\nfix:\n  - " + "\n  - ".join(hints) if hints else "") + "\n" + layout)


def load(root, version, name):
    with open(os.path.join(root, version, f"{name}.json"), encoding="utf-8") as f:
        return json.load(f)


def pcd_bytes(points):
    """points: N x 3 (x y z) or N x 5 (x y z intensity t) -> binary float32 PCD."""
    n, k = points.shape
    fields = "x y z" if k == 3 else "x y z intensity t"
    header = (
        "# .PCD v0.7 - Point Cloud Data file format\nVERSION 0.7\n"
        f"FIELDS {fields}\nSIZE {' '.join(['4'] * k)}\nTYPE {' '.join(['F'] * k)}\nCOUNT {' '.join(['1'] * k)}\n"
        f"WIDTH {n}\nHEIGHT 1\nVIEWPOINT 0 0 0 1 0 0 0\nPOINTS {n}\nDATA binary\n"
    )
    return header.encode("ascii") + np.ascontiguousarray(points, dtype="<f4").tobytes()


def quat_to_rot(q):
    w, x, y, z = q
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])


def sensor_to_global(sd, calib, poses):
    cs, pose = calib[sd["calibrated_sensor_token"]], poses[sd["ego_pose_token"]]
    r = quat_to_rot(pose["rotation"]) @ quat_to_rot(cs["rotation"])
    t = quat_to_rot(pose["rotation"]) @ np.array(cs["translation"]) + np.array(pose["translation"])
    return r, t


def merged_points(root, key_sd, sd_by_token, calib, poses, sweeps):
    """Key frame + previous sweeps in the key LIDAR_TOP frame: x y z intensity t (as detect_nuscenes.py)."""
    r_key, t_key = sensor_to_global(key_sd, calib, poses)
    clouds, sd = [], key_sd
    for k in range(sweeps):
        pts = np.fromfile(os.path.join(root, sd["filename"]), dtype=np.float32).reshape(-1, 5)[:, :4].copy()
        if k > 0:
            pts = pts[~((np.abs(pts[:, 0]) < 1.0) & (np.abs(pts[:, 1]) < 1.0))]
            r, t = sensor_to_global(sd, calib, poses)
            pts[:, :3] = ((pts[:, :3] @ r.T + t) - t_key) @ r_key
        lag = (key_sd["timestamp"] - sd["timestamp"]) / 1e6
        clouds.append(np.hstack([pts, np.full((pts.shape[0], 1), lag, dtype=np.float32)]))
        if not sd["prev"]:
            break
        sd = sd_by_token[sd["prev"]]
    points = np.concatenate(clouds).astype(np.float32)
    return points[np.isfinite(points).all(1)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", required=True)
    ap.add_argument("--version", default="v1.0-mini")
    ap.add_argument("--out", required=True)
    ap.add_argument("--per-scene", type=int, default=10)
    ap.add_argument("--no-images", action="store_true")
    ap.add_argument("--sweeps", type=int, default=1, help="merge the key frame with N-1 previous sweeps")
    ap.add_argument("--intensity", action="store_true", help="write intensity and time lag fields")
    ap.add_argument("--zip-name", default="n101c_nuscenes_mini_task.zip")
    ap.add_argument("--cameras", choices=["front", "all"], default="front",
                    help="related images: CAM_FRONT only, or the 6 cameras")
    ap.add_argument("--only", default="", help="keep only these frames: scene-0103:6,scene-0655:8,...")
    ap.add_argument("--study", action="store_true",
                    help="user-study task: --per-scene 10 --sweeps 10 --intensity --cameras all --only <study frames>")
    args = ap.parse_args()
    if args.study:
        args.per_scene, args.sweeps, args.intensity, args.cameras = 10, 10, True, "all"
        args.only = STUDY_FRAMES
        if args.zip_name == "n101c_nuscenes_mini_task.zip":
            args.zip_name = "n101c_study_task.zip"
    check_layout(args.root, args.version, args.sweeps)
    only = defaultdict(set)
    for item in filter(None, args.only.split(",")):
        scene_name, index = item.split(":")
        only[scene_name].add(int(index))

    scenes = sorted(load(args.root, args.version, "scene"), key=lambda s: s["name"])
    samples = load(args.root, args.version, "sample")
    sensors = {s["token"]: s for s in load(args.root, args.version, "sensor")}
    calib = {c["token"]: c for c in load(args.root, args.version, "calibrated_sensor")}
    poses = {p["token"]: p for p in load(args.root, args.version, "ego_pose")}
    sample_data = load(args.root, args.version, "sample_data")
    sd_by_token = {sd["token"]: sd for sd in sample_data}
    key_data, key_lidar = defaultdict(dict), {}
    for sd in sample_data:
        if sd["is_key_frame"]:
            channel = sensors[calib[sd["calibrated_sensor_token"]]["sensor_token"]]["channel"]
            key_data[sd["sample_token"]][channel] = sd["filename"]
            if channel == "LIDAR_TOP":
                key_lidar[sd["sample_token"]] = sd

    by_scene = defaultdict(list)
    for s in samples:
        by_scene[s["scene_token"]].append(s)

    os.makedirs(args.out, exist_ok=True)
    zip_path = os.path.join(args.out, args.zip_name)
    index = []
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_STORED) as zf:
        for si, scene in enumerate(scenes):
            items = sorted(by_scene[scene["token"]], key=lambda s: s["timestamp"])
            picks = np.linspace(0, len(items) - 1, num=min(args.per_scene, len(items))).round().astype(int)
            for fi, k in enumerate(picks):
                if only and fi not in only.get(scene["name"], ()):
                    continue
                sample = items[k]
                files = key_data[sample["token"]]
                name = f"{si:02d}_{scene['name']}_{fi:02d}"
                pts = merged_points(args.root, key_lidar[sample["token"]], sd_by_token, calib, poses, args.sweeps)
                if args.sweeps == 1 and not args.intensity:
                    pts = pts[:, :3]
                zf.writestr(f"pointcloud/{name}.pcd", pcd_bytes(pts))
                cameras = CAMERAS_ALL if args.cameras == "all" else ["CAM_FRONT"]
                for cam in ([] if args.no_images else cameras):
                    if cam in files:
                        zf.write(os.path.join(args.root, files[cam]), f"related_images/{name}_pcd/{cam}.jpg")
                index.append({"name": name, "scene": scene["name"], "description": scene["description"],
                              "sample_token": sample["token"], "points": int(pts.shape[0])})
    with open(os.path.join(args.out, "index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, indent=1)
    if only and len(index) != sum(len(v) for v in only.values()):
        raise SystemExit(f"--only: {len(index)} frames found, expected {sum(len(v) for v in only.values())}")
    print(f"{len(index)} frames from {len({i['scene'] for i in index})} scenes -> {zip_path} "
          f"({os.path.getsize(zip_path) / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
