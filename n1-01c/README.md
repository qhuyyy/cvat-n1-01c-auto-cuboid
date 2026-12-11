# N1-01C: Auto cuboid 3D cho CVAT (click vào vật thể → cuboid)

Bản fork của CVAT 2.83.0, phiên bản tool hiện tại **`n101c-v2.3`** (nhánh `feature/n1-01c-auto-cuboid-283`). Thêm vào **3D workspace** của CVAT các cách tạo cuboid nhanh hơn vẽ tay. Hộp đề xuất lấy từ một trong hai nguồn:

- **Ước lượng hình học:** từ đám điểm quanh chỗ click (kích thước chuẩn của class, hướng và vị trí theo đám điểm, kèm mức tin cậy high / medium / low). Chạy ngay trong trình duyệt, **máy nào cũng dùng được**.
- **3D detector:** model CenterPoint (train trên nuScenes), chạy như một nuclio function trên **card NVIDIA** (mục 5). Máy không có card bỏ qua mục 5; các tính năng cần detector chỉ báo `no 3D detector in this CVAT`.

Mọi hộp chỉ là **đề xuất**: phải bấm Enter để nhận, và **không có gì được lưu trước khi bấm Save**.

### Tính năng

| Muốn làm gì | Thao tác | Hộp lấy từ | Máy có GPU | Máy không GPU | Mục |
|---|---|---|:---:|:---:|---|
| **1 vật → cuboid** | *Create as: Shape*, phím **A**, click vào vật, **Enter** | Hình học. Bật *Use 3D detector*: hộp detector, label theo class detector | ✅ | ✅ chỉ hình học | 4.1 |
| **1 vật → track**, hoặc keyframe mới cho track của vật đó | *Create as: Track*, phím **A**, click vào vật, **Enter**. Đề xuất nằm trên hộp của một track cùng class → keyframe cho track đó; không → track mới | Như trên; kích thước giữ theo track | ✅ | ✅ chỉ hình học | 4.1 |
| Chỉnh đề xuất trước khi nhận | **Y** xoay 180°, **Shift+Y** xoay 90°, click chỗ khác để ước lượng lại, **Esc** huỷ | | ✅ | ✅ | 4.1 |
| **Cả frame → cuboid**: duyệt mọi hộp detector | **Shift+A**: Enter nhận, Esc bỏ qua từng hộp | Detector | ✅ | ❌ | 4.5 |
| **Mọi track sang frame này**, hộp mới thành track | **Shift+T** | Detector | ✅ | ❌ | 4.6 |
| **Sửa 1 cuboid đã có** theo detector | Chọn cuboid, **U**, Enter thay | Detector | ✅ | ❌ | 4.7 |
| Kích thước chuẩn, hướng theo class, trục đầu xe | Popover Draw cuboid | | ✅ | ✅ | 4.2 |
| Tô màu point cloud theo độ cao / khoảng cách | Appearance → Point color | | ✅ | ✅ | 4.3 |

Cách dùng gợi ý: máy không có GPU dùng phím **A** cho từng vật (shape hoặc track); máy có GPU dùng **Shift+A** / **Shift+T** cho cả frame, **A** cho vật detector bỏ sót, **U** để sửa hộp lệch.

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
| GPU NVIDIA + driver, `nuctl` 1.16.3 | Chỉ cho detector | Function giữ ~1.2 GB VRAM. Không chạy bằng CPU; máy không có card dùng chế độ lõi (xem dưới bảng) |
| nuScenes v1.0-mini | Chỉ để có dữ liệu thật | Tải tại nuscenes.org (cần đăng ký) |

**Máy không có card NVIDIA** (chỉ Intel / AMD; xem bằng `Get-CimInstance Win32_VideoController | Select-Object Name`): cài mục 2 và 3, **bỏ qua mục 5**. Chế độ lõi dùng được: vẽ cuboid, **Auto (click)** bằng ước lượng hình học (phím A, Y, Enter, Esc), mọi tuỳ chọn ở 4.2 trừ *Use 3D detector*. Không dùng được: Review: Shape (Shift+A), Review: Track (Shift+T), Snap (U); bấm vào thì báo `no 3D detector in this CVAT`. Dung lượng khoảng 11 GB thay vì 26 GB.

---

## 2. Clone, build và chạy CVAT

### 2.1 Cài mới

```powershell
git clone https://github.com/qhuyyy/cvat-n1-01c-auto-cuboid.git
cd cvat-n1-01c-auto-cuboid
git checkout n101c-v2.3
```

`git describe --tags` phải in `n101c-v2.3`.

Build image server và UI từ mã nguồn (5–15 phút, UI build bằng webpack khá nặng):

```powershell
docker compose -f docker-compose.yml -f docker-compose.dev.yml build cvat_server cvat_ui
```

