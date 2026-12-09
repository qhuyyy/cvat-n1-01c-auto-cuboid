# N1-01C: Auto cuboid 3D cho CVAT (click vào vật thể → cuboid)

Bản fork của CVAT 2.82.1-alpha, thêm cho **3D workspace**:

- **Auto cuboid (click object):** click vào đám điểm của một vật thể, CVAT đề xuất cuboid theo kích thước chuẩn của class, căn theo hướng (yaw) và vị trí của đám điểm, kèm mức tin cậy high / medium / low. Người dùng chấp nhận (Enter / double-click) hoặc huỷ (Esc). **Không có gì được lưu trước khi bấm Save.**
- **3D detector (tuỳ chọn):** dùng model CenterPoint (train trên nuScenes) chạy như một nuclio function; click chọn hộp detector, label tự đổi theo class detector nếu job có label đó.
- **Quy ước hướng:** chọn heading theo class (Front / back, Axis only, None), trục đầu xe (Front axis), xoay tay bằng Y / Shift+Y.
- **Tô màu point cloud** theo độ cao (z) hoặc khoảng cách tới cảm biến (chỉ hiển thị, không đổi dữ liệu).
- **Phím A:** bật / tắt chế độ auto cuboid như phím N của Draw cuboid.
- **Refit (phím U):** chọn một cuboid có sẵn (vẽ tay, auto hay detector), bấm U: thuật toán chạy lại trên các điểm trong hộp (nới rộng) và giữ hướng cũ; Enter thay hộp, Esc giữ hộp cũ.
- **Review detections (Shift+A):** detector đề xuất lần lượt mọi hộp trong frame (score ≥ 0,5, trong 30 m, chưa có cuboid), gần trước xa sau; Enter nhận và sang hộp tiếp, Esc bỏ qua.
- **Ground lock (công tắc trong popover, mặc định tắt):** đặt đáy của đề xuất (click Auto và refit) xuống mặt đất đo quanh vật thể; chỉ khi đủ điểm mặt đất, nếu không giữ nguyên độ cao. Không đụng tới hộp vẽ tay hay hộp đang di chuyển.

Backend CVAT **không bị sửa**; toàn bộ thay đổi nằm ở UI (`cvat-ui`, `cvat-canvas3d`). Báo cáo kỹ thuật và kết quả đo: [N1-01C_FINAL_REPORT.md](N1-01C_FINAL_REPORT.md).

> Repo chỉ chứa **mã nguồn**. Người clone phải tự build image Docker (mục 2). Dữ liệu nuScenes và checkpoint của detector không nằm trong repo.

---

## 1. Yêu cầu

| Thành phần | Bắt buộc? | Ghi chú |
|---|---|---|
| Docker Desktop (Windows / macOS) hoặc Docker Engine + Compose v2 (Linux) | Có | Nên cấp cho Docker nhiều RAM vì build UI (webpack) khá nặng |
| Git | Có | |
| Node.js ≥ 23.6 | Chỉ để chạy test thuật toán | Node chạy trực tiếp file `.ts` |
| Python 3 + `numpy` | Chỉ để tạo task từ nuScenes | |
| GPU NVIDIA + driver, `nuctl` 1.16.3 | Chỉ cho detector | Function giữ ~1.2 GB VRAM |
| nuScenes v1.0-mini | Chỉ để có dữ liệu thật | Tải tại nuscenes.org (cần đăng ký) |

---

## 2. Clone, build và chạy CVAT

```powershell
git clone https://github.com/qhuyyy/cvat-n1-01c-auto-cuboid.git
cd cvat-n1-01c-auto-cuboid
```

Build image server và UI từ mã nguồn (gắn tag `cvat/server:dev`, `cvat/ui:dev`):

```powershell
docker compose -f docker-compose.yml -f docker-compose.dev.yml build cvat_server cvat_ui
```

Chạy CVAT:

```powershell
docker compose up -d
```

Tạo tài khoản admin (lần đầu):

```powershell
docker exec -it cvat_server bash -ic "python3 ~/manage.py createsuperuser"
```

Mở http://localhost:8080 và đăng nhập.

Nếu máy đã có CVAT chạy sẵn với project `cvat`, chỉ cần build và thay image UI, dữ liệu giữ nguyên:

```powershell
docker build -f Dockerfile.ui -t cvat/ui:dev .
```
```powershell
docker compose up -d --no-deps cvat_ui
```

