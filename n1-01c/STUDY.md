# N1-01C: hướng dẫn phiên đo người dùng (cho thành viên)

Người gán trong phiên đo: **TV2, TV3, TV4, TV5**. Mỗi người tự chạy CVAT trên máy mình, gán nhãn các frame được giao bằng các cách khác nhau, rồi gửi một file zip về cho trưởng nhóm (TV1).

| Người | Card NVIDIA | Test tool (mục T) | Phiên đo (mục C) | Gửi trưởng nhóm |
|---|---|---|---|---|
| TV2 Nguyễn Xuân Anh | Có | T6 bước 1–8, T7 bước 1, 2, 6 | 3 job: `detector`, `manual`, `geometric` | `TV2_tool_test.csv` + ảnh; ảnh smoke test; `TV2_<ngày>.zip`; video OBS |
| TV3 Nguyễn Bảo Khánh | Có | T6 bước 1–8, T7 bước 1, 2, 6 | 3 job: `geometric`, `manual`, `detector` | như trên, tên TV3 |
| TV4 Nguyễn Sỹ Kiên | Không | T6 bước 8, T7 bước 1–6 | 2 job: `manual`, `geometric` | như trên, tên TV4 |
| TV5 Lê Ngọc Dũng | Không | T6 bước 8, T7 bước 1–6 | 2 job: `geometric`, `manual` | như trên, tên TV5 |

Thứ tự job và job nào dùng cách nào: lệnh `--plan` ở mục C in ra, đừng tự chọn. Log thao tác được CVAT ghi tự động. Bạn chỉ cần làm đúng các bước dưới đây.

TV1 (trưởng nhóm, người viết tool) chỉ chạy pilot với `--member TV1`; gói pilot được đánh dấu `pilot` và không tính vào kết quả.

| Phần | Thời gian (ước lượng) | Khi nào |
|---|---|---|
| A. Cài đặt | 2–4 giờ (phần lớn là chờ build và tải) | N1–N2 |
| B. Smoke test, gửi kết quả kiểm tra | 15 phút | trước 21h N2 |
| C. Phiên đo | khoảng 2 giờ | N3 |
| D. Xuất và gửi gói | 5 phút | ngay sau phiên đo |

Gặp lỗi ở bước nào thì dừng ở bước đó và báo trưởng nhóm, kèm ảnh chụp hoặc output của lệnh.

> **Máy có card NVIDIA hay không?** Kiểm tra trước khi cài (mục A1). Detector (CenterPoint) **chỉ chạy được trên card NVIDIA**: trên máy chỉ có Intel/AMD, nó không chạy kể cả bằng CPU (thư viện sparse convolution của image hiện tại chỉ có bản GPU, đã thử ngày 11/12/2026). Máy không có card vẫn dùng được **chế độ lõi**: vẽ cuboid, **Auto (click)** bằng hình học, phím A/Y/Enter/Esc, Save. Không dùng được: **Review: Shape (Shift+A)**, **Review: Track (Shift+T)**, phím **U**, **Use 3D detector**. Máy không có card: bỏ qua A4 (không build image detector khoảng 15 GB), và trong mục T chỉ làm được bước 8 của T6.

---

## T. Test lại tool bản v2.3 (tag `n101c-v2.3`)

Phần này là **test tool**, làm trước phiên đo. Phiên đo (A–D) dùng cùng tag `n101c-v2.3`. Bản v2.3 thêm: **Auto (click) tạo track** (*Create as: Track*, dùng được cả máy không có card, xem T7 bước 6), chế độ lõi cho máy không có card NVIDIA (thông báo `no 3D detector`), kiểm tra bố cục thư mục nuScenes khi tạo task. Từ v2.2: Review: Track (Shift+T), detector chạy trước cả job và giữ kết quả khi tải lại trang, detector warm-up lúc khởi động, hộp thoại "Add N boxes" nhớ câu trả lời trong job, thông báo ngắn hơn, script `n1-01c/start.ps1`.

**T1. Lấy code.** Đã cài theo mục A:

```powershell
git fetch origin --tags
git checkout n101c-v2.3
```

Đã fetch tag `n101c-v2.3` trước ngày 12/12 thì thêm `--force` vào lệnh fetch (`git fetch origin --tags --force`) rồi checkout lại: tag đã được dời. `git describe --tags` phải in `n101c-v2.3`. Chưa cài: làm mục A.

