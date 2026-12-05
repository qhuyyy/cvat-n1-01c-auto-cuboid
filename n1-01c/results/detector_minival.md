# CenterPoint click-to-select vs geometric estimate — nuScenes mini_val (offline)

- Model: mmdetection3d `centerpoint_voxel01_second_secfpn_head-circlenms_8xb4-cyclic-20e_nus-3d`
  (checkpoint `..._20220810_030004-9061688e.pth`, nuScenes val mAP 56.1 / NDS 64.6 as published by OpenMMLab).
- Data: nuScenes v1.0-mini **mini_val scenes only** (scene-0103, scene-0916; 81 key frames). The other 8 mini scenes
  belong to the nuScenes train split the checkpoint was trained on, so they are not used.
- Objects: car, truck, bus, pedestrian with ≥1 LiDAR point (1 sweep) inside the GT box: 3423.
- Click: simulated (object point nearest to the GT center), identical for both methods.
- `detector` = highest-scoring detection (score ≥ 0.3) whose footprint (+0.3 m) contains the click, same class first;
  otherwise the geometric `prior` estimate (fallback). Confidence: score ≥ 0.5 → high, else medium.
- GPU: GTX 1050 Ti 4 GB. Full tables: `offline_det_minival_{s10,s1,s1_xyz}.md`.

| Input to the detector | Detector box found | Yaw ≤10° (all / car) | Yaw median (all) | Center XY median (all / car) | rel L/W/H (all) | Inference / frame |
|---|---:|---|---:|---|---|---:|
| — geometric only (current N1-01C) | — | 55% / 52% | 6.7° | 0.50 / 1.34 m | 14.1 / 10.9 / 8.1% | — (≈15 ms / click) |
| 10 sweeps + intensity (native) | 90% | **79% / 92%** | 3.4° | **0.18 / 0.20 m** | 11.7 / 9.5 / 6.7% | 1316 ms |
| 1 sweep + intensity | 83% | 61% / 82% | 5.6° | 0.21 / 0.27 m | 19.5 / 12.7 / 8.2% | 310 ms |
| 1 sweep, xyz only (= current CVAT PCD) | 61% | 67% / 79% | 4.6° | 0.30 / 0.32 m | 57.1 / 18.9 / 9.6% | 305 ms |

Notes:
- Geometric yaw is undefined for pedestrians (not counted); the detector gives a pedestrian yaw, which lowers its "all"
  yaw rate (pedestrian yaw ≤10°: 56% with 10 sweeps, ~20% with 1 sweep). Car / truck / bus are the fair comparison.
- Sparse objects (1–9 points): yaw ≤10° 20% geometric vs 69% detector (10 sweeps) — the main gain.
- Size errors are close for both methods: the improvement is in heading and center, not in the dimensions.
- xyz-only input: many pedestrian/sparse detections are missed or wrong (rel L 57% over all classes), so CVAT data
  for the detector should carry intensity and, ideally, the previous sweeps.
- Not measured: other datasets, other LiDAR sensors; the model is trained only on nuScenes (32-beam).