Image build ra mang đúng tên trong `docker-compose.yml`: `cvat/server:v2.83.0` và `cvat/ui:v2.83.0`, thay image gốc cùng tên trên máy. Vì vậy **không chạy `docker compose pull`** (sẽ kéo image gốc về, mất tính năng N1-01C).

Chạy CVAT kèm nuclio (cần cho detector, mục 5):

```powershell
docker compose -f docker-compose.yml -f components/serverless/docker-compose.serverless.yml up -d
```

Tạo tài khoản admin (lần đầu):

```powershell
docker exec -it cvat_server bash -ic "python3 ~/manage.py createsuperuser"
```

Kiểm tra worker: `docker ps -a --filter name=cvat_worker` phải thấy mọi `cvat_worker_*` ở trạng thái `Up` (thấy `Restarting`: xem mục 2.2 bước 0).

Mở http://localhost:8080 và đăng nhập. Kiểm tra đúng UI: mở một job 3D, rê chuột vào **Draw a cuboid** ở thanh trái, popover phải có **Auto (click)**, **Review: Shape** và **Review: Track**.

### 2.2 Cập nhật từ bản cũ (v2.0–v2.2, study-v1.x)

```powershell
git fetch origin --tags
git checkout n101c-v2.3
```

0. **File cấu hình worker** (từ v2.3 `.gitattributes` bắt `*.conf` và `supervisord/` dùng LF). Bản checkout cũ trên Windows (`core.autocrlf=true`) còn `backend_entrypoint.d/cvat.conf` kiểu CRLF; image server build từ đó làm mọi worker khởi động lại liên tục (`Unexpected component`), task đứng `Queued 0%`. Làm mới file:

   ```powershell
   Remove-Item backend_entrypoint.d\cvat.conf
   git checkout -- backend_entrypoint.d
   ```

   Rồi `docker ps -a --filter name=cvat_worker`: thấy `Restarting` thì build lại server (`... build cvat_server`, rồi `up -d` không có `--no-deps`); dữ liệu giữ nguyên.
1. **UI** (đổi ở mọi bản), dữ liệu CVAT giữ nguyên:

   ```powershell
   docker compose -f docker-compose.yml -f docker-compose.dev.yml build cvat_ui
   ```
   ```powershell
   docker compose -f docker-compose.yml -f components/serverless/docker-compose.serverless.yml up -d --no-deps cvat_ui
   ```

   Rồi Ctrl+F5 trên trình duyệt. Máy còn chạy CVAT 2.82 (bản v2.0 / study-v1.x) thì build cả `cvat_server cvat_ui` và chạy `up -d` không có `--no-deps`; database tự migrate khi server khởi động.
2. **Detector** (từ v2.2 `main.py` đổi: warm-up lúc khởi động, log thời gian): chép đè `n1-01c/detector/nuclio/main.py` và `function-gpu.yaml` vào thư mục deploy, chạy lại `nuctl deploy` (mục 5 bước 4). Không cần build lại image nền `n101c/detector:0.1`.
3. Kiểm tra như cuối mục 2.1, và `docker logs nuclio-nuclio-n101c-centerpoint 2>&1 | Select-String "warm-up"` có dòng `CenterPoint warm-up in ... ms`.

Muốn rollback UI: trước khi build, gắn tag dự phòng (`docker tag cvat/ui:v2.83.0 cvat/ui:n101c-backup`); rollback bằng `docker tag cvat/ui:n101c-backup cvat/ui:v2.83.0` rồi chạy lại lệnh `up -d --no-deps cvat_ui`.

### 2.3 Mỗi lần bật máy / Docker Desktop

```powershell
powershell -ExecutionPolicy Bypass -File n1-01c\start.ps1
```

Script chỉ `docker start` các container đã có (traefik, CVAT, nuclio, detector), không tạo lại hay đổi phiên bản; chờ CVAT trả lời, kiểm tra các worker CVAT đang chạy (worker khởi động lại liên tục thì dừng và chỉ cách sửa ở mục 2.2 bước 0), chờ detector warm-up xong rồi in `READY`. Máy chưa cài detector: in thêm `no 3D detector deployed: core mode only`, bình thường với máy không có card NVIDIA. `-All` bật cả các function nuclio khác (SAM, YOLO).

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

- `--root` là thư mục chứa `samples`, `sweeps` và `v1.0-mini` **ngang hàng**. Script kiểm tra bố cục trước; sai (hay gặp: giải nén làm `samples` / `sweeps` rơi vào trong `v1.0-mini`, hoặc `--root` trỏ thẳng vào `v1.0-mini`) thì dừng với `nuScenes folder layout is wrong` và in cách sửa.
- Mỗi scene lấy 10 frame; PCD ghép 10 sweep và giữ intensity (detector cần dữ liệu này); kèm ảnh 6 camera làm related images.
- Khi tạo task, đặt **Segment size = 10** để mỗi job là một scene, và **Chunk size = 1** (Advanced configuration). Với chunk mặc định, cả job nằm trong một chunk: job 10 frame (10 sweep, 6 camera) là một chunk 48 MB, server gửi mất ~9 s, nên mở job mất ~15 s trước khi thấy frame đầu. Chunk size chỉ đặt được lúc tạo task.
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