Làm mới file cấu hình worker (bản v2.3 bắt file này dùng xuống dòng kiểu Linux; bản đã checkout trên Windows còn kiểu CRLF, làm worker CVAT không chạy, task đứng `Queued 0%`):

```powershell
Remove-Item backend_entrypoint.d\cvat.conf
git checkout -- backend_entrypoint.d
```

Rồi chạy `docker ps -a --filter name=cvat_worker`: mọi worker phải `Up`. Thấy `Restarting`: build lại server theo mục E, dòng *Task đứng Queued 0%*. Kiểm tra thuật toán: `node n1-01c/tests/test_auto_cuboid.mjs` phải ra `ALL PASS`, rồi `git checkout n1-01c/results`.

**T2. Build lại UI** (máy đã chạy CVAT 2.83 thì không cần build lại `cvat_server`; còn ở CVAT 2.82 thì build cả `cvat_server cvat_ui` như A3, database tự migrate khi khởi động):

```powershell
docker compose -f docker-compose.yml -f docker-compose.dev.yml build cvat_ui
```

```powershell
docker compose -f docker-compose.yml -f components/serverless/docker-compose.serverless.yml up -d --no-deps cvat_ui
```

Tải lại http://localhost:8080 bằng Ctrl+F5. Trong popover **Draw cuboid** phải có dòng **Create as: Shape / Track** (mới ở v2.3); không thấy là UI cũ, build lại.

**T3. Deploy lại detector** (chỉ máy có card NVIDIA và đã cài detector ở A4; máy không có card bỏ qua T3) (`main.py` đổi): chép đè `n1-01c/detector/nuclio/main.py` và `function-gpu.yaml` vào thư mục deploy (`C:\n101c-deploy`), chạy lại lệnh `nuctl deploy` ở A4 bước 6. Không cần build lại image nền. Kiểm tra: `docker logs nuclio-nuclio-n101c-centerpoint 2>&1 | Select-String "warm-up"` phải có dòng `CenterPoint warm-up in ... ms` (chờ khoảng 1 phút sau deploy).

**T4. Mỗi lần bật máy / Docker:** `powershell -ExecutionPolicy Bypass -File n1-01c\start.ps1`, chờ dòng `READY`. Máy không có detector: script in thêm `no 3D detector deployed: core mode only`, đó là bình thường, không phải lỗi.

**T5. Task để test.** Review: Track cần job nhiều frame, nên tạo thêm một task (không dùng task đo):

```powershell
python n1-01c/tools/make_nuscenes_task.py --root D:/Datasets/nuscenes-mini --out ../nuscenes_task_s10_6cam --per-scene 10 --sweeps 10 --intensity --cameras all --zip-name n101c_nuscenes_mini_s10_6cam_task.zip
```

Tạo task với các label `car`, `truck`, `bus`, `pedestrian`, `barrier`, `traffic_cone`, `bicycle`, `motorcycle` (kiểu Cuboid), **Segment size = 10**, **Chunk size = 1** (Advanced configuration; chunk mặc định làm mở job mất ~15 s).

**T6. Danh sách kiểm tra** (trên task của T5; ghi Đạt / Không đạt, kèm ảnh khi không đạt). **Bước 1–7 cần detector, tức là cần card NVIDIA.** Máy không có card: làm bước 8 và bảng T7, ghi `Không áp dụng` ở bước 1–7.

| # | Thao tác | Kết quả đúng |
|---|---|---|
| 1 | Mở một job, chờ 30 s, bấm **Shift+A** | Hộp thoại "Add N boxes" hiện gần như ngay (không chờ detector) |
| 2 | Chọn **Review all one by one**; Enter, Esc, Shift+Esc, Y vài lần | Dòng trạng thái dạng `Review 3/24 · car 0.80 · 21.7 m · yaw ... — Enter accept · Esc skip · Shift+Esc back · Y turn`; hộp nhận là **CUBOID SHAPE** |
| 3 | Đang review, bấm **F** (frame sau), bấm **Shift+A** **một lần** | Review của frame mới bắt đầu ngay |
| 4 | Ở hộp thoại, tích **Same answer for the other frames of this job**, chọn **Add N boxes**; sang frame sau, Shift+A | Frame sau không hỏi lại, hộp ≥ 0,8 được thêm luôn |
| 5 | Frame 0: **Shift+T**, nhận vài hộp. Sang frame 1: **Shift+T** | Hộp ở frame 0 là **CUBOID TRACK**; frame 1 hiện `Track 1/N · ...  — Enter keyframe · Esc skip · Y turn`; Enter thêm keyframe (ngôi sao) |
| 6 | Chọn một cuboid, bấm **U** | Hộp detector nét đứt; Enter thay, Esc giữ |
| 7 | Tải lại trang (không Save), mở lại job, Shift+A | Không phải chờ detector |
| 8 | Bấm **Save** rồi tải lại | Các hộp đã nhận còn nguyên |

