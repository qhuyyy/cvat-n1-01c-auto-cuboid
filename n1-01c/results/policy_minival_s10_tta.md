# Review detections: which boxes to propose (minival_s10_tta)

- 81 frames (nuScenes mini_val, stored detector outputs 10 sweep(s)), within 30 m
- Wrong = no GT of the class within 2 m, or a 2nd box on a matched object (one Esc each). Found = GT objects with ≥ 5 LiDAR points that get a box (one less to draw by hand)

| Policy | Group | Boxes / frame | Worth accepting | Wrong (no object / duplicate) | Objects found (≥ 5 pts) |
|---|---|---:|---:|---|---|
| score ≥ 0.5 (all classes) | all | 28.2 | 93.6% | 146 (108 / 38) | 1831 of 1920 (95.4%) |
| score ≥ 0.5 (all classes) | car | 16.1 | 95.7% | 56 (56 / 0) | 1131 of 1168 (96.8%) |
| score ≥ 0.5 (all classes) | truck | 0.6 | 98.0% | 1 (1 / 0) | 48 of 61 (78.7%) |
| score ≥ 0.5 (all classes) | bus | 0.3 | 96.2% | 1 (1 / 0) | 25 of 25 (100.0%) |
| score ≥ 0.5 (all classes) | pedestrian | 11.1 | 90.2% | 88 (50 / 38) | 627 of 666 (94.1%) |
| shipped: car, truck ≥ 0.4, others ≥ 0.5 | all | 29.1 | 92.1% | 186 (148 / 38) | 1848 of 1920 (96.3%) |
| shipped: car, truck ≥ 0.4, others ≥ 0.5 | car | 16.9 | 93.2% | 93 (93 / 0) | 1144 of 1168 (97.9%) |
| shipped: car, truck ≥ 0.4, others ≥ 0.5 | truck | 0.7 | 92.9% | 4 (4 / 0) | 52 of 61 (85.2%) |
| shipped: car, truck ≥ 0.4, others ≥ 0.5 | bus | 0.3 | 96.2% | 1 (1 / 0) | 25 of 25 (100.0%) |
| shipped: car, truck ≥ 0.4, others ≥ 0.5 | pedestrian | 11.1 | 90.2% | 88 (50 / 38) | 627 of 666 (94.1%) |
| car, truck, pedestrian ≥ 0.4, bus ≥ 0.5 | all | 30.7 | 88.8% | 278 (183 / 95) | 1867 of 1920 (97.2%) |
| car, truck, pedestrian ≥ 0.4, bus ≥ 0.5 | car | 16.9 | 93.2% | 93 (93 / 0) | 1144 of 1168 (97.9%) |
| car, truck, pedestrian ≥ 0.4, bus ≥ 0.5 | truck | 0.7 | 92.9% | 4 (4 / 0) | 52 of 61 (85.2%) |
| car, truck, pedestrian ≥ 0.4, bus ≥ 0.5 | bus | 0.3 | 96.2% | 1 (1 / 0) | 25 of 25 (100.0%) |
| car, truck, pedestrian ≥ 0.4, bus ≥ 0.5 | pedestrian | 12.7 | 82.5% | 180 (85 / 95) | 646 of 666 (97.0%) |
| pedestrian ≥ 0.6, others ≥ 0.5 | all | 26.9 | 95.5% | 97 (82 / 15) | 1807 of 1920 (94.1%) |
| pedestrian ≥ 0.6, others ≥ 0.5 | car | 16.1 | 95.7% | 56 (56 / 0) | 1131 of 1168 (96.8%) |
| pedestrian ≥ 0.6, others ≥ 0.5 | truck | 0.6 | 98.0% | 1 (1 / 0) | 48 of 61 (78.7%) |
| pedestrian ≥ 0.6, others ≥ 0.5 | bus | 0.3 | 96.2% | 1 (1 / 0) | 25 of 25 (100.0%) |
| pedestrian ≥ 0.6, others ≥ 0.5 | pedestrian | 9.8 | 95.1% | 39 (24 / 15) | 603 of 666 (90.5%) |
| score ≥ 0.5 + merge pedestrians < 0.5 m | all | 28.0 | 93.8% | 140 (107 / 33) | 1824 of 1920 (95.0%) |
| score ≥ 0.5 + merge pedestrians < 0.5 m | car | 16.1 | 95.7% | 56 (56 / 0) | 1131 of 1168 (96.8%) |
| score ≥ 0.5 + merge pedestrians < 0.5 m | truck | 0.6 | 98.0% | 1 (1 / 0) | 48 of 61 (78.7%) |
| score ≥ 0.5 + merge pedestrians < 0.5 m | bus | 0.3 | 96.2% | 1 (1 / 0) | 25 of 25 (100.0%) |
| score ≥ 0.5 + merge pedestrians < 0.5 m | pedestrian | 11.0 | 90.8% | 82 (49 / 33) | 620 of 666 (93.1%) |
| score ≥ 0.5 + merge pedestrians < 0.7 m | all | 27.4 | 94.1% | 130 (107 / 23) | 1802 of 1920 (93.9%) |
| score ≥ 0.5 + merge pedestrians < 0.7 m | car | 16.1 | 95.7% | 56 (56 / 0) | 1131 of 1168 (96.8%) |
| score ≥ 0.5 + merge pedestrians < 0.7 m | truck | 0.6 | 98.0% | 1 (1 / 0) | 48 of 61 (78.7%) |
| score ≥ 0.5 + merge pedestrians < 0.7 m | bus | 0.3 | 96.2% | 1 (1 / 0) | 25 of 25 (100.0%) |
| score ≥ 0.5 + merge pedestrians < 0.7 m | pedestrian | 10.3 | 91.4% | 72 (49 / 23) | 598 of 666 (89.8%) |
| score ≥ 0.5 + merge pedestrians < 1.0 m | all | 26.4 | 94.6% | 116 (104 / 12) | 1750 of 1920 (91.1%) |
| score ≥ 0.5 + merge pedestrians < 1.0 m | car | 16.1 | 95.7% | 56 (56 / 0) | 1131 of 1168 (96.8%) |
| score ≥ 0.5 + merge pedestrians < 1.0 m | truck | 0.6 | 98.0% | 1 (1 / 0) | 48 of 61 (78.7%) |
| score ≥ 0.5 + merge pedestrians < 1.0 m | bus | 0.3 | 96.2% | 1 (1 / 0) | 25 of 25 (100.0%) |
| score ≥ 0.5 + merge pedestrians < 1.0 m | pedestrian | 9.3 | 92.3% | 58 (46 / 12) | 546 of 666 (82.0%) |

## "Accept all ≥ T" (F-4): boxes accepted without being looked at

- Wrong: no object of the class, or a 2nd box on one (to be found and deleted later). Poor: IoU < 0.5 with the GT. Flipped: heading off by > 90° (car / truck / bus). Objects found: GT ≥ 5 points that get a box this way

| T | Accepted / frame | Wrong / frame (no object + duplicate) | Poor (IoU < 0.5) | Flipped heading | Objects found (≥ 5 pts) |
|---:|---:|---:|---:|---:|---:|
| 0.6 | 25.2 | 0.84 (53 + 15) | 11.9% | 3.4% | 1751 of 1920 (91.2%) |
| 0.7 | 20.3 | 0.15 (9 + 3) | 9.7% | 2.1% | 1514 of 1920 (78.9%) |
| 0.8 | 10.2 | 0.02 (2 + 0) | 7.7% | 1.2% | 808 of 1920 (42.1%) |
| 0.9 | 0.5 | 0.00 (0 + 0) | 2.4% | 0.0% | 41 of 1920 (2.1%) |
