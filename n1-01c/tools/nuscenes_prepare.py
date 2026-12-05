"""N1-01C: prepare nuScenes data for the auto-cuboid evaluation (no nuscenes-devkit needed, numpy only).

Outputs (in --out):
  priors_nuscenes.json / .md   dimension statistics per class (mean, median, p5, p95), computed from ALL
                               sample_annotation rows of the version (size is [w, l, h] in nuScenes!)
  frames/<idx>.bin             LIDAR_TOP key-frame points, float32 x y z, sensor frame
  frames.json                  GT boxes of each frame converted to the LIDAR_TOP frame
                               {cx, cy, cz, l, w, h, yaw, label, category, num_lidar_pts}
  cvat_upload/pointcloud/*.pcd binary PCD files for a CVAT 3D task (first --cvat-frames frames)

Frames: LIDAR_TOP is x right? / y forward? — the script does not assume it: boxes are transformed with
the calibrated_sensor + ego_pose records, so points and boxes are in the same frame whatever its axes are.

Usage:
  python n1-01c/tools/nuscenes_prepare.py --root D:/data/nuscenes --version v1.0-mini --out ../data/nuscenes_eval
"""

import argparse
import json
import math
import os
from collections import defaultdict

import numpy as np

CLASS_MAP = {
    "vehicle.car": "car",
    "vehicle.truck": "truck",
    "vehicle.bus.bendy": "bus",
    "vehicle.bus.rigid": "bus",
    "vehicle.trailer": "trailer",
    "vehicle.construction": "construction_vehicle",
    "vehicle.bicycle": "bicycle",
    "vehicle.motorcycle": "motorcycle",
    "movable_object.trafficcone": "traffic_cone",
    "movable_object.barrier": "barrier",
}


def class_of(category):
    if category in CLASS_MAP:
        return CLASS_MAP[category]
    if category.startswith("human.pedestrian"):
        return "pedestrian"
    return None


def quat_to_rot(q):
    w, x, y, z = q
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])


def load(root, version, name):
    with open(os.path.join(root, version, f"{name}.json"), encoding="utf-8") as f:
        return json.load(f)


