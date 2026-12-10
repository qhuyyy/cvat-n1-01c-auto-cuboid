# Updating tracks from the detector, 4 key frame(s) later (minival_s10_step4)

- 73 pairs of key frames 4 apart (nuScenes mini_val, 2 s apart); motion estimate on 66 pairs (without: the tracks are offered unmoved)
- Frame t annotated as tracks (GT). Evaluated: tracks whose object is on t+4 within 30 m with ≥ 5 points. Right: the detector box of the same object; wrong: the box of another object or a false box; none: no update (the track keeps its box)
- None, detector had it: the object had a detector box that the track did not get. IoU / ≥ 0.5 / flipped: of the right updates, against the GT of t+step (flipped: heading > 90° off)

| Group | Variant | Tracks | Right | Wrong | None | None, detector had it | IoU (right) | IoU ≥ 0.5 (right) | Flipped (right) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| all | no motion (CVAT track as is), gate 2 m | 1595 | 2.5% | 25.4% | 72.1% | 71.2% | 0.84 | 100.0% | 0.0% |
| all | estimated motion, gate 2 m | 1595 | 74.5% | 7.8% | 17.6% | 16.8% | 0.81 | 94.9% | 1.1% |
| all | estimated motion, overlap only | 1595 | 72.7% | 2.1% | 25.2% | 24.3% | 0.82 | 96.0% | 0.9% |
| all | estimated motion, gate 4 m | 1595 | 80.8% | 12.4% | 6.8% | 6.1% | 0.80 | 94.4% | 1.0% |
| all | estimated motion, gate 2 m, detector size | 1595 | 74.5% | 7.8% | 17.6% | 16.8% | 0.78 | 94.3% | 1.1% |
| all | true ego motion, gate 2 m | 1595 | 75.7% | 9.0% | 15.3% | 14.5% | 0.81 | 94.6% | 1.0% |
| all | estimated motion + velocity, gate 2 m, score >= 0.3 | 1595 | 82.0% | 6.5% | 11.5% | 10.7% | 0.80 | 94.0% | 0.8% |
| all | estimated motion + velocity, gate 4 m, score >= 0.3 | 1595 | 83.9% | 9.4% | 6.6% | 6.1% | 0.80 | 94.0% | 0.8% |
| all | estimated motion + velocity, gate 2 m, score >= 0.4 (shipped) | 1595 | 81.9% | 5.8% | 12.2% | 11.3% | 0.80 | 94.1% | 0.8% |
| all | velocity, gate 2 m, score >= 0.5 | 1595 | 81.4% | 5.3% | 13.3% | 12.4% | 0.80 | 94.0% | 0.9% |
| all | velocity, gate 2 m, score >= 0.4, detector size (keepSize off) | 1595 | 81.9% | 5.8% | 12.2% | 11.3% | 0.77 | 93.3% | 0.8% |
| static | no motion (CVAT track as is), gate 2 m | 1287 | 1.9% | 27.0% | 71.2% | 70.3% | 0.87 | 100.0% | 0.0% |
| static | estimated motion, gate 2 m | 1287 | 90.1% | 5.1% | 4.8% | 4.1% | 0.81 | 94.7% | 1.1% |
| static | estimated motion, overlap only | 1287 | 88.1% | 2.3% | 9.6% | 8.7% | 0.82 | 95.9% | 1.0% |
| static | estimated motion, gate 4 m | 1287 | 90.1% | 6.6% | 3.3% | 2.6% | 0.81 | 94.7% | 1.1% |
| static | estimated motion, gate 2 m, detector size | 1287 | 90.1% | 5.1% | 4.8% | 4.1% | 0.78 | 94.1% | 1.1% |
| static | true ego motion, gate 2 m | 1287 | 91.9% | 6.1% | 2.0% | 1.4% | 0.81 | 94.5% | 1.0% |
| static | estimated motion + velocity, gate 2 m, score >= 0.3 | 1287 | 91.0% | 4.7% | 4.3% | 3.5% | 0.81 | 94.4% | 0.9% |
| static | estimated motion + velocity, gate 4 m, score >= 0.3 | 1287 | 91.0% | 5.9% | 3.1% | 2.6% | 0.81 | 94.4% | 0.9% |
| static | estimated motion + velocity, gate 2 m, score >= 0.4 (shipped) | 1287 | 90.8% | 4.2% | 5.0% | 4.1% | 0.81 | 94.4% | 0.9% |
| static | velocity, gate 2 m, score >= 0.5 | 1287 | 90.0% | 3.8% | 6.2% | 5.4% | 0.81 | 94.1% | 1.0% |
| static | velocity, gate 2 m, score >= 0.4, detector size (keepSize off) | 1287 | 90.8% | 4.2% | 5.0% | 4.1% | 0.78 | 93.6% | 0.9% |
| moving | no motion (CVAT track as is), gate 2 m | 308 | 5.2% | 18.8% | 76.0% | 75.0% | 0.81 | 100.0% | 0.0% |
| moving | estimated motion, gate 2 m | 308 | 9.4% | 19.5% | 71.1% | 69.8% | 0.85 | 100.0% | 0.0% |
| moving | estimated motion, overlap only | 308 | 8.4% | 1.0% | 90.6% | 89.3% | 0.86 | 100.0% | 0.0% |
| moving | estimated motion, gate 4 m | 308 | 41.9% | 36.7% | 21.4% | 20.5% | 0.71 | 91.5% | 0.0% |
| moving | estimated motion, gate 2 m, detector size | 308 | 9.4% | 19.5% | 71.1% | 69.8% | 0.83 | 100.0% | 0.0% |
| moving | true ego motion, gate 2 m | 308 | 7.8% | 21.4% | 70.8% | 69.5% | 0.86 | 100.0% | 0.0% |
| moving | estimated motion + velocity, gate 2 m, score >= 0.3 | 308 | 44.5% | 13.6% | 41.9% | 40.9% | 0.71 | 91.2% | 0.0% |
| moving | estimated motion + velocity, gate 4 m, score >= 0.3 | 308 | 54.5% | 24.0% | 21.4% | 20.8% | 0.72 | 91.7% | 0.0% |
| moving | estimated motion + velocity, gate 2 m, score >= 0.4 (shipped) | 308 | 44.8% | 12.7% | 42.5% | 41.6% | 0.72 | 92.0% | 0.0% |
| moving | velocity, gate 2 m, score >= 0.5 | 308 | 45.5% | 11.7% | 42.9% | 41.9% | 0.72 | 92.9% | 0.0% |
| moving | velocity, gate 2 m, score >= 0.4, detector size (keepSize off) | 308 | 44.8% | 12.7% | 42.5% | 41.6% | 0.68 | 90.6% | 0.0% |
| car | no motion (CVAT track as is), gate 2 m | 988 | 2.4% | 28.5% | 69.0% | 68.3% | 0.86 | 100.0% | 0.0% |
| car | estimated motion, gate 2 m | 988 | 96.3% | 0.6% | 3.1% | 2.7% | 0.85 | 99.2% | 0.0% |
| car | estimated motion, overlap only | 988 | 96.3% | 0.6% | 3.1% | 2.7% | 0.85 | 99.2% | 0.0% |
| car | estimated motion, gate 4 m | 988 | 96.4% | 1.2% | 2.4% | 2.1% | 0.85 | 99.2% | 0.0% |
| car | estimated motion, gate 2 m, detector size | 988 | 96.3% | 0.6% | 3.1% | 2.7% | 0.82 | 99.2% | 0.0% |
| car | true ego motion, gate 2 m | 988 | 97.2% | 0.3% | 2.5% | 2.1% | 0.85 | 99.2% | 0.0% |
| car | estimated motion + velocity, gate 2 m, score >= 0.3 | 988 | 96.5% | 0.6% | 2.9% | 2.5% | 0.85 | 99.2% | 0.0% |
| car | estimated motion + velocity, gate 4 m, score >= 0.3 | 988 | 96.7% | 0.9% | 2.4% | 2.1% | 0.85 | 99.2% | 0.0% |
| car | estimated motion + velocity, gate 2 m, score >= 0.4 (shipped) | 988 | 96.1% | 0.7% | 3.2% | 2.7% | 0.85 | 99.4% | 0.0% |
| car | velocity, gate 2 m, score >= 0.5 | 988 | 94.7% | 0.8% | 4.5% | 3.9% | 0.85 | 99.5% | 0.0% |
| car | velocity, gate 2 m, score >= 0.4, detector size (keepSize off) | 988 | 96.1% | 0.7% | 3.2% | 2.7% | 0.82 | 99.4% | 0.0% |
| truck | no motion (CVAT track as is), gate 2 m | 50 | 6.0% | 14.0% | 80.0% | 78.0% | 0.96 | 100.0% | 0.0% |
| truck | estimated motion, gate 2 m | 50 | 96.0% | 0.0% | 4.0% | 2.0% | 0.91 | 100.0% | 0.0% |
| truck | estimated motion, overlap only | 50 | 96.0% | 0.0% | 4.0% | 2.0% | 0.91 | 100.0% | 0.0% |
| truck | estimated motion, gate 4 m | 50 | 96.0% | 0.0% | 4.0% | 2.0% | 0.91 | 100.0% | 0.0% |
| truck | estimated motion, gate 2 m, detector size | 50 | 96.0% | 0.0% | 4.0% | 2.0% | 0.87 | 100.0% | 0.0% |
| truck | true ego motion, gate 2 m | 50 | 96.0% | 0.0% | 4.0% | 2.0% | 0.91 | 100.0% | 0.0% |
| truck | estimated motion + velocity, gate 2 m, score >= 0.3 | 50 | 96.0% | 0.0% | 4.0% | 2.0% | 0.91 | 100.0% | 0.0% |
| truck | estimated motion + velocity, gate 4 m, score >= 0.3 | 50 | 96.0% | 0.0% | 4.0% | 2.0% | 0.91 | 100.0% | 0.0% |
| truck | estimated motion + velocity, gate 2 m, score >= 0.4 (shipped) | 50 | 92.0% | 4.0% | 4.0% | 2.0% | 0.91 | 100.0% | 0.0% |
| truck | velocity, gate 2 m, score >= 0.5 | 50 | 88.0% | 6.0% | 6.0% | 4.0% | 0.91 | 100.0% | 0.0% |
| truck | velocity, gate 2 m, score >= 0.4, detector size (keepSize off) | 50 | 92.0% | 4.0% | 4.0% | 2.0% | 0.88 | 100.0% | 0.0% |
| bus | no motion (CVAT track as is), gate 2 m | 21 | 28.6% | 19.0% | 52.4% | 52.4% | 0.90 | 100.0% | 0.0% |
| bus | estimated motion, gate 2 m | 21 | 90.5% | 0.0% | 9.5% | 9.5% | 0.88 | 100.0% | 0.0% |
| bus | estimated motion, overlap only | 21 | 90.5% | 0.0% | 9.5% | 9.5% | 0.88 | 100.0% | 0.0% |
| bus | estimated motion, gate 4 m | 21 | 90.5% | 0.0% | 9.5% | 9.5% | 0.88 | 100.0% | 0.0% |
| bus | estimated motion, gate 2 m, detector size | 21 | 90.5% | 0.0% | 9.5% | 9.5% | 0.85 | 100.0% | 0.0% |
| bus | true ego motion, gate 2 m | 21 | 81.0% | 0.0% | 19.0% | 19.0% | 0.88 | 100.0% | 0.0% |
| bus | estimated motion + velocity, gate 2 m, score >= 0.3 | 21 | 57.1% | 0.0% | 42.9% | 42.9% | 0.89 | 100.0% | 0.0% |
| bus | estimated motion + velocity, gate 4 m, score >= 0.3 | 21 | 71.4% | 0.0% | 28.6% | 28.6% | 0.89 | 100.0% | 0.0% |
| bus | estimated motion + velocity, gate 2 m, score >= 0.4 (shipped) | 21 | 57.1% | 0.0% | 42.9% | 42.9% | 0.89 | 100.0% | 0.0% |
| bus | velocity, gate 2 m, score >= 0.5 | 21 | 57.1% | 0.0% | 42.9% | 42.9% | 0.89 | 100.0% | 0.0% |
| bus | velocity, gate 2 m, score >= 0.4, detector size (keepSize off) | 21 | 57.1% | 0.0% | 42.9% | 42.9% | 0.87 | 100.0% | 0.0% |
| pedestrian | no motion (CVAT track as is), gate 2 m | 536 | 1.3% | 20.9% | 77.8% | 76.7% | 0.70 | 100.0% | 0.0% |
| pedestrian | estimated motion, gate 2 m | 536 | 31.9% | 22.2% | 45.9% | 44.4% | 0.57 | 69.0% | 7.6% |
| pedestrian | estimated motion, overlap only | 536 | 26.5% | 5.0% | 68.5% | 66.6% | 0.60 | 73.2% | 7.7% |
| pedestrian | estimated motion, gate 4 m | 536 | 50.4% | 34.7% | 14.9% | 13.6% | 0.61 | 76.3% | 4.8% |
| pedestrian | estimated motion, gate 2 m, detector size | 536 | 31.9% | 22.2% | 45.9% | 44.4% | 0.54 | 64.9% | 7.6% |
| pedestrian | true ego motion, gate 2 m | 536 | 34.0% | 26.3% | 39.7% | 38.4% | 0.58 | 68.7% | 6.6% |
| pedestrian | estimated motion + velocity, gate 2 m, score >= 0.3 | 536 | 55.0% | 18.1% | 26.9% | 25.4% | 0.62 | 76.3% | 3.7% |
| pedestrian | estimated motion + velocity, gate 4 m, score >= 0.3 | 536 | 59.9% | 26.3% | 13.8% | 12.9% | 0.62 | 77.6% | 3.4% |
| pedestrian | estimated motion + velocity, gate 2 m, score >= 0.4 (shipped) | 536 | 56.0% | 15.7% | 28.4% | 26.9% | 0.61 | 76.3% | 3.7% |
| pedestrian | velocity, gate 2 m, score >= 0.5 | 536 | 57.1% | 13.8% | 29.1% | 27.6% | 0.61 | 76.1% | 3.9% |
| pedestrian | velocity, gate 2 m, score >= 0.4, detector size (keepSize off) | 536 | 56.0% | 15.7% | 28.4% | 26.9% | 0.58 | 72.7% | 3.7% |

## Tracks whose object is gone on the next frame (left, or no LiDAR point): an update there is wrong

| Variant | Tracks gone | Got an update |
|---|---:|---:|
| no motion (CVAT track as is), gate 2 m | 491 | 21.4% |
| estimated motion, gate 2 m | 491 | 30.1% |
| estimated motion, overlap only | 491 | 23.6% |
| estimated motion, gate 4 m | 491 | 40.9% |
| estimated motion, gate 2 m, detector size | 491 | 30.1% |
| true ego motion, gate 2 m | 491 | 30.3% |
| estimated motion + velocity, gate 2 m, score >= 0.3 | 491 | 31.6% |
| estimated motion + velocity, gate 4 m, score >= 0.3 | 491 | 40.1% |
| estimated motion + velocity, gate 2 m, score >= 0.4 (shipped) | 491 | 20.8% |
| velocity, gate 2 m, score >= 0.5 | 491 | 11.0% |
| velocity, gate 2 m, score >= 0.4, detector size (keepSize off) | 491 | 20.8% |