**Tạo track thay vì shape:** trong popover chọn **Create as: Track** (lựa chọn được nhớ trong trình duyệt), rồi dùng phím **A** như trên.

- Frame đầu tiên của vật: click vào vật, **Enter** → track mới (keyframe ở frame này).
- Sang frame khác: phím **A**, click vào vật. Nếu đề xuất nằm trên hộp của một track cùng class (hai hộp chồng nhau nhìn từ trên xuống, hoặc tâm cách nhau ≤ 1,5 m), dòng trạng thái ghi `Enter: keyframe of track car #12, track size kept` và **Enter** ghi keyframe mới cho track đó: vị trí và hướng lấy từ đề xuất, kích thước giữ theo track. Không có track nào như vậy: dòng trạng thái ghi `Enter: new track`.
- Hộp của track đã lệch khỏi vật (xe thu chạy nên toạ độ point cloud đổi giữa các frame): **chọn track đó trước** (click vào hộp hoặc trong danh sách bên phải), rồi mới bấm **A** và click vào vật; dòng trạng thái ghi `keyframe of the selected track`. Chỉ áp dụng cho lần nhận đầu tiên sau khi chọn.
- Đề xuất quay ngược hướng track (lệch > 90°): dòng trạng thái thêm `points the other way than the track, Y to turn`. Bấm **Y** trước khi Enter nếu cần.
- Track không bị khoá (lock) hay ẩn mới được nhận keyframe. Ctrl+Z hoàn tác như mọi chỉnh sửa track. Không cần detector.

Mức tin cậy **low** nghĩa là hộp cần kiểm tra kỹ (ít điểm, bị che, yaw không chắc). Không nên bỏ qua bước kiểm tra với mức medium trên dữ liệu khác nuScenes.

### 4.2 Các tuỳ chọn trong popover

| Tuỳ chọn | Ý nghĩa |
|---|---|
| **Profile** | Bộ kích thước chuẩn. Mặc định `nuScenes v1.0-mini (measured)` |
| **Create as** | *Shape*: Auto (click) tạo cuboid của frame này. *Track*: tạo track mới, hoặc keyframe cho track nằm dưới đề xuất (xem 4.1) |
| **Adapt size to points** | Nới kích thước theo đám điểm quan sát được, giới hạn trong khoảng p5–p95 của profile |
| **Use 3D detector** | Dùng hộp của detector khi click (cần mục 5). Không có hộp ở chỗ click, hoặc CVAT không có detector → quay về ước lượng hình học (dòng trạng thái ghi `detector unavailable, geometric estimate`) |
| **Heading** | Theo class: *Front / back* (có đầu xe), *Axis only* (chỉ trục, ví dụ barrier), *None (yaw 0)* (ví dụ traffic cone) |
| **Front axis** | Trục cục bộ của cuboid chỉ về đầu vật thể: +X (đỏ, mặc định), +Y (xanh lá), −X, −Y. Đặt theo guideline của dự án |
| **Review: Shape** | Nút dưới Auto (click), phím Shift+A: duyệt lần lượt mọi hộp detector của frame, hộp nhận là shape. Xem mục 4.5 |
| **Review: Track** | Phím Shift+T: keyframe cho các track của frame, rồi hộp mới thành track. Xem mục 4.6 |

Mọi tuỳ chọn và kích thước sửa tay được lưu trong `localStorage` của trình duyệt, theo từng người dùng / máy, chưa đồng bộ giữa các máy.

### 4.3 Tô màu point cloud

Thanh bên phải → **Appearance** → **Point color**: *Original*, *Height (z)*, *Distance from sensor*. Xanh dương = thấp / gần, đỏ = cao / xa.

### 4.4 Đổi phím tắt

Phím **A** có tên *Auto cuboid mode*, phím **Shift+A** có tên *Review detections*, phím **Shift+T** có tên *Review detections as tracks*, trong menu tài khoản (góc phải trên) → **Settings** → tab **Shortcuts**, đổi được như các phím khác của CVAT.

---

### 4.5 Review detections (Shift+A): duyệt mọi hộp detector của frame

Cần 3D detector (mục 5); không cần bật *Use 3D detector*. CVAT không có detector (máy không có card NVIDIA): báo `no 3D detector in this CVAT`, không làm gì.