**T7. Máy không có card NVIDIA** (chế độ lõi; máy có card cũng nên làm để so). Bước 3–4 cần `n101c-v2.3` trở lên; với `n101c-v2.2`, Shift+A / U chỉ hiện "running the 3D detector..." rồi báo lỗi `failed`: ghi lại nội dung lỗi đó.

| # | Thao tác | Kết quả đúng |
|---|---|---|
| 1 | Popover **Draw cuboid**: tắt **Use 3D detector**, bấm **Auto (click)**, click 3 xe: một xe gần, một xe xa (> 30 m), một xe ít điểm | Mỗi click ra một hộp nét đứt cùng dòng trạng thái; xe xa / ít điểm có thể ra độ tin cậy `low` |
| 2 | Với một hộp: **Y**, rồi **Enter**; với hộp khác: **Esc** | Y xoay 180°, Enter nhận hộp (**CUBOID SHAPE**), Esc bỏ |
| 3 | Bấm **Shift+A** | Thông báo `Review detections: no 3D detector in this CVAT ...`, không treo, không chờ |
| 4 | Chọn một cuboid, bấm **U** | Thông báo `Snap to detector: no 3D detector in this CVAT ...` |
| 5 | Trang **Models** của CVAT | Không có *N1-01C CenterPoint 3D (nuScenes)* (đúng với máy không có card) |
| 6 | Popover: **Create as: Track**. Frame đầu: **A**, click một xe, Enter. Sang frame kế (phím F): **A**, click lại xe đó, Enter. Nếu hộp của track đã lệch khỏi xe: chọn track trong danh sách bên phải trước, rồi **A** và click | Frame đầu: dòng trạng thái `Enter: new track`, danh sách có **CUBOID TRACK**. Frame kế: `Enter: keyframe of track car ...`, vẫn 1 object, track có keyframe ở frame này. Ctrl+Z gỡ keyframe. Xong: đặt lại **Create as: Shape** |

**Gửi kết quả test:** chép `n1-01c/study/tool_test_template.csv` thành `TVx_tool_test.csv` (ví dụ `TV4_tool_test.csv`), mở bằng Excel và điền:
- cột `member`: mã của bạn (TV2…TV5); cột `gpu`: `co` hoặc `khong`;
- cột `result` mỗi dòng: `Đạt`, `Không đạt` hoặc `Không áp dụng` (cột `applies_to` ghi bước dành cho máy nào: `gpu`, `nogpu`, `all`);
- `Không đạt`: ghi lý do ở `note`, tên file ảnh ở `screenshot`;
- dòng `TIME`: số phút tự bấm giờ để gán xong 1 frame bằng Auto (click), ghi ở cột `minutes`;
- mọi chỗ thấy khó dùng: ghi ở `note` của bước liên quan.

Lưu dạng CSV (giữ tên cột), gửi cùng ảnh lên thư mục Drive của nhóm. Đừng đổi tên bước hay thêm cột: trưởng nhóm gộp các file bằng script.

---

## A. Cài đặt

### A1. Yêu cầu máy

- Windows 10/11 có WSL2 (hoặc Linux). Các lệnh dưới đây viết cho PowerShell; lệnh `nuctl` chạy trong WSL (Ubuntu).
- Card NVIDIA (chỉ cần cho detector, xem ghi chú đầu trang). Kiểm tra máy có card không:

  ```powershell
  Get-CimInstance Win32_VideoController | Select-Object Name
  ```

  Có dòng `NVIDIA ...` thì cài driver mới, rồi kiểm tra Docker Desktop thấy card: `docker run --rm --gpus all nvidia/cuda:11.8.0-base-ubuntu22.04 nvidia-smi` phải in ra tên card. Chỉ thấy Intel / AMD: máy không có card NVIDIA, bỏ qua A4 và báo trưởng nhóm.
