# Updating tracks from the detector, 4 key frame(s) later (minival_s10_step4)

- 73 pairs of key frames 4 apart (nuScenes mini_val, 2 s apart); motion estimate on 66 pairs (without: the tracks are offered unmoved)
- Frame t annotated as tracks (GT). Evaluated: tracks whose object is on t+4 within 30 m with ≥ 5 points. Right: the detector box of the same object; wrong: the box of another object or a false box; none: no update (the track keeps its box)
- None, detector had it: the object had a detector box that the track did not get. IoU / ≥ 0.5 / flipped: of the right updates, against the GT of t+step (flipped: heading > 90° off)

| Group | Variant | Tracks | Right | Wrong | None | None, detector had it | IoU (right) | IoU ≥ 0.5 (right) | Flipped (right) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| all | no motion (CVAT track as is), gate 2 m | 1595 | 2.6% | 24.3% | 73.1% | 72.2% | 0.85 | 100.0% | 0.0% |
| all | estimated motion, gate 2 m | 1595 | 74.2% | 8.0% | 17.8% | 16.9% | 0.81 | 95.0% | 1.1% |
| all | estimated motion, overlap only | 1595 | 72.4% | 2.3% | 25.4% | 24.4% | 0.82 | 96.2% | 1.0% |
| all | estimated motion, gate 4 m | 1595 | 80.4% | 12.6% | 7.0% | 6.2% | 0.80 | 94.5% | 1.0% |
| all | estimated motion, gate 2 m, detector size | 1595 | 74.2% | 8.0% | 17.8% | 16.9% | 0.78 | 94.4% | 1.1% |
| all | true ego motion, gate 2 m | 1595 | 75.3% | 9.2% | 15.5% | 14.7% | 0.81 | 94.8% | 1.0% |
| all | estimated motion + velocity, gate 2 m, score >= 0.3 | 1595 | 81.6% | 6.6% | 11.7% | 10.8% | 0.80 | 94.2% | 0.8% |
| all | estimated motion + velocity, gate 4 m, score >= 0.3 | 1595 | 83.6% | 9.6% | 6.8% | 6.2% | 0.80 | 94.1% | 0.8% |
| all | estimated motion + velocity, gate 2 m, score >= 0.4 | 1595 | 81.9% | 5.8% | 12.2% | 11.3% | 0.80 | 94.1% | 0.8% |
| all | velocity, gate 2 m, score >= 0.5 | 1595 | 81.4% | 5.3% | 13.3% | 12.4% | 0.80 | 94.0% | 0.9% |
| all | score car/truck 0.4, others 0.5 (shipped) | 1595 | 82.3% | 5.2% | 12.5% | 11.6% | 0.80 | 94.0% | 0.9% |
| all | shipped + pedestrian gate 1 m | 1595 | 80.9% | 3.2% | 15.9% | 15.0% | 0.80 | 94.4% | 0.9% |
| all | shipped + pedestrian gate 1.5 m | 1595 | 81.8% | 4.5% | 13.8% | 12.9% | 0.80 | 94.1% | 0.9% |
| all | shipped, detector size (keepSize off) | 1595 | 82.3% | 5.2% | 12.5% | 11.6% | 0.77 | 93.1% | 0.9% |
| static | no motion (CVAT track as is), gate 2 m | 1287 | 1.9% | 25.7% | 72.3% | 71.5% | 0.87 | 100.0% | 0.0% |
| static | estimated motion, gate 2 m | 1287 | 89.7% | 5.3% | 5.1% | 4.3% | 0.81 | 94.9% | 1.1% |
| static | estimated motion, overlap only | 1287 | 87.6% | 2.6% | 9.8% | 8.9% | 0.82 | 96.1% | 1.0% |
| static | estimated motion, gate 4 m | 1287 | 89.7% | 6.8% | 3.5% | 2.8% | 0.81 | 94.9% | 1.1% |
| static | estimated motion, gate 2 m, detector size | 1287 | 89.7% | 5.3% | 5.1% | 4.3% | 0.78 | 94.3% | 1.1% |
| static | true ego motion, gate 2 m | 1287 | 91.5% | 6.3% | 2.3% | 1.6% | 0.81 | 94.6% | 1.0% |
| static | estimated motion + velocity, gate 2 m, score >= 0.3 | 1287 | 90.5% | 5.0% | 4.5% | 3.7% | 0.81 | 94.5% | 0.9% |
| static | estimated motion + velocity, gate 4 m, score >= 0.3 | 1287 | 90.5% | 6.1% | 3.3% | 2.7% | 0.81 | 94.5% | 0.9% |
| static | estimated motion + velocity, gate 2 m, score >= 0.4 | 1287 | 90.8% | 4.2% | 5.0% | 4.1% | 0.81 | 94.4% | 0.9% |
| static | velocity, gate 2 m, score >= 0.5 | 1287 | 90.0% | 3.8% | 6.2% | 5.4% | 0.81 | 94.1% | 1.0% |
| static | score car/truck 0.4, others 0.5 (shipped) | 1287 | 91.1% | 3.7% | 5.2% | 4.4% | 0.81 | 94.1% | 1.0% |
| static | shipped + pedestrian gate 1 m | 1287 | 90.1% | 3.0% | 6.9% | 6.1% | 0.81 | 94.7% | 0.9% |
| static | shipped + pedestrian gate 1.5 m | 1287 | 90.8% | 3.4% | 5.8% | 5.0% | 0.81 | 94.3% | 1.0% |
| static | shipped, detector size (keepSize off) | 1287 | 91.1% | 3.7% | 5.2% | 4.4% | 0.78 | 93.3% | 1.0% |
| moving | no motion (CVAT track as is), gate 2 m | 308 | 5.2% | 18.5% | 76.3% | 75.3% | 0.81 | 100.0% | 0.0% |
| moving | estimated motion, gate 2 m | 308 | 9.4% | 19.5% | 71.1% | 69.8% | 0.85 | 100.0% | 0.0% |
| moving | estimated motion, overlap only | 308 | 8.4% | 1.0% | 90.6% | 89.3% | 0.86 | 100.0% | 0.0% |
| moving | estimated motion, gate 4 m | 308 | 41.9% | 36.7% | 21.4% | 20.5% | 0.71 | 91.5% | 0.0% |
| moving | estimated motion, gate 2 m, detector size | 308 | 9.4% | 19.5% | 71.1% | 69.8% | 0.83 | 100.0% | 0.0% |
| moving | true ego motion, gate 2 m | 308 | 7.8% | 21.4% | 70.8% | 69.5% | 0.86 | 100.0% | 0.0% |
| moving | estimated motion + velocity, gate 2 m, score >= 0.3 | 308 | 44.5% | 13.6% | 41.9% | 40.9% | 0.71 | 91.2% | 0.0% |
| moving | estimated motion + velocity, gate 4 m, score >= 0.3 | 308 | 54.5% | 24.0% | 21.4% | 20.8% | 0.72 | 91.7% | 0.0% |
| moving | estimated motion + velocity, gate 2 m, score >= 0.4 | 308 | 44.8% | 12.7% | 42.5% | 41.6% | 0.72 | 92.0% | 0.0% |
| moving | velocity, gate 2 m, score >= 0.5 | 308 | 45.5% | 11.7% | 42.9% | 41.9% | 0.72 | 92.9% | 0.0% |
| moving | score car/truck 0.4, others 0.5 (shipped) | 308 | 45.5% | 11.7% | 42.9% | 41.9% | 0.72 | 92.9% | 0.0% |
| moving | shipped + pedestrian gate 1 m | 308 | 42.5% | 3.9% | 53.6% | 52.6% | 0.72 | 92.4% | 0.0% |
| moving | shipped + pedestrian gate 1.5 m | 308 | 44.2% | 8.8% | 47.1% | 46.1% | 0.72 | 92.6% | 0.0% |
| moving | shipped, detector size (keepSize off) | 308 | 45.5% | 11.7% | 42.9% | 41.9% | 0.68 | 91.4% | 0.0% |
| car | no motion (CVAT track as is), gate 2 m | 988 | 2.5% | 26.9% | 70.5% | 69.8% | 0.86 | 100.0% | 0.0% |
| car | estimated motion, gate 2 m | 988 | 95.9% | 0.7% | 3.4% | 2.9% | 0.85 | 99.4% | 0.0% |
| car | estimated motion, overlap only | 988 | 95.9% | 0.7% | 3.4% | 2.9% | 0.85 | 99.4% | 0.0% |
| car | estimated motion, gate 4 m | 988 | 96.0% | 1.3% | 2.7% | 2.3% | 0.85 | 99.4% | 0.0% |
| car | estimated motion, gate 2 m, detector size | 988 | 95.9% | 0.7% | 3.4% | 2.9% | 0.82 | 99.4% | 0.0% |
| car | true ego motion, gate 2 m | 988 | 96.8% | 0.4% | 2.8% | 2.3% | 0.85 | 99.4% | 0.0% |
| car | estimated motion + velocity, gate 2 m, score >= 0.3 | 988 | 96.1% | 0.7% | 3.2% | 2.7% | 0.85 | 99.4% | 0.0% |
| car | estimated motion + velocity, gate 4 m, score >= 0.3 | 988 | 96.3% | 1.0% | 2.7% | 2.3% | 0.85 | 99.4% | 0.0% |
| car | estimated motion + velocity, gate 2 m, score >= 0.4 | 988 | 96.1% | 0.7% | 3.2% | 2.7% | 0.85 | 99.4% | 0.0% |
| car | velocity, gate 2 m, score >= 0.5 | 988 | 94.7% | 0.8% | 4.5% | 3.9% | 0.85 | 99.5% | 0.0% |
| car | score car/truck 0.4, others 0.5 (shipped) | 988 | 96.1% | 0.7% | 3.2% | 2.7% | 0.85 | 99.4% | 0.0% |
| car | shipped + pedestrian gate 1 m | 988 | 96.1% | 0.7% | 3.2% | 2.7% | 0.85 | 99.4% | 0.0% |
| car | shipped + pedestrian gate 1.5 m | 988 | 96.1% | 0.7% | 3.2% | 2.7% | 0.85 | 99.4% | 0.0% |
| car | shipped, detector size (keepSize off) | 988 | 96.1% | 0.7% | 3.2% | 2.7% | 0.82 | 99.4% | 0.0% |
| truck | no motion (CVAT track as is), gate 2 m | 50 | 6.0% | 12.0% | 82.0% | 80.0% | 0.96 | 100.0% | 0.0% |
| truck | estimated motion, gate 2 m | 50 | 92.0% | 4.0% | 4.0% | 2.0% | 0.91 | 100.0% | 0.0% |
| truck | estimated motion, overlap only | 50 | 92.0% | 4.0% | 4.0% | 2.0% | 0.91 | 100.0% | 0.0% |
| truck | estimated motion, gate 4 m | 50 | 92.0% | 4.0% | 4.0% | 2.0% | 0.91 | 100.0% | 0.0% |
| truck | estimated motion, gate 2 m, detector size | 50 | 92.0% | 4.0% | 4.0% | 2.0% | 0.88 | 100.0% | 0.0% |
| truck | true ego motion, gate 2 m | 50 | 92.0% | 4.0% | 4.0% | 2.0% | 0.91 | 100.0% | 0.0% |
| truck | estimated motion + velocity, gate 2 m, score >= 0.3 | 50 | 92.0% | 4.0% | 4.0% | 2.0% | 0.91 | 100.0% | 0.0% |
| truck | estimated motion + velocity, gate 4 m, score >= 0.3 | 50 | 92.0% | 4.0% | 4.0% | 2.0% | 0.91 | 100.0% | 0.0% |
| truck | estimated motion + velocity, gate 2 m, score >= 0.4 | 50 | 92.0% | 4.0% | 4.0% | 2.0% | 0.91 | 100.0% | 0.0% |
| truck | velocity, gate 2 m, score >= 0.5 | 50 | 88.0% | 6.0% | 6.0% | 4.0% | 0.91 | 100.0% | 0.0% |
| truck | score car/truck 0.4, others 0.5 (shipped) | 50 | 92.0% | 4.0% | 4.0% | 2.0% | 0.91 | 100.0% | 0.0% |
| truck | shipped + pedestrian gate 1 m | 50 | 92.0% | 4.0% | 4.0% | 2.0% | 0.91 | 100.0% | 0.0% |
| truck | shipped + pedestrian gate 1.5 m | 50 | 92.0% | 4.0% | 4.0% | 2.0% | 0.91 | 100.0% | 0.0% |
| truck | shipped, detector size (keepSize off) | 50 | 92.0% | 4.0% | 4.0% | 2.0% | 0.88 | 100.0% | 0.0% |
| bus | no motion (CVAT track as is), gate 2 m | 21 | 28.6% | 19.0% | 52.4% | 52.4% | 0.90 | 100.0% | 0.0% |
| bus | estimated motion, gate 2 m | 21 | 90.5% | 0.0% | 9.5% | 9.5% | 0.88 | 100.0% | 0.0% |
| bus | estimated motion, overlap only | 21 | 90.5% | 0.0% | 9.5% | 9.5% | 0.88 | 100.0% | 0.0% |
| bus | estimated motion, gate 4 m | 21 | 90.5% | 0.0% | 9.5% | 9.5% | 0.88 | 100.0% | 0.0% |
| bus | estimated motion, gate 2 m, detector size | 21 | 90.5% | 0.0% | 9.5% | 9.5% | 0.85 | 100.0% | 0.0% |
| bus | true ego motion, gate 2 m | 21 | 81.0% | 0.0% | 19.0% | 19.0% | 0.88 | 100.0% | 0.0% |
| bus | estimated motion + velocity, gate 2 m, score >= 0.3 | 21 | 57.1% | 0.0% | 42.9% | 42.9% | 0.89 | 100.0% | 0.0% |
| bus | estimated motion + velocity, gate 4 m, score >= 0.3 | 21 | 71.4% | 0.0% | 28.6% | 28.6% | 0.89 | 100.0% | 0.0% |
| bus | estimated motion + velocity, gate 2 m, score >= 0.4 | 21 | 57.1% | 0.0% | 42.9% | 42.9% | 0.89 | 100.0% | 0.0% |
| bus | velocity, gate 2 m, score >= 0.5 | 21 | 57.1% | 0.0% | 42.9% | 42.9% | 0.89 | 100.0% | 0.0% |
| bus | score car/truck 0.4, others 0.5 (shipped) | 21 | 57.1% | 0.0% | 42.9% | 42.9% | 0.89 | 100.0% | 0.0% |
| bus | shipped + pedestrian gate 1 m | 21 | 57.1% | 0.0% | 42.9% | 42.9% | 0.89 | 100.0% | 0.0% |
| bus | shipped + pedestrian gate 1.5 m | 21 | 57.1% | 0.0% | 42.9% | 42.9% | 0.89 | 100.0% | 0.0% |
| bus | shipped, detector size (keepSize off) | 21 | 57.1% | 0.0% | 42.9% | 42.9% | 0.87 | 100.0% | 0.0% |
| pedestrian | no motion (CVAT track as is), gate 2 m | 536 | 1.3% | 20.9% | 77.8% | 76.7% | 0.70 | 100.0% | 0.0% |
| pedestrian | estimated motion, gate 2 m | 536 | 31.9% | 22.2% | 45.9% | 44.4% | 0.57 | 69.0% | 7.6% |
| pedestrian | estimated motion, overlap only | 536 | 26.5% | 5.0% | 68.5% | 66.6% | 0.60 | 73.2% | 7.7% |
| pedestrian | estimated motion, gate 4 m | 536 | 50.4% | 34.7% | 14.9% | 13.6% | 0.61 | 76.3% | 4.8% |
| pedestrian | estimated motion, gate 2 m, detector size | 536 | 31.9% | 22.2% | 45.9% | 44.4% | 0.54 | 64.9% | 7.6% |
| pedestrian | true ego motion, gate 2 m | 536 | 34.0% | 26.3% | 39.7% | 38.4% | 0.58 | 68.7% | 6.6% |
| pedestrian | estimated motion + velocity, gate 2 m, score >= 0.3 | 536 | 55.0% | 18.1% | 26.9% | 25.4% | 0.62 | 76.3% | 3.7% |
| pedestrian | estimated motion + velocity, gate 4 m, score >= 0.3 | 536 | 59.9% | 26.3% | 13.8% | 12.9% | 0.62 | 77.6% | 3.4% |
| pedestrian | estimated motion + velocity, gate 2 m, score >= 0.4 | 536 | 56.0% | 15.7% | 28.4% | 26.9% | 0.61 | 76.3% | 3.7% |
| pedestrian | velocity, gate 2 m, score >= 0.5 | 536 | 57.1% | 13.8% | 29.1% | 27.6% | 0.61 | 76.1% | 3.9% |
| pedestrian | score car/truck 0.4, others 0.5 (shipped) | 536 | 57.1% | 13.8% | 29.1% | 27.6% | 0.61 | 76.1% | 3.9% |
| pedestrian | shipped + pedestrian gate 1 m | 536 | 52.8% | 7.8% | 39.4% | 37.9% | 0.62 | 76.7% | 3.9% |
| pedestrian | shipped + pedestrian gate 1.5 m | 536 | 55.4% | 11.6% | 33.0% | 31.5% | 0.61 | 76.1% | 4.0% |
| pedestrian | shipped, detector size (keepSize off) | 536 | 57.1% | 13.8% | 29.1% | 27.6% | 0.58 | 72.2% | 3.9% |

## Tracks whose object is gone on the next frame (left, or no LiDAR point): an update there is wrong

| Variant | Tracks gone | Got an update |
|---|---:|---:|
| no motion (CVAT track as is), gate 2 m | 491 | 20.0% |
| estimated motion, gate 2 m | 491 | 22.8% |
| estimated motion, overlap only | 491 | 16.5% |
| estimated motion, gate 4 m | 491 | 32.2% |
| estimated motion, gate 2 m, detector size | 491 | 22.8% |
| true ego motion, gate 2 m | 491 | 22.8% |
| estimated motion + velocity, gate 2 m, score >= 0.3 | 491 | 24.2% |
| estimated motion + velocity, gate 4 m, score >= 0.3 | 491 | 31.4% |
| estimated motion + velocity, gate 2 m, score >= 0.4 | 491 | 20.8% |
| velocity, gate 2 m, score >= 0.5 | 491 | 11.0% |
| score car/truck 0.4, others 0.5 (shipped) | 491 | 17.1% |
| shipped + pedestrian gate 1 m | 491 | 15.9% |
| shipped + pedestrian gate 1.5 m | 491 | 16.7% |
| shipped, detector size (keepSize off) | 491 | 17.1% |
