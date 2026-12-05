# N1-01C — Click tâm vật thể → Cuboid theo kích thước chuẩn của Class

**Technical Proposal (Phase 1)** · ngày 2026-12-04 · trạng thái: đề xuất, chưa triển khai tại thời điểm viết.

> **Cập nhật 2026-12-05 (sau Phase 2–4):** tài liệu này giữ nguyên nội dung Phase 1. Các điểm đã thay đổi khi triển khai:
> (1) prior `nuscenes` **đã được đo** trên nuScenes v1.0-mini (`n1-01c/tools/nuscenes_prepare.py`, ví dụ Car 4.62 × 1.93 × 1.69 m, n = 7619),
> thay cho giá trị tham khảo ở mục 5.A / A2; (2) script thực tế là `nuscenes_prepare.py` (không phải `compute_nuscenes_priors.py`);
> (3) kết quả, thay đổi thuật toán sau kiểm thử và hạn chế xem `N1-01C_FINAL_REPORT.md`.

---

## 1. Problem understanding

Tạo một cuboid 3D thủ công trong CVAT cần: đặt tâm (X, Y, Z), chỉnh 3 kích thước (L, W, H), xoay yaw, chọn class.
Trong CVAT 3D, công cụ "Draw cuboid" chỉ tạo một hộp **1 × 1 × 1 m, yaw = 0** tại điểm click; mọi thông số còn lại phải chỉnh tay trên 3 view phụ (Top / Side / Front).

Mục tiêu N1-01C: annotator **chọn class → click một điểm trên vật thể → nhận cuboid đề xuất** với:

- tâm suy ra từ cụm điểm của vật thể,
- kích thước lấy từ *dimension prior* của class,
- yaw ước lượng từ phân bố điểm trên mặt phẳng XY,
- mức độ tin cậy được báo rõ; khi dữ liệu không đủ thì **không** giả vờ chính xác.

Annotator vẫn là người xác nhận. Cuboid chỉ được ghi vào annotation của job khi annotator xác nhận, và chỉ lưu lên server khi annotator bấm Save như bình thường.

## 2. Existing CVAT architecture (đã khảo sát)

### 2.1 Môi trường thực tế

| Hạng mục | Kết quả khảo sát | Bằng chứng |
|---|---|---|
| Compose project đang chạy | `cvat`, working dir `C:\Users\bqhuy\LABs\day08\cvat-2.81.0`, file `docker-compose.yml` | label `com.docker.compose.project.working_dir` của container `cvat_ui` |
| Image đang chạy | `cvat/ui:dev`, `cvat/server:dev` (build 2026-11-05) | `docker ps` |
| **Phiên bản thực tế** | **2.82.1** (server `cvat.__version__`, UI `packageVersion.ui`) | `docker exec cvat_server python -c "import cvat; print(cvat.__version__)"`, bundle `cvat-ui.*.min.js` |
| Source khớp image | `D:\AI-Projects\cvat` (git, `develop` @ `713e6183e`, VERSION 2.82.1-alpha). Thư mục `day08\cvat-2.81.0` là **2.81.0**, không khớp image | `cvat/__init__.py`, `cvat-ui/package.json` |
| Quyền ghi | `D:\AI-Projects\cvat` chỉ Administrators được ghi → **không sửa được**. Giải pháp: clone local đúng commit sang `C:\Users\bqhuy\LABs\N1-01C-AutoCuboid\cvat`, nhánh `feature/n1-01c-auto-cuboid` | `icacls` |
| Custom Nuclio functions | `onnx-custom-yolo11n`, `sam2.1-hiera-small`, `sam3-cpu-semantic-segmentation` (2D) | `docker ps -a` |
| Task 3D hiện có | các task 3D dữ liệu nội bộ (bảo mật), có cuboid người gán | bảng `engine_task`, `engine_labeledshape` (chỉ đọc) |
| Dữ liệu nuScenes trên máy | **Không có** | tìm trong `C:\Users\bqhuy\LABs` |
| Sự cố hạ tầng | `traefik` exit 127 do mount `docker.sock` cũ sau khi Docker Desktop khởi động lại; `docker start traefik` khắc phục, không mất dữ liệu | `docker inspect traefik` |

Các file liên quan trong `cvat-canvas3d` và draw popover của `cvat-ui` **giống hệt** giữa 2.81.0 và 2.82.1 (`diff -q`), nên phân tích dưới đây đúng cho bản đang chạy.

