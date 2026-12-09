"""N1-01C: instance tokens and LiDAR poses of the key frames of frames.json (nuScenes), for eval_propagation.mjs.

For each sample of frames.json: the next sample token, the LIDAR_TOP -> global transform (rotation 3x3,
translation) and the instance token of each GT box of frames.json (matched on the box center, same computation
as nuscenes_prepare.py). Reads only the nuScenes metadata (no point cloud).

Usage:
  python n1-01c/tools/nuscenes_tracks.py --root D:/Datasets/nuscenes-mini --version v1.0-mini
         --frames ../data/nuscenes_eval/frames.json --out ../data/nuscenes_eval/tracks.json
"""
import argparse
import json
import os
from collections import defaultdict

import numpy as np

from nuscenes_prepare import load, quat_to_rot


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", required=True)
    ap.add_argument("--version", default="v1.0-mini")
    ap.add_argument("--frames", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    with open(args.frames, encoding="utf-8") as f:
        frames = json.load(f)["frames"]
    sensors = {s["token"]: s for s in load(args.root, args.version, "sensor")}
    calib = {c["token"]: c for c in load(args.root, args.version, "calibrated_sensor")}
    poses = {p["token"]: p for p in load(args.root, args.version, "ego_pose")}
    samples = {s["token"]: s for s in load(args.root, args.version, "sample")}
    lidar_by_sample = {}
    for sd in load(args.root, args.version, "sample_data"):
        if sd["is_key_frame"] and sensors[calib[sd["calibrated_sensor_token"]]["sensor_token"]]["channel"] == "LIDAR_TOP":
            lidar_by_sample[sd["sample_token"]] = sd
    anns_by_sample = defaultdict(list)
    for ann in load(args.root, args.version, "sample_annotation"):
        anns_by_sample[ann["sample_token"]].append(ann)

    out = {}
    unmatched = 0
    for frame in frames:
        token = frame["sample_token"]
        sd = lidar_by_sample[token]
        cs = calib[sd["calibrated_sensor_token"]]
        pose = poses[sd["ego_pose_token"]]
        r_ego, t_ego = quat_to_rot(pose["rotation"]), np.array(pose["translation"])
        r_cs, t_cs = quat_to_rot(cs["rotation"]), np.array(cs["translation"])
        # lidar -> global: p_g = R p_l + t
        rot = r_ego @ r_cs
        trans = r_ego @ t_cs + t_ego
        centers = []
        for ann in anns_by_sample[token]:
            c = r_cs.T @ (r_ego.T @ (np.array(ann["translation"]) - t_ego) - t_cs)
            centers.append((c, ann["instance_token"]))
        instances = []
        for box in frame["boxes"]:
            p = np.array([box["cx"], box["cy"], box["cz"]])
            best = min(centers, key=lambda ci: float(np.linalg.norm(ci[0] - p)), default=None)
            if best is None or np.linalg.norm(best[0] - p) > 1e-3:
                instances.append(None)
                unmatched += 1
            else:
                instances.append(best[1])
        out[token] = {
            "next": samples[token]["next"] or None,
            "scene": samples[token]["scene_token"],
            "rotation": rot.tolist(),
            "translation": trans.tolist(),
            "instances": instances,
        }
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump({"version": args.version, "samples": out}, f)
    print(f"{len(out)} samples, {unmatched} boxes without instance written to {args.out}")


if __name__ == "__main__":
    main()