Nên gắn tag dự phòng cho image UI cũ trước khi build (ví dụ `docker tag cvat/ui:dev cvat/ui:dev-backup`) để rollback.

---

## 3. Chuẩn bị task 3D

Cách nhanh nhất để thử: tạo task 3D với file `test-data/synthetic/n101c_synthetic_task.zip` (2 frame LiDAR mô phỏng, có GT trong `test-data/synthetic/gt.json`).

1. **Tasks → + → Create a new task.**
2. Thêm label kiểu **Cuboid**, tên trùng class để tự nhận kích thước: `car`, `truck`, `bus`, `trailer`, `construction_vehicle`, `bicycle`, `motorcycle`, `pedestrian`, `traffic_cone`, `barrier`. Tên được so khớp không phân biệt hoa thường và có alias (`vehicle.car`, `person`, `van`, …).
3. Upload file zip rồi **Submit & Open**.

**Dữ liệu nuScenes** (sau khi tải và giải nén v1.0-mini):

```powershell
python n1-01c/tools/make_nuscenes_task.py --root D:/Datasets/nuscenes-mini --out ../data/nuscenes_task_s10_6cam --per-scene 10 --sweeps 10 --intensity --cameras all --zip-name n101c_nuscenes_mini_s10_6cam_task.zip
```

- Mỗi scene lấy 10 frame; PCD ghép 10 sweep và giữ intensity (detector cần dữ liệu này); kèm ảnh 6 camera làm related images.
- Khi tạo task, đặt **Segment size = 10** để mỗi job là một scene.
- Scene thuộc tập *mini_val* (scene-0103, scene-0916) là scene detector chưa thấy khi train, nên dùng chúng để đánh giá.
- Task cho phiên đo người dùng: `--study` (4 frame cố định, Segment size = 1). Xem [STUDY.md](STUDY.md).

---

## 4. Cách dùng trong job 3D

### 4.1 Auto cuboid

1. Mở job 3D. Ở thanh công cụ bên trái, rê chuột vào biểu tượng hình khối (tooltip **Draw a cuboid**) để mở popover.
2. Chọn **Label**. Khối **Auto cuboid (click object)** hiện kích thước chuẩn L / W / H của class (sửa được; **Reset** để về giá trị profile).
3. Bấm **Auto (click)** (hoặc phím **A**, dùng label đang chọn gần nhất).
4. Click vào **điểm** của vật thể trong khung nhìn chính. Cuboid đề xuất hiện ra, màu theo mức tin cậy; thanh thông báo nói rõ mức tin cậy và cảnh báo.
5. Xử lý đề xuất:

| Phím / thao tác | Tác dụng |
|---|---|
| Click chỗ khác | Ước lượng lại tại điểm mới |
| **Y** | Xoay đề xuất 180° (đổi đầu / đuôi) |
| **Shift+Y** | Xoay đề xuất 90° |
| **Enter** | Chấp nhận, tiếp tục vẽ vật thể khác |
| **Double-click** | Chấp nhận và thoát chế độ |
| **Esc** | Huỷ đề xuất |
| **A** (khi đang vẽ) | Thoát chế độ auto |

6. Chỉnh tiếp trong 3 side view như cuboid thường nếu cần, rồi **Save** (Ctrl+S).

Mức tin cậy **low** nghĩa là hộp cần kiểm tra kỹ (ít điểm, bị che, yaw không chắc). Không nên bỏ qua bước kiểm tra với mức medium trên dữ liệu khác nuScenes.

### 4.2 Các tuỳ chọn trong popover

| Tuỳ chọn | Ý nghĩa |
|---|---|
| **Profile** | Bộ kích thước chuẩn. Mặc định `nuScenes v1.0-mini (measured)` |
| **Adapt size to points** | Nới kích thước theo đám điểm quan sát được, giới hạn trong khoảng p5–p95 của profile |
| **Use 3D detector** | Dùng hộp của detector khi click (cần mục 5). Không có hộp ở chỗ click → quay về ước lượng hình học |
| **Heading** | Theo class: *Front / back* (có đầu xe), *Axis only* (chỉ trục, ví dụ barrier), *None (yaw 0)* (ví dụ traffic cone) |
| **Front axis** | Trục cục bộ của cuboid chỉ về đầu vật thể: +X (đỏ, mặc định), +Y (xanh lá), −X, −Y. Đặt theo guideline của dự án |
| **Review detections** | Nút dưới Auto (click), phím Shift+A: duyệt lần lượt mọi hộp detector của frame. Xem mục 4.7 |
| **Ground lock** | Mặc định tắt. Bật: đáy của mỗi đề xuất (click Auto, refit U) đặt lên mặt đất cạnh vật thể, hộp xem trước đã ở độ cao mới trước khi Enter. Xem mục 4.6 |