### 2.2 Cách CVAT hiện thực 3D annotation

```
cvat-ui (React/Redux)
 ├─ standard3D-workspace/controls-side-bar      → nút Draw cuboid (DrawCuboidControl)
 ├─ draw-shape-popover (container + component)  → chọn label, Shape/Track → canvasInstance.draw({...})
 └─ canvas-wrapper3D.tsx                        → nghe 'canvas.drawn' → new ObjectState → createAnnotationsAsync
cvat-canvas3d (three.js 0.184)
 ├─ canvas3dModel.ts   Mode {IDLE, DRAW, EDIT, ...}, DrawData {enabled, initialState, redraw, shapeType}
 ├─ canvas3dView.ts    4 view (perspective/top/side/front), PCDLoader, Raycaster, xử lý chuột
 └─ cuboid.ts          CuboidModel = THREE.BoxGeometry(1,1,1) + scale/rotation/position
cvat-core / server     ObjectState.points (16 số) → lưu ở engine_labeledshape.points
```

**Luồng vẽ cuboid hiện tại** (`canvas3dView.ts`):

1. `model.draw()` → `UpdateReasons.DRAW` → view tạo `this.cube = new CuboidModel(...)` tên `drawTemplate`.
2. `renderRayCaster()` mỗi frame: ở `Mode.DRAW`, raycast vào `scene.children` (point cloud `THREE.Points`) và đặt template tại `intersection.point`.
3. `dblclick` → đọc `position / scale / rotation` của template → `points = [x,y,z, rx,ry,rz, sx,sy,sz, 0×7]` → `canvas.drawn`.
4. `Ctrl + click` (khi có `initialState`) → `canvas.drawn` với `continue: true` (vẫn ở chế độ vẽ).
5. UI tạo `ObjectState` với `activeLabelID` → annotation nằm trong bộ nhớ client (undo được) → chỉ lên server khi Save.

Trong `Mode.DRAW`, chuột trái **không** xoay camera (`onPerspectiveDrag` chỉ bật ở IDLE / DRAG_CANVAS), nên click trong DRAW là click "sạch".

### 2.3 Coordinate system & data format (đã xác minh, không giả định)

| Quy ước | Giá trị | Bằng chứng |
|---|---|---|
| Trục đứng | **+Z up** | `cameraSettings.*.up = [0, 0, 1]` |
| Đơn vị | đơn vị của file PCD (m với nuScenes và dữ liệu nội bộ) | PCDLoader không scale |
| `points[0..2]` | **tâm hình học** của hộp | `BoxGeometry(1,1,1)` canh giữa, `position` = tâm |
| `points[3..5]` | Euler XYZ (radian) `rotation.x/y/z`; yaw = `points[5]` | handler `dblclick` |
| `points[6..8]` | `scale.x / scale.y / scale.z` = kích thước **toàn phần** | handler `dblclick` |
| L / W / H | **scale.x = Length** (dọc trục +X cục bộ, mũi tên đỏ = hướng đầu xe), scale.y = Width, scale.z = Height | Kiểm tra trên cuboid người gán trong DB (dữ liệu nội bộ, số liệu không đưa vào repo): scale.x là chiều dài lớn nhất với Car/Truck; rx, ry ≈ 0 |

Lưu ý phụ: exporter Datumaro KITTI-raw ghi `w=scale[0], h=scale[1], l=scale[2]` — khác quy ước annotator đang dùng. Tính năng này **không** đổi exporter; chỉ ghi nhận như một rủi ro khi xuất dữ liệu.

nuScenes: `sample_annotation.size = [w, l, h]` (chú ý thứ tự), box ở toạ độ global; phải chuyển về khung LIDAR_TOP (global → ego → sensor) trước khi so sánh với CVAT.

## 3. Proposed solution architecture

Giải pháp **hoàn toàn ở frontend**, không backend, không model ML, không đụng Nuclio:

```mermaid
flowchart LR
  subgraph UI[cvat-ui]
    P[Draw cuboid popover<br/>+ nút 'Auto (click)'<br/>+ ô L/W/H theo class] -->|canvas.draw autoCuboid| C3
    PR[(auto-cuboid-priors.ts<br/>default profiles + localStorage override)] --> P
    W[canvas-wrapper3D<br/>nghe canvas.autocuboid → thông báo] 
  end
  subgraph C3[cvat-canvas3d]
    V[canvas3dView<br/>click → seed point → freeze template] --> A[autoCuboid.ts<br/>thuật toán thuần, không phụ thuộc three]
    A --> V
    V -->|canvas.autocuboid status| W
    V -->|Enter / dblclick → canvas.drawn| W2[ObjectState → createAnnotationsAsync]
  end
```

Nguyên tắc: thuật toán nằm trong **một module thuần** (`autoCuboid.ts`, input: mảng toạ độ + chỉ số điểm hạt giống + prior; output: cuboid + chẩn đoán) để kiểm thử độc lập bằng Node mà không cần trình duyệt.

## 4. Technical implementation details

| File | Loại | Thay đổi |
|---|---|---|
| `cvat-canvas3d/src/typescript/autoCuboid.ts` | mới | ground estimate, region growing, L-shape + PCA yaw, center anchoring, confidence |
| `cvat-canvas3d/src/typescript/canvas3dModel.ts` | sửa nhỏ | thêm field tuỳ chọn `autoCuboid?` vào `DrawData` |
| `cvat-canvas3d/src/typescript/canvas3dView.ts` | sửa có kiểm soát | (a) giữ mảng toạ độ point cloud của perspective; (b) click trong DRAW+auto → chạy thuật toán, freeze template; (c) Enter → xác nhận và tiếp tục; (d) không di chuyển template khi đang freeze; (e) phát `canvas.autocuboid` |
| `cvat-ui/src/utils/auto-cuboid-priors.ts` | mới | bảng prior theo profile, alias tên class, override localStorage |
| `cvat-ui/.../draw-shape-popover` (container + component) | sửa nhỏ | chỉ với 3D cuboid: nút "Auto (click)", hiển thị/sửa L/W/H của class đang chọn |
| `cvat-ui/.../canvas-wrapper3D.tsx` | sửa nhỏ | nghe `canvas.autocuboid` → `antd message` trạng thái |
| `n1-01c/` | mới | tài liệu, script test thuật toán, sinh dữ liệu kiểm thử, đánh giá |

Mọi đường đi mặc định (Draw cuboid thường, paste, redraw, group/merge/split) **không đổi**: nhánh mới chỉ chạy khi `drawData.autoCuboid` có mặt.

Rollback: nhánh git riêng; image UI hiện tại được tag lại `cvat/ui:dev-pre-n101c` trước khi build; quay về bằng retag + `docker compose up -d --no-deps cvat_ui`.

## 5. Proposed algorithms

### A. Class-based dimension prior

Ba khái niệm được tách rõ:

| Khái niệm | Ý nghĩa | Dùng trong công cụ |
|---|---|---|
| **Fixed class prior** | 1 bộ (L, W, H) cố định / class | chế độ mặc định `prior` |
| **Dataset statistics** | trung bình / trung vị và khoảng p5–p95 tính từ GT của dataset | nguồn sinh ra prior + giới hạn cho chế độ `adaptive` |
| **Instance size** | kích thước thật của từng vật (xe tải dài/ngắn khác nhau) | chế độ `adaptive`: nới kích thước theo phần quan sát được, kẹp trong [p5, p95]; annotator chỉnh tay phần còn lại |

Profile prior dự kiến:

- `nuscenes` (**tạm thời, chưa xác minh trên dữ liệu**): giá trị tham khảo từ cấu hình anchor nuScenes phổ biến (mmdetection3d), ví dụ Car ≈ 4.61 × 1.95 × 1.72 m, Truck ≈ 6.74 × 2.46 × 2.73, Pedestrian ≈ 0.73 × 0.66 × 1.75. Bus không có trong bộ anchor đó → giá trị ước lượng, gắn nhãn *unverified*. Sẽ cung cấp script `compute_nuscenes_priors.py` đọc `sample_annotation.json` (`size = [w,l,h]`) để tính mean/median/p5/p95 thật khi có dữ liệu.
- Có thể thêm profile đo từ cuboid người gán của dự án (số liệu của dữ liệu nội bộ không đưa vào repo).

Override: annotator sửa L/W/H ngay trong popover; giá trị lưu `localStorage` theo tên class, không phải sửa code thuật toán. Ghép tên class không phân biệt hoa thường + alias (`vehicle.car` → car, `human.pedestrian.adult` → pedestrian, `person` → pedestrian).