def write_pcd(path, xyz):
    n = xyz.shape[0]
    header = (
        "# .PCD v0.7 - Point Cloud Data file format\nVERSION 0.7\nFIELDS x y z\nSIZE 4 4 4\nTYPE F F F\n"
        f"COUNT 1 1 1\nWIDTH {n}\nHEIGHT 1\nVIEWPOINT 0 0 0 1 0 0 0\nPOINTS {n}\nDATA binary\n"
    )
    with open(path, "wb") as f:
        f.write(header.encode("ascii"))
        f.write(np.ascontiguousarray(xyz, dtype="<f4").tobytes())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", required=True, help="nuScenes root (contains samples/, sweeps/, v1.0-mini/)")
    ap.add_argument("--version", default="v1.0-mini")
    ap.add_argument("--out", required=True)
    ap.add_argument("--max-frames", type=int, default=0, help="0 = all key frames")
    ap.add_argument("--frame-step", type=int, default=1, help="use every N-th key frame")
    ap.add_argument("--cvat-frames", type=int, default=10, help="number of frames exported as PCD for CVAT")
    args = ap.parse_args()

    os.makedirs(os.path.join(args.out, "frames"), exist_ok=True)
    os.makedirs(os.path.join(args.out, "cvat_upload", "pointcloud"), exist_ok=True)

    sensors = {s["token"]: s for s in load(args.root, args.version, "sensor")}
    calib = {c["token"]: c for c in load(args.root, args.version, "calibrated_sensor")}
    poses = {p["token"]: p for p in load(args.root, args.version, "ego_pose")}
    categories = {c["token"]: c["name"] for c in load(args.root, args.version, "category")}
    instances = {i["token"]: i for i in load(args.root, args.version, "instance")}
    samples = load(args.root, args.version, "sample")
    annotations = load(args.root, args.version, "sample_annotation")

    # ---- 1. dimension statistics over all annotations (size = [w, l, h])
    sizes = defaultdict(list)
    for ann in annotations:
        cls = class_of(categories[instances[ann["instance_token"]]["category_token"]])
        if cls:
            w, l, h = ann["size"]
            sizes[cls].append((l, w, h))
    stats = {}
    for cls, values in sorted(sizes.items()):
        arr = np.array(values)
        stats[cls] = {
            "samples": int(arr.shape[0]),
            **{
                key: dict(zip(["length", "width", "height"], [round(float(v), 3) for v in fn(arr)]))
                for key, fn in [
                    ("mean", lambda a: a.mean(0)),
                    ("median", lambda a: np.median(a, 0)),
                    ("p5", lambda a: np.percentile(a, 5, 0)),
                    ("p95", lambda a: np.percentile(a, 95, 0)),
                    ("std", lambda a: a.std(0)),
                ]
            },
        }
    with open(os.path.join(args.out, "priors_nuscenes.json"), "w", encoding="utf-8") as f:
        json.dump({"version": args.version, "note": "size [w,l,h] reordered to length,width,height", "classes": stats}, f, indent=2)
    lines = [f"# nuScenes {args.version} dimension statistics (meters, length / width / height)", "",
             "| Class | n | mean | median | p5 | p95 | std |", "|---|---:|---|---|---|---|---|"]
    fmt = lambda d: f"{d['length']:.2f} / {d['width']:.2f} / {d['height']:.2f}"  # noqa: E731
    for cls, s in stats.items():
        lines.append(f"| {cls} | {s['samples']} | {fmt(s['mean'])} | {fmt(s['median'])} | {fmt(s['p5'])} | {fmt(s['p95'])} | {fmt(s['std'])} |")
    with open(os.path.join(args.out, "priors_nuscenes.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    print("\n".join(lines))

    # ---- 2. key frames in the LIDAR_TOP frame
    sample_data = load(args.root, args.version, "sample_data")
    lidar_by_sample = {}
    for sd in sample_data:
        if not sd["is_key_frame"]:
            continue
        channel = sensors[calib[sd["calibrated_sensor_token"]]["sensor_token"]]["channel"]
        if channel == "LIDAR_TOP":
            lidar_by_sample[sd["sample_token"]] = sd
    anns_by_sample = defaultdict(list)
    for ann in annotations:
        anns_by_sample[ann["sample_token"]].append(ann)

    samples = sorted(samples, key=lambda s: (s["scene_token"], s["timestamp"]))[:: args.frame_step]
    if args.max_frames:
        samples = samples[: args.max_frames]

    frames = []
    for idx, sample in enumerate(samples):
        sd = lidar_by_sample.get(sample["token"])
        if sd is None:
            continue
        pts = np.fromfile(os.path.join(args.root, sd["filename"]), dtype=np.float32).reshape(-1, 5)[:, :3]
        pts = pts[np.isfinite(pts).all(1)]
        cs = calib[sd["calibrated_sensor_token"]]
        pose = poses[sd["ego_pose_token"]]
        r_ego, t_ego = quat_to_rot(pose["rotation"]), np.array(pose["translation"])
        r_cs, t_cs = quat_to_rot(cs["rotation"]), np.array(cs["translation"])
        boxes = []
        for ann in anns_by_sample[sample["token"]]:
            category = categories[instances[ann["instance_token"]]["category_token"]]
            cls = class_of(category)
            if cls is None:
                continue
            center = r_cs.T @ (r_ego.T @ (np.array(ann["translation"]) - t_ego) - t_cs)
            rot = r_cs.T @ r_ego.T @ quat_to_rot(ann["rotation"])
            heading = rot @ np.array([1.0, 0.0, 0.0])
            w, l, h = ann["size"]
            boxes.append({
                "label": cls, "category": category,
                "cx": float(center[0]), "cy": float(center[1]), "cz": float(center[2]),
                "l": float(l), "w": float(w), "h": float(h),
                "yaw": float(math.atan2(heading[1], heading[0])),
                "num_lidar_pts": int(ann["num_lidar_pts"]),
            })
        name = f"{idx:04d}"
        pts.astype("<f4").tofile(os.path.join(args.out, "frames", f"{name}.bin"))
        if len([f for f in frames if f.get("cvat")]) < args.cvat_frames:
            write_pcd(os.path.join(args.out, "cvat_upload", "pointcloud", f"{name}.pcd"), pts)
            cvat = True
        else:
            cvat = False
        frames.append({"name": name, "sample_token": sample["token"], "lidar_file": sd["filename"],
                       "bin": f"frames/{name}.bin", "boxes": boxes, "cvat": cvat})
    with open(os.path.join(args.out, "frames.json"), "w", encoding="utf-8") as f:
        json.dump({"dataset": f"nuScenes {args.version}", "frame": "LIDAR_TOP", "frames": frames}, f)
    print(f"{len(frames)} frames, {sum(len(f['boxes']) for f in frames)} boxes -> {args.out}")


if __name__ == "__main__":
    main()