Mọi tuỳ chọn và kích thước sửa tay được lưu trong `localStorage` của trình duyệt, theo từng người dùng / máy, chưa đồng bộ giữa các máy.

### 4.3 Tô màu point cloud

Thanh bên phải → **Appearance** → **Point color**: *Original*, *Height (z)*, *Distance from sensor*. Xanh dương = thấp / gần, đỏ = cao / xa.

### 4.4 Đổi phím tắt

Phím **A** có tên *Auto cuboid mode*, phím **U** có tên *Refit cuboid*, phím **Shift+A** có tên *Review detections*, trong menu tài khoản (góc phải trên) → **Settings** → tab **Shortcuts**, đổi được như các phím khác của CVAT.

### 4.5 Refit cuboid đang chọn (phím U)

1. Chọn một cuboid (click vào hộp hoặc vào dòng của nó trong danh sách object). Hộp có thể đặt lệch, xoay lệch, sai kích thước.
2. Bấm **U**. Một hộp nét đứt (màu theo mức tin cậy) hiện cạnh hộp cũ, hộp cũ chưa bị đổi.
3. **Enter**: thay hộp cũ bằng hộp mới (Ctrl+Z để hoàn tác). **Esc**: giữ hộp cũ. **Y / Shift+Y**: xoay đề xuất 180° / 90°.

Cách tính: chỉ dùng điểm trong hộp cũ nới rộng (1 m, và tối thiểu 20% kích thước, thêm phần bù cho yaw lệch tới 15°) cộng mặt đất xung quanh, nên không nhảy sang vật thể bên cạnh. Trục dài lấy theo yaw của hộp cũ, đầu / đuôi giữ như hộp cũ (cuboid đã xoay bằng Y vẫn giữ hướng). Khi chỉ thấy một phần chiều dài vật thể (xe tải, bus bị che một đầu), hộp đặt gần vị trí hộp cũ nhất mà vẫn chứa hết các điểm; khi đám điểm rộng hơn hẳn kích thước (dính vật bên cạnh), hộp nằm trong đám điểm, gần hộp cũ nhất. Kích thước lấy theo class của label (như click Auto). Hộp bị khoá, ẩn hoặc outside thì không refit được. Không có điểm, hoặc chỉ 1–4 điểm của vật thể trong hộp: báo lỗi, không đề xuất, hộp cũ giữ nguyên.

Đề xuất tự huỷ khi đổi frame, chọn object khác, bắt đầu vẽ hoặc khi hộp cũ bị sửa trong lúc chờ.

### 4.6 Ground lock (khoá đề xuất xuống mặt đất)

Bật công tắc **Ground lock** trong popover Draw cuboid. Từ đó mỗi đề xuất mới (click Auto, kể cả hộp detector, và refit U) được đặt đáy xuống mặt đất: mặt đất đo trên vòng 0,2–1,5 m quanh chân hộp, lấy độ cao xuất hiện nhiều nhất (đỉnh histogram 5 cm) trong nửa dưới các điểm của vòng. Chỉ x, y, kích thước, hướng giữ nguyên; chỉ z đổi.

Hộp giữ nguyên độ cao khi: dưới 10 điểm mặt đất quanh hộp (thường là vật ở xa hơn khoảng 20–30 m hoặc bị che), mặt đất lệch hơn 1 m so với hộp, hoặc hộp bị nghiêng (> 5°). Thông báo ghi rõ đã đặt xuống bao nhiêu mét hay vì sao giữ nguyên.

Ground lock **không** áp cho hộp vẽ tay hay hộp đang di chuyển: đo trên nuScenes cho thấy khoá hộp vẽ tay làm sai số z tăng (0,10 → 0,15 m). Kết quả đo: `n1-01c/results/ground_nuscenes_mini.md`; trên nuScenes mini sai số tâm z của refit giảm 0,26 → 0,21 m, hộp bị lún (> 0,2 m) 38% → 14% nhưng hộp lơ lửng tăng 9% → 15%; rõ nhất dưới 20 m (0,22 → 0,16 m).

---

### 4.7 Review detections (Shift+A): duyệt mọi hộp detector của frame

Cần 3D detector (mục 5); không cần bật *Use 3D detector*.