### B. Point cloud localization

1. **Điểm hạt giống**: dùng chính raycaster của CVAT (`THREE.Points`, `intersection.index` = chỉ số đỉnh thật của PCD, không phải điểm nội suy). Lấy các giao cắt trong cửa sổ độ sâu 1 m sau giao cắt gần nhất, chọn điểm có `distanceToRay` nhỏ nhất. Không có giao cắt → **lỗi "không có điểm"**, không tạo cuboid.
2. **Mặt đất cục bộ**: z_ground = phân vị 5% của z trong bán kính R+2 m quanh hạt giống. Loại điểm `z < z_ground + 0.25 m` và `z > z_ground + 1.5·H`. Nếu hạt giống là điểm mặt đất → tìm điểm không phải mặt đất gần nhất (≤ 1 m XY); không có → báo "click vào mặt đất".
3. **Region growing** (Euclidean clustering, lưới băm 3D): bán kính kết nối `eps = clamp(0.45 m, 0.02·range, 1.0 m)` (thưa hơn khi xa). Tăng trưởng bị giới hạn trong bán kính XY `R = đường chéo (L,W) + 0.5 m` quanh hạt giống để tránh "chảy" sang tường / xe bên cạnh.
4. **Kiểm tra cụm**: số điểm < `minPoints` (5) → *insufficient*; phạm vi XY > 1.6× đường chéo prior → *leak* (dính vật khác) → hạ tin cậy.

Hạn chế: vật bị che → chỉ thấy 1 mặt; vật xa → vài điểm; hai xe đỗ sát (< eps) → cụm dính nhau. Các trường hợp này phải hạ tin cậy, không che giấu.

### C. Yaw estimation

- **L-shape fitting (tiêu chí closeness, Zhang et al. 2017)** trên XY: quét θ ∈ [0°, 90°) bước 1°, chiếu điểm lên (e1, e2), tính điểm "closeness" tới 2 cạnh gần nhất của hình chữ nhật; chọn θ tốt nhất. Phù hợp hơn PCA khi LiDAR chỉ thấy hình chữ L (2 mặt xe) — PCA bị kéo lệch về đường chéo.
- **PCA XY** chạy song song làm chẩn đoán: tỉ số trị riêng λ2/λ1 và độ lệch góc với L-shape (mod 90°).
- **Trục Length vs Width**: θ cho hướng mod 90°. Gán trục Length cho trục có phạm vi quan sát dài hơn khi prior có L/W > 1.2; nếu phạm vi 2 trục gần bằng nhau (< 15%) thì dùng tỉ lệ phù hợp nhất với prior.
- **Mơ hồ 180°**: điểm LiDAR tĩnh không cho biết đầu / đuôi xe. Chuẩn hoá yaw về (−90°, 90°] và **báo rõ** "hướng ±180° chưa xác định" — annotator lật bằng công cụ xoay có sẵn. Đánh giá sai số yaw theo cả mod 180° (đối xứng hình học) và mod 360°.
- **Không đáng tin cậy** khi: < 8 điểm; class gần đối xứng (L/W < 1.2, ví dụ Pedestrian) → yaw = 0 kèm cờ *yaw undefined*; λ2/λ1 > 0.7 **và** L-shape / PCA lệch > 20° → *low confidence*.

### D. Cuboid generation

- Khung quay: e1 = (cos yaw, sin yaw) là trục Length, e2 vuông góc.
- **Neo theo mặt thấy được**: với mỗi trục k, nếu phạm vi quan sát < kích thước prior thì neo hộp vào cạnh **gần cảm biến** (gốc toạ độ PCD, sensor origin cấu hình được) và kéo dài ra xa; nếu cảm biến nằm trong khoảng chiếu thì đặt giữa. Đây là cách tránh lỗi "tâm = trung bình điểm" (luôn lệch về phía cảm biến).
- Z: đáy = z_ground (nếu có) hoặc min z cụm; tâm z = đáy + H/2.
- Ghi ra đúng format đã xác minh: `[cx, cy, cz, 0, 0, yaw, L, W, H, 0×7]`.
- Chế độ `adaptive`: L/W/H = max(prior, phạm vi quan sát) kẹp trong [p5, p95] nếu có thống kê.

