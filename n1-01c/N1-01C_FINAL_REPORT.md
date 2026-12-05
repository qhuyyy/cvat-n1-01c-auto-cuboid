# N1-01C — Click tâm vật thể → Cuboid theo kích thước chuẩn của Class

**Final Report (Phase 4)** · 2026-12-05 · nhánh `feature/n1-01c-auto-cuboid` (chưa commit) · CVAT 2.82.1-alpha (`cvat/ui:dev`, `cvat/server:dev`)

> Mọi số liệu trong báo cáo được đo bằng script trong `n1-01c/` và có thể chạy lại (mục 10).
> Số liệu nào chưa đo được ghi rõ **"not measured"** kèm phương pháp thu thập đề xuất. Không có số liệu ước đoán được trình bày như số đo.

---

## 1. Tóm tắt (Executive summary)

- Đã thêm vào CVAT Local chế độ **Auto cuboid (click object)** cho 3D workspace:
  1. chọn class;
  2. bấm **Auto (click)**;
  3. click vào điểm của vật thể;
  4. CVAT đề xuất cuboid theo kích thước chuẩn của class, căn theo hướng (yaw) và vị trí của đám điểm;
  5. người dùng xem lại rồi **Enter** (chấp nhận và tiếp tục) / **double-click** (chấp nhận và kết thúc) / **Esc** (huỷ), hoặc click lại để ước lượng lại.

  Không có gì được lưu trước khi người dùng bấm Save.
- Kích thước chuẩn theo class được **đo thật** trên nuScenes v1.0-mini, ví dụ Car 4.62 × 1.93 × 1.69 m (n = 7619). Người dùng sửa được ngay trong giao diện, có thể thêm profile đo từ dữ liệu của dự án.
- Thuật toán thuần hình học, không dùng ML và không đổi backend, gồm các bước:
  1. tách mặt đất cục bộ;
  2. gom cụm theo kết nối dị hướng;
  3. ghép mảnh có dẫn hướng bằng prior;
  4. ước lượng yaw bằng L-shape fitting (PCA làm đối chứng);
  5. neo hộp theo mặt nhìn thấy từ cảm biến;
  6. chấm mức tin cậy high / medium / low kèm cảnh báo.
- **Kết quả chính** (click mô phỏng = điểm gần tâm GT nhất; baseline = hộp mặc định của CVAT 1×1×1 m, yaw 0):

  | Tập | Số vật thể | Yaw ≤10° | Sai số yaw trung vị | Sai số tâm XY trung vị | Sai số kích thước tương đối L/W/H (mean) |
  |---|---:|---:|---:|---:|---|
  | nuScenes v1.0-mini (held-out, không tune) | 2694 (750 vật thể không có điểm nào bị loại) | 64% | 4.0° | 0.40 m | 13.4 / 9.8 / 8.4% (baseline 66.1 / 50.0 / 43.4%) |
  | Synthetic (14 ca kiểm thử) | 14 ca | — | — | — | **14/14 PASS** |

- Mức tin cậy có giá trị thực tế:
  - trên nuScenes, nhóm high có 96% (trung vị 1.2°) ca yaw ≤10°, còn nhóm **low** chỉ 52%.

  Người dùng biết hộp nào cần kiểm tra kỹ.
- **Kiểm thử trong CVAT thật** (task 68): 15 vật thể synthetic. Đã kiểm 14 vật thể trong UI (xe G nằm ngoài khung nhìn). 11 cuboid đã được lưu, tải lại và sửa được.
  - Test trong UI phát hiện **3 lỗi** mà test offline bỏ sót.
  - Cả 3 đã được sửa, có test hồi quy và đã build/deploy lại.
- **Không ảnh hưởng hệ thống cũ:**
  - công cụ vẽ cuboid mặc định vẫn hoạt động;
  - các job dữ liệu cũ (chỉ đọc) giữ nguyên số shape;
  - backend và các Nuclio function không bị thay đổi;
  - chỉ image UI được build lại, bản gốc giữ ở `cvat/ui:dev-pre-n101c` để rollback.
- **Chưa đo:**
  - **thời gian thao tác và số thao tác của người gán thật** (cần một phiên đo có người, protocol ở mục 7.3);
  - heading ±180° (thuật toán không xác định đầu/đuôi xe).

---

## 2. Phạm vi, môi trường và dữ liệu