1. Bấm **Shift+A** (hoặc nút **Review: Shape** trong popover Draw cuboid). Detector chạy một lần trên frame (thường đã chạy sẵn, xem *Chạy trước*). Sau khi đổi frame, một lần bấm là đủ (chế độ review của frame cũ tự kết thúc).
2. Các hộp được giữ lại: score ≥ 0,4 với car và truck, ≥ 0,5 với class khác (đo trên nuScenes: thêm 1,2 điểm % vật thể có hộp, đổi lại thêm 0,65 hộp sai / frame, xem `policy_minival_s10.md`), tâm cách cảm biến ≤ 30 m, class có label tương ứng trong job, và chưa có cuboid nào trên vật đó (tâm hộp nằm trong một cuboid có sẵn + 0,5 m, hoặc cách tâm cuboid có sẵn ≤ 1 m). Thông báo ghi số hộp bị loại theo từng lý do.
3. Hộp hiện lần lượt, gần trước xa sau, kèm "Review i / N", class, score, khoảng cách. **Enter**: nhận hộp (label theo class của detector) và sang hộp tiếp; **Esc**: bỏ qua; **Shift+Esc**: quay lại hộp vừa bỏ qua gần nhất (bấm nhiều lần để lùi tiếp; hộp đã nhận giữ nguyên); **Y / Shift+Y**: xoay 180° / 90° trước khi nhận. Click và double-click bị bỏ qua trong lúc duyệt.
**Thêm một lần các hộp chắc chắn:** nếu có hộp score ≥ 0,8, trước khi duyệt CVAT hỏi có thêm luôn các hộp đó không (ghi số hộp theo class). Nút mặc định (Enter) là **Review all one by one**; tích **Same answer for the other frames of this job** thì các frame sau của job dùng luôn câu trả lời đó, không hỏi lại (đến khi tải lại trang; hộp vẫn chưa lưu cho tới khi Save). Chọn **Add N boxes** thì các hộp đó được tạo ngay (nguồn `auto`, chưa lưu, Ctrl+Z xoá cả nhóm), phần còn lại duyệt từng hộp. Đo trên nuScenes: 10,9 hộp / frame, gần như không có hộp sai vật (0,01 / frame), nhưng 8% hộp lệch (IoU < 0,5) và 1,5% ngược hướng mà không ai xem, nên cần xem lại trước khi Save.

**Hướng theo frame trước:** nếu frame liền trước trong job đã có cuboid, CVAT ước lượng chuyển động của xe thu giữa hai frame chỉ từ hộp detector của hai frame (không cần ego pose), dời các cuboid của frame trước sang frame này, và hộp car / truck / bus nào đè lên cuboid cùng class mà quay ngược hướng (lệch > 90°) thì được xoay 180° trước khi đề xuất. Thông báo ghi "heading from frame k: m boxes matched, n turned", hộp bị xoay ghi "heading turned to match the previous frame"; vẫn bấm Y được như thường. Không tạo hay sửa annotation nào. Không áp dụng cho người đi bộ (đo trên nuScenes: số hộp được sửa và số hộp bị làm sai gần bằng nhau) và cho class đặt heading axis / fixed. Không ước lượng được (frame đầu, frame trước không có cuboid, quá ít hộp khớp) thì Review chạy như cũ.

4. Hết hộp: báo số hộp đã nhận / bỏ qua. Bấm **A** hoặc **Shift+A** để dừng giữa chừng; đổi frame cũng dừng. Nhớ **Save**.

Dòng trạng thái ở đầu màn hình: `Review 3/24 · car 0.80 · 21.7 m · yaw -94.4°   —   Enter accept · Esc skip · Shift+Esc back · Y turn` (ghi chú như *heading: axis only* nằm trước dấu —).

**Chạy trước (prefetch) và giữ kết quả:** sau lần đầu dùng detector trên trình duyệt này (Review hoặc click với *Use 3D detector*), mỗi khi mở job hoặc đổi frame, detector chạy ngầm lần lượt từng frame: frame đang xem, frame kế tiếp, rồi các frame còn lại của job (tới 200 frame quanh frame đang xem), mỗi lần một request để không tranh GPU. Kết quả chỉ là hộp detector (không tạo annotation), giữ trong bộ nhớ của tab và trong IndexedDB của trình duyệt (`cvat-n101c`, xoá sau 14 ngày), nên tải lại trang hay mở lại job không phải chạy lại detector. Một request lỗi thì dừng chạy ngầm tới lần đổi frame sau. Model chạy ~1,3 s / frame (trung vị, GTX 1050 Ti), 2–4 s tính cả đường qua CVAT; frame đã chạy trước thì hộp đầu tiên hiện gần như ngay. Muốn tắt: xoá khoá `cvat.n101c.detectorUsed` trong localStorage (và database `cvat-n101c` nếu muốn xoá kết quả đã giữ).

Đo offline trên nuScenes mini_val (10 sweep, đúng loại dữ liệu của bộ study): với score ≥ 0,5 trong 30 m, trung bình 28,6 hộp / frame, 92% hộp đáng nhận, 96% vật thể (≥ 5 điểm) có hộp; hộp car có IoU ≥ 0,5 ở 99%, pedestrian yếu hơn (IoU trung vị 0,58, yaw ≤ 10° ở 55%). Chi tiết: `n1-01c/results/batch_minival_s10.md`. Với dữ liệu 1 sweep không có intensity, detector chỉ tìm được khoảng một nửa số vật (`batch_minival_s1_xyz.md`).

