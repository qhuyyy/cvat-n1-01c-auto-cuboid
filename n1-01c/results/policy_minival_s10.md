# Review detections: which boxes to propose (minival_s10)

- 81 frames (nuScenes mini_val, stored detector outputs 10 sweep(s)), within 30 m
- Wrong = no GT of the class within 2 m, or a 2nd box on a matched object (one Esc each). Found = GT objects with ≥ 5 LiDAR points that get a box (one less to draw by hand)

| Policy | Group | Boxes / frame | Worth accepting | Wrong (no object / duplicate) | Objects found (≥ 5 pts) |
|---|---|---:|---:|---|---|
| score ≥ 0.5 (all classes) | all | 28.6 | 92.3% | 178 (111 / 67) | 1838 of 1920 (95.7%) |
| score ≥ 0.5 (all classes) | car | 16.0 | 96.0% | 52 (52 / 0) | 1131 of 1168 (96.8%) |
| score ≥ 0.5 (all classes) | truck | 0.7 | 96.2% | 2 (2 / 0) | 51 of 61 (83.6%) |
| score ≥ 0.5 (all classes) | bus | 0.3 | 96.2% | 1 (1 / 0) | 25 of 25 (100.0%) |
| score ≥ 0.5 (all classes) | pedestrian | 11.6 | 86.9% | 123 (56 / 67) | 631 of 666 (94.7%) |
| shipped: car, truck ≥ 0.4, others ≥ 0.5 | all | 29.8 | 90.4% | 231 (162 / 69) | 1860 of 1920 (96.9%) |
| shipped: car, truck ≥ 0.4, others ≥ 0.5 | car | 17.0 | 93.0% | 97 (95 / 2) | 1149 of 1168 (98.4%) |
| shipped: car, truck ≥ 0.4, others ≥ 0.5 | truck | 0.8 | 84.6% | 10 (10 / 0) | 55 of 61 (90.2%) |
| shipped: car, truck ≥ 0.4, others ≥ 0.5 | bus | 0.3 | 96.2% | 1 (1 / 0) | 25 of 25 (100.0%) |
| shipped: car, truck ≥ 0.4, others ≥ 0.5 | pedestrian | 11.6 | 86.9% | 123 (56 / 67) | 631 of 666 (94.7%) |
| car, truck, pedestrian ≥ 0.4, bus ≥ 0.5 | all | 31.6 | 86.5% | 345 (205 / 140) | 1874 of 1920 (97.6%) |
| car, truck, pedestrian ≥ 0.4, bus ≥ 0.5 | car | 17.0 | 93.0% | 97 (95 / 2) | 1149 of 1168 (98.4%) |
| car, truck, pedestrian ≥ 0.4, bus ≥ 0.5 | truck | 0.8 | 84.6% | 10 (10 / 0) | 55 of 61 (90.2%) |
| car, truck, pedestrian ≥ 0.4, bus ≥ 0.5 | bus | 0.3 | 96.2% | 1 (1 / 0) | 25 of 25 (100.0%) |
| car, truck, pedestrian ≥ 0.4, bus ≥ 0.5 | pedestrian | 13.4 | 78.2% | 237 (99 / 138) | 645 of 666 (96.8%) |
| pedestrian ≥ 0.6, others ≥ 0.5 | all | 27.0 | 95.1% | 108 (80 / 28) | 1813 of 1920 (94.4%) |
| pedestrian ≥ 0.6, others ≥ 0.5 | car | 16.0 | 96.0% | 52 (52 / 0) | 1131 of 1168 (96.8%) |
| pedestrian ≥ 0.6, others ≥ 0.5 | truck | 0.7 | 96.2% | 2 (2 / 0) | 51 of 61 (83.6%) |
| pedestrian ≥ 0.6, others ≥ 0.5 | bus | 0.3 | 96.2% | 1 (1 / 0) | 25 of 25 (100.0%) |
| pedestrian ≥ 0.6, others ≥ 0.5 | pedestrian | 10.1 | 93.5% | 53 (25 / 28) | 606 of 666 (91.0%) |
| score ≥ 0.5 + merge pedestrians < 0.5 m | all | 28.2 | 93.2% | 156 (108 / 48) | 1832 of 1920 (95.4%) |
| score ≥ 0.5 + merge pedestrians < 0.5 m | car | 16.0 | 96.0% | 52 (52 / 0) | 1131 of 1168 (96.8%) |
| score ≥ 0.5 + merge pedestrians < 0.5 m | truck | 0.7 | 96.2% | 2 (2 / 0) | 51 of 61 (83.6%) |
| score ≥ 0.5 + merge pedestrians < 0.5 m | bus | 0.3 | 96.2% | 1 (1 / 0) | 25 of 25 (100.0%) |
| score ≥ 0.5 + merge pedestrians < 0.5 m | pedestrian | 11.2 | 88.9% | 101 (53 / 48) | 625 of 666 (93.8%) |
| score ≥ 0.5 + merge pedestrians < 0.7 m | all | 27.3 | 94.1% | 130 (103 / 27) | 1807 of 1920 (94.1%) |
| score ≥ 0.5 + merge pedestrians < 0.7 m | car | 16.0 | 96.0% | 52 (52 / 0) | 1131 of 1168 (96.8%) |
| score ≥ 0.5 + merge pedestrians < 0.7 m | truck | 0.7 | 96.2% | 2 (2 / 0) | 51 of 61 (83.6%) |
| score ≥ 0.5 + merge pedestrians < 0.7 m | bus | 0.3 | 96.2% | 1 (1 / 0) | 25 of 25 (100.0%) |
| score ≥ 0.5 + merge pedestrians < 0.7 m | pedestrian | 10.4 | 91.1% | 75 (48 / 27) | 600 of 666 (90.1%) |
| score ≥ 0.5 + merge pedestrians < 1.0 m | all | 26.3 | 94.5% | 117 (102 / 15) | 1753 of 1920 (91.3%) |
| score ≥ 0.5 + merge pedestrians < 1.0 m | car | 16.0 | 96.0% | 52 (52 / 0) | 1131 of 1168 (96.8%) |
| score ≥ 0.5 + merge pedestrians < 1.0 m | truck | 0.7 | 96.2% | 2 (2 / 0) | 51 of 61 (83.6%) |
| score ≥ 0.5 + merge pedestrians < 1.0 m | bus | 0.3 | 96.2% | 1 (1 / 0) | 25 of 25 (100.0%) |
| score ≥ 0.5 + merge pedestrians < 1.0 m | pedestrian | 9.4 | 91.9% | 62 (47 / 15) | 546 of 666 (82.0%) |

## "Accept all ≥ T" (F-4): boxes accepted without being looked at

- Wrong: no object of the class, or a 2nd box on one (to be found and deleted later). Poor: IoU < 0.5 with the GT. Flipped: heading off by > 90° (car / truck / bus). Objects found: GT ≥ 5 points that get a box this way

| T | Accepted / frame | Wrong / frame (no object + duplicate) | Poor (IoU < 0.5) | Flipped heading | Objects found (≥ 5 pts) |
|---:|---:|---:|---:|---:|---:|
| 0.6 | 25.7 | 1.01 (54 + 28) | 12.5% | 4.1% | 1765 of 1920 (91.9%) |
| 0.7 | 20.8 | 0.32 (18 + 8) | 10.5% | 3.3% | 1530 of 1920 (79.7%) |
| 0.8 | 10.9 | 0.01 (1 + 0) | 8.0% | 1.5% | 863 of 1920 (44.9%) |
| 0.9 | 0.8 | 0.00 (0 + 0) | 7.8% | 2.3% | 64 of 1920 (3.3%) |