| Mục | Giá trị |
|---|---|
| Repo | `D:\Study\AI20K\Labs\N1-01C-AutoCuboid\cvat` (clone của `D:\AI-Projects\cvat` @ `713e6183e`), nhánh `feature/n1-01c-auto-cuboid` |
| CVAT | 2.82.1-alpha, compose project `cvat`, `CVAT_VERSION=dev`; chỉ `cvat_ui` được tạo lại (`--no-deps`) |
| Image | `cvat/ui:dev` = `cvat/ui:n101c` = `4dc7df37bfab`; bản gốc: `cvat/ui:dev-pre-n101c` = `26fa9306d9cd` |
| nuScenes | v1.0-mini (10 scene, 404 sample, LIDAR_TOP 1 sweep), giải nén tại `D:\Datasets\nuscenes-mini`; convert bằng `n1-01c/tools/nuscenes_prepare.py` → `../data/nuscenes_eval/` |
| Dữ liệu nội bộ | Cuboid do người gán trong các job 3D cũ, dùng **chỉ đọc** làm GT tham khảo. Dữ liệu và kết quả đánh giá trên tập này là bảo mật, không có trong repo. |
| Synthetic | LiDAR 32 tia mô phỏng (`n1-01c/tools/lidar_sim.mjs`); 2 frame có GT (`n1-01c/test-data/synthetic/`) |
| Task kiểm thử | Task 68 "N1-01C test - synthetic (auto cuboid) v2", job 66 (mới tạo; không đụng task cũ). Task 67 là lần tạo lỗi đầu tiên (zip dùng `\`), rỗng, chưa xoá. |

---

## 3. Kiến trúc và thay đổi mã nguồn

```mermaid
flowchart LR
  P[Draw cuboid popover<br/>AutoCuboidSettings] -->|draw autoCuboid: dims, range, sizeMode| C[Canvas3d.draw]
  C --> V[Canvas3dView<br/>Mode.DRAW + autoCuboid]
  V -->|click → raycast điểm| A[estimateCuboid<br/>autoCuboid.ts]
  A -->|proposal + confidence| V
  V -->|canvas.autocuboid| W[CanvasWrapper3D<br/>thông báo trạng thái]
  V -->|Enter / dblclick → canvas.drawn| W
  W -->|ObjectState cuboid| S[(CVAT annotations<br/>chỉ lưu khi Save)]
  R[auto-cuboid-priors.ts<br/>profile + override localStorage] --> P
```

| File | Loại | Nội dung |
|---|---|---|
| `cvat-canvas3d/src/typescript/autoCuboid.ts` | mới (813 dòng) | Thuật toán thuần TS, không phụ thuộc three.js; dùng chung cho UI và script đánh giá |
| `cvat-canvas3d/src/typescript/canvas3dModel.ts` | +9 | `DrawData.autoCuboid` (dimensions, labelName, params) |
| `cvat-canvas3d/src/typescript/canvas3dView.ts` | +163 | Click → chọn điểm (Raycaster trên Points) → ước lượng → hiển thị đề xuất (màu theo confidence); Enter / dblclick / Esc; sự kiện `canvas.autocuboid` |
| `cvat-ui/src/utils/auto-cuboid-priors.ts` | mới | Profile kích thước (nuScenes đo được; thêm profile khác bằng 1 mục trong danh sách), alias tên class, override lưu `localStorage` |
| `.../controls-side-bar/auto-cuboid-settings.tsx` | mới | UI: Profile, L/W/H chỉnh được, nguồn số liệu, Reset, "Adapt size to points", nút Auto (click) |
| `.../controls-side-bar/draw-shape-popover.tsx` (component + container) | +9 / +30 | Gắn settings vào popover Draw cuboid (chỉ 3D); `onDrawAutoCuboid` |
| `.../canvas3d/canvas-wrapper3D.tsx` | +52 | Thông báo trạng thái (no point / ground / low / ok), xoá khi chấp nhận / huỷ; log `drawObject` kèm `autoCuboid` |

Tổng: 5 file sửa (+259/−4 dòng), 3 file mới. Không đổi backend, DB schema, định dạng annotation, cvat-core hay Nuclio.

**Định dạng cuboid** (đã xác minh trên DB):
- `points = [cx, cy, cz, rx, ry, rz, L, W, H, 0×7]`;
- yaw = `rz` (rad), Z hướng lên, đơn vị mét;
- `scale.x` = chiều dài theo hướng xe.

Cuboid do Auto tạo là shape `cuboid` bình thường của CVAT, nên sửa, xoá, export như mọi shape khác.

---

## 4. Triển khai theo yêu cầu A–F

| Yêu cầu | Triển khai | Bằng chứng |
|---|---|---|
| **A. Cấu hình kích thước class** | Profile `nuscenes` (đo trên v1.0-mini: car, truck, bus, trailer, construction_vehicle, bicycle, motorcycle, pedestrian, traffic_cone, barrier, kèm p5/p95/n). L/W/H sửa trực tiếp trong popover (override lưu theo trình duyệt), Reset về giá trị profile. Thêm class = thêm 1 dòng `stat(...)` hoặc alias trong `auto-cuboid-priors.ts`. | UI hiện "car: measured mean, n=7619"; đổi label → Truck 6.50/2.35/2.62 (n=649), Bus 11.15/2.94/3.74, Pedestrian 0.73/0.68/1.76 |
| **B. Chọn điểm, báo lỗi khi không có điểm** | Raycaster riêng trên point cloud (ngưỡng 0.3 rồi 1.0 m). Không trúng điểm → `no_point`; trúng mặt đất → `ground_click`. Không tạo cuboid trong cả hai trường hợp. | UI: "no point at the click position…", "the click is on the ground…", số object không đổi |
| **C. Điểm của vật thể và tâm** | Mặt đất cục bộ (phân vị 5% của z), loại điểm đất; gom cụm XY dị hướng theo khoảng cách; loại outlier cô lập (giữ điểm người dùng click); ghép mảnh có kiểm tra footprint theo prior; tâm = neo theo mặt thấy được từ cảm biến | Synthetic tâm XY trung vị < 0.1 m; nuScenes trung vị 0.40 m |
| **D. Yaw** | L-shape fitting (closeness, Zhang 2017) + PCA làm đối chứng. Yaw chuẩn hoá về (−90°, 90°], heading ±180° được đánh dấu là không xác định. Cảnh báo `yaw_low_agreement`, `yaw_uncertain`, `yaw_undefined_symmetric` (người đi bộ), `single_face`, `partial_view` | Mục 6 |
| **E. Cuboid tương thích CVAT** | Shape `cuboid` chuẩn qua `canvas.drawn` → `ObjectState` | DB job 66: 11 shape `cuboid` 16 giá trị; reload giống hệt; sửa shape 5343 → lưu đúng |
| **F. UI** | Chọn class → Auto (click) → click → xem (màu + thông báo mức tin cậy, cảnh báo) → click lại / Enter / double-click / Esc. **Không auto-save** | Trước Save: DB job 66 = 0 shape dù UI có 6 cuboid |

---

## 5. Thuật toán (bản cuối)

1. **Vùng lân cận:** bán kính = đường chéo prior + 0.5 m quanh điểm click.
2. **Mặt đất:** z phân vị 5%. Có ≥10 điểm trong ±0.2 m thì coi là tìm thấy; loại các điểm thấp hơn mặt đất + 0.25 m; giới hạn chiều cao.
3. **Kết nối:**
   - theo phương tia: `epsR = clamp(0.35 + 0.01·range, 0.35, 0.9)`;
   - theo phương tiếp tuyến: `epsT = clamp(0.25 + 0.005·range, 0.25, 0.5)`.
4. **Outlier:** điểm có < 2 lân cận trong bán kính max(0.3, 1.5·epsT) bị loại. *Ngoại lệ (mới):* điểm trong epsR quanh điểm click luôn được giữ.
5. **Gom cụm:** gom từ điểm click. Nếu cụm vượt footprint 1.5 × prior thì thử lại với kết nối chặt hơn (×0.6); vẫn vượt thì cảnh báo `possible_merge`.
6. **Ghép mảnh:** ghép theo hướng tia trong khoảng `clamp(0.5·diag, 1, 2.5)` m nếu hợp vẫn nằm trong footprint của class. *Mới:* nếu mảnh được click có < 5 điểm thì nới tới `clamp(0.85·diag, 1, 5)` m.
7. **Yaw:** L-shape fitting, kèm PCA để đối chứng. Gán trục dài/ngắn lần lượt theo: phần vượt prior → cạnh dài hơn → hướng nhìn (khi chỉ thấy một mặt).
8. **Kích thước:**
   - `prior`: dùng kích thước chuẩn của class;
   - `adaptive`: nới theo đám điểm, giới hạn trong p5/p95 của profile.

   Class có W > L (barrier) được hoán đổi trục nội bộ.
9. **Neo tâm:** cạnh thấy được từ cảm biến được giữ cố định, phần còn thiếu kéo dài ra phía sau.
10. **Mức tin cậy:**
    - **low** khi có cảnh báo nặng (`possible_merge`, `yaw_low_agreement`, `yaw_undefined_few_points`, `partial_view` *(mới)*), hoặc khi mảnh được click < 5 điểm mà phải ghép thêm *(mới)*, hoặc khi < 15 điểm;
    - **medium** khi có cảnh báo vừa hoặc < 40 điểm;
    - còn lại là **high**.

    Ngưỡng hiệu chỉnh trên dữ liệu nội bộ (bảo mật, kết quả giữ ngoài repo): L-shape inlier < 0.2 hoặc PCA lệch > 30° → yaw không tin cậy; inlier < 0.3 → `yaw_uncertain`.

---

## 6. Kiểm thử chức năng

### 6.1 Mười tình huống bắt buộc

Nguồn:
- **(S)** test synthetic `n1-01c/tests/test_auto_cuboid.mjs`, kết quả ở `results/synthetic_eval.md`;
- **(UI)** click thật trong CVAT, task 68 job 66. Sai số lấy từ DB sau Save (`results/cvat_task68_job66.md`) hoặc từ đề xuất trên UI với ca chỉ xem rồi huỷ.

| # | Test case | Expected | Actual | Status |
|---|---|---|---|---|
| 1 | Car (A, 10 m, yaw 30°) | Cuboid đúng hướng, đúng vị trí | UI: high, tâm XY lệch 0.075 m, yaw lệch 0.37°; S: lệch 0.09 m / 0.5° | PASS |
| 2 | Truck (B, yaw −60°) | Cuboid đúng hướng | UI: high, yaw lệch 0.37°, tâm lệch 0.55 m (prior L 6.5 m < GT 7.5 m); S: 0.42 m / 0.1° | PASS (kích thước theo prior) |
| 3 | Bus (C, yaw 5°, mode adaptive) | Cuboid đúng hướng | UI: high, tâm lệch 0.03 m, yaw lệch 0°; ΔH +0.44 m (prior 3.74 > GT 3.3) | PASS |
| 4 | Pedestrian (D) | Cuboid, yaw không bắt buộc | UI: high, tâm lệch 0.07 m, cảnh báo "yaw undefined for this class" | PASS |
| 5 | Bị che khuất (E sau F; S5) | Đúng, hoặc bị gắn cờ | UI (bản cuối): **low** + "object partly hidden"; tâm lệch 1.13 m nên phải sửa tay. S5 / S14: mọi click sai đều được gắn low | PASS (đã gắn cờ); bản đầu gắn medium → đã sửa (mục 8) |
| 6 | Điểm thưa (G 48 m; S6, S6b) | Đúng, hoặc fallback có cờ | S6: low, tâm lệch 0.11 m, yaw 0°; S6b (2 điểm): `insufficient_points` → hộp prior tại click, low. **Chưa kiểm trong UI** (G nằm ngoài khung nhìn, camera không di chuyển được bằng tự động hoá) | PASS (offline) / not tested in UI |
| 7 | Sát vật thể khác (H và I cách 0.5 m) | Không gộp 2 xe | UI: H high (lệch 0.09 m / 0.13°); I **low** (`yaw_low_agreement`, `single_face`) yaw sai 90°, tâm lệch 1.8 m, **không gộp** với H (165 so với 471 điểm) → sửa tay (mục 6.2); S7: high, lệch 0.08 m | PASS (không gộp; ca sai được gắn cờ) |
| 8 | Click vào chỗ trống | Báo lỗi, không tạo cuboid | UI: lỗi "no point…"; mặt đường: cảnh báo "on the ground…"; số object không đổi | PASS |
| 9 | Nhiều outlier (scene_01 có 3%; S9 có 5%) | Không lệch vì outlier | UI: K/L/M/N đều high, tâm lệch ≤0.15 m, yaw lệch ≤0.25°; S9: lệch 0.02 m / 0.4° | PASS |
| 10 | Nhiều hướng (0/45/90/135/−30°; quét 0–170°) | Yaw đúng | UI: K 0.13°, L 0.25°, M 0.25°, N 0.25°, J 4.6° (gắn low vì click ở mép); S10 quét 18 xe: trung bình 0.31°, p90 0.75°, max 1.13° | PASS |

Các ca bổ sung (synthetic):
- S11: click ngẫu nhiên trên xe;
- S12: click vào **mọi** điểm của xe, 195 lần;
- S13: click vào mặt bên thưa, có xe khác ngay sau;
- S14: xe bị che một phần.

Cả 4 ca đều PASS. S12–S14 là test hồi quy cho các lỗi tìm thấy trong UI; S13 và S14 đã được xác nhận là FAIL khi bỏ bản sửa tương ứng.

### 6.2 Luồng CVAT (E/F)

| Bước | Expected | Actual | Status |
|---|---|---|---|
| Mở popover Draw cuboid (3D) | Thấy khối Auto cuboid | Profile, L/W/H, nguồn số liệu, công tắc Adapt, nút Auto (click) | PASS |
| Đổi class | L/W/H đổi theo class | Car → Truck → Bus → Pedestrian đổi đúng giá trị đã đo | PASS |
| Enter | Chấp nhận, tiếp tục chế độ Auto | Items +1, vẫn ở chế độ draw/auto | PASS |
| Double-click | Chấp nhận và thoát | Items +1, mode = idle | PASS |
| Esc | Huỷ đề xuất, không tạo object | Items không đổi, mode = idle, thông báo biến mất | PASS |
| Click lại | Ước lượng lại | F: lần đầu click mặt bên → low; click mặt sau → medium, lệch 0.10 m / 0.1° | PASS |
| Không auto-save | DB không đổi trước Save | DB job 66 = 0 shape trong khi UI có 6 | PASS |
| Save → reload | Giống hệt | 6/6 shape giống hệt sau reload, sau đó 11 shape | PASS |
| Sửa (editable) | Lưu được thay đổi | Shape 5343 (xe I, low) sửa về GT → DB cập nhật. *Ghi chú:* sửa qua `ObjectState` API (cơ chế mà các thao tác sửa trên UI 3D dùng), không kéo chuột trong side view | PASS |

### 6.3 Hồi quy (regression)

| Kiểm tra | Expected | Actual | Status |
|---|---|---|---|
| Draw cuboid mặc định (Shape) | Hộp 1×1×1 tại điểm template, không có hành vi auto | Template bám điểm dưới chuột (3.74, −17.39, 1.41) → hộp 1×1×1 tại đó, không có thông báo auto, mode = idle | PASS |
| Annotation cũ | Không đổi | Số shape của các job dữ liệu cũ giống nhau trước và sau mọi lần deploy | PASS |
| Backend / Nuclio | Không bị đụng tới | Không sửa server, worker, function. `nuclio-onnx-custom-yolo11n`, `nuclio-sam21-hiera-small`: healthy | PASS |
| Lint / type | Sạch | ESLint (config của repo, bỏ qua `linebreak-style` vì CRLF của git autocrlf) exit 0; `tsc --noEmit` cvat-canvas3d exit 0 | PASS |
| Hạ tầng có sẵn | — | Dashboard `nuclio` dừng với exit 127, kéo theo `/api/lambda/functions` trả 503; `sam3-port-61275` unhealthy (cổng 8082 không phản hồi). Có từ trước, không do thay đổi này; chưa tự khởi động lại | Ghi nhận, ngoài phạm vi |

---

## 7. Đánh giá định lượng

### 7.1 Phương pháp

- **Click mô phỏng:** điểm của vật thể (trong GT box) gần tâm GT nhất theo XY. Ca này dễ hơn click của người thật một chút. Test S11/S12 đo độ nhạy theo vị trí click.
- **Sai số yaw:** tính theo modulo 180° vì heading không được ước lượng.
- **Sai số kích thước:** |ΔL|, |ΔW|, |ΔH| và tương đối so với GT.
- **Baseline:** hộp Draw cuboid mặc định của CVAT (1×1×1 m, yaw 0) đặt tại cùng điểm click.
- **Script:** `n1-01c/tools/eval_offline.mjs`, dùng **cùng mã thuật toán** với UI.

### 7.2 Metric | Baseline | Pilot | Improvement

Pilot = mode `prior`, profile `nuscenes` (mặc định). Số dạng mean / median.

| Metric | Baseline (CVAT default box) | Pilot — nuScenes mini (held-out) | Improvement |
|---|---|---|---|
| Đề xuất được tạo | 100% (hộp cố định) | 2570/2694 (95%) | — |
| Sai số yaw (°, mod 180) | 49.4 / 58.6 | 22.0 / 4.0 | trung vị 58.6° → 4.0° |
| Yaw ≤10° | không đo riêng (yaw cố định 0) | 64% | — |
| Sai số tâm XY (m) | không áp dụng (hộp đặt tại điểm click) | 0.92 / 0.40 | — |
| Sai số tương đối L / W / H (mean) | 66.1 / 50.0 / 43.4% | 13.4 / 9.8 / 8.4% | L −52.7, W −40.2, H −35.0 điểm % |
| Sai số tuyệt đối |ΔL| / |ΔW| / |ΔH| (m, mean) | không lưu riêng | 0.31 / 0.12 / 0.17 | — |
| Nhóm high: yaw ≤10° (trung vị) | — | 96% (1.2°), 219/2570 ca | Mức tin cậy phân tách được ca tốt và ca xấu |
| Nhóm low: yaw ≤10° | — | 52%, 1954/2570 ca | — |
| Thời gian tính mỗi đề xuất | — | mean 107 ms offline (Node, 1 lõi; truck mean 952 ms do vùng lân cận lớn); UI đo được 8–77 ms | Không phải nút thắt |
| **Số thao tác / cuboid** | **not measured** với người dùng; theo thiết kế: 1 double-click đặt hộp + chỉnh vị trí, yaw, L, W, H trong side view (ước lượng ≥ 5–6 lần kéo) | Đếm trên phiên UI test (synthetic): 2 (click + Enter) khi chấp nhận ngay (A, B, C, D, H, K, L, M, N); 3 khi phải click lại (F); ca low (I) cần sửa tay | **not measured** với người thật (protocol 7.3) |
| **Thời gian thao tác / cuboid (người)** | **not measured** | **not measured** | protocol 7.3 |

Kết quả đánh giá trên dữ liệu nội bộ (bảo mật, kết quả giữ ngoài repo) không được đưa vào bản này.

### 7.3 Phần chưa đo và cách thu thập

- **Số thao tác và thời gian thao tác của người gán**, theo thiết kế A/B trong CVAT:
  1. Cùng một bộ frame, chia 2 nửa; mỗi annotator gán nửa A bằng cách mặc định và nửa B bằng Auto, rồi đảo ở người tiếp theo.
  2. Đo bằng log sự kiện CVAT có sẵn:
     - `drawObject` có `duration`, và với Auto có thêm `autoCuboid: <confidence>`;
     - các sự kiện chỉnh sửa (`changeAttribute`, `updateObject`) trên từng object cho tới lúc Save.
  3. Số thao tác = 1 (đặt) + số sự kiện chỉnh sửa trên object đó.
  4. Báo cáo trung vị theo class, kèm tỉ lệ cuboid được chấp nhận không cần sửa theo từng mức confidence.
  5. Tối thiểu 2 annotator × 50 cuboid mỗi phương pháp.
- **Heading ±180°:** chưa ước lượng, nên chưa có metric mod 360. Cách thu thập: dùng dữ liệu nhiều frame hoặc ảnh camera để xác định đầu xe; ngoài phạm vi hiện tại.

### 7.4 Phân tích theo mật độ điểm (nuScenes)

| Số điểm LiDAR / vật thể | Số vật thể | H / M / L | Yaw ≤10° | Sai số yaw trung vị | Tâm XY trung vị |
|---|---:|---|---:|---:|---:|
| 1–9 | 1513 (56%) | 0 / 27 / 1389 | 26% | 53.2° | 0.41 m |
| 10–29 | 486 | 2 / 169 / 293 | 57% | 6.4° | 0.42 m |
| 30–99 | 372 | 94 / 125 / 148 | 74% | 2.4° | 0.35 m |
| ≥100 | 323 | 123 / 76 / 124 | 71% | 2.6° | 0.42 m |

Đọc bảng:
- Hơn một nửa vật thể của nuScenes mini (1 sweep, 32 tia) có dưới 10 điểm. Ở mức đó không thuật toán hình học nào xác định yaw được, và thuật toán đã gắn low cho 98% các ca này.
- Theo mức tin cậy trên nuScenes:
  - **high:** 96% yaw ≤10° (219 ca);
  - **medium:** chỉ 62% (397 ca). Mức medium **chưa đáng tin trên nuScenes** vì ngưỡng được hiệu chỉnh trên dữ liệu khác (mục 9);
  - **low:** 52%.
- Xe con có tâm XY trung vị 1.24 m, do nhóm ít điểm chiếm đa số. Với xe có ≥30 điểm, chẩn đoán trên tập con cho trung vị 0.24–0.56 m.

**Ảnh hưởng của bản sửa ở mục 8:** chạy ablation trên xe con nuScenes (mỗi 8 frame, 716 xe).

| Phương án | Có yaw xác định | Yaw ≤10° | Số ca yaw ≤10° |
|---|---:|---:|---:|
| Trước bản sửa 1 (bỏ giữ điểm click, bỏ nới khoảng ghép) | 285 | 65.6% | 187 |
| Bản cuối | 373 | 63.0% | 235 |

Bản cuối cho **thêm 48 yaw đúng**. Tỉ lệ giảm nhẹ vì có thêm 88 ca khó (gần như toàn bộ gắn low) giờ được ước lượng yaw thay vì trả về "không đủ điểm". Đây là hiệu ứng chọn mẫu, không phải giảm chất lượng; số ca high/medium gần như không đổi (82 / 106 so với 83 / 107). Lần chạy nuScenes đầu tiên (trước các bản sửa) cho 67% / trung vị 3.3° vì cùng lý do.

---

## 8. Lỗi tìm thấy trong kiểm thử UI và cách sửa

| # | Phát hiện (UI, task 68) | Nguyên nhân | Sửa | Test hồi quy |
|---|---|---|---|---|
| 1 | Click vào mặt bên xe F (bị tia quét gần song song) → `insufficient_points`, 0 điểm | Điểm được click và 3 điểm gần nó cách nhau xa theo z nên bị coi là outlier, không còn hạt giống | Luôn giữ điểm trong epsR quanh điểm click; nới khoảng ghép khi mảnh được click < 5 điểm | S12 (195 click, 0 lần thiếu điểm) |
| 2 | Sau bản sửa 1: mảnh mặt bên F ghép nhầm sang mặt sau xe E phía sau, nhưng vẫn ra **medium** | Ghép mảnh chọn mảnh gần nhất; bản thân việc mảnh nào thuộc vật thể được click là đoán | Mảnh click < 5 điểm mà phải ghép thêm → **low** | S13 (FAIL nếu bỏ sửa: 5/5 click sai mà vẫn medium) |
| 3 | Xe E bị F che một phần: lệch ngang 1.13 m nhưng vẫn ra **medium** | Chỉ thấy dải ~0.7 m của mặt sau; phía nào bị che là đoán | Cảnh báo mới `partial_view` (thấy một mặt mà bề rộng thấy < 60% W prior) → **low**; UI báo "object partly hidden, check its position" | S14 (FAIL nếu bỏ sửa: 31/31 click sai mà vẫn medium) |
| 4 | Thông báo "Enter to accept" còn hiện sau khi đã double-click / Esc | Thông báo không được đóng | `message.destroy(key)` khi `canvas.drawn` hoặc `canvas.canceled` | Kiểm tra trong UI (Esc: thông báo biến mất) |
| 5 | Task 67 tạo lỗi "Incorrect file mapping to manifest content" | Zip tạo bởi `Compress-Archive` (PowerShell 5.1) dùng `\` trong đường dẫn | Tạo lại zip bằng Python với `/` | Task 68 tạo thành công |


---

## 9. Hạn chế

1. **Heading ±180° không xác định:** cuboid có thể quay ngược đầu, và người dùng phải tự chỉnh nếu dự án cần heading.
2. **Kích thước theo prior:**
   - vật thể khác xa kích thước trung bình (truck, bus) lệch tâm khoảng 0.5–1.5 m, vì neo theo mặt thấy được rồi kéo dài phần còn lại theo prior;
   - mode adaptive chỉ nới lớn trong khoảng p5/p95, không thu nhỏ.
3. **nuScenes 1 sweep rất thưa:** 56% vật thể (1513/2694) có 1–9 điểm; nhóm này chỉ 26% yaw ≤10°, và 1389/1416 đề xuất đã được gắn low. Thuật toán gắn **low** cho phần lớn các ca này nhưng không thể chính xác.
4. **Che khuất và mặt thưa:** kết quả có thể sai và đã được gắn low (mục 8). Mức tin cậy không phải xác suất đã hiệu chỉnh; ngưỡng được chỉnh trên dữ liệu nội bộ (bảo mật, kết quả giữ ngoài repo).
   - Trên nuScenes, mức **high** vẫn đúng (96% yaw ≤10°), nhưng **medium chỉ 62%**.
   - Cần hiệu chỉnh lại theo dataset trước khi dùng mức medium để bỏ qua bước kiểm tra.
5. **Pedestrian:** yaw không xác định; kích thước theo prior nuScenes (0.73 × 0.68) có thể lớn hơn quy ước của dự án khác, cần chỉnh override.
6. **Click mô phỏng:** đánh giá offline giả định click gần tâm; S11/S12 cho thấy ít nhạy với vị trí click trên synthetic, nhưng chưa đo trên người thật.
7. **Kiểm thử UI tự động:**
   - điểm click được tính bằng chiếu camera (đọc state qua JS, chỉ để kiểm tra) rồi click chuột thật;
   - G không vào được khung nhìn;
   - thao tác sửa dùng `ObjectState` API thay cho kéo chuột.
8. **Override kích thước** lưu theo trình duyệt (`localStorage`), chưa đồng bộ giữa người dùng hay project.

---

## 10. Tái lập (reproduce)

```powershell
# 1. Test thuật toán synthetic (Node >= 23.6)
node n1-01c/tests/test_auto_cuboid.mjs
# 2. nuScenes: thống kê prior + frame LIDAR_TOP + PCD cho CVAT
python n1-01c/tools/nuscenes_prepare.py --root D:/Datasets/nuscenes-mini --version v1.0-mini --out ../data/nuscenes_eval --cvat-frames 10
# 3. Đánh giá offline
node n1-01c/tools/eval_offline.mjs --frames ../data/nuscenes_eval/frames.json --profile nuscenes --frame-step 4 --tag nuscenes_mini
# 4. So sánh cuboid đã lưu trong CVAT với GT synthetic
node n1-01c/tools/eval_cvat_task.mjs --gt n1-01c/test-data/synthetic/gt.json --shapes <job66.psv>
# 5. Build và deploy UI (chỉ cvat_ui)
docker build -f Dockerfile.ui -t cvat/ui:n101c .
docker tag cvat/ui:n101c cvat/ui:dev
$env:CVAT_VERSION='dev'; docker compose -p cvat -f docker-compose.yml up -d --no-deps cvat_ui
```

**Rollback:** `docker tag cvat/ui:dev-pre-n101c cvat/ui:dev`, rồi chạy lại lệnh `up -d --no-deps cvat_ui`. Không có thay đổi dữ liệu nào cần hoàn tác.

Log build và eval nằm trong `n1-01c/logs/`, kết quả trong `n1-01c/results/`.

---

## 11. Đề xuất bước tiếp theo

1. Chạy phiên đo A/B với annotator thật (mục 7.3) để có số thao tác và thời gian.
2. Ước lượng heading, ví dụ dùng chuỗi frame hoặc camera.
3. Thêm mode "fit": thu nhỏ kích thước khi đám điểm phủ đủ 2 mặt.
4. Lưu override kích thước theo project ở server, thay vì `localStorage`.
5. Commit và review mã; hiện chưa commit theo yêu cầu.

---

## 12. Bổ sung 2026-12-05: chế độ 3D detector (click-to-select)

Người dùng chọn thử hướng dùng model 3D học sẵn thay cho ước lượng hình học. Người dùng đã đồng ý tải model/thư viện và khởi động lại `nuclio` dashboard (container dừng khi Docker Desktop restart).

**Cách hoạt động**
- Model: CenterPoint voxel 0.1 (mmdetection3d 1.4, train trên nuScenes; checkpoint OpenMMLab `...9061688e.pth`, 36 MB, hash khớp), chạy thành nuclio function `n101c-centerpoint` (GPU, image riêng `n101c/detector:0.1`, không đụng image CVAT).
- Detector chạy **một lần mỗi frame** qua API lambda chuẩn của CVAT (`POST /api/lambda/functions/n101c-centerpoint`). Khi click, UI chọn hộp có footprint chứa điểm click (ưu tiên đúng class, rồi điểm số cao). Không có hộp → dùng ước lượng hình học như cũ, kèm ghi chú `no detector box here`.
- Mức tin cậy: score ≥ 0.5 → high, 0.3–0.5 → medium. Hộp gần vuông (max/min của L,W < 1.3, ví dụ người đi bộ) bị giới hạn ở medium và ghi chú "yaw undefined for this class" (xem 12.1). Hộp chỉ thành annotation khi người dùng Enter/double-click và Save (vẫn không tự lưu).
- Bật/tắt: công tắc **"Use 3D detector"** trong popover Draw cuboid (lưu trong `localStorage`, mặc định tắt). Khi đang vẽ, chuyển frame sẽ gọi detector trước cho frame mới.
- Lớp lambda của CVAT chỉ giữ label/type/points của kết quả detector, nên score được truyền trong `points[9]` (ô không dùng của cuboid CVAT); UI tự dựng cuboid, ô này không bao giờ được lưu.

**Kết quả offline** (chỉ 2 scene mini_val, vì 8 scene còn lại thuộc tập train của checkpoint; chi tiết `results/detector_minival.md`):

| Đầu vào cho detector | Có hộp detector | Yaw ≤10° (all / car) | Tâm XY trung vị (all / car) |
|---|---:|---|---|
| Hình học hiện tại (không detector) | — | 55% / 52% | 0.50 / 1.34 m |
| 10 sweep + intensity | 90% | **79% / 92%** | **0.18 / 0.20 m** |
| 1 sweep + intensity | 83% | 61% / 82% | 0.21 / 0.27 m |
| 1 sweep, chỉ xyz | 61% | 67% / 79% | 0.30 / 0.32 m |

Sai số kích thước gần như ngang nhau giữa hai cách; cải thiện nằm ở yaw và tâm, nhất là vật thể thưa (1–9 điểm: yaw ≤10° 20% → 69%).

**Kiểm thử trong CVAT** (task 70, 10 job 77–86, PCD 10 sweep + intensity + t):
- Gọi lambda end-to-end: 200, 61–101 hộp/frame; lần đầu 24.5 s (khởi động model), sau đó ~2.1–2.3 s/frame (GTX 1050 Ti).
- Click xe ở frame 0 → "High confidence, detector box (score 0.80)"; so với GT: tâm lệch 0.085 m, yaw lệch 2.7°. *Scene này thuộc tập train của model, nên chỉ chứng minh luồng chạy đúng, không phải số đo độ chính xác.*
- Click vào toà nhà → quay về ước lượng hình học, low, ghi chú "no detector box here".
- Enter → hộp vào danh sách Objects; DB vẫn 0 shape khi chưa Save. Hộp thử đã bỏ (không lưu).
- Hồi quy: số shape các job dữ liệu cũ không đổi; yolo11n, sam2.1 healthy; ESLint exit 0; `tsc --noEmit` cvat-canvas3d và cvat-ui exit 0; 15/15 test synthetic PASS (thêm test 15 cho logic chọn hộp).

**Hạn chế**
- Model chỉ train trên nuScenes (LiDAR 32 tia). Chưa đánh giá trên dataset hoặc cảm biến khác (not measured).
- Cần dữ liệu có intensity và nhiều sweep để đạt kết quả tốt; task 69 (1 sweep, xyz) vẫn dùng được nhưng kém hơn.
- Function giữ ~1.2 GB VRAM thường trực.
- Trình xem 3D của CVAT hiển thị ~35k điểm/frame của task 70 dù PCD có ~300k điểm (chưa rõ nguyên nhân); detector nhận đủ PCD gốc.

**Tái lập / rollback**
```powershell
docker build -t n101c/detector:0.1 n1-01c/detector
# copy main.py, function-gpu.yaml, checkpoint vào một thư mục rồi (trong WSL):
#   nuctl deploy --project-name cvat --path . --file ./function-gpu.yaml --platform local --env CVAT_FUNCTIONS_REDIS_HOST=cvat_redis_ondisk --env CVAT_FUNCTIONS_REDIS_PORT=6666 --platform-config '{"attributes": {"network": "cvat_cvat"}}'
python n1-01c/tools/make_nuscenes_task.py --root D:/Datasets/nuscenes-mini --out ../data/nuscenes_task_s10 --per-scene 10 --sweeps 10 --intensity --zip-name n101c_nuscenes_mini_s10_task.zip
node n1-01c/tools/eval_offline.mjs --frames ../data/nuscenes_eval/frames.json --profile nuscenes --modes prior,detector --detections <det.json> --tag det_minival_s10
```
Rollback UI về bản chỉ có hình học: `docker tag cvat/ui:n101c-geom cvat/ui:dev` rồi `up -d --no-deps cvat_ui`. Gỡ function: `nuctl delete function n101c-centerpoint --platform local`.

### 12.1 Chạy thử trên scene chưa train và các sửa đổi sau đó

**Demo trong UI:** job 83, frame 60, scene-0916 (thuộc mini_val, không có trong tập train của checkpoint). Sai số so với GT của dataset:

| Vật thể | Kết quả | Yaw lệch | Tâm lệch |
|---|---|---:|---:|
| Truck | high (0.74) | 0.3° | 0.16 m |
| Bus | high (0.76) | 0.8° | 0.09 m |
| Car A | high (0.81) | 1.4° | 0.48 m |
| Car B | high (0.76) | 7.5° | 0.36 m |
| Car C | high (0.58) | 8.7° | 0.13 m |
| Car D | medium (0.39) | 8.7° | 0.30 m |
| Người đi bộ 1 | high (0.84) trước khi sửa | 81° | 0.05 m |
| Người đi bộ 2 | high (0.75) trước khi sửa | 49° | 0.08 m |
| Click vào toà nhà | hình học, low, `detector_no_box` | — | — |

Để so sánh: khi chưa có detector, ước lượng hình học cho car A lệch 85.6° và 2.18 m. Tất cả 8 hộp thử đã bỏ, không lưu. DB job 83 vẫn 0 shape.

**Sửa 1: giới hạn mức tin cậy cho hộp gần vuông**
- Vấn đề: với người đi bộ, tâm rất đúng nhưng hướng gần như ngẫu nhiên, mà UI vẫn báo high.
- Cách sửa: hộp có max(L,W) < 1.3·min(L,W) thì `yawDefined=false`, mức tin cậy tối đa là medium, thêm cảnh báo `yaw_undefined_symmetric`. Sửa trong `proposeFromDetection` (`autoCuboid.ts`), có test 15. Kết quả 15/15 PASS.
- Kiểm tra lại offline trên mini_val, 10 sweep (`results/offline_det_minival_s10.md`):
  - Nhóm "high" giảm từ 2775 hộp (81% có yaw ≤10°) xuống 1722 hộp (95%).
  - Số người đi bộ được báo high giảm từ 1063 xuống 10.
  - Xe hơi không đổi.
- Kiểm tra trong UI: click lại người đi bộ 1 → medium, score 0.84, `yawDefined=false`, cảnh báo `yaw_undefined_symmetric`.
- ESLint và tsc đều exit 0. Image UI `cvat/ui:dev` = `cvat/ui:n101c-det` đã có bản sửa này.

**Sửa 2: cố định port của function**
- Vấn đề: sau khi Docker Desktop restart, container của function nhận port host ngẫu nhiên mới. CVAT vẫn gọi port cũ đã ghi lúc deploy, nên trả về 503.
- Cách sửa: thêm `port: 62100` vào `myHttpTrigger.attributes` trong `function-gpu.yaml` rồi deploy lại. Sau đó gọi được bình thường.
- yolo11n và sam2.1 (có sẵn từ trước) cũng bị lệch port như vậy: nuctl ghi 53363/63019, nhưng container đang chạy ở port khác. Chưa đụng tới vì nằm ngoài phạm vi; cần người dùng quyết định (deploy lại có pin port, hoặc deploy lại sau mỗi lần restart).
- Sau khi Docker Desktop khởi động, `traefik` và `nuclio` có thể dừng với mã 127. Chạy `docker start traefik nuclio` để bật lại.

### 12.2 Hướng vật thể: phím xoay nhanh và quy ước hướng theo class

**Ý nghĩa các mũi tên** (bật bằng Appearance → Cuboid orientation):
- đỏ là trục +x của cuboid, cũng là chiều dài L;
- xanh lá là +y, chiều rộng W;
- xanh dương là +z, chiều cao H.

Mặc định đề xuất đặt đầu vật thể về phía +x (đỏ), giống quy ước LiDAR của nuScenes.

**Đo lại độ đúng hướng có tính đầu/đuôi** (mini_val, 10 sweep, cùng các bản ghi với 12.1). Các số yaw trước đây đều tính modulo 180°.

| Nguồn / class | Yaw ≤10° (mod 180°) | Yaw ≤10° (đúng đầu/đuôi, 360°) | Trục đúng nhưng ngược 180° |
|---|---:|---:|---:|
| Detector, car (n=1808) | 92% | 86% | 6% |
| Detector, truck (n=97) | 97% | 92% | 5% |
| Detector, bus (n=36) | 100% | 97% | 3% |
| Detector, pedestrian (n=1145) | 56% | 54% | 1% |
| Hình học, car (n=2028) | 37% | 16% | 21% |

**Thêm vào UI:**
- **Phím tắt** khi đang có đề xuất (chưa Enter):
  - **Y** xoay 180°, để sửa trường hợp đầu/đuôi bị ngược;
  - **Shift+Y** xoay 90° và đổi L↔W.
  - Hình chiếu trên mặt đất không đổi. Mỗi lần xoay được ghi `manualQuarterTurns` vào log.
  - Phím Y và Shift+Y không trùng phím tắt nào của CVAT (đã rà các `sequences` trong cvat-ui). Phím chỉ bị chặn khi đang có đề xuất.
- **Heading theo class**: chọn trong popover, lưu trong localStorage.
  - **Front / back**: giữ đầu/đuôi.
  - **Axis only**: chỉ cần đúng trục, yaw gập về (−90°, 90°].
  - **None**: yaw = 0, dùng cho vật đối xứng.
  - Mặc định: barrier = Axis only (nuScenes đo AOE của barrier theo modulo 180°), traffic_cone = None, các class khác = Front / back.
- **Front axis** (áp dụng cho mọi class): chọn +X (mặc định), +Y, −X hoặc −Y, cho guideline dùng trục khác. Đổi trục thì xoay box và đổi L/W tương ứng, hình chiếu trên mặt đất không đổi.
- Thanh trạng thái hiện thêm "heading: axis only / none", "turned N° by hand" và gợi ý "Y: turn 180°".

**Kiểm thử:** test 16 kiểm tra:
- xoay 180° và 90° giữ nguyên hình chiếu trên mặt đất;
- 4 lần xoay 90° quay về hướng ban đầu;
- Front axis +Y trỏ đúng đầu xe;
- Axis only gập yaw đúng;
- None cho yaw = 0;
- đề xuất gốc không bị thay đổi.

Kết quả 16/16 PASS. ESLint (chạy trong `n101c/ui-builder` với config của repo) exit 0; `tsc --noEmit` cho cvat-canvas3d và cvat-ui đều exit 0. Image `cvat/ui:n101c-heading`.

**Kiểm tra trong CVAT** (job 78 = scene-0103, frame 10; image `cvat/ui:n101c-heading`, cũng được tag thành `cvat/ui:dev`):
- Click xe → hộp detector, high, score 0.73, yaw −90.6°, L 4.60 / W 1.94.
- **Y** → yaw 89.4°, thanh trạng thái báo "turned 180° by hand".
- **Shift+Y** → yaw 179.4°, L/W đổi thành 1.94 / 4.60.
- Phím tắt không làm đổi frame, đổi chế độ hay tạo object.
- Đổi Front axis sang +Y trong popover rồi click lại cùng xe → yaw 179.4°, L/W = 1.94 / 4.60. Trục +Y trỏ về −90.6°, đúng hướng đầu xe như trước.
- Đã trả Front axis về +X. Job 78 vẫn 0 shape. Job 83 có 8 shape người dùng tự lưu, không đụng tới. Các job dữ liệu cũ không đổi.

**Chưa làm:** chưa kiểm tra quy ước hướng của dữ liệu nội bộ. Cần xác nhận guideline dùng trục nào làm đầu xe trước khi đổi Front axis.

### 12.3 Màu point cloud theo độ cao / khoảng cách và phím tắt Auto cuboid

**Màu point cloud** (Appearance → **Point color**, chỉ có trong workspace 3D, lưu trong localStorage `cvat.n101c.pointColorMode`):
- **Original**: màu của file PCD. PCD không có màu thì hiện trắng như CVAT gốc.
- **Height (z)**: từ xanh dương, qua xanh lá, đến đỏ. Khoảng màu tính theo phân vị 2–98% của z trong frame, nên mặt đất màu xanh dương và vật cao màu đỏ.
- **Distance from sensor**: khoảng cách ngang √(x²+y²) tính từ gốc toạ độ. Khoảng màu từ 0 đến phân vị 95%, nên điểm gần màu xanh dương và điểm xa màu đỏ.
- Bảng màu là dải cầu vồng sáng (hue 240° → 0°). Không dùng Turbo hay Viridis vì đầu thấp của chúng gần như đen, sẽ lẫn vào nền đen của trình xem 3D.
- Chỉ đổi phần hiển thị, không đổi dữ liệu PCD hay annotation. Geometry dùng chung nên cả khung 3D và Top/Side/Front cùng đổi màu. Chuyển frame hoặc tải lại trang vẫn giữ chế độ đã chọn.
- Code: `cvat-canvas3d/src/typescript/pointColors.ts` (mới), `canvas3dView.applyPointColorMode`, `Configuration.pointColorMode`; `cvat-ui/.../point-color-setting.tsx`, `utils/point-color-settings.ts`.

**Phím tắt Auto cuboid: `A`** (workspace 3D, scope 3D_ANNOTATION_WORKSPACE_CONTROLS; xem và đổi được trong Settings → Shortcuts với tên "Auto cuboid mode"):
- Bấm A để bật chế độ Auto (click). Label là label cuboid dùng gần nhất, nếu chưa có thì lấy label cuboid đầu tiên. Dùng các cài đặt của popover: kích thước, adaptive, heading, detector.
- Đang vẽ mà bấm A lần nữa thì huỷ, giống Esc.
- Logic khởi động được tách thành `utils/auto-cuboid-start.ts`, dùng chung cho nút "Auto (click)" và phím A.
- Phím `a` chưa được CVAT dùng (đã rà các `sequences`). Phím `N` gốc vẫn giữ nguyên hành vi: lặp lại lần vẽ thường gần nhất.
- Ghi chú: trong canvas 3D, `draw({ enabled: false })` không có tác dụng khi đang vẽ. Vì vậy phím A dùng `cancel()` để tắt. Đây là hành vi sẵn có của CVAT 3D, không sửa.

**Kiểm thử:**
- Test 17: màu điểm thấp/gần thiên xanh dương, điểm cao/xa thiên đỏ; điểm ngoại lai không làm hỏng khoảng màu; giá trị RGB nằm trong [0, 1]. Kết quả 17/17 PASS.
- ESLint (config của repo) exit 0; `tsc --noEmit` cvat-canvas3d và cvat-ui exit 0. Image `cvat/ui:n101c-colors` (= `cvat/ui:dev`).
- Trong CVAT, job 78:
  - Height: mặt đất xanh dương, toà nhà đỏ.
  - Distance: vòng gần xe xanh dương, ra xa chuyển đỏ.
  - Tải lại trang vẫn giữ chế độ. Chuyển sang frame 11 vẫn tô màu (233 090 điểm, không còn điểm trắng).
  - Phím A: bật chế độ auto với label car, detector bật. Click xe cho ra hộp detector high (0.73). Bấm A lần nữa: về cursor/idle, không tạo object.
  - Đã trả Point color về Original.
- Dữ liệu: job 78 và job 83 mỗi job có 8 shape do người dùng tự lưu giữa các lượt kiểm thử, không đụng tới. Các job dữ liệu cũ không đổi.

### 12.4 Task 6 camera (task 71)

**Vì sao task 70 chỉ có CAM_FRONT:** script `make_nuscenes_task.py` ban đầu chỉ đóng gói ảnh CAM_FRONT để file nhỏ. Đây không phải giới hạn của nuScenes hay CVAT.

**Sửa:** thêm tuỳ chọn `--cameras all`. Script ghi 6 ảnh của cùng sample vào `related_images/<frame>_pcd/`: CAM_FRONT_LEFT, CAM_FRONT, CAM_FRONT_RIGHT, CAM_BACK_LEFT, CAM_BACK, CAM_BACK_RIGHT.

**Task 71:** "N1-01C manual test - nuScenes mini 10 sweeps + intensity, 6 cameras".
- Cùng 100 frame, cùng 10 label và màu, `segment_size` 10 như task 70.
- Gồm 10 job (87–96), mỗi job một scene. Job 88 = scene-0103 và job 93 = scene-0916 thuộc mini_val.
- Zip 598 MB, nằm ngoài repo: `../data/nuscenes_task_s10_6cam/`.
- Upload giống task 70: server tạm `serve.mjs` ở port 8766 phát file zip, trang CVAT đã đăng nhập tải zip rồi gọi `POST /api/tasks/{id}/data`. Server tạm đã tắt sau khi upload.

**Kiểm tra:**
- `GET /api/tasks/71/data/meta`: 100 frame, mỗi frame có đúng 6 `related_files`.
- Mở job 88: CVAT tự hiện 3 khung ảnh. Bấm bánh răng ở khung ảnh thì thấy đủ 6 camera để chọn; đã đổi thử khung đầu sang CAM_FRONT.
- Task 70 giữ nguyên: 100 frame, 10 job. Job 78 và 83 vẫn mỗi job 8 shape của người dùng. Các job dữ liệu cũ không đổi.

**Ghi chú:**
- Ảnh camera chỉ để xem đối chiếu. CVAT không chiếu cuboid lên ảnh.
- Chưa chạy lại detector trên task 71. Point cloud giống task 70 nên detector dự kiến cho cùng kết quả, nhưng điều này chưa được đo.
- Lúc làm bước này, Docker Desktop đã tắt (máy khởi động lại). Phải bật lại Docker, chạy `docker start traefik nuclio` (cả hai dừng với mã 127) và đăng nhập lại CVAT.

### 12.5 Chạy detector trên job 93 (task 71, scene-0916, frame 60–69)

**Cách đo:**
- Gọi `POST /api/lambda/functions/n101c-centerpoint` qua CVAT cho cả 10 frame, ngưỡng score 0.3.
- So với GT nuScenes trong hệ LIDAR_TOP (`../data/job93_check/gt_job93.json`, lấy từ `nuscenes_eval/frames.json` theo sample_token).
- Ghép mỗi GT có ít nhất 1 điểm LiDAR với detection **cùng class** gần nhất, trong phạm vi 2 m theo XY.
- Lưu ý: 10 frame liên tiếp nên cùng một vật thể được đếm lại nhiều lần. Đây là số của một scene, không thay thế cho đánh giá mini_val ở mục 12.

**Thời gian và tính nhất quán:**
- Cả 10 lần gọi đều trả HTTP 200.
- Lần đầu mất 11.3 s (khởi động model sau khi Docker restart), các lần sau 2.3–3.1 s/frame.
- Frame 60 của task 71 cho kết quả **giống hệt** frame 60 của task 70 (cùng PCD; số box, nhãn và 10 giá trị đầu không lệch). Thêm 6 ảnh camera không ảnh hưởng tới detector.

| Class | GT (lượt) | Tìm thấy | Tâm XY trung vị | Yaw ≤10° (trục, mod 180°) | Yaw ≤10° (đúng đầu, 360°) |
|---|---:|---:|---:|---:|---:|
| car | 292 | 268 (92%) | 0.18 m | 90% | 86% |
| pedestrian | 96 | 90 (94%) | 0.14 m | 27% | 27% |
| motorcycle | 47 | 31 (66%) | 0.29 m | 81% | 61% |
| truck | 20 | 17 (85%) | 0.12 m | 100% | 94% |
| bus | 10 | 9 (90%) | 0.20 m | 100% | 100% |
| bicycle | 5 | 1 (20%) | 0.56 m | — | — |

Có 416 detection với score ≥ 0.5; 22 trong số đó không có GT nào trong phạm vi 2 m.

**Click trong UI** (job 93, frame 61, label đang chọn = car, detector bật bằng công tắc trong popover):

| Vật thể | Kết quả | Tâm lệch | Yaw lệch (360°) |
|---|---|---:|---:|
| Car 1 | high, car 0.84 | 0.07 m | 2.2° |
| Car 2 | high, car 0.81 | 0.20 m | 4.7° |
| Car 3 | high, car 0.77 | 0.29 m | 1.9° |
| Bus | high, bus 0.91, ghi chú "detector class: bus" | 0.11 m | 2.4° |
| Truck | high, truck 0.87, ghi chú "detector class: truck" | 0.04 m | 0.0° |
| Pedestrian | **medium**, 0.82, "yaw undefined for this class" | 0.04 m | 6.8° |

Sau đó bấm Esc: không có object nào được tạo, DB job 93 vẫn 0 shape. Job 78/83 vẫn 8/8, các job dữ liệu cũ không đổi.

**Nhận xét:**
- Khi label đang chọn khác class của detector, hộp vẫn được đề xuất kèm ghi chú. Nếu bấm Enter, object sẽ mang **label đang chọn** (car), không phải class detector. Chưa đổi hành vi này.
- Frame đầu của scene (frame 60) chỉ có 34 560 điểm vì không có sweep trước để ghép; các frame sau có 262–284 nghìn điểm. Đây là lý do frame 60 trông thưa hơn trong trình xem.

### 12.6 Tự đổi label theo class của detector

**Thay đổi:**
- Khi nhận (Enter hoặc double-click) một hộp detector có class khác label đang chọn, object mới mang **label trùng class detector**, nếu job có label đó. So khớp theo tên class chuẩn hoá (`canonicalClassName`, ví dụ "bus" = "vehicle.bus").
- Nếu job không có label tương ứng, object giữ label đang chọn.
- Label đang chọn **không đổi**, nên các object sau vẫn ưu tiên class người dùng đã chọn.
- Thanh trạng thái báo trước khi nhận: `detector class: bus, label will be "bus"` hoặc `no such label: keeps "car"`.
- Code: `findLabelForClass` trong `cvat-ui/src/utils/auto-cuboid-priors.ts`; `onCanvasShapeDrawn` và `onCanvasAutoCuboid` trong `canvas-wrapper3D.tsx`. Không đổi canvas3d.

**Kiểm thử:**
- ESLint exit 0, `tsc --noEmit` cvat-ui exit 0. Image `cvat/ui:n101c-detlabel` (= `cvat/ui:dev`).
- Job 93, frame 61: bấm A (label car), click vào bus. Đề xuất high, score 0.91, thanh trạng thái báo `label will be "bus"`.
- Bấm Enter: object tạo ra mang label **bus**, chưa có serverID. Label đang chọn vẫn là car.
- Autosave tắt. Đã Esc rồi Ctrl+Z: 0 object, DB job 93 vẫn 0. Job 78/83 vẫn 8/8, các job dữ liệu cũ không đổi.
