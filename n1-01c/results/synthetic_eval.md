# N1-01C — synthetic algorithm test results

Generated: 2026-12-10T15:46:24.568Z. **Dataset: SYNTHETIC** (simulated 32-beam LiDAR, `n1-01c/tools/lidar_sim.mjs`). Not nuScenes.

| Test | Expected | Status | Conf. | Points | Yaw err (°, mod 180) | Center err XY (m) | Center err Z (m) | |ΔL|,|ΔW|,|ΔH| (m) | Pass |
|---|---|---|---|---:|---:|---:|---:|---|---|
| 1. Car, 10 m, yaw 30° | Cuboid generated | ok | medium | 313 | 0.5 | 0.089 | 0.049 | 0.21, 0.10, 0.12 | PASS (gtPoints=365) |
| 2. Truck, 14 m, yaw -60° | Cuboid generated | ok | high | 596 | 0.13 | 0.417 | 0.242 | 0.76, 0.04, 0.47 | PASS (gtPoints=656) |
| 3. Bus, 18 m, yaw 5° | Cuboid generated | ok | high | 805 | 0 | 0.032 | 0.091 | 0.50, 0.05, 0.20 | PASS (gtPoints=849) |
| 4. Pedestrian, 7 m | Cuboid generated, yaw flagged undefined | ok | high | 125 | 40 | 0.077 | 0.011 | 0.13, 0.11, 0.00 | PASS (gtPoints=146) |
| 5. Car occluded by car in front | Cuboid generated, accurate or flagged | low_confidence | low | 48 | 89 | 2.776 | 0.052 | 0.21, 0.10, 0.12 | PASS (gtPoints=19) |
| 6. Sparse: car at 48 m | Graceful: generated & flagged or accurate | low_confidence | low | 13 | 0 | 0.114 | 0.779 | 0.21, 0.10, 0.12 | PASS (gtPoints=15) |
| 6b. Very sparse: car at 65 m, 60% dropout | Graceful fallback (low confidence) | insufficient_points | low | 1 | 20 | 2.213 | 0.424 | 0.21, 0.10, 0.12 | PASS (gtPoints=2) |
| 7. Car next to car (0.5 m gap) | Not merged with neighbour | ok | high | 322 | 0.38 | 0.082 | 0.049 | 0.21, 0.10, 0.12 | PASS (gtPoints=371) |
| 8a. Click on empty space (no point) | Error, no cuboid | no_point | none | 0 |  |  |  |  | PASS  |
| 8b. Click on the road surface | Error, no cuboid | ground_click | none | 0 |  |  |  |  | PASS  |
| 9. Car with 5% random outliers | Cuboid generated | ok | high | 552 | 0.37 | 0.019 | 0.05 | 0.21, 0.10, 0.12 | PASS (gtPoints=630) |
| 10. Yaw sweep 0..170° (18 cars) | Yaw within 5° (p90) | sweep | - |  | 0.31 | 0.082 |  |  | PASS (p90 yaw err=0.75°, max=1.13°) |
| 11. Random click anywhere on car (10x) | Same cuboid | ok | medium | 227 | 0.12 | 0.064 | 0.048 | 0.21, 0.10, 0.12 | PASS (worst cXY+yaw/100=0.06) |
| 12. Click on every return of a car | Object points used for every click | ok | medium | 164 | 0.5 | 0.131 | 0.05 | 0.21, 0.10, 0.12 | PASS (clicks=195, clusters<5 pts=0) |
| 13. Sparse side click, car behind | Accurate or flagged low | low_confidence | low | 34 | 0.75 | 3.869 | 0.055 | 0.21, 0.10, 0.12 | PASS (side clicks=5, wrong & not low=0) |
| 14. Car partly hidden by car in front | Accurate or flagged low | low_confidence | low | 32 | 0.87 | 2.223 | 0.056 | 0.21, 0.10, 0.12 | PASS (clicks=31, wrong & not low=0) |
| 15. Detector click-to-select (logic) | Box under the click, class first | ok | high | 0 |  |  |  |  | PASS (car=car, truck=truck, low=null, none=null, pedestrian=medium) |
| 16. Heading turns and convention (logic) | Same footprint, axis/front as configured | ok | high | 0 |  |  |  |  | PASS (Y 180°, Shift+Y 90°, front +Y, axis, fixed) |
| 17. Point colors height / distance | Blue low/near, red high/far, outliers ignored | ok | - | 0 |  |  |  |  | PASS (height -1.7..2.1 m, distance 0..48 m) |
| 18. Review detections: selection (logic) | Score/range/label/annotated filters, nearest first | ok | high | 0 |  |  |  |  | PASS (order=pedestrian@5,truck@-9,car@15,car@20, skipped={"lowScore":2,"farAway":1,"noLabel":1,"annotated":1}) |
| 19. Snap to detector: matching (logic) | Same class first, score >= 0.3, overlap or center inside; BEV IoU | ok | high | 0 |  |  |  |  | PASS (car=10.4@iou0.62, ped=pedestrian, none=null, iou=1.000/0.333) |
| 20. Frame motion from detector boxes (logic) | RANSAC on box pairs, moving objects left out, null if too few | ok | high | 0 |  |  |  |  | PASS (angle=0.0606, t=(-4.197, 0.495), inliers=6, fewBoxes=null) |
| 21. Heading from the previous frame (logic) | Flipped box turned, right / undirected / new boxes kept | ok | high | 0 |  |  |  |  | PASS (turned=true,false,false,false, matched=true,true,false,false) |
| 22. Tracks: update from the detector (logic) | Each track its own box (velocity, size kept, heading of the track); gone track and new car not used | ok | high | 0 |  |  |  |  | PASS (updates=1:0t 2:1 4:3, unmatched=3) |

Dimension errors come only from the prior vs the GT size (prior mode). Warnings per case are in the JSON file.
