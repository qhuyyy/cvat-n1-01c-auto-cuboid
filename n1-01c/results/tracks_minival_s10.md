# Updating tracks from the detector, 1 key frame(s) later (minival_s10)

- 79 pairs of key frames 1 apart (nuScenes mini_val, 0.5 s apart); motion estimate on 74 pairs (without: the tracks are offered unmoved)
- Frame t annotated as tracks (GT). Evaluated: tracks whose object is on t+1 within 30 m with ≥ 5 points. Right: the detector box of the same object; wrong: the box of another object or a false box; none: no update (the track keeps its box)
- None, detector had it: the object had a detector box that the track did not get. IoU / ≥ 0.5 / flipped: of the right updates, against the GT of t+step (flipped: heading > 90° off)

| Group | Variant | Tracks | Right | Wrong | None | None, detector had it | IoU (right) | IoU ≥ 0.5 (right) | Flipped (right) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| all | no motion (CVAT track as is), gate 2 m | 1877 | 26.9% | 35.2% | 37.9% | 37.5% | 0.84 | 98.8% | 0.0% |
| all | estimated motion, gate 2 m | 1877 | 89.3% | 6.2% | 4.5% | 3.6% | 0.79 | 93.0% | 1.1% |
| all | estimated motion, overlap only | 1877 | 82.7% | 3.5% | 13.9% | 12.8% | 0.80 | 94.3% | 1.0% |
| all | estimated motion, gate 4 m | 1877 | 89.7% | 7.4% | 2.9% | 2.3% | 0.78 | 93.1% | 1.1% |
| all | estimated motion, gate 2 m, detector size | 1877 | 89.3% | 6.2% | 4.5% | 3.6% | 0.75 | 91.8% | 1.1% |
| all | true ego motion, gate 2 m | 1877 | 93.2% | 4.6% | 2.2% | 1.3% | 0.78 | 92.6% | 1.2% |
| all | estimated motion + velocity, gate 2 m, score >= 0.3 | 1877 | 91.7% | 4.3% | 4.0% | 3.0% | 0.78 | 92.9% | 1.0% |
| all | estimated motion + velocity, gate 4 m, score >= 0.3 | 1877 | 92.0% | 5.4% | 2.7% | 2.1% | 0.78 | 92.9% | 1.0% |
| all | estimated motion + velocity, gate 2 m, score >= 0.4 | 1877 | 91.6% | 3.9% | 4.4% | 3.5% | 0.78 | 92.8% | 1.0% |
| all | velocity, gate 2 m, score >= 0.5 | 1877 | 90.4% | 3.2% | 6.3% | 5.3% | 0.78 | 93.0% | 1.1% |
| all | score car/truck 0.4, others 0.5 (shipped) | 1877 | 91.5% | 3.2% | 5.2% | 4.3% | 0.78 | 93.0% | 1.0% |
| all | shipped + pedestrian gate 1 m | 1877 | 91.2% | 2.7% | 6.1% | 5.1% | 0.79 | 93.3% | 0.9% |
| all | shipped + pedestrian gate 1.5 m | 1877 | 91.5% | 3.2% | 5.3% | 4.4% | 0.78 | 93.0% | 1.0% |
| all | shipped, detector size (keepSize off) | 1877 | 91.5% | 3.2% | 5.2% | 4.3% | 0.75 | 91.9% | 1.0% |
| static | no motion (CVAT track as is), gate 2 m | 1505 | 27.0% | 38.1% | 34.9% | 34.5% | 0.85 | 98.8% | 0.0% |
| static | estimated motion, gate 2 m | 1505 | 94.4% | 3.7% | 1.9% | 1.1% | 0.80 | 93.3% | 1.3% |
| static | estimated motion, overlap only | 1505 | 92.7% | 2.6% | 4.7% | 3.8% | 0.80 | 94.4% | 1.1% |
| static | estimated motion, gate 4 m | 1505 | 94.4% | 4.5% | 1.1% | 0.7% | 0.80 | 93.3% | 1.3% |
| static | estimated motion, gate 2 m, detector size | 1505 | 94.4% | 3.7% | 1.9% | 1.1% | 0.77 | 92.2% | 1.3% |
| static | true ego motion, gate 2 m | 1505 | 96.0% | 3.0% | 1.0% | 0.2% | 0.79 | 92.9% | 1.5% |
| static | estimated motion + velocity, gate 2 m, score >= 0.3 | 1505 | 94.4% | 3.7% | 1.9% | 1.1% | 0.80 | 93.4% | 1.2% |
| static | estimated motion + velocity, gate 4 m, score >= 0.3 | 1505 | 94.4% | 4.5% | 1.1% | 0.7% | 0.80 | 93.4% | 1.2% |
| static | estimated motion + velocity, gate 2 m, score >= 0.4 | 1505 | 94.5% | 3.2% | 2.3% | 1.5% | 0.80 | 93.2% | 1.2% |
| static | velocity, gate 2 m, score >= 0.5 | 1505 | 93.1% | 2.5% | 4.4% | 3.5% | 0.80 | 93.3% | 1.3% |
| static | score car/truck 0.4, others 0.5 (shipped) | 1505 | 94.4% | 2.5% | 3.1% | 2.3% | 0.80 | 93.2% | 1.3% |
| static | shipped + pedestrian gate 1 m | 1505 | 94.0% | 2.1% | 3.9% | 2.9% | 0.80 | 93.6% | 1.1% |
| static | shipped + pedestrian gate 1.5 m | 1505 | 94.4% | 2.5% | 3.2% | 2.3% | 0.80 | 93.3% | 1.2% |
| static | shipped, detector size (keepSize off) | 1505 | 94.4% | 2.5% | 3.1% | 2.3% | 0.77 | 92.1% | 1.3% |
| moving | no motion (CVAT track as is), gate 2 m | 372 | 26.3% | 23.4% | 50.3% | 49.7% | 0.79 | 99.0% | 0.0% |
| moving | estimated motion, gate 2 m | 372 | 68.8% | 16.1% | 15.1% | 13.7% | 0.72 | 91.4% | 0.0% |
| moving | estimated motion, overlap only | 372 | 42.2% | 7.0% | 50.8% | 49.5% | 0.74 | 93.6% | 0.0% |
| moving | estimated motion, gate 4 m | 372 | 71.0% | 19.1% | 9.9% | 8.9% | 0.72 | 91.7% | 0.0% |
| moving | estimated motion, gate 2 m, detector size | 372 | 68.8% | 16.1% | 15.1% | 13.7% | 0.68 | 89.8% | 0.0% |
| moving | true ego motion, gate 2 m | 372 | 81.7% | 11.0% | 7.3% | 5.9% | 0.71 | 90.8% | 0.0% |
| moving | estimated motion + velocity, gate 2 m, score >= 0.3 | 372 | 80.6% | 7.0% | 12.4% | 11.0% | 0.72 | 90.7% | 0.0% |
| moving | estimated motion + velocity, gate 4 m, score >= 0.3 | 372 | 82.0% | 9.1% | 8.9% | 7.8% | 0.71 | 90.8% | 0.0% |
| moving | estimated motion + velocity, gate 2 m, score >= 0.4 | 372 | 80.1% | 7.0% | 12.9% | 11.6% | 0.72 | 90.9% | 0.0% |
| moving | velocity, gate 2 m, score >= 0.5 | 372 | 79.6% | 6.2% | 14.2% | 12.6% | 0.72 | 91.6% | 0.0% |
| moving | score car/truck 0.4, others 0.5 (shipped) | 372 | 79.8% | 6.5% | 13.7% | 12.4% | 0.72 | 91.6% | 0.0% |
| moving | shipped + pedestrian gate 1 m | 372 | 79.8% | 5.1% | 15.1% | 13.7% | 0.72 | 91.6% | 0.0% |
| moving | shipped + pedestrian gate 1.5 m | 372 | 79.8% | 6.2% | 14.0% | 12.6% | 0.72 | 91.6% | 0.0% |
| moving | shipped, detector size (keepSize off) | 372 | 79.8% | 6.5% | 13.7% | 12.4% | 0.68 | 90.6% | 0.0% |
| car | no motion (CVAT track as is), gate 2 m | 1149 | 34.6% | 30.2% | 35.2% | 34.9% | 0.85 | 99.0% | 0.0% |
| car | estimated motion, gate 2 m | 1149 | 97.6% | 0.5% | 1.9% | 1.5% | 0.84 | 98.8% | 0.0% |
| car | estimated motion, overlap only | 1149 | 97.6% | 0.5% | 1.9% | 1.5% | 0.84 | 98.8% | 0.0% |
| car | estimated motion, gate 4 m | 1149 | 97.7% | 0.6% | 1.7% | 1.4% | 0.84 | 98.8% | 0.0% |
| car | estimated motion, gate 2 m, detector size | 1149 | 97.6% | 0.5% | 1.9% | 1.5% | 0.82 | 98.8% | 0.0% |
| car | true ego motion, gate 2 m | 1149 | 97.4% | 0.4% | 2.2% | 1.7% | 0.84 | 98.7% | 0.0% |
| car | estimated motion + velocity, gate 2 m, score >= 0.3 | 1149 | 98.0% | 0.5% | 1.5% | 1.0% | 0.84 | 98.8% | 0.0% |
| car | estimated motion + velocity, gate 4 m, score >= 0.3 | 1149 | 98.0% | 0.6% | 1.4% | 1.0% | 0.84 | 98.8% | 0.0% |
| car | estimated motion + velocity, gate 2 m, score >= 0.4 | 1149 | 98.0% | 0.5% | 1.5% | 1.0% | 0.84 | 98.8% | 0.0% |
| car | velocity, gate 2 m, score >= 0.5 | 1149 | 96.5% | 0.5% | 3.0% | 2.5% | 0.85 | 98.9% | 0.0% |
| car | score car/truck 0.4, others 0.5 (shipped) | 1149 | 98.0% | 0.5% | 1.5% | 1.0% | 0.84 | 98.8% | 0.0% |
| car | shipped + pedestrian gate 1 m | 1149 | 98.0% | 0.5% | 1.5% | 1.0% | 0.84 | 98.8% | 0.0% |
| car | shipped + pedestrian gate 1.5 m | 1149 | 98.0% | 0.5% | 1.5% | 1.0% | 0.84 | 98.8% | 0.0% |
| car | shipped, detector size (keepSize off) | 1149 | 98.0% | 0.5% | 1.5% | 1.0% | 0.82 | 98.8% | 0.0% |
| truck | no motion (CVAT track as is), gate 2 m | 60 | 48.3% | 11.7% | 40.0% | 36.7% | 0.91 | 100.0% | 0.0% |
| truck | estimated motion, gate 2 m | 60 | 90.0% | 6.7% | 3.3% | 1.7% | 0.90 | 100.0% | 0.0% |
| truck | estimated motion, overlap only | 60 | 90.0% | 6.7% | 3.3% | 1.7% | 0.90 | 100.0% | 0.0% |
| truck | estimated motion, gate 4 m | 60 | 90.0% | 6.7% | 3.3% | 1.7% | 0.90 | 100.0% | 0.0% |
| truck | estimated motion, gate 2 m, detector size | 60 | 90.0% | 6.7% | 3.3% | 1.7% | 0.87 | 100.0% | 0.0% |
| truck | true ego motion, gate 2 m | 60 | 90.0% | 6.7% | 3.3% | 1.7% | 0.90 | 100.0% | 0.0% |
| truck | estimated motion + velocity, gate 2 m, score >= 0.3 | 60 | 90.0% | 8.3% | 1.7% | 0.0% | 0.90 | 100.0% | 0.0% |
| truck | estimated motion + velocity, gate 4 m, score >= 0.3 | 60 | 90.0% | 8.3% | 1.7% | 0.0% | 0.90 | 100.0% | 0.0% |
| truck | estimated motion + velocity, gate 2 m, score >= 0.4 | 60 | 90.0% | 8.3% | 1.7% | 0.0% | 0.90 | 100.0% | 0.0% |
| truck | velocity, gate 2 m, score >= 0.5 | 60 | 83.3% | 8.3% | 8.3% | 5.0% | 0.90 | 100.0% | 0.0% |
| truck | score car/truck 0.4, others 0.5 (shipped) | 60 | 90.0% | 8.3% | 1.7% | 0.0% | 0.90 | 100.0% | 0.0% |
| truck | shipped + pedestrian gate 1 m | 60 | 90.0% | 8.3% | 1.7% | 0.0% | 0.90 | 100.0% | 0.0% |
| truck | shipped + pedestrian gate 1.5 m | 60 | 90.0% | 8.3% | 1.7% | 0.0% | 0.90 | 100.0% | 0.0% |
| truck | shipped, detector size (keepSize off) | 60 | 90.0% | 8.3% | 1.7% | 0.0% | 0.87 | 100.0% | 0.0% |
| bus | no motion (CVAT track as is), gate 2 m | 24 | 87.5% | 0.0% | 12.5% | 12.5% | 0.88 | 100.0% | 0.0% |
| bus | estimated motion, gate 2 m | 24 | 100.0% | 0.0% | 0.0% | 0.0% | 0.89 | 100.0% | 0.0% |
| bus | estimated motion, overlap only | 24 | 100.0% | 0.0% | 0.0% | 0.0% | 0.89 | 100.0% | 0.0% |
| bus | estimated motion, gate 4 m | 24 | 100.0% | 0.0% | 0.0% | 0.0% | 0.89 | 100.0% | 0.0% |
| bus | estimated motion, gate 2 m, detector size | 24 | 100.0% | 0.0% | 0.0% | 0.0% | 0.86 | 100.0% | 0.0% |
| bus | true ego motion, gate 2 m | 24 | 100.0% | 0.0% | 0.0% | 0.0% | 0.89 | 100.0% | 0.0% |
| bus | estimated motion + velocity, gate 2 m, score >= 0.3 | 24 | 100.0% | 0.0% | 0.0% | 0.0% | 0.89 | 100.0% | 0.0% |
| bus | estimated motion + velocity, gate 4 m, score >= 0.3 | 24 | 100.0% | 0.0% | 0.0% | 0.0% | 0.89 | 100.0% | 0.0% |
| bus | estimated motion + velocity, gate 2 m, score >= 0.4 | 24 | 100.0% | 0.0% | 0.0% | 0.0% | 0.89 | 100.0% | 0.0% |
| bus | velocity, gate 2 m, score >= 0.5 | 24 | 100.0% | 0.0% | 0.0% | 0.0% | 0.89 | 100.0% | 0.0% |
| bus | score car/truck 0.4, others 0.5 (shipped) | 24 | 100.0% | 0.0% | 0.0% | 0.0% | 0.89 | 100.0% | 0.0% |
| bus | shipped + pedestrian gate 1 m | 24 | 100.0% | 0.0% | 0.0% | 0.0% | 0.89 | 100.0% | 0.0% |
| bus | shipped + pedestrian gate 1.5 m | 24 | 100.0% | 0.0% | 0.0% | 0.0% | 0.89 | 100.0% | 0.0% |
| bus | shipped, detector size (keepSize off) | 24 | 100.0% | 0.0% | 0.0% | 0.0% | 0.86 | 100.0% | 0.0% |
| pedestrian | no motion (CVAT track as is), gate 2 m | 644 | 8.7% | 47.7% | 43.6% | 43.2% | 0.73 | 96.4% | 0.0% |
| pedestrian | estimated motion, gate 2 m | 644 | 74.1% | 16.5% | 9.5% | 7.6% | 0.63 | 78.4% | 3.8% |
| pedestrian | estimated motion, overlap only | 644 | 54.8% | 8.5% | 36.6% | 34.6% | 0.63 | 79.0% | 4.5% |
| pedestrian | estimated motion, gate 4 m | 644 | 75.2% | 19.9% | 5.0% | 4.0% | 0.63 | 78.7% | 3.7% |
| pedestrian | estimated motion, gate 2 m, detector size | 644 | 74.1% | 16.5% | 9.5% | 7.6% | 0.58 | 74.0% | 3.8% |
| pedestrian | true ego motion, gate 2 m | 644 | 85.7% | 12.0% | 2.3% | 0.6% | 0.63 | 79.0% | 3.8% |
| pedestrian | estimated motion + velocity, gate 2 m, score >= 0.3 | 644 | 80.3% | 10.9% | 8.9% | 7.0% | 0.63 | 79.1% | 3.3% |
| pedestrian | estimated motion + velocity, gate 4 m, score >= 0.3 | 644 | 81.1% | 13.8% | 5.1% | 4.2% | 0.63 | 79.3% | 3.3% |
| pedestrian | estimated motion + velocity, gate 2 m, score >= 0.4 | 644 | 80.1% | 9.8% | 10.1% | 8.2% | 0.63 | 78.9% | 3.3% |
| pedestrian | velocity, gate 2 m, score >= 0.5 | 644 | 79.8% | 7.8% | 12.4% | 10.6% | 0.63 | 79.2% | 3.5% |
| pedestrian | score car/truck 0.4, others 0.5 (shipped) | 644 | 79.8% | 7.8% | 12.4% | 10.6% | 0.63 | 79.2% | 3.5% |
| pedestrian | shipped + pedestrian gate 1 m | 644 | 78.9% | 6.2% | 14.9% | 12.9% | 0.64 | 80.1% | 3.1% |
| pedestrian | shipped + pedestrian gate 1.5 m | 644 | 79.7% | 7.6% | 12.7% | 10.9% | 0.63 | 79.3% | 3.3% |
| pedestrian | shipped, detector size (keepSize off) | 644 | 79.8% | 7.8% | 12.4% | 10.6% | 0.59 | 75.3% | 3.5% |

## Tracks whose object is gone on the next frame (left, or no LiDAR point): an update there is wrong

| Variant | Tracks gone | Got an update |
|---|---:|---:|
| no motion (CVAT track as is), gate 2 m | 301 | 27.9% |
| estimated motion, gate 2 m | 301 | 29.6% |
| estimated motion, overlap only | 301 | 23.3% |
| estimated motion, gate 4 m | 301 | 37.9% |
| estimated motion, gate 2 m, detector size | 301 | 29.6% |
| true ego motion, gate 2 m | 301 | 29.6% |
| estimated motion + velocity, gate 2 m, score >= 0.3 | 301 | 29.2% |
| estimated motion + velocity, gate 4 m, score >= 0.3 | 301 | 37.9% |
| estimated motion + velocity, gate 2 m, score >= 0.4 | 301 | 25.6% |
| velocity, gate 2 m, score >= 0.5 | 301 | 11.6% |
| score car/truck 0.4, others 0.5 (shipped) | 301 | 20.6% |
| shipped + pedestrian gate 1 m | 301 | 19.9% |
| shipped + pedestrian gate 1.5 m | 301 | 20.3% |
| shipped, detector size (keepSize off) | 301 | 20.6% |