### 4.6 Review tracks (Shift+T): keyframe cho track từ detector

Cần 3D detector (mục 5; không có thì báo `no 3D detector in this CVAT`). Track là track CVAT bình thường (keyframe + nội suy); detector chỉ đề xuất vị trí và hướng cho keyframe, kích thước giữ theo track.

1. Bấm **Shift+T** (hoặc nút **Review: Track**). Với mỗi track cuboid của frame chưa có keyframe ở đây (đang hiện, không khoá): CVAT dời hộp của track ở frame trước theo chuyển động của xe thu (ước lượng từ hộp detector của hai frame) và theo vận tốc của vật (từ hai frame trước), rồi ghép với hộp detector gần nhất (tâm cách ≤ 2 m hoặc IoU ≥ 0,1; score ≥ 0,4 với car / truck, ≥ 0,5 với class khác; ghép một-một, cùng class trước).
2. Track được chọn và hộp đề xuất hiện ra: `Track 1/16 · car #12 · box 0.4 m from the prediction · 4.62 x 1.93 x 1.69 m   —   Enter keyframe · Esc skip · Y turn`. **Enter** ghi keyframe mới ở frame này, **Esc** bỏ qua track đó, **Y** xoay 180°.
3. Sau các track, các hộp detector chưa dùng được duyệt như Review: Shape, nhưng hộp nhận là **track** (kể cả *Add N boxes*).
4. Track không có hộp detector (vật ra khỏi tầm nhìn, bị che) không được đề xuất gì; tự đặt *outside* nếu cần.

Đo trên nuScenes mini_val (`tracks_minival_s10*.md`, frame cách 0,5 s / 2 s): track được hộp của đúng vật 91,5% / 82,3%, hộp của vật khác 3,2% / 5,2% (car 98% / 96%, pedestrian 80% / 57%); để track CVAT giữ nguyên hộp (không có bước này) chỉ đúng 27,0% / 2,5% vì toạ độ point cloud đi theo xe thu. Giữ kích thước của track: IoU 0,78 so với 0,75 khi lấy kích thước detector.

### 4.7 Snap to detector (U): thay cuboid đang chọn bằng hộp detector

Cần 3D detector (mục 5; không có thì báo `no 3D detector in this CVAT`). Ở chế độ con trỏ, chọn một cuboid rồi bấm **U**. Detector chạy trên frame (hoặc dùng kết quả đã chạy trước); hộp detector có score ≥ 0,3 chồng lên cuboid (IoU ≥ 0,1 hoặc chứa tâm cuboid), cùng class được ưu tiên, hiện ra bằng nét đứt. Cuboid **chưa bị đổi** cho tới khi bấm **Enter** (thay, hoàn tác bằng Ctrl+Z); **Esc** giữ nguyên; **Y / Shift+Y** xoay. Bỏ chọn, đổi frame, sửa cuboid hoặc bắt đầu vẽ cũng huỷ đề xuất. Không có hộp detector trên vật thì báo và giữ nguyên cuboid.

Dùng khi nào: cuboid vẽ tay hoặc vẽ bằng click không có detector. Đo trên nuScenes (`compare_minival_s10.md`): hộp vẽ tay thô (mô phỏng) có IoU ≥ 0,5 ở 65%, sau U 86%; 5% trường hợp U làm hộp kém đi hơn 0,1 IoU, nên mới cần Enter / Esc.

## 5. (Tuỳ chọn) Cài 3D detector CenterPoint

Cần GPU NVIDIA và `nuctl` 1.16.3. Trên Windows chạy `nuctl` trong WSL. **Không chạy được bằng CPU**: nhánh `cpu` trong `main.py` có, nhưng image dùng mmcv mà phép sparse convolution chỉ có bản CUDA (chạy thử không GPU, 11/12/2026: model nạp được, lần chạy đầu báo `get_indice_pairs is not implemented on CPU`). Máy không có card NVIDIA dùng chế độ lõi (vẽ tay, Auto click bằng hình học); Review: Shape / Track, phím U và *Use 3D detector* báo "no 3D detector" thay vì chạy.

0. Kiểm tra máy trước khi build image khoảng 15 GB, phải in ra tên card:

   ```powershell
   docker run --rm --gpus all nvidia/cuda:11.8.0-base-ubuntu22.04 nvidia-smi
   ```

   Lỗi (không có driver NVIDIA, `could not select device driver` …) thì dừng ở đây. Xem card của máy: `Get-CimInstance Win32_VideoController | Select-Object Name`.