1. Ở chế độ con trỏ, bấm **Shift+A** (hoặc nút **Review detections** trong popover Draw cuboid). Detector chạy một lần trên frame.
2. Các hộp được giữ lại: score ≥ 0,5, tâm cách cảm biến ≤ 30 m, class có label tương ứng trong job, và chưa có cuboid nào trên vật đó (tâm hộp nằm trong một cuboid có sẵn + 0,5 m, hoặc cách tâm cuboid có sẵn ≤ 1 m). Thông báo ghi số hộp bị loại theo từng lý do.
3. Hộp hiện lần lượt, gần trước xa sau, kèm "Review i / N", class, score, khoảng cách. **Enter**: nhận hộp (label theo class của detector) và sang hộp tiếp; **Esc**: bỏ qua; **Y / Shift+Y**: xoay 180° / 90° trước khi nhận. Click và double-click bị bỏ qua trong lúc duyệt.
4. Hết hộp: báo số hộp đã nhận / bỏ qua và về chế độ con trỏ. Bấm **A** hoặc **Shift+A** để dừng giữa chừng; đổi frame cũng dừng. Nhớ **Save**.

Nếu *Ground lock* đang bật, mỗi hộp cũng được đặt đáy xuống mặt đất. Đo offline trên nuScenes mini_val (10 sweep, đúng loại dữ liệu của bộ study): với score ≥ 0,5 trong 30 m, trung bình 28,6 hộp / frame, 92% hộp đáng nhận, 96% vật thể (≥ 5 điểm) có hộp; hộp car có IoU ≥ 0,5 ở 99%, pedestrian yếu hơn (IoU trung vị 0,58, yaw ≤ 10° ở 55%). Chi tiết: `n1-01c/results/batch_minival_s10.md`. Với dữ liệu 1 sweep không có intensity, detector chỉ tìm được khoảng một nửa số vật (`batch_minival_s1_xyz.md`).

## 5. (Tuỳ chọn) Cài 3D detector CenterPoint

Cần GPU NVIDIA và `nuctl` 1.16.3. Trên Windows chạy `nuctl` trong WSL.

1. Chạy CVAT kèm nuclio:

   ```powershell
   docker compose -f docker-compose.yml -f components/serverless/docker-compose.serverless.yml up -d
   ```

2. Build image nền của detector (torch 2.1, mmcv 2.1, mmdet3d 1.4):

   ```powershell
   docker build -t n101c/detector:0.1 n1-01c/detector
   ```

3. Tải checkpoint CenterPoint của OpenMMLab (36 MB):
   `https://download.openmmlab.com/mmdetection3d/v1.0.0_models/centerpoint/centerpoint_01voxel_second_secfpn_circlenms_4x8_cyclic_20e_nus/centerpoint_01voxel_second_secfpn_circlenms_4x8_cyclic_20e_nus_20220810_030004-9061688e.pth`

4. Tạo một thư mục deploy chứa 3 file: `n1-01c/detector/nuclio/main.py`, `n1-01c/detector/nuclio/function-gpu.yaml`, và checkpoint **đổi tên thành `centerpoint_voxel01_nus.pth`**. Trong thư mục đó chạy:

   ```bash
   nuctl deploy --project-name cvat --path . --file ./function-gpu.yaml --platform local \
     --env CVAT_FUNCTIONS_REDIS_HOST=cvat_redis_ondisk --env CVAT_FUNCTIONS_REDIS_PORT=6666 \
     --platform-config '{"attributes": {"network": "cvat_cvat"}}'
   ```

5. Kiểm tra: trang **Models** của CVAT có *N1-01C CenterPoint 3D (nuScenes)*. Trong popover bật **Use 3D detector**.

Ghi chú:
- Function dùng cổng cố định 62100. Lần gọi đầu mất 10–25 s để nạp model, sau đó ~2–3 s/frame (GTX 1050 Ti).
- Model chỉ train trên nuScenes (LiDAR 32 tia, 10 sweep + intensity). Trên dữ liệu / cảm biến khác **chưa được đánh giá**.
- Sau khi Docker Desktop khởi động lại, nếu `traefik` hoặc `nuclio` dừng với mã 127: `docker start traefik nuclio`.
- Gỡ function: `nuctl delete function n101c-centerpoint --platform local`.

---

## 6. Test và đánh giá offline

```powershell
node n1-01c/tests/test_auto_cuboid.mjs
```