- Docker Desktop: Settings → Resources → cấp ít nhất 8 GB RAM; Settings → Resources → WSL integration → bật cho Ubuntu.
- Ổ đĩa: xem mục A7 (khoảng 40 GB trống là đủ an toàn).
- Git, Node.js ≥ 23.6, Python 3 + `numpy` (`pip install numpy`).

### A2. Lấy code đúng phiên bản

```powershell
git clone https://github.com/qhuyyy/cvat-n1-01c-auto-cuboid.git
cd cvat-n1-01c-auto-cuboid
git checkout n101c-v2.3
```

Mọi người phải dùng đúng tag này (phân công phiên đo nằm trong code của tag). **Ai đã cài bằng tag cũ** (`n101c-study-v1.x`, `n101c-v2.x`): làm mục T1 và T2 thay vì cài lại. Không sửa file nào trong repo: script xuất sẽ ghi lại commit, và gói từ code đã sửa (`-dirty`) sẽ không được dùng.

Kiểm tra thuật toán (không cần CVAT):

```powershell
node n1-01c/tests/test_auto_cuboid.mjs
```

Phải ra `ALL PASS`. Lệnh này ghi đè 2 file trong `n1-01c/results/`; chạy xong thì trả lại bằng `git checkout n1-01c/results`.

### A3. Build và chạy CVAT

```powershell
docker compose -f docker-compose.yml -f docker-compose.dev.yml build cvat_server cvat_ui
```

```powershell
docker compose -f docker-compose.yml -f components/serverless/docker-compose.serverless.yml up -d
```

Tạo tài khoản admin (chỉ lần đầu, tự đặt mật khẩu):

```powershell
docker exec -it cvat_server bash -ic "python3 ~/manage.py createsuperuser"
```

Mở http://localhost:8080 và đăng nhập. Kiểm tra worker: `docker ps -a --filter name=cvat_worker` phải thấy mọi `cvat_worker_*` ở trạng thái `Up`; thấy `Restarting` thì đừng tạo task, xem mục E dòng *Task đứng Queued 0%*.

### A4. Cài detector CenterPoint

**Chỉ máy có card NVIDIA.** Trước khi build, chạy lệnh dưới đây; phải in ra tên card. Báo lỗi (`could not select device driver`, `nvidia-smi not found` …) thì **dừng**, không build image 15 GB: máy không chạy được detector.

```powershell
docker run --rm --gpus all nvidia/cuda:11.8.0-base-ubuntu22.04 nvidia-smi
```

1. Build image nền (lâu, khoảng 15 GB):

   ```powershell
   docker build -t n101c/detector:0.1 n1-01c/detector
   ```

2. Tải checkpoint (36 MB) về một thư mục deploy riêng, ví dụ `C:\n101c-deploy`, và **đổi tên thành `centerpoint_voxel01_nus.pth`**:
   `https://download.openmmlab.com/mmdetection3d/v1.0.0_models/centerpoint/centerpoint_01voxel_second_secfpn_circlenms_4x8_cyclic_20e_nus/centerpoint_01voxel_second_secfpn_circlenms_4x8_cyclic_20e_nus_20220810_030004-9061688e.pth`

3. Kiểm tra checkpoint:

   ```powershell
   (Get-FileHash C:\n101c-deploy\centerpoint_voxel01_nus.pth -Algorithm SHA256).Hash
   ```

   Phải đúng: `9061688E5F81ADAE87D28241143E2D33075F68908134264F0DE8C901ACF911D8` (36 021 649 byte).

4. Chép thêm 2 file `n1-01c/detector/nuclio/main.py` và `n1-01c/detector/nuclio/function-gpu.yaml` vào `C:\n101c-deploy`.

5. Cài `nuctl` 1.16.3 trong WSL (Ubuntu), chỉ lần đầu:

   ```bash
   wget https://github.com/nuclio/nuclio/releases/download/1.16.3/nuctl-1.16.3-linux-amd64
   chmod +x nuctl-1.16.3-linux-amd64 && sudo mv nuctl-1.16.3-linux-amd64 /usr/local/bin/nuctl
   ```

