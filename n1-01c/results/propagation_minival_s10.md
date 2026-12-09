# Carrying boxes to the next frame, 1 key frame(s) later (minival_s10)

- 79 pairs of key frames 1 apart (nuScenes mini_val, 0.5 s apart), 1877 objects of frame t+1 already annotated in t (car, truck, bus, pedestrian, within 30 m, ≥ 5 LiDAR points)
- Frame t is taken as annotated correctly (its GT). IoU: bird's-eye with the GT of t+1, an object without a box counts 0. Flipped: heading off by > 90° (car / truck / bus). Carried: the box comes from frame t only (no detector box)
- Moving: the object moved > 0.5 m in the world between the two frames
- Sensor motion estimated from the detector boxes (estimateFrameMotion): 74 of 79 pairs (no estimate: 5); true shift median 2.34 m; error of the shift median 0.067 m, p95 0.215 m, max 0.720 m; error of the rotation median 0.13°, p95 0.43°, max 1.08°; matched boxes median 39

| Method | Group | Objects | With box | IoU mean | IoU ≥ 0.5 | Flipped (vehicles) | Flipped (pedestrians) | Carried only |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Review detections (as shipped) | all | 1877 | 97% | 0.72 | 88% | 5% | 4% | 0% |
| Copy of frame t (unchanged) | all | 1877 | 100% | 0.09 | 4% | 0% | 0% | 0% |
| Copy of frame t moved by the ego motion | all | 1877 | 100% | 0.75 | 77% | 0% | 0% | 0% |
| Review + carry the box of t (fill when no detector box) | all | 1877 | 100% | 0.72 | 84% | 0% | 0% | 6% |
| Review + heading from t (F-6a) | all | 1877 | 97% | 0.72 | 88% | 0% | 1% | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | all | 1877 | 97% | 0.82 | 89% | 0% | 1% | 0% |
| F-6a, motion estimated from the detector boxes | all | 1877 | 97% | 0.72 | 88% | 0% | 4% | 0% |
| F-6b, motion estimated from the detector boxes | all | 1877 | 97% | 0.77 | 87% | 0% | 1% | 0% |
| Review detections (as shipped) | static | 1505 | 97% | 0.73 | 88% | 5% | 7% | 0% |
| Copy of frame t (unchanged) | static | 1505 | 100% | 0.09 | 4% | 0% | 0% | 0% |
| Copy of frame t moved by the ego motion | static | 1505 | 100% | 0.91 | 94% | 0% | 0% | 0% |
| Review + carry the box of t (fill when no detector box) | static | 1505 | 100% | 0.78 | 91% | 0% | 0% | 1% |
| Review + heading from t (F-6a) | static | 1505 | 97% | 0.73 | 88% | 0% | 1% | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | static | 1505 | 97% | 0.87 | 91% | 0% | 1% | 0% |
| F-6a, motion estimated from the detector boxes | static | 1505 | 97% | 0.73 | 88% | 0% | 7% | 0% |
| F-6b, motion estimated from the detector boxes | static | 1505 | 97% | 0.82 | 89% | 0% | 2% | 0% |
| Review detections (as shipped) | moving | 372 | 97% | 0.65 | 87% | 0% | 0% | 0% |
| Copy of frame t (unchanged) | moving | 372 | 100% | 0.07 | 6% | 0% | 0% | 0% |
| Copy of frame t moved by the ego motion | moving | 372 | 100% | 0.12 | 8% | 0% | 0% | 0% |
| Review + carry the box of t (fill when no detector box) | moving | 372 | 100% | 0.46 | 55% | 0% | 0% | 28% |
| Review + heading from t (F-6a) | moving | 372 | 97% | 0.65 | 87% | 0% | 0% | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | moving | 372 | 97% | 0.63 | 83% | 0% | 0% | 0% |
| F-6a, motion estimated from the detector boxes | moving | 372 | 97% | 0.65 | 87% | 0% | 0% | 0% |
| F-6b, motion estimated from the detector boxes | moving | 372 | 97% | 0.60 | 76% | 0% | 0% | 0% |
| Review detections (as shipped) | car | 1149 | 99% | 0.81 | 98% | 5% | - | 0% |
| Copy of frame t (unchanged) | car | 1149 | 100% | 0.12 | 5% | 0% | - | 0% |
| Copy of frame t moved by the ego motion | car | 1149 | 100% | 0.94 | 97% | 0% | - | 0% |
| Review + carry the box of t (fill when no detector box) | car | 1149 | 100% | 0.83 | 97% | 0% | - | 2% |
| Review + heading from t (F-6a) | car | 1149 | 99% | 0.81 | 98% | 0% | - | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | car | 1149 | 99% | 0.94 | 98% | 0% | - | 0% |
| F-6a, motion estimated from the detector boxes | car | 1149 | 99% | 0.81 | 98% | 0% | - | 0% |
| F-6b, motion estimated from the detector boxes | car | 1149 | 99% | 0.91 | 98% | 0% | - | 0% |
| Review detections (as shipped) | truck | 60 | 90% | 0.78 | 90% | 2% | - | 0% |
| Copy of frame t (unchanged) | truck | 60 | 100% | 0.17 | 10% | 0% | - | 0% |
| Copy of frame t moved by the ego motion | truck | 60 | 100% | 0.92 | 92% | 0% | - | 0% |
| Review + carry the box of t (fill when no detector box) | truck | 60 | 100% | 0.88 | 97% | 0% | - | 2% |
| Review + heading from t (F-6a) | truck | 60 | 90% | 0.78 | 90% | 0% | - | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | truck | 60 | 90% | 0.88 | 90% | 0% | - | 0% |
| F-6a, motion estimated from the detector boxes | truck | 60 | 90% | 0.78 | 90% | 0% | - | 0% |
| F-6b, motion estimated from the detector boxes | truck | 60 | 90% | 0.84 | 90% | 0% | - | 0% |
| Review detections (as shipped) | bus | 24 | 100% | 0.86 | 100% | 0% | - | 0% |
| Copy of frame t (unchanged) | bus | 24 | 100% | 0.34 | 29% | 0% | - | 0% |
| Copy of frame t moved by the ego motion | bus | 24 | 100% | 0.65 | 96% | 0% | - | 0% |
| Review + carry the box of t (fill when no detector box) | bus | 24 | 100% | 0.89 | 100% | 0% | - | 0% |
| Review + heading from t (F-6a) | bus | 24 | 100% | 0.86 | 100% | 0% | - | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | bus | 24 | 100% | 0.86 | 100% | 0% | - | 0% |
| F-6a, motion estimated from the detector boxes | bus | 24 | 100% | 0.86 | 100% | 0% | - | 0% |
| F-6b, motion estimated from the detector boxes | bus | 24 | 100% | 0.86 | 100% | 0% | - | 0% |
| Review detections (as shipped) | pedestrian | 644 | 95% | 0.55 | 70% | - | 4% | 0% |
| Copy of frame t (unchanged) | pedestrian | 644 | 100% | 0.01 | 1% | - | 0% | 0% |
| Copy of frame t moved by the ego motion | pedestrian | 644 | 100% | 0.40 | 40% | - | 0% | 0% |
| Review + carry the box of t (fill when no detector box) | pedestrian | 644 | 100% | 0.50 | 58% | - | 0% | 15% |
| Review + heading from t (F-6a) | pedestrian | 644 | 95% | 0.55 | 70% | - | 1% | 0% |
| Review + heading from t, parked objects keep the box of t (F-6b) | pedestrian | 644 | 95% | 0.59 | 73% | - | 1% | 0% |
| F-6a, motion estimated from the detector boxes | pedestrian | 644 | 95% | 0.55 | 70% | - | 4% | 0% |
| F-6b, motion estimated from the detector boxes | pedestrian | 644 | 95% | 0.53 | 66% | - | 1% | 0% |