1. CVAT phải chạy kèm nuclio (lệnh `up -d` ở mục 2.1 đã gồm file `docker-compose.serverless.yml`).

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
- Function dùng cổng cố định 62100. Khi khởi động, function nạp model và chạy thử một lần (warm-up, ~15 s, log `CenterPoint warm-up in ... ms`) trước khi nhận request, nên request đầu của người gán không phải chờ; sau đó ~1,3 s / frame cho model (log ghi cả thời gian toàn request và thời gian đọc PCD), 2–4 s tính cả đường qua CVAT (GTX 1050 Ti).
- Model chỉ train trên nuScenes (LiDAR 32 tia, 10 sweep + intensity). Trên dữ liệu / cảm biến khác **chưa được đánh giá**.
- Sau khi khởi động lại máy hoặc Docker Desktop: `powershell -ExecutionPolicy Bypass -File n1-01c\start.ps1` bật lại traefik, CVAT, nuclio và detector (chỉ `docker start` các container đã có, không tạo lại hay đổi phiên bản), rồi chờ tới khi CVAT trả lời và detector đã warm-up, in `READY`. `-All` bật cả các function nuclio khác (SAM, YOLO).
- Gỡ function: `nuctl delete function n101c-centerpoint --platform local`.

---

## 6. Test và đánh giá offline

```powershell
node n1-01c/tests/test_auto_cuboid.mjs
```

Chạy 23 nhóm test (25 trường hợp) thuật toán trên dữ liệu synthetic, không cần CVAT (test 18 là chọn hộp cho review detections, test 19 là ghép hộp detector với cuboid cho U, test 20 là ước lượng chuyển động từ hộp detector, test 21 là lấy hướng theo frame trước, test 22 là cập nhật track từ detector, test 23 là ghép đề xuất Auto (click) với track); kết quả ghi vào `n1-01c/results/synthetic_eval.*`.

Đánh giá trên nuScenes (cần dữ liệu đã chuyển đổi):

```powershell
python n1-01c/tools/nuscenes_prepare.py --root D:/Datasets/nuscenes-mini --version v1.0-mini --out ../data/nuscenes_eval --cvat-frames 10
```
```powershell
node n1-01c/tools/eval_offline.mjs --frames ../data/nuscenes_eval/frames.json --profile nuscenes --frame-step 4 --tag nuscenes_mini
```

Đánh giá review detections (F9) từ output đã lưu của detector (`detect_nuscenes.py`, mini_val): số hộp mỗi frame, tỉ lệ hộp đáng nhận, tỉ lệ vật thể có hộp và chất lượng hộp, theo ngưỡng score; kết quả `n1-01c/results/batch_<tag>.*`:

```powershell
node n1-01c/tools/eval_batch.mjs --frames ../data/nuscenes_eval/frames.json --detections ../data/detector_out/det_minival_s10.json --tag minival_s10
```

So sánh các cách tạo cuboid trên cùng một bộ vật (click mặc định, click + detector, review detections); kết quả `n1-01c/results/compare_<tag>.*`:

```powershell
node n1-01c/tools/eval_compare.mjs --frames ../data/nuscenes_eval/frames.json --detections ../data/detector_out/det_minival_s10.json --tag minival_s10
```

Chọn ngưỡng score cho Review và đo "thêm một lần các hộp ≥ T" (`policy_*.md`):

```
node n1-01c/tools/eval_policy.mjs --frames ../data/nuscenes_eval/frames.json --detections ../data/detector_out/det_minival_s10.json --tag minival_s10
```

Cải thiện detector (F-7, nghiên cứu): `detect_nuscenes.py --tta` chạy model trên 4 bản lật của point cloud (giữ nguyên, lật y, lật x, cả hai; checkpoint được train với các phép lật này), đưa hộp về khung gốc và gộp theo class (score = trung bình 4 lần chạy, hướng đầu / đuôi theo bỏ phiếu). Đo trên mini_val với ngưỡng đang dùng: hộp sai 231 → 186 (−0,56 / frame), hộp trùng pedestrian 69 → 38, yaw pedestrian ≤ 10° 55% → 60%, nhưng vật tìm được 96,9% → 96,3% và thời gian 1,3 → 5,4 s / frame (GTX 1050 Ti). Chưa đưa vào function CVAT. Kết quả: `batch_minival_s10_tta.md`, `policy_minival_s10_tta.md`.

```
docker run --rm --gpus all -v D:/Datasets/nuscenes-mini:/data/nuscenes:ro -v <data>/models:/models:ro -v <repo>/n1-01c/detector:/opt/n101c:ro -v <data>/detector_out:/out n101c/detector:0.1 bash -c "cd /opt/n101c && python detect_nuscenes.py --root /data/nuscenes --ckpt /models/centerpoint_voxel01_nus.pth --sweeps 10 --intensity raw --tta --out /out/det_minival_s10_tta.json"
```

Mang hộp / hướng sang frame kế tiếp (`propagation_*.md`; cần metadata nuScenes để biết instance và ego pose thật khi đo). Chuyển động của cảm biến được ước lượng chỉ từ hộp detector của hai frame (`estimateFrameMotion`, cách CVAT làm vì không có ego pose). Task nuScenes của study lấy frame cách nhau 4–5 key frame (2–2,5 s), nên đo cả `--step 1 / 4 / 5`:

| Khoảng cách frame | Cặp ước lượng được | Sai số dịch chuyển (trung vị / lớn nhất) | Sai số góc lớn nhất | Hộp xe ngược hướng: Review → hướng theo frame trước |
|---|---|---|---|---|
| 1 key frame (0,5 s) | 74 / 79 | 0,07 / 0,72 m | 1,1° | 4,6% → 0% (56 sửa, 0 làm sai) |
| 4 key frame (2 s) | 66 / 73 | 0,09 / 0,35 m | 0,8° | 4,0% → 0% (45 sửa, 0 làm sai) |
| 5 key frame (2,5 s) | 62 / 71 | 0,12 / 0,55 m | 2,2° | 3,8% → 0% (42 sửa, 0 làm sai) |

IoU không đổi (chỉ xoay hướng). Người đi bộ ở 2–2,5 s: 9–14 hộp sửa đúng nhưng 7–9 hộp đúng bị làm ngược, nên không áp dụng. Phạm vi tìm 15 m / 30° bỏ sót 1/3 cặp ở 2 s và có ước lượng sai 3 m, nên dùng 40 m / 60°.

```
cd n1-01c/tools && python nuscenes_tracks.py --root D:/Datasets/nuscenes-mini --version v1.0-mini --frames ../../../data/nuscenes_eval/frames.json --out ../../../data/nuscenes_eval/tracks.json && cd ../..
node n1-01c/tools/eval_propagation.mjs --frames ../data/nuscenes_eval/frames.json --tracks ../data/nuscenes_eval/tracks.json --detections ../data/detector_out/det_minival_s10.json --tag minival_s10
node n1-01c/tools/eval_propagation.mjs --frames ../data/nuscenes_eval/frames.json --tracks ../data/nuscenes_eval/tracks.json --detections ../data/detector_out/det_minival_s10.json --tag minival_s10 --step 4
```

---

### 6.1 Đo người dùng (log thao tác và xuất kết quả)

UI ghi các thao tác sau vào log sự kiện của CVAT (ClickHouse). Chỉ ghi log, không đổi annotation.

| Thao tác | Event (`scope` / `obj_name` / `obj_val`) | Dữ liệu kèm theo |
|---|---|---|
| Click Auto ra đề xuất | `debug:info` / `auto_cuboid_proposal` / `click` | confidence, nguồn (geometric / detector), số điểm, cảnh báo, points |
| Bấm Y, Shift+Y | `debug:info` / `auto_cuboid_proposal` / `turn` | như trên, `quarterTurns` |
| Bấm Esc hoặc rời chế độ khi còn đề xuất | `debug:info` / `auto_cuboid_proposal` / `cancel` | frame |
| Bắt đầu gọi detector | `debug:info` / `auto_cuboid_proposal` / `detecting` | frame (thời gian chờ = tới event `click` kế tiếp) |
| Đặt hộp (Draw thường hoặc Enter ở Auto) | `draw:object` | `duration`, `autoCuboid` (confidence), `points` |
| Review detections: hộp được đề xuất | `debug:info` / `auto_cuboid_proposal` / `batch` | như click, thêm `batchIndex`, `batchTotal` (score trong `detector`) |
| Review detections: Esc (bỏ qua) | `debug:info` / `auto_cuboid_proposal` / `cancel`, `source: batch`, `reason: skipped` | `batchIndex`, `score`, `duration`, `points` |
| Review detections: Enter | `draw:object` | thêm `autoCuboidBatch` (thứ tự hộp) |
| Review detections kết thúc | `debug:info` / `auto_cuboid_proposal` / `batch_done` | `reason` (done, frame_changed, cancelled), `total`, `accepted`, `skipped`, `unseen` |
| Review detections: Shift+Esc (quay lại) | `debug:info` / `auto_cuboid_proposal` / `batch_back` | `label`, `batchIndex`, `score` |
| Review detections: hướng theo frame trước | `debug:info` / `auto_cuboid_proposal` / `heading_from_previous` | `matched`, `turned`, `frame` |
| Hỏi thêm một lần các hộp ≥ 0,8 | `debug:info` / `auto_cuboid_proposal` / `accept_all` hoặc `accept_all_declined` | `count`, `total`, `threshold` |
| U: hộp detector hiện ra / xoay | `debug:info` / `auto_cuboid_proposal` / `replace` hoặc `turn` (`source: replace`) | `obj_id`, `score`, `from`, `points`, `quarterTurns` |
| U: Enter (thay) | `debug:info` / `auto_cuboid_proposal` / `accept`, `source: replace` (và `resize:object` như sửa tay) | `obj_id`, `score`, `quarterTurns`, `duration` |
| U: Esc hoặc huỷ | `debug:info` / `auto_cuboid_proposal` / `cancel`, `source: replace` | `reason` (escape, deselected, frame_changed, object_changed, draw_started) |
| Sửa cuboid trong các view 3D | `drag:object` (chỉ di chuyển) hoặc `resize:object` / `cuboid3d` | `obj_id` = clientID, `kinds` (move / rotate / resize), `from`, `to` |
| Auto (click) Track: Enter thành keyframe của track | `debug:info` / `auto_cuboid_proposal` / `track_keyframe` | `obj_id`, `reason` (selected / overlap), `from`, `to`, `duration` |
| Thời gian làm việc (CVAT, bỏ lúc không thao tác) | `send:working_time` | `working_time` (ms) |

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
- `manifest.json`: commit, ID image UI, phiên bản CVAT, cấu hình máy, có card NVIDIA hay không, thời gian chờ detector, số event theo từng job;
- `sheet.csv`.

