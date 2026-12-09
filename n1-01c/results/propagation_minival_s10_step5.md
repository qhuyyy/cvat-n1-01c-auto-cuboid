# Carrying boxes to the next frame, 5 key frame(s) later (minival_s10_step5)

- 71 pairs of key frames 5 apart (nuScenes mini_val, 2.5 s apart), 1620 objects of frame t+1 already annotated in t (car, truck, bus, pedestrian, within 30 m, ≥ 5 LiDAR points)
- Frame t is taken as annotated correctly (its GT). IoU: bird's-eye with the GT of t+1, an object without a box counts 0. Flipped: heading off by > 90° (car / truck / bus). Carried: the box comes from frame t only (no detector box)
- Moving: the object moved > 0.5 m in the world between the two frames
- Sensor motion estimated from the detector boxes (estimateFrameMotion): 62 of 71 pairs (no estimate: 9); true shift median 11.66 m; error of the shift median 0.123 m, p95 0.328 m, max 0.548 m; error of the rotation median 0.17°, p95 0.69°, max 2.22°; matched boxes median 28

| Method | Group | Objects | With box | IoU mean | IoU ≥ 0.5 | Flipped (vehicles) | Flipped (pedestrians) | Carried only |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Review detections (as shipped) | all | 1620 | 98% | 0.73 | 89% | 4% | 4% | 0% |
| Copy of frame t (unchanged) | all | 1620 | 100% | 0.00 | 0% | 0% | 0% | 0% |
| Copy of frame t moved by the ego motion | all | 1620 | 100% | 0.66 | 73% | 0% | 0% | 0% |
| Review + carry the box of t (fill when no detector box) | all | 1620 | 100% | 0.62 | 72% | 0% | 0% | 21% |
| Review + heading from t (F-6a) | all | 1620 | 98% | 0.73 | 89% | 0% | 4% | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | all | 1620 | 98% | 0.79 | 89% | 0% | 4% | 0% |
| F-6a, motion estimated from the detector boxes | all | 1620 | 98% | 0.73 | 89% | 0% | 4% | 0% |
| F-6b, motion estimated from the detector boxes | all | 1620 | 98% | 0.76 | 89% | 0% | 3% | 0% |
| Review detections (as shipped) | static | 1202 | 98% | 0.76 | 92% | 4% | 8% | 0% |
| Copy of frame t (unchanged) | static | 1202 | 100% | 0.00 | 0% | 0% | 0% | 0% |
| Copy of frame t moved by the ego motion | static | 1202 | 100% | 0.88 | 97% | 0% | 0% | 0% |
| Review + carry the box of t (fill when no detector box) | static | 1202 | 100% | 0.80 | 93% | 0% | 0% | 0% |
| Review + heading from t (F-6a) | static | 1202 | 98% | 0.76 | 92% | 0% | 2% | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | static | 1202 | 98% | 0.84 | 92% | 0% | 2% | 0% |
| F-6a, motion estimated from the detector boxes | static | 1202 | 98% | 0.76 | 92% | 0% | 8% | 0% |
| F-6b, motion estimated from the detector boxes | static | 1202 | 98% | 0.81 | 92% | 0% | 3% | 0% |
| Review detections (as shipped) | moving | 418 | 98% | 0.65 | 83% | 0% | 2% | 0% |
| Copy of frame t (unchanged) | moving | 418 | 100% | 0.00 | 0% | 0% | 0% | 0% |
| Copy of frame t moved by the ego motion | moving | 418 | 100% | 0.05 | 4% | 0% | 0% | 0% |
| Review + carry the box of t (fill when no detector box) | moving | 418 | 100% | 0.10 | 11% | 0% | 0% | 79% |
| Review + heading from t (F-6a) | moving | 418 | 98% | 0.65 | 83% | 0% | 5% | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | moving | 418 | 98% | 0.63 | 81% | 0% | 5% | 0% |
| F-6a, motion estimated from the detector boxes | moving | 418 | 98% | 0.65 | 83% | 0% | 2% | 0% |
| F-6b, motion estimated from the detector boxes | moving | 418 | 98% | 0.64 | 81% | 0% | 4% | 0% |
| Review detections (as shipped) | car | 1041 | 99% | 0.81 | 98% | 4% | - | 0% |
| Copy of frame t (unchanged) | car | 1041 | 100% | 0.00 | 0% | 0% | - | 0% |
| Copy of frame t moved by the ego motion | car | 1041 | 100% | 0.87 | 96% | 0% | - | 0% |
| Review + carry the box of t (fill when no detector box) | car | 1041 | 100% | 0.83 | 96% | 0% | - | 3% |
| Review + heading from t (F-6a) | car | 1041 | 99% | 0.81 | 98% | 0% | - | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | car | 1041 | 99% | 0.89 | 98% | 0% | - | 0% |
| F-6a, motion estimated from the detector boxes | car | 1041 | 99% | 0.81 | 98% | 0% | - | 0% |
| F-6b, motion estimated from the detector boxes | car | 1041 | 99% | 0.86 | 98% | 0% | - | 0% |
| Review detections (as shipped) | truck | 52 | 94% | 0.82 | 94% | 2% | - | 0% |
| Copy of frame t (unchanged) | truck | 52 | 100% | 0.00 | 0% | 0% | - | 0% |
| Copy of frame t moved by the ego motion | truck | 52 | 100% | 0.92 | 98% | 0% | - | 0% |
| Review + carry the box of t (fill when no detector box) | truck | 52 | 100% | 0.89 | 98% | 0% | - | 2% |
| Review + heading from t (F-6a) | truck | 52 | 94% | 0.82 | 94% | 0% | - | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | truck | 52 | 94% | 0.88 | 94% | 0% | - | 0% |
| F-6a, motion estimated from the detector boxes | truck | 52 | 94% | 0.82 | 94% | 0% | - | 0% |
| F-6b, motion estimated from the detector boxes | truck | 52 | 94% | 0.83 | 94% | 0% | - | 0% |
| Review detections (as shipped) | bus | 20 | 100% | 0.85 | 100% | 0% | - | 0% |
| Copy of frame t (unchanged) | bus | 20 | 100% | 0.07 | 0% | 0% | - | 0% |
| Copy of frame t moved by the ego motion | bus | 20 | 100% | 0.08 | 0% | 0% | - | 0% |
| Review + carry the box of t (fill when no detector box) | bus | 20 | 100% | 0.28 | 30% | 0% | - | 70% |
| Review + heading from t (F-6a) | bus | 20 | 100% | 0.85 | 100% | 0% | - | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | bus | 20 | 100% | 0.85 | 100% | 0% | - | 0% |
| F-6a, motion estimated from the detector boxes | bus | 20 | 100% | 0.85 | 100% | 0% | - | 0% |
| F-6b, motion estimated from the detector boxes | bus | 20 | 100% | 0.85 | 100% | 0% | - | 0% |
| Review detections (as shipped) | pedestrian | 507 | 97% | 0.56 | 71% | - | 4% | 0% |
| Copy of frame t (unchanged) | pedestrian | 507 | 100% | 0.00 | 0% | - | 0% | 0% |
| Copy of frame t moved by the ego motion | pedestrian | 507 | 100% | 0.23 | 25% | - | 0% | 0% |
| Review + carry the box of t (fill when no detector box) | pedestrian | 507 | 100% | 0.19 | 21% | - | 0% | 58% |
| Review + heading from t (F-6a) | pedestrian | 507 | 97% | 0.56 | 71% | - | 4% | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | pedestrian | 507 | 97% | 0.56 | 70% | - | 4% | 0% |
| F-6a, motion estimated from the detector boxes | pedestrian | 507 | 97% | 0.56 | 71% | - | 4% | 0% |
| F-6b, motion estimated from the detector boxes | pedestrian | 507 | 97% | 0.55 | 70% | - | 3% | 0% |