6. Deploy, trong WSL:

   ```bash
   cd /mnt/c/n101c-deploy
   nuctl deploy --project-name cvat --path . --file ./function-gpu.yaml --platform local \
     --env CVAT_FUNCTIONS_REDIS_HOST=cvat_redis_ondisk --env CVAT_FUNCTIONS_REDIS_PORT=6666 \
     --platform-config '{"attributes": {"network": "cvat_cvat"}}'
   ```

7. Kiểm tra: trang **Models** của CVAT có *N1-01C CenterPoint 3D (nuScenes)*.

### A5. Dữ liệu nuScenes mini

Đăng ký tài khoản và đồng ý điều khoản tại nuscenes.org (mỗi người tự làm), tải **v1.0-mini** và giải nén, ví dụ vào `D:\Datasets\nuscenes-mini`. Bố cục phải đúng như sau (`samples`, `sweeps`, `v1.0-mini` **nằm ngang hàng**; `maps` có cũng được, script không dùng):

```text
D:\Datasets\nuscenes-mini\
  samples\LIDAR_TOP\...      samples\CAM_FRONT\...
  sweeps\LIDAR_TOP\...
  v1.0-mini\scene.json  sample.json  ...
```

Giải nén bằng tay dễ bị `samples` / `sweeps` rơi vào trong `v1.0-mini`. Script ở A6 kiểm tra bố cục trước (từ `n101c-v2.3`): sai thì in `nuScenes folder layout is wrong` kèm cách sửa (chuyển thư mục nào lên, hoặc `--root` đúng là gì). Bản `n101c-v2.2` chỉ báo `FileNotFoundError`: kiểm tra lại bố cục ở trên.

### A6. Tạo task đo

1. Tạo file zip của task (4 frame cố định, khoảng 25 MB):

   ```powershell
   python n1-01c/tools/make_nuscenes_task.py --root D:/Datasets/nuscenes-mini --out ../n101c_study --study
   ```

   Lệnh phải in `4 frames from 4 scenes -> ...n101c_study_task.zip`.

2. Trong CVAT: **Tasks → + → Create a new task**.
   - Name: `N1-01C study`.
   - Labels: thêm đúng **một** label tên `car`, kiểu **Cuboid**.
   - Select files → My computer → chọn `n101c_study_task.zip`.
   - **Advanced configuration → Segment size = 1** (mỗi job là 1 frame). Không đổi gì khác.
   - **Submit & Open**. Ghi lại **ID của task** (số trên URL, `/tasks/<ID>`).

3. Xem phân công của bạn (thay `TV2` bằng mã của bạn, `5` bằng ID task):

   ```powershell
   node n1-01c/tools/study_export.mjs --plan --member TV2 --task 5
   ```

   Lệnh in ra 4 job theo thứ tự phải làm, kèm cách gán của từng job. Job số 0 là job tập.

### A7. Dung lượng cần có

Đo trên máy trưởng nhóm (Windows, Docker Desktop):

| Thành phần | Dung lượng |
|---|---|
| Image CVAT: server 2,4 GB, ClickHouse 1,2 GB, Grafana, Postgres, nuclio dashboard, traefik, UI … | khoảng 5,8 GB |
| Image detector: nền `n101c/detector:0.1` và function dùng chung lớp | khoảng 15,3 GB |
| nuScenes v1.0-mini (giải nén) | 5,0 GB |
| Task đo (zip) | 25 MB |
| Build cache của Docker khi build UI và server | chưa đo; dọn bằng `docker builder prune` sau khi build xong |

Tổng khoảng 26 GB, chưa tính build cache. Nên còn trống ít nhất 40 GB trước khi bắt đầu. Máy không có card NVIDIA không cài detector: khoảng 11 GB, nên còn trống ít nhất 25 GB.

---

## B. Smoke test (bắt buộc, khoảng 15 phút)

Làm trên **job tập** (job số 0 trong `--plan`). Không đụng vào 3 job đo.

