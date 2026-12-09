# Ways to get a cuboid, compared on the same objects (minival_s10)

- 1920 GT objects (car, truck, bus, pedestrian) within 30 m with ≥ 5 LiDAR points, 81 frames (nuScenes mini_val, scenes scene-0103,scene-0916)
- Detector: centerpoint/centerpoint_voxel01_second_secfpn_head-circlenms_8xb4-cyclic-20e_nus-3d.py (10 sweep(s)), stored outputs. Click estimate on the point cloud of frames.json (key frame sweep)
- Click: simulated, the object point nearest (XY) to the GT center (an ideal click)
- IoU over all: bird's-eye IoU with the GT, an object without a cuboid counts 0 (drawn by hand). Medians over the objects with a cuboid
- Yaw ≤ 10°: modulo 180° (front / back not checked), without pedestrians; Flipped: heading off by > 90° (Y to turn)

| Method | Group | Objects | With cuboid | IoU mean (all) | IoU ≥ 0.5 (all) | IoU ≥ 0.7 (all) | IoU median | Center XY median m | Center Z median m | Yaw ≤ 10° | Flipped |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Click (default) | all | 1920 | 99% | 0.42 | 36% | 20% | 0.37 | 0.43 | 0.15 | 52% | 57% |
| Click + "Use 3D detector" | all | 1920 | 100% | 0.72 | 88% | 68% | 0.79 | 0.14 | 0.07 | 97% | 5% |
| Click, then U (F-3) | all | 1920 | 99% | 0.63 | 76% | 58% | 0.76 | 0.15 | 0.08 | 93% | 8% |
| Rough box by hand (simulated) | all | 1920 | 100% | 0.50 | 65% | 17% | 0.58 | 0.40 | 0.10 | 68% | 0% |
| Rough box, then U (F-3) | all | 1920 | 100% | 0.71 | 86% | 68% | 0.79 | 0.14 | 0.07 | 97% | 5% |
| Review detections (F9, score ≥ 0.5) | all | 1920 | 96% | 0.70 | 85% | 67% | 0.80 | 0.14 | 0.07 | 98% | 4% |
| Click (default) | car | 1168 | 98% | 0.43 | 41% | 27% | 0.36 | 0.95 | 0.14 | 50% | 56% |
| Click + "Use 3D detector" | car | 1168 | 100% | 0.81 | 98% | 91% | 0.83 | 0.16 | 0.08 | 97% | 5% |
| Click, then U (F-3) | car | 1168 | 98% | 0.68 | 81% | 76% | 0.82 | 0.18 | 0.08 | 93% | 8% |
| Rough box by hand (simulated) | car | 1168 | 100% | 0.64 | 94% | 25% | 0.64 | 0.40 | 0.11 | 68% | 0% |
| Rough box, then U (F-3) | car | 1168 | 100% | 0.82 | 98% | 91% | 0.83 | 0.15 | 0.07 | 97% | 5% |
| Review detections (F9, score ≥ 0.5) | car | 1168 | 97% | 0.79 | 96% | 90% | 0.83 | 0.15 | 0.07 | 98% | 5% |
| Click (default) | truck | 61 | 100% | 0.47 | 44% | 31% | 0.44 | 0.94 | 0.30 | 66% | 48% |
| Click + "Use 3D detector" | truck | 61 | 100% | 0.85 | 97% | 93% | 0.87 | 0.12 | 0.09 | 98% | 2% |
| Click, then U (F-3) | truck | 61 | 100% | 0.72 | 82% | 79% | 0.87 | 0.13 | 0.11 | 85% | 7% |
| Rough box by hand (simulated) | truck | 61 | 100% | 0.67 | 100% | 31% | 0.68 | 0.40 | 0.10 | 67% | 0% |
| Rough box, then U (F-3) | truck | 61 | 100% | 0.85 | 97% | 93% | 0.87 | 0.12 | 0.09 | 98% | 2% |
| Review detections (F9, score ≥ 0.5) | truck | 61 | 84% | 0.73 | 84% | 82% | 0.87 | 0.11 | 0.10 | 98% | 2% |
| Click (default) | bus | 25 | 100% | 0.75 | 88% | 80% | 0.82 | 0.39 | 0.23 | 88% | 100% |
| Click + "Use 3D detector" | bus | 25 | 100% | 0.86 | 100% | 100% | 0.86 | 0.21 | 0.13 | 100% | 0% |
| Click, then U (F-3) | bus | 25 | 100% | 0.86 | 100% | 100% | 0.86 | 0.21 | 0.13 | 100% | 0% |
| Rough box by hand (simulated) | bus | 25 | 100% | 0.67 | 100% | 24% | 0.68 | 0.48 | 0.09 | 76% | 0% |
| Rough box, then U (F-3) | bus | 25 | 100% | 0.86 | 100% | 100% | 0.86 | 0.21 | 0.13 | 100% | 0% |
| Review detections (F9, score ≥ 0.5) | bus | 25 | 100% | 0.86 | 100% | 100% | 0.86 | 0.21 | 0.13 | 100% | 0% |
| Click (default) | pedestrian | 666 | 100% | 0.37 | 24% | 4% | 0.36 | 0.28 | 0.16 | - | - |
| Click + "Use 3D detector" | pedestrian | 666 | 100% | 0.55 | 68% | 25% | 0.60 | 0.11 | 0.07 | - | - |
| Click, then U (F-3) | pedestrian | 666 | 100% | 0.53 | 66% | 24% | 0.60 | 0.11 | 0.07 | - | - |
| Rough box by hand (simulated) | pedestrian | 666 | 100% | 0.24 | 9% | 2% | 0.20 | 0.40 | 0.10 | - | - |
| Rough box, then U (F-3) | pedestrian | 666 | 100% | 0.51 | 63% | 23% | 0.58 | 0.12 | 0.07 | - | - |
| Review detections (F9, score ≥ 0.5) | pedestrian | 666 | 96% | 0.52 | 67% | 24% | 0.60 | 0.11 | 0.07 | - | - |
