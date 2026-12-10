"""N1-01C: run CenterPoint (mmdetection3d, nuScenes) on nuScenes key frames and dump detections.

Runs inside the n101c/detector image. Boxes are in the LIDAR_TOP frame of the key frame (same frame as
frames.json produced by n1-01c/tools/nuscenes_prepare.py), so eval_offline.mjs can use them directly.

Input variants (to know what the model needs from the CVAT data):
  --sweeps 10 --intensity raw   native nuScenes input (key frame + 9 previous sweeps, intensity, time lag)
  --sweeps 1  --intensity raw   single sweep, with intensity
  --sweeps 1  --intensity zero  single sweep, xyz only = what the current CVAT PCD carries
  --tta                         test-time flip augmentation (F-7): the cloud also mirrored in y, in x and in both
                                (the checkpoint was trained with these flips), boxes mapped back and fused per class

Output JSON: {"meta": {...}, "detections": {sample_token: [{x,y,z,l,w,h,yaw,score,label}]}}
z is the box CENTER (gravity center), yaw is around +z from +x.

Usage (container):
  python detect_nuscenes.py --root /data/nuscenes --ckpt /models/centerpoint_voxel01_nus.pth \
      --scenes scene-0103,scene-0916 --sweeps 10 --intensity raw --out /out/det_minival_s10.json
"""

import argparse
import copy
import json
import os
import time

import numpy as np

CONFIG = "centerpoint/centerpoint_voxel01_second_secfpn_head-circlenms_8xb4-cyclic-20e_nus-3d.py"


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


def sensor_to_global(sd, calib, poses):
    cs, pose = calib[sd["calibrated_sensor_token"]], poses[sd["ego_pose_token"]]
    r = quat_to_rot(pose["rotation"]) @ quat_to_rot(cs["rotation"])
    t = quat_to_rot(pose["rotation"]) @ np.array(cs["translation"]) + np.array(pose["translation"])
    return r, t


def build_points(root, key_sd, sd_by_token, calib, poses, sweeps, intensity):
    """Key frame + (sweeps-1) previous sweeps in the key LIDAR_TOP frame, columns x y z intensity time_lag."""
    r_key, t_key = sensor_to_global(key_sd, calib, poses)
    clouds = []
    sd = key_sd
    for k in range(sweeps):
        pts = np.fromfile(os.path.join(root, sd["filename"]), dtype=np.float32).reshape(-1, 5)[:, :4].copy()
        if k > 0:
            # same as mmdet3d LoadPointsFromMultiSweeps: drop points very close to the sensor
            near = (np.abs(pts[:, 0]) < 1.0) & (np.abs(pts[:, 1]) < 1.0)
            pts = pts[~near]
            r, t = sensor_to_global(sd, calib, poses)
            xyz_global = pts[:, :3] @ r.T + t
            pts[:, :3] = (xyz_global - t_key) @ r_key  # = r_key.T @ (p - t_key)
        lag = (key_sd["timestamp"] - sd["timestamp"]) / 1e6
        clouds.append(np.hstack([pts, np.full((pts.shape[0], 1), lag, dtype=np.float32)]))
        if not sd["prev"]:
            break
        sd = sd_by_token[sd["prev"]]
    points = np.concatenate(clouds).astype(np.float32)
    if intensity == "zero":
        points[:, 3] = 0.0
    return points


# F-7 test-time flips: (sx, sy) applied to x and y; a box comes back with x*sx, y*sy and the yaw mirrored
FLIPS = [(1, 1), (1, -1), (-1, 1), (-1, -1)]


def unflip(det, sx, sy):
    d = dict(det)
    d["x"], d["y"] = det["x"] * sx, det["y"] * sy
    c, s = np.cos(det["yaw"]) * sx, np.sin(det["yaw"]) * sy
    d["yaw"] = float(np.arctan2(s, c))
    return d