1. Mở job tập. Rê chuột vào biểu tượng hình khối ở thanh trái (**Draw a cuboid**), chọn label `car`.
2. Máy có card NVIDIA: bật **Use 3D detector**; máy không có card: **tắt** **Use 3D detector**. Bấm **Auto (click)**, click vào một xe: phải ra hộp. Có detector thì lần gọi đầu mất 10–25 s (từ v2.2: detector warm-up lúc khởi động, lần gọi đầu chỉ vài giây). Lệnh kiểm tra ở bước 5 không bắt buộc phải có lần gọi detector.
3. Làm đủ các thao tác sau:
   - click Auto vào một xe;
   - bấm **Y** (xoay 180°);
   - bấm **Esc** (huỷ);
   - click Auto lại rồi bấm **Enter** (chấp nhận);
   - trong view **Top**: kéo hộp đi chỗ khác;
   - kéo một cạnh để đổi kích thước;
   - xoay hộp (núm xoay trong Top view).
4. Bấm **Save**, chờ 2 phút.
5. Chạy:

   ```powershell
   node n1-01c/tools/study_export.mjs --check --task 5 --minutes 60
   ```

   Phải ra `SMOKE TEST PASSED`. Nếu báo `MISSING`, làm lại đúng thao tác bị thiếu, Save, chờ 2 phút, chạy lại.
6. Gửi cho trưởng nhóm: ảnh chụp output của lệnh trên. Hộp đã vẽ trong job tập để nguyên, không ảnh hưởng.

---

## C. Phiên đo (khoảng 2 giờ, làm liền một buổi)

Chuẩn bị:
- Mở OBS Studio, quay toàn màn hình trong suốt phiên.
- Mở file `n1-01c/study/sheet_template.csv`, lưu thành bản của bạn (ví dụ `D:\TV2_sheet.csv`) để ghi giờ.
- Tắt các ứng dụng nặng. Không khởi động lại máy hay Docker giữa phiên.
- Máy có card NVIDIA: gọi detector một lần trong job tập để làm nóng.

Làm các job theo **đúng thứ tự** `--plan` in ra:

1. **Job tập (15 phút):** thử cả 3 cách. Không tính vào kết quả.
2. **Các job đo** (3 job với máy có card NVIDIA, 2 job với máy không có card), mỗi job dùng đúng cách được giao:

   | Cách | Làm thế nào |
   |---|---|
   | `manual` | Chỉ dùng **Draw cuboid** thường. Không bấm Auto. |
   | `geometric` | Dùng **Auto (click)**, tắt **Use 3D detector**. Được chỉnh tay hộp sau khi đặt, được vẽ tay nếu Auto không ra được. |
   | `detector` | Dùng **Auto (click)**, bật **Use 3D detector**. Được chỉnh tay và vẽ tay như trên. Được dùng Shift+A (Review) |

   TV4, TV5 (không có card NVIDIA) chỉ có 2 job đo; `--plan` ghi job còn lại là `not used by this member: do not open`, đừng mở job đó. Cả hai cách đều dùng **Create as: Shape** (không tạo track trong phiên đo).

   Nghỉ 5 phút giữa 2 job.

Quy tắc gán (giống nhau cho mọi job):
- Chỉ gán **xe con (car)** nằm trong **bán kính 30 m** quanh xe thu. Bật **Appearance → Point color → Distance from sensor** để dễ thấy khoảng cách.
- Hộp ôm sát các điểm của xe, **đầu hộp (trục +X, màu đỏ) chỉ về đầu xe**. Dùng ảnh camera bên phải để xem đầu xe.
- Gán đến khi bạn thấy job đã xong, giống như làm thật. Không cố chạy nhanh hơn bình thường.
- Không xem đáp án (GT) hay kết quả của người khác.
- Xong job thì bấm **Save**, rồi mới mở job tiếp theo.

Ghi vào sheet cho từng job: giờ bắt đầu, giờ kết thúc (giờ trên đồng hồ máy), và mọi sự cố (detector lỗi, CVAT treo, bị gián đoạn …).

Kết thúc: bấm **Save** ở job cuối, **chờ 2 phút** rồi mới đóng tab.

---

## D. Xuất và gửi gói

```powershell
node n1-01c/tools/study_export.mjs --member TV2 --task 5 --sheet D:\TV2_sheet.csv
```

- Lệnh in số event và số cuboid đã lưu của từng job, rồi ghi file `n1-01c-study-export\TV2_<ngày>.zip`.
- Nếu thấy dòng `WARNING: the working tree has local changes`: báo trưởng nhóm trước khi gửi.
- Gói chỉ chứa log thao tác và các cuboid trên nuScenes mini, không chứa tên, email hay dữ liệu gốc.

