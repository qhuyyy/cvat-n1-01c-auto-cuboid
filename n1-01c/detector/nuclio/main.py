"""N1-01C: CenterPoint (mmdetection3d, nuScenes) as a CVAT detector function for 3D tasks.

Input (CVAT lambda): {"image": base64 of the frame file (binary or ascii PCD), "threshold": float}
Output: [{"label", "type": "cuboid", "points": [cx, cy, cz, 0, 0, yaw, l, w, h, score, 0 x 6]}]

The CVAT lambda layer keeps only label / type / points of a detector result, so the score is carried in
points[9] (an unused slot of the CVAT cuboid layout) for the N1-01C auto cuboid UI. Cuboids proposed by the
UI are built from these values; the extra slot is never saved.

PCD fields used: x y z, plus intensity and t (time lag, s) when present; missing ones are set to 0.
The model was trained with 10 merged sweeps + intensity: xyz-only single sweeps work but miss more objects.
"""

import base64
import json
import os
import time

import numpy as np

CONFIG = "centerpoint/centerpoint_voxel01_second_secfpn_head-circlenms_8xb4-cyclic-20e_nus-3d.py"
CHECKPOINT = os.environ.get("N101C_CHECKPOINT", "/opt/nuclio/centerpoint_voxel01_nus.pth")
PCD_TYPES = {("F", 4): "<f4", ("F", 8): "<f8", ("U", 1): "u1", ("U", 2): "<u2", ("U", 4): "<u4",
             ("I", 1): "i1", ("I", 2): "<i2", ("I", 4): "<i4"}


def parse_pcd(data: bytes) -> np.ndarray:
    """PCD (ascii or binary) -> float32 array N x 5: x y z intensity t."""
    end = data.index(b"DATA")
    line_end = data.index(b"\n", end)
    header = {}
    for line in data[:line_end].decode("ascii", "replace").splitlines():
        parts = line.strip().split()
        if parts and not parts[0].startswith("#"):
            header[parts[0].upper()] = parts[1:]
    fields = [f.lower() for f in header["FIELDS"]]
    count = [int(c) for c in header.get("COUNT", ["1"] * len(fields))]
    n = int(header["POINTS"][0])
    mode = header["DATA"][0].lower()
    if mode == "ascii":
        table = np.loadtxt(data[line_end + 1:].decode("ascii").splitlines(), dtype=np.float64, ndmin=2)[:n]
        columns, col = {}, 0
        for f, c in zip(fields, count):
            columns[f] = table[:, col]
            col += c
    elif mode == "binary":
        dtype = np.dtype([(f"{f}_{i}", PCD_TYPES[(t.upper(), int(s))], (c,))
                          for i, (f, t, s, c) in enumerate(zip(fields, header["TYPE"], header["SIZE"], count))])
        rec = np.frombuffer(data, dtype=dtype, count=n, offset=line_end + 1)
        columns = {f: rec[f"{f}_{i}"][:, 0].astype(np.float64) for i, f in enumerate(fields)}
    else:
        raise ValueError(f"unsupported PCD DATA {mode}")
    zeros = np.zeros(n)
    intensity = columns.get("intensity", columns.get("i", zeros))
    lag = columns.get("t", columns.get("time", columns.get("timestamp", zeros)))
    points = np.stack([columns["x"], columns["y"], columns["z"], intensity, lag], axis=1).astype(np.float32)
    return points[np.isfinite(points).all(1)]


def init_context(context):
    import mmdet3d
    import torch
    from mmdet3d.apis import init_model
    from mmengine.config import Config

    cfg = Config.fromfile(os.path.join(os.path.dirname(mmdet3d.__file__), ".mim", "configs", CONFIG))
    pipeline = [t for t in cfg.test_dataloader.dataset.pipeline if t["type"] != "LoadPointsFromMultiSweeps"]
    pipeline[0] = dict(type="LoadPointsFromFile", coord_type="LIDAR", load_dim=5, use_dim=5)
    cfg.test_dataloader.dataset.pipeline = pipeline
    cfg.test_pipeline = pipeline
    device = "cuda:0" if torch.cuda.is_available() else "cpu"
    model = init_model(cfg, CHECKPOINT, device=device)
    context.user_data.model = model
    context.user_data.device = device
    context.user_data.classes = model.dataset_meta["classes"]
    # N1-01C A1: one run on a synthetic cloud before the first request: CUDA / cuDNN set up here and not on the
    # first frame the annotator asks for (that request took up to 21.5 s, the next ones ~1.3 s)
    t0 = time.time()
    try:
        from mmdet3d.apis import inference_detector
        rng = np.random.default_rng(0)
        warm = np.concatenate([rng.uniform([-40, -40, -2], [40, 40, 2], (30000, 3)),
                               rng.uniform(0, 100, (30000, 1)), np.zeros((30000, 1))], axis=1).astype(np.float32)
        inference_detector(model, warm)
        context.logger.info(f"CenterPoint warm-up in {1000 * (time.time() - t0):.0f} ms")
    except Exception as error:  # the function still serves requests, only the first one is slower
        context.logger.warn(f"CenterPoint warm-up failed: {error}")
    context.logger.info(f"CenterPoint ready on {device}")


def handler(context, event):
    from mmdet3d.apis import inference_detector

    body = event.body if isinstance(event.body, dict) else json.loads(event.body)
    threshold = float(body.get("threshold") or 0.3)
    # N1-01C A6: time of the whole request (decode + parse + model + output), not only the model
    t_start = time.time()
    points = parse_pcd(base64.b64decode(body["image"]))
    t0 = time.time()
    result, _ = inference_detector(context.user_data.model, points)
    inst = result.pred_instances_3d
    scores = inst.scores_3d.cpu().numpy()
    labels = inst.labels_3d.cpu().numpy()
    center = inst.bboxes_3d.gravity_center.cpu().numpy()
    tensor = inst.bboxes_3d.tensor.cpu().numpy()
    out = []
    for i in np.where(scores >= threshold)[0]:
        out.append({
            "label": context.user_data.classes[int(labels[i])],
            "type": "cuboid",
            "points": [float(center[i, 0]), float(center[i, 1]), float(center[i, 2]), 0.0, 0.0, float(tensor[i, 6]),
                       float(tensor[i, 3]), float(tensor[i, 4]), float(tensor[i, 5]), float(scores[i]),
                       0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
        })
    response = json.dumps(out)
    t_end = time.time()
    context.logger.info(f"{points.shape[0]} points -> {len(out)} boxes in {1000 * (t_end - t0):.0f} ms "
                        f"(request {1000 * (t_end - t_start):.0f} ms, parse {1000 * (t0 - t_start):.0f} ms)")
    return context.Response(body=response, headers={}, content_type="application/json", status_code=200)
