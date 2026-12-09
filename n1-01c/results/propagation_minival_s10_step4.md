# Carrying boxes to the next frame, 4 key frame(s) later (minival_s10_step4)

- 73 pairs of key frames 4 apart (nuScenes mini_val, 2.0 s apart), 1693 objects of frame t+1 already annotated in t (car, truck, bus, pedestrian, within 30 m, ≥ 5 LiDAR points)
- Frame t is taken as annotated correctly (its GT). IoU: bird's-eye with the GT of t+1, an object without a box counts 0. Flipped: heading off by > 90° (car / truck / bus). Carried: the box comes from frame t only (no detector box)
- Moving: the object moved > 0.5 m in the world between the two frames
- Sensor motion estimated from the detector boxes (estimateFrameMotion): 66 of 73 pairs (no estimate: 7); true shift median 9.36 m; error of the shift median 0.092 m, p95 0.238 m, max 0.354 m; error of the rotation median 0.12°, p95 0.58°, max 0.76°; matched boxes median 29

| Method | Group | Objects | With box | IoU mean | IoU ≥ 0.5 | Flipped (vehicles) | Flipped (pedestrians) | Carried only |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Review detections (as shipped) | all | 1693 | 98% | 0.73 | 89% | 4% | 4% | 0% |
| Copy of frame t (unchanged) | all | 1693 | 100% | 0.01 | 0% | 0% | 0% | 0% |
| Copy of frame t moved by the ego motion | all | 1693 | 100% | 0.67 | 73% | 0% | 0% | 0% |
| Review + carry the box of t (fill when no detector box) | all | 1693 | 100% | 0.62 | 72% | 0% | 0% | 21% |
| Review + heading from t (F-6a) | all | 1693 | 98% | 0.73 | 89% | 0% | 3% | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | all | 1693 | 98% | 0.79 | 89% | 0% | 3% | 0% |
| F-6a, motion estimated from the detector boxes | all | 1693 | 98% | 0.73 | 89% | 0% | 4% | 0% |
| F-6b, motion estimated from the detector boxes | all | 1693 | 98% | 0.77 | 89% | 0% | 3% | 0% |
| Review detections (as shipped) | static | 1255 | 98% | 0.76 | 91% | 4% | 8% | 0% |
| Copy of frame t (unchanged) | static | 1255 | 100% | 0.01 | 0% | 0% | 0% | 0% |
| Copy of frame t moved by the ego motion | static | 1255 | 100% | 0.89 | 97% | 0% | 0% | 0% |
| Review + carry the box of t (fill when no detector box) | static | 1255 | 100% | 0.80 | 93% | 0% | 0% | 1% |
| Review + heading from t (F-6a) | static | 1255 | 98% | 0.76 | 91% | 0% | 2% | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | static | 1255 | 98% | 0.85 | 93% | 0% | 3% | 0% |
| F-6a, motion estimated from the detector boxes | static | 1255 | 98% | 0.76 | 91% | 0% | 8% | 0% |
| F-6b, motion estimated from the detector boxes | static | 1255 | 98% | 0.82 | 93% | 0% | 3% | 0% |
| Review detections (as shipped) | moving | 438 | 97% | 0.64 | 82% | 0% | 1% | 0% |
| Copy of frame t (unchanged) | moving | 438 | 100% | 0.01 | 0% | 0% | 0% | 0% |
| Copy of frame t moved by the ego motion | moving | 438 | 100% | 0.05 | 3% | 0% | 0% | 0% |
| Review + carry the box of t (fill when no detector box) | moving | 438 | 100% | 0.11 | 13% | 0% | 0% | 79% |
| Review + heading from t (F-6a) | moving | 438 | 97% | 0.64 | 82% | 0% | 3% | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | moving | 438 | 97% | 0.62 | 79% | 0% | 3% | 0% |
| F-6a, motion estimated from the detector boxes | moving | 438 | 97% | 0.64 | 82% | 0% | 1% | 0% |
| F-6b, motion estimated from the detector boxes | moving | 438 | 97% | 0.63 | 80% | 0% | 3% | 0% |
| Review detections (as shipped) | car | 1072 | 99% | 0.81 | 98% | 4% | - | 0% |
| Copy of frame t (unchanged) | car | 1072 | 100% | 0.01 | 0% | 0% | - | 0% |
| Copy of frame t moved by the ego motion | car | 1072 | 100% | 0.89 | 96% | 0% | - | 0% |
| Review + carry the box of t (fill when no detector box) | car | 1072 | 100% | 0.82 | 96% | 0% | - | 3% |
| Review + heading from t (F-6a) | car | 1072 | 99% | 0.81 | 98% | 0% | - | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | car | 1072 | 99% | 0.90 | 98% | 0% | - | 0% |
| F-6a, motion estimated from the detector boxes | car | 1072 | 99% | 0.81 | 98% | 0% | - | 0% |
| F-6b, motion estimated from the detector boxes | car | 1072 | 99% | 0.87 | 98% | 0% | - | 0% |
| Review detections (as shipped) | truck | 54 | 94% | 0.82 | 94% | 2% | - | 0% |
| Copy of frame t (unchanged) | truck | 54 | 100% | 0.02 | 2% | 0% | - | 0% |
| Copy of frame t moved by the ego motion | truck | 54 | 100% | 0.91 | 96% | 0% | - | 0% |
| Review + carry the box of t (fill when no detector box) | truck | 54 | 100% | 0.87 | 96% | 0% | - | 4% |
| Review + heading from t (F-6a) | truck | 54 | 94% | 0.82 | 94% | 0% | - | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | truck | 54 | 94% | 0.89 | 94% | 0% | - | 0% |
| F-6a, motion estimated from the detector boxes | truck | 54 | 94% | 0.82 | 94% | 0% | - | 0% |
| F-6b, motion estimated from the detector boxes | truck | 54 | 94% | 0.84 | 94% | 0% | - | 0% |
| Review detections (as shipped) | bus | 21 | 100% | 0.85 | 100% | 0% | - | 0% |
| Copy of frame t (unchanged) | bus | 21 | 100% | 0.08 | 0% | 0% | - | 0% |
| Copy of frame t moved by the ego motion | bus | 21 | 100% | 0.17 | 5% | 0% | - | 0% |
| Review + carry the box of t (fill when no detector box) | bus | 21 | 100% | 0.72 | 81% | 0% | - | 19% |
| Review + heading from t (F-6a) | bus | 21 | 100% | 0.85 | 100% | 0% | - | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | bus | 21 | 100% | 0.85 | 100% | 0% | - | 0% |
| F-6a, motion estimated from the detector boxes | bus | 21 | 100% | 0.85 | 100% | 0% | - | 0% |
| F-6b, motion estimated from the detector boxes | bus | 21 | 100% | 0.85 | 100% | 0% | - | 0% |
| Review detections (as shipped) | pedestrian | 546 | 96% | 0.55 | 70% | - | 4% | 0% |
| Copy of frame t (unchanged) | pedestrian | 546 | 100% | 0.00 | 0% | - | 0% | 0% |
| Copy of frame t moved by the ego motion | pedestrian | 546 | 100% | 0.24 | 28% | - | 0% | 0% |
| Review + carry the box of t (fill when no detector box) | pedestrian | 546 | 100% | 0.20 | 22% | - | 0% | 58% |
| Review + heading from t (F-6a) | pedestrian | 546 | 96% | 0.55 | 70% | - | 3% | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | pedestrian | 546 | 96% | 0.57 | 71% | - | 3% | 0% |
| F-6a, motion estimated from the detector boxes | pedestrian | 546 | 96% | 0.55 | 70% | - | 4% | 0% |
| F-6b, motion estimated from the detector boxes | pedestrian | 546 | 96% | 0.55 | 71% | - | 3% | 0% |