Gửi file zip, video OBS và `TVx_tool_test.csv` (mục T) lên thư mục Drive của nhóm (chỉ 5 người có quyền). Không gửi qua kênh công khai.

---

## E. Sự cố thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| Mở localhost:8080 ra `404 page not found` sau khi khởi động lại Docker | `powershell -ExecutionPolicy Bypass -File n1-01c\start.ps1`, chờ dòng `READY` rồi tải lại trang |
| `--check` báo 0 event | `cvat_vector` đang dừng: `docker start cvat_vector`, làm lại thao tác, Save, chờ 2 phút |
| Bật detector nhưng báo lỗi, hộp vẫn ra theo hình học | `docker ps` xem `nuclio-nuclio-n101c-centerpoint` có Up không; nếu không, `docker start nuclio nuclio-nuclio-n101c-centerpoint` |
| Lần gọi detector đầu tiên rất lâu | Bình thường (nạp model), các lần sau khoảng 1–3 s |
| Shift+A / Shift+T / U báo `no 3D detector in this CVAT` | Bình thường trên máy không có card NVIDIA (chế độ lõi). Máy có card: detector chưa deploy hoặc bị xoá, làm lại A4 |
| `make_nuscenes_task.py` báo `nuScenes folder layout is wrong` hoặc `FileNotFoundError` | Sai bố cục thư mục nuScenes, xem A5; làm theo dòng `fix:` script in ra |
| `docker run --gpus all ...` báo `could not select device driver` | Máy không có card NVIDIA hoặc Docker Desktop chưa thấy card: bỏ qua A4, dùng chế độ lõi |
| Build UI báo hết bộ nhớ | Tăng RAM cho Docker Desktop rồi build lại |
| Task đứng `Queued 0%`; `docker ps -a --filter name=cvat_worker` thấy worker `Restarting`; `docker logs cvat_worker_import` báo `Unexpected component` | File `backend_entrypoint.d/cvat.conf` bị xuống dòng kiểu Windows (CRLF) khi build image server. Ở thư mục repo (tag `n101c-v2.3` trở lên): `Remove-Item backend_entrypoint.d\cvat.conf`, `git checkout -- backend_entrypoint.d`, rồi build lại server `docker compose -f docker-compose.yml -f docker-compose.dev.yml build cvat_server` và chạy lại lệnh `up -d` ở A3 (dữ liệu CVAT giữ nguyên). Task đã đứng Queued thì xoá và tạo lại. `start.ps1` báo lỗi này khi khởi động |

---

## Ghi chú cho người phân tích

- Bộ frame: S1 = `scene-0103` frame 6, S2 = `scene-0655` frame 8, S3 = `scene-0916` frame 3, tập = `scene-0757` frame 6 (chỉ số trong lưới 10 frame/scene của `make_nuscenes_task.py`). Xe cần gán theo GT nuScenes (xe `car`, ≤ 30 m tính từ cảm biến LiDAR, ≥ 5 điểm): S1 15, S2 15, S3 18; thêm 1, 0 và 3 xe có 1–4 điểm (đếm lại ngày 11/12/2026 bằng `study_analyze.mjs`).
- Tổng hợp: `node n1-01c/tools/study_analyze.mjs --frames ../data/nuscenes_eval/frames.json --in <thư mục chứa các zip và TVx_tool_test.csv>`; định nghĩa các số đo ở README mục 6.1.
- Phân công v2.3: S1 có `detector` (TV2), `manual` (TV3, TV5), `geometric` (TV4); S2 có `manual` (TV2), `geometric` (TV3); S3 có `detector` (TV3), `manual` (TV4), `geometric` (TV2, TV5). Cách `detector` chỉ có 2 người: báo theo từng người, không gộp thành kết luận chung.
- `scene-0103` và `scene-0916` thuộc *mini_val*: detector chưa thấy khi train. `scene-0655` thuộc *mini_train*, detector đã thấy khi train, từ v2.3 không ai dùng cách `detector` trên S2.
- Phân công cách gán theo người nằm trong `STUDY_METHODS` của `n1-01c/tools/study_export.mjs` (v2.3 đổi so với bảng mục 3.4 của kế hoạch vì TV4, TV5 không có card NVIDIA).