Chạy 21 test thuật toán trên dữ liệu synthetic, không cần CVAT (test 18, 18b là refit, test 19 là ground lock, test 20 là chọn hộp cho review detections); kết quả ghi vào `n1-01c/results/synthetic_eval.*`.

Đánh giá trên nuScenes (cần dữ liệu đã chuyển đổi):

```powershell
python n1-01c/tools/nuscenes_prepare.py --root D:/Datasets/nuscenes-mini --version v1.0-mini --out ../data/nuscenes_eval --cvat-frames 10
```
```powershell
node n1-01c/tools/eval_offline.mjs --frames ../data/nuscenes_eval/frames.json --profile nuscenes --frame-step 4 --tag nuscenes_mini
```

Đánh giá refit (F1): mỗi hộp GT bị làm lệch có seed (tâm 0.5–1 m, z ±0.2 m, yaw ±15°, kích thước ±20%), rồi so lỗi trước / sau refit; kết quả `n1-01c/results/refit_<tag>.*`:

```powershell
node n1-01c/tools/eval_refit.mjs --frames ../data/nuscenes_eval/frames.json --tag nuscenes_mini
```

Đánh giá ground lock (F2): so sai số tâm z và tỉ lệ hộp lơ lửng / lún (đáy lệch > 0,2 m) có và không có ground lock, cho hộp click Auto, hộp refit và hộp vẽ tay; kết quả `n1-01c/results/ground_<tag>.*`:

```powershell
node n1-01c/tools/eval_ground.mjs --frames ../data/nuscenes_eval/frames.json --tag nuscenes_mini
```

Đánh giá review detections (F9) từ output đã lưu của detector (`detect_nuscenes.py`, mini_val): số hộp mỗi frame, tỉ lệ hộp đáng nhận, tỉ lệ vật thể có hộp và chất lượng hộp, theo ngưỡng score; kết quả `n1-01c/results/batch_<tag>.*`:

```powershell
node n1-01c/tools/eval_batch.mjs --frames ../data/nuscenes_eval/frames.json --detections ../data/detector_out/det_minival_s10.json --tag minival_s10
```

So sánh các cách tạo cuboid trên cùng một bộ vật (click mặc định như trước F1, click + ground lock, click + detector, review detections); kết quả `n1-01c/results/compare_<tag>.*`:

```powershell
node n1-01c/tools/eval_compare.mjs --frames ../data/nuscenes_eval/frames.json --detections ../data/detector_out/det_minival_s10.json --tag minival_s10
```

---

### 6.1 Đo người dùng (log thao tác và xuất kết quả)

UI ghi các thao tác sau vào log sự kiện của CVAT (ClickHouse). Chỉ ghi log, không đổi annotation.

| Thao tác | Event (`scope` / `obj_name` / `obj_val`) | Dữ liệu kèm theo |
|---|---|---|
| Click Auto ra đề xuất | `debug:info` / `auto_cuboid_proposal` / `click` | confidence, nguồn (geometric / detector), số điểm, cảnh báo, points, `groundLock` (khi bật: applied, reason, dz, groundZ, support; tắt: null) |
| Bấm Y, Shift+Y | `debug:info` / `auto_cuboid_proposal` / `turn` | như trên, `quarterTurns` |
| Bấm Esc hoặc rời chế độ khi còn đề xuất | `debug:info` / `auto_cuboid_proposal` / `cancel` | frame |
| Bắt đầu gọi detector | `debug:info` / `auto_cuboid_proposal` / `detecting` | frame (thời gian chờ = tới event `click` kế tiếp) |
| Đặt hộp (Draw thường hoặc Enter ở Auto) | `draw:object` | `duration`, `autoCuboid` (confidence), `points` |
| Bấm U (refit) ra đề xuất | `debug:info` / `auto_cuboid_proposal` / `refit` | confidence, số điểm, cảnh báo, `obj_id`, `from` (hộp cũ), `points` (đề xuất), `groundLock` |
| Bấm Y, Shift+Y khi đang refit | `debug:info` / `auto_cuboid_proposal` / `turn`, `source: refit` | như trên |
| Esc hoặc đề xuất refit tự huỷ | `debug:info` / `auto_cuboid_proposal` / `cancel`, `source: refit` | `reason` (escape, deselected, frame_changed, draw_started, object_changed) |
| Review detections: hộp được đề xuất | `debug:info` / `auto_cuboid_proposal` / `batch` | như click, thêm `batchIndex`, `batchTotal` (score trong `detector`) |
| Review detections: Esc (bỏ qua) | `debug:info` / `auto_cuboid_proposal` / `cancel`, `source: batch`, `reason: skipped` | `batchIndex`, `score`, `duration`, `points` |
| Review detections: Enter | `draw:object` | thêm `autoCuboidBatch` (thứ tự hộp) |
| Review detections kết thúc | `debug:info` / `auto_cuboid_proposal` / `batch_done` | `reason` (done, frame_changed, cancelled), `total`, `accepted`, `skipped`, `unseen` |
| Enter ở refit | `resize:object` / `drag:object` như sửa tay | thêm `refit` (confidence), `refitTurns`, `duration` |
| Sửa cuboid trong các view 3D | `drag:object` (chỉ di chuyển) hoặc `resize:object` / `cuboid3d` | `obj_id` = clientID, `kinds` (move / rotate / resize), `from`, `to` |

