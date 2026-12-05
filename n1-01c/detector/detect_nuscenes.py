"""N1-01C: run CenterPoint (mmdetection3d, nuScenes) on nuScenes key frames and dump detections.

Runs inside the n101c/detector image. Boxes are in the LIDAR_TOP frame of the key frame (same frame as
frames.json produced by n1-01c/tools/nuscenes_prepare.py), so eval_offline.mjs can use them directly.

Input variants (to know what the model needs from the CVAT data):
  --sweeps 10 --intensity raw   native nuScenes input (key frame + 9 previous sweeps, intensity, time lag)
  --sweeps 1  --intensity raw   single sweep, with intensity
  --sweeps 1  --intensity zero  single sweep, xyz only = what the current CVAT PCD carries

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
        result, _ = inference_detector(model, points)
        if device.startswith("cuda"):
            torch.cuda.synchronize()
        times.append(time.time() - t0)
        inst = result.pred_instances_3d
        boxes, scores, labels = inst.bboxes_3d, inst.scores_3d.cpu().numpy(), inst.labels_3d.cpu().numpy()
        center = boxes.gravity_center.cpu().numpy()
        tensor = boxes.tensor.cpu().numpy()
        dets = []
        for i in np.where(scores >= args.score_thr)[0]:
            dets.append({
                "x": float(center[i, 0]), "y": float(center[i, 1]), "z": float(center[i, 2]),
                "l": float(tensor[i, 3]), "w": float(tensor[i, 4]), "h": float(tensor[i, 5]),
                "yaw": float(tensor[i, 6]), "score": float(scores[i]), "label": classes[int(labels[i])],
            })
        detections[sample["token"]] = dets
    meta = {
        "model": CONFIG, "checkpoint": os.path.basename(args.ckpt), "scenes": args.scenes, "sweeps": args.sweeps,
        "intensity": args.intensity, "device": device, "frames": len(samples), "score_thr": args.score_thr,
        "mean_infer_ms": 1000 * float(np.mean(times[1:] if len(times) > 1 else times)),
    }
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump({"meta": meta, "detections": detections}, f)
    print(json.dumps(meta))


if __name__ == "__main__":
    main()