**Phân công (từ v2.3):** TV2, TV3 có card NVIDIA làm 3 job (`manual`, `geometric`, `detector`; detector chỉ trên S1 / S3 là scene mini_val). TV4, TV5 không có card làm 2 job (`manual`, `geometric` trên S1 / S3), job S2 không dùng. Ai cũng làm cả `manual` và `geometric` để so trong cùng một người. Bảng đầy đủ trong `STUDY_METHODS` của `study_export.mjs`.

**Tổng hợp (trưởng nhóm):** chép các gói `TVx_<ngày>.zip` và bảng test tool `TVx_tool_test.csv` (mẫu `n1-01c/study/tool_test_template.csv`) vào một thư mục, rồi:

```powershell
node n1-01c/tools/study_analyze.mjs --frames ../data/nuscenes_eval/frames.json --in n1-01c-study-export
```

Cần `frames.json` của `nuscenes_prepare.py` (mục 6). Script giải nén các gói, so cuboid đã lưu với GT nuScenes và ghi `analysis/study_results.md`, `jobs.csv` (mỗi job một dòng), `boxes.csv` (mỗi hộp một dòng). Gói pilot (TV1) không tính, trừ khi thêm `--include-pilot`. Không ghi gì vào CVAT.

| Số đo | Cách tính |
|---|---|
| Thời gian / frame | Tổng `send:working_time` của job (CVAT đo, bỏ lúc không thao tác); kèm thời gian theo sheet |
| Xe cần gán | Xe `car` trong GT, cách cảm biến ≤ 30 m, ≥ 5 điểm LiDAR: S1 15, S2 15, S3 18 xe. Xe 1–4 điểm không bắt buộc |
| Tìm được (recall) | Ghép một-một cuboid đã lưu với hộp GT (BEV IoU ≥ 0,1 hoặc tâm cách ≤ 1,5 m, IoU cao trước) |
| Hộp đạt | BEV IoU ≥ 0,5 và lệch hướng ≤ 30° (tính cả đầu / đuôi) |
| Chất lượng | BEV IoU, 3D IoU, sai số tâm, lệch hướng, sai kích thước của từng hộp; số hộp ngược đầu (> 150°) |
| Hộp thừa | Cuboid không ghép được với hộp GT nào |
| Thao tác | Số click Auto, đề xuất Review, Y, Esc, vẽ tay, sửa (di chuyển / xoay / đổi kích thước), Undo |
| Chờ detector | Từ `detecting` tới đề xuất kế tiếp, trung vị theo job |
| Làm đúng cách được giao | Cảnh báo khi job `manual` có Auto, job `geometric` có detector, job `detector` không gọi detector, job không có Save hoặc không có cuboid |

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
| `STUDY.md`, `study/sheet_template.csv`, `study/tool_test_template.csv` | Hướng dẫn phiên đo người dùng, mẫu sheet ghi giờ, mẫu kết quả test tool |
| `tools/study_export.mjs`, `tools/study_analyze.mjs` | Xuất gói đo của từng người; tổng hợp các gói và bảng test tool thành bảng kết quả |
| `tests/test_auto_cuboid.mjs` | Test thuật toán |
| `tools/` | Chuyển đổi nuScenes, tạo task, mô phỏng LiDAR, đánh giá offline |
| `detector/` | Dockerfile và nuclio function của CenterPoint |
| `test-data/synthetic/` | Task synthetic và GT |
| `start.ps1` | Bật lại CVAT + detector sau khi khởi động máy, chờ tới `READY` (mục 2.3) |
| `results/`, `logs/` | Kết quả đo và log build / đánh giá |

Mã nguồn tính năng: `cvat-canvas3d/src/typescript/autoCuboid.ts`, `pointColors.ts`, `canvas3dView.ts`; `cvat-ui/src/utils/auto-cuboid-*.ts`, `point-color-settings.ts`; `cvat-ui/src/components/annotation-page/standard-workspace/controls-side-bar/auto-cuboid-settings.tsx`.