`from` của lần sửa đầu tiên trùng với `points` của `draw:object`, nên nối được các lần sửa với hộp vừa đặt.

Yêu cầu: container `cvat_vector` phải đang chạy. Trình duyệt gửi log theo đợt khoảng 2 phút một lần, và gửi khi Save. Vì vậy cần **Save rồi chờ khoảng 2 phút** trước khi đóng tab.

Quy trình đầy đủ cho thành viên (cài đặt, tạo task, smoke test, phiên đo, gửi gói): [STUDY.md](STUDY.md). Với task tạo bằng `make_nuscenes_task.py --study`, script tự biết job nào là bộ S1/S2/S3 và cách gán của từng người:

```powershell
node n1-01c/tools/study_export.mjs --plan --member TV2 --task <task_id>
```
```powershell
node n1-01c/tools/study_export.mjs --check --task <task_id> --minutes 60
```
```powershell
node n1-01c/tools/study_export.mjs --member TV2 --task <task_id> --sheet sheet.csv
```

`--plan` in thứ tự các job và cách gán; `--check` là smoke test; lệnh cuối xuất kết quả. Script chỉ đọc ClickHouse và DB, không ghi gì vào CVAT. Với job khác, thay `--task` bằng `--jobs 101:S1:manual,102:S2:geometric,...` (phương thức: `manual | geometric | detector | practice`).

Kết quả nằm trong `n1-01c-study-export/<member>_<ngày>.zip` (trên Linux là `.tar.gz`), gồm:
- `events.csv`: đã bỏ tên, email và địa chỉ người dùng;
- `shapes.psv`;
- `jobs.json`: nối job với scene, bộ frame và phương thức;
- `manifest.json`: commit, ID image UI, phiên bản CVAT, cấu hình máy, thời gian chờ detector, số event theo từng job;
- `sheet.csv`.

---

## 7. Thêm class / profile kích thước

Sửa `cvat-ui/src/utils/auto-cuboid-priors.ts`:
- thêm class: một dòng `stat([L, W, H], [p5...], [p95...], n)` trong profile;
- thêm tên gọi khác: một mục trong `ALIASES`;
- thêm profile mới (ví dụ đo từ annotation của dự án): một mục trong `DIMENSION_PRIOR_PROFILES`.

Sau đó build lại image UI (mục 2).

---

## 8. Cấu trúc thư mục `n1-01c/`

| Đường dẫn | Nội dung |
|---|---|
| `N1-01C_FINAL_REPORT.md`, `N1-01C_TECHNICAL_PROPOSAL.md` | Báo cáo, đề xuất kỹ thuật |
| `STUDY.md`, `study/sheet_template.csv` | Hướng dẫn phiên đo người dùng, mẫu sheet ghi giờ |
| `tests/test_auto_cuboid.mjs` | Test thuật toán |
| `tools/` | Chuyển đổi nuScenes, tạo task, mô phỏng LiDAR, đánh giá offline |
| `detector/` | Dockerfile và nuclio function của CenterPoint |
| `test-data/synthetic/` | Task synthetic và GT |
| `results/`, `logs/` | Kết quả đo và log build / đánh giá |

Mã nguồn tính năng: `cvat-canvas3d/src/typescript/autoCuboid.ts`, `pointColors.ts`, `canvas3dView.ts`; `cvat-ui/src/utils/auto-cuboid-*.ts`, `point-color-settings.ts`, `ground-lock-settings.ts`; `cvat-ui/src/components/annotation-page/standard-workspace/controls-side-bar/auto-cuboid-settings.tsx`.