def fuse(runs, radius_scale=0.5, min_radius=0.3):
    """Boxes of the flipped runs fused per class. Greedy by score: a cluster takes at most one box per run within
    max(min_radius, radius_scale * max(l, w)) of the best box. Score = mean over the runs (0 when a run has no box),
    so a box seen in one run only is down-weighted. Center / size: score-weighted mean. Heading: score-weighted vote
    front / back against the best box, then the mean of the aligned angles."""
    n = len(runs)
    items = [(r, d) for r, dets in enumerate(runs) for d in dets]
    items.sort(key=lambda it: -it[1]["score"])
    used = [False] * len(items)
    out = []
    for i, (ri, best) in enumerate(items):
        if used[i]:
            continue
        used[i] = True
        members = {ri: best}
        radius = max(min_radius, radius_scale * max(best["l"], best["w"]))
        for j in range(i + 1, len(items)):
            rj, d = items[j]
            if used[j] or rj in members or d["label"] != best["label"]:
                continue
            if np.hypot(d["x"] - best["x"], d["y"] - best["y"]) <= radius:
                members[rj] = d
                used[j] = True
        ms = list(members.values())
        w = np.array([m["score"] for m in ms])
        fused = {k: float(np.dot(w, [m[k] for m in ms]) / w.sum()) for k in ("x", "y", "z", "l", "w", "h")}
        # heading: members within 90 deg of the best box vote for it, the others for the opposite direction
        diffs = [np.arctan2(np.sin(m["yaw"] - best["yaw"]), np.cos(m["yaw"] - best["yaw"])) for m in ms]
        same = sum(wk for wk, dk in zip(w, diffs) if abs(dk) <= np.pi / 2)
        ref = best["yaw"] if same >= w.sum() - same else best["yaw"] + np.pi
        aligned = []
        for m in ms:
            dk = np.arctan2(np.sin(m["yaw"] - ref), np.cos(m["yaw"] - ref))
            if abs(dk) > np.pi / 2:  # flipped member: its axis still counts
                dk = dk - np.pi if dk > 0 else dk + np.pi
            aligned.append(dk)
        yaw = ref + float(np.dot(w, aligned) / w.sum())
        fused["yaw"] = float(np.arctan2(np.sin(yaw), np.cos(yaw)))
        fused["score"] = float(w.sum() / n)
        fused["label"] = best["label"]
        fused["runs"] = len(ms)
        out.append(fused)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", required=True)
    ap.add_argument("--version", default="v1.0-mini")
    ap.add_argument("--ckpt", required=True)
    ap.add_argument("--scenes", default="scene-0103,scene-0916", help="comma list; default = nuScenes mini_val")
    ap.add_argument("--sweeps", type=int, default=10)
    ap.add_argument("--intensity", choices=["raw", "zero"], default="raw")
    ap.add_argument("--score-thr", type=float, default=0.05)
    ap.add_argument("--device", default="cuda:0")
    ap.add_argument("--tta", action="store_true", help="test-time flip augmentation (4 runs, fused)")
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    import mmdet3d
    import torch
    from mmdet3d.apis import inference_detector, init_model
    from mmengine.config import Config

    cfg = Config.fromfile(os.path.join(os.path.dirname(mmdet3d.__file__), ".mim", "configs", CONFIG))
    # the points are prepared here (sweeps merged in the key frame), so the loader just takes the array
    pipeline = [t for t in cfg.test_dataloader.dataset.pipeline if t["type"] != "LoadPointsFromMultiSweeps"]
    pipeline[0] = dict(type="LoadPointsFromFile", coord_type="LIDAR", load_dim=5, use_dim=5)
    cfg.test_dataloader.dataset.pipeline = pipeline
    cfg.test_pipeline = pipeline
    device = args.device if torch.cuda.is_available() else "cpu"
    model = init_model(cfg, args.ckpt, device=device)
    classes = model.dataset_meta["classes"]

    scenes = {s["name"]: s for s in load(args.root, args.version, "scene")}
    sensors = {s["token"]: s for s in load(args.root, args.version, "sensor")}
    calib = {c["token"]: c for c in load(args.root, args.version, "calibrated_sensor")}
    poses = {p["token"]: p for p in load(args.root, args.version, "ego_pose")}
    sample_data = load(args.root, args.version, "sample_data")
    sd_by_token = {sd["token"]: sd for sd in sample_data}
    lidar_key = {}
    for sd in sample_data:
        if sd["is_key_frame"] and sensors[calib[sd["calibrated_sensor_token"]]["sensor_token"]]["channel"] == "LIDAR_TOP":
            lidar_key[sd["sample_token"]] = sd
    wanted = {scenes[n]["token"] for n in args.scenes.split(",")}
    samples = [s for s in load(args.root, args.version, "sample") if s["scene_token"] in wanted]

    detections, times = {}, []
    for sample in samples:
        points = build_points(args.root, lidar_key[sample["token"]], sd_by_token, calib, poses,
                              args.sweeps, args.intensity)
        t0 = time.time()
        runs = []
        for sx, sy in (FLIPS if args.tta else FLIPS[:1]):
            pts = points.copy()
            pts[:, 0] *= sx
            pts[:, 1] *= sy
            result, _ = inference_detector(model, pts)
            inst = result.pred_instances_3d
            boxes, scores, labels = inst.bboxes_3d, inst.scores_3d.cpu().numpy(), inst.labels_3d.cpu().numpy()
            center = boxes.gravity_center.cpu().numpy()
            tensor = boxes.tensor.cpu().numpy()
            dets = []
            for i in np.where(scores >= args.score_thr)[0]:
                dets.append(unflip({
                    "x": float(center[i, 0]), "y": float(center[i, 1]), "z": float(center[i, 2]),
                    "l": float(tensor[i, 3]), "w": float(tensor[i, 4]), "h": float(tensor[i, 5]),
                    "yaw": float(tensor[i, 6]), "score": float(scores[i]), "label": classes[int(labels[i])],
                }, sx, sy))
            runs.append(dets)
        if device.startswith("cuda"):
            torch.cuda.synchronize()
        times.append(time.time() - t0)
        dets = fuse(runs) if args.tta else runs[0]
        detections[sample["token"]] = [d for d in dets if d["score"] >= args.score_thr]
    meta = {
        "model": CONFIG, "checkpoint": os.path.basename(args.ckpt), "scenes": args.scenes, "sweeps": args.sweeps,
        "intensity": args.intensity, "tta": args.tta, "device": device, "frames": len(samples), "score_thr": args.score_thr,
        "mean_infer_ms": 1000 * float(np.mean(times[1:] if len(times) > 1 else times)),
    }
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump({"meta": meta, "detections": detections}, f)
    print(json.dumps(meta))


if __name__ == "__main__":
    main()