Độ tin cậy: `high` / `medium` / `low` từ số điểm, cờ leak, độ đồng thuận yaw, việc có mặt đất. Màu template: xanh / vàng / đỏ.

## 6. UI/UX workflow

```mermaid
stateDiagram-v2
  [*] --> ChooseClass: mở popover Draw cuboid
  ChooseClass --> Armed: chọn label (+ xem/sửa L·W·H) → bấm "Auto (click)"
  Armed --> Proposed: click lên vật thể
  Armed --> Armed: click vùng trống → "Không có điểm tại vị trí click"
  Proposed --> Proposed: click điểm khác → ước lượng lại
  Proposed --> Armed: Enter → tạo cuboid, sẵn sàng vật tiếp theo
  Proposed --> [*]: double-click → tạo cuboid và thoát
  Armed --> [*]: Esc → huỷ
  Proposed --> [*]: Esc → huỷ, không tạo gì
```

- Vị trí: popover của nút **Draw cuboid** (thanh công cụ trái, workspace 3D) — nơi annotator đã chọn label. Thêm nút thứ ba **"Auto (click)"** cạnh Shape / Track, và dòng `L × W × H` của class đang chọn.
- Trạng thái hiển thị (antd `message`):
  - *Đang chọn class*: popover hiển thị prior của class (nguồn: profile / override).
  - *Đang xác định vật thể*: template hộp theo kích thước prior đi theo chuột.
  - *Đã tạo đề xuất*: "Car: 128 điểm, yaw 37° (±180°), tin cậy cao — Enter để xác nhận".
  - *Không đủ dữ liệu*: "Chỉ 3 điểm — đặt hộp theo prior, yaw chưa xác định, cần chỉnh tay" (màu đỏ).
  - *Tin cậy thấp*: lý do cụ thể (dính vật khác / không thấy mặt đất / yaw mơ hồ) (màu vàng).
- Chỉnh sửa: sau khi xác nhận, cuboid là object bình thường → chỉnh bằng Top/Side/Front view như mọi cuboid; Ctrl+Z để hoàn tác. Không có auto-save.

## 7. Data flow

```mermaid
sequenceDiagram
  participant A as Annotator
  participant UI as cvat-ui popover
  participant V as canvas3dView
  participant ALG as autoCuboid.ts
  participant W as canvas-wrapper3D
  participant S as cvat-core / server
  A->>UI: chọn label, bấm Auto (click)
  UI->>V: draw({enabled, shapeType:'cuboid', autoCuboid:{dimensions, labelName, mode}})
  A->>V: click
  V->>V: raycast → index điểm hạt giống
  V->>ALG: estimateCuboid(positions, seedIndex, prior, params)
  ALG-->>V: {status, center, yaw, dims, confidence, diagnostics}
  V->>V: đặt & freeze template, đổi màu
  V-->>W: canvas.autocuboid (status) → message
  A->>V: Enter
  V-->>W: canvas.drawn {points, continue:true}
  W->>S: ObjectState → createAnnotationsAsync (bộ nhớ client)
  A->>S: Save (Ctrl+S) — thao tác sẵn có
```

## 8. Testing strategy

1. **Unit test thuật toán (Node)**: biên dịch `autoCuboid.ts` bằng `tsc`/esbuild, chạy trên cảnh tổng hợp (*synthetic*, có GT biết trước): xe ở nhiều yaw, che khuất, thưa, sát nhau, outlier, click vào chỗ trống. Kết quả ghi rõ là **synthetic**.
2. **Kiểm thử thực tế trong CVAT local**: build `cvat/ui:dev` từ nhánh, tạo **task 3D mới** (không đụng task 24/25/28/29), chạy 10 test case trong mục 3.2 của đề bài, Save → reload → so `points` trong DB.
3. **Đánh giá định lượng**:
   - yaw error = `min(|Δ| mod 180°)` (đối xứng) và `|Δ| mod 360°`;
   - dimension error tuyệt đối và tương đối cho L, W, H;
   - center error XY/Z;
   - số thao tác & thời gian: log thao tác chuột/phím trong một phiên đo có ghi lại (baseline: Draw cuboid thường; pilot: Auto). Không công bố số nếu chưa đo.
4. **Dữ liệu GT**:
   - nuScenes v1.0-mini (mục tiêu của đề) — **cần người dùng tải** (yêu cầu đăng ký + đồng ý điều khoản tại nuscenes.org; tôi không được tạo tài khoản thay). Script chuyển `.pcd.bin` → `.pcd` + GT về khung LIDAR_TOP.
   - Tuỳ chọn: cuboid người gán sẵn trên dữ liệu nội bộ làm GT offline — chỉ khi người dùng cho phép, vì dữ liệu có cam kết bảo mật.
5. **Regression**: Draw cuboid thường, paste (Ctrl+V / Ctrl+click), redraw (Shift+N), chỉnh cuboid ở side views, các Nuclio function vẫn `healthy`, số shape của các job 3D cũ không đổi.

## 9. Potential limitations

- Không biết đầu/đuôi (±180°) từ một frame tĩnh.
- Vật bị che nặng, chỉ thấy 1 mặt phẳng → yaw có thể lệch 90° với vật gần vuông; tin cậy hạ.
- Vật sát nhau / sát tường / dưới tán cây → cụm dính; giới hạn bán kính chỉ giảm chứ không loại bỏ.
- Mặt đất dốc mạnh: ước lượng ground cục bộ theo phân vị, không fit mặt phẳng.
- Prior cố định không phản ánh biến thiên lớn (Truck 5–12 m) → chế độ adaptive + chỉnh tay.
- Point cloud chỉ lưu ở dạng parse trên trình duyệt; với > 300k điểm, thời gian truy vấn lân cận cần đo (dùng lưới băm để O(k)).
- Không áp dụng cho track nội suy nhiều frame (chỉ tạo shape/track tại frame hiện tại như Draw thường).

## 10. Implementation roadmap

| Bước | Nội dung | Kiểm chứng |
|---|---|---|
| 1 | `autoCuboid.ts` + test Node trên synthetic | test pass, số liệu synthetic |
| 2 | Hook vào `canvas3dView` / `canvas3dModel` | `tsc` + eslint sạch |
| 3 | Prior config + popover + thông báo trong `cvat-ui` | type-check |
| 4 | Backup image, build `cvat/ui:dev`, recreate riêng `cvat_ui` | UI lên, version 2.82.1 |
| 5 | Tạo task 3D test mới, chạy test case, save/reload | ảnh chụp / số liệu DB |
| 6 | Đánh giá định lượng (synthetic; nuScenes nếu có dữ liệu) | bảng kết quả |
| 7 | Regression + Final report | `N1-01C_FINAL_REPORT.md` |

## 11. Expected deliverables

- Nhánh `feature/n1-01c-auto-cuboid` trong `C:\Users\bqhuy\LABs\N1-01C-AutoCuboid\cvat` với các thay đổi ở mục 4.
- Image `cvat/ui:dev` mới + bản backup `cvat/ui:dev-pre-n101c`.
- `n1-01c/`: proposal, final report, script test thuật toán, script sinh dữ liệu test, script đánh giá, script tính prior nuScenes, log kiểm thử.

## Giả định, rủi ro & quyết định quan trọng (trước khi triển khai)

| # | Nội dung | Loại |
|---|---|---|
| D1 | Sửa trên **bản clone 2.82.1** chứ không phải `day08\cvat-2.81.0` (khác version image đang chạy) hay `D:\AI-Projects\cvat` (không có quyền ghi) | Quyết định |
| D2 | Chỉ rebuild **image UI**; server, DB, Nuclio không đổi | Quyết định |
| D3 | Thuật toán hình học, không ML, không backend | Quyết định |
| D4 | Không auto-save; xác nhận bằng Enter / double-click | Quyết định |
| A1 | Sensor nằm ở gốc toạ độ PCD (đúng với nuScenes LIDAR_TOP và dữ liệu nội bộ); có tham số để đổi | Giả định |
| A2 | Giá trị prior `nuscenes` là tham khảo, chưa xác minh trên dữ liệu | Giả định |
| R1 | Không có dữ liệu nuScenes trên máy → đánh giá định lượng trên nuScenes phụ thuộc người dùng tải dữ liệu | Rủi ro |
| R2 | Build UI image mất ~10–20 phút, cần mạng để tải package yarn | Rủi ro |
| R3 | Sau khi Docker Desktop khởi động lại, `traefik` có thể không lên (đã gặp) | Rủi ro hạ tầng |
