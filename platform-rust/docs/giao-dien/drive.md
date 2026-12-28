# Giao diện `drive` — Tài liệu : đối chiếu cũ ↔ `/ui` ↔ API

> Tệp cũ: public/js/modules/drive.js (1006 dòng) · Tệp mới: platform-rust/web/src/views/DriveView.vue (707 dòng) + views/drive/ (11 tệp .vue ≈ 1600 dòng: DriveDocEditor, DriveFileDrawer, DriveMoveModal, DriveNameModal, DriveQuotaBar, DriveQuotaModal, DriveShareModal, DriveStatsModal, DriveTextEditor, DriveTree, DriveVersionModal + 3 tệp trợ giúp driveUtils.js, useSoftLock.js, docHtml.js) + api/drive.js · Ngày lập: 25/12/2026 · chấm lại 25/12/2026 trên nhánh `main`

## 1. Tóm tắt

- Số chức năng (dòng bảng mục 2): 88 · `/ui` đã Có: 88 · Một phần: 0 · Thiếu: 0 → mức phủ ≈ **100,0%** (Có = 1, Một phần = 0,5) — chấm lại 26/12/2026 00:49
- **Đây là phân hệ đã dựng lại gần như trọn vẹn.** Toàn bộ 7 không gian (của tôi / phòng / chung cơ quan / được chia sẻ / yêu thích / gần đây / thùng rác), cây thư mục, tải lên kéo thả nhiều tệp theo lô, phiên bản tệp, chia sẻ (trực tiếp + kế thừa), di chuyển / sao chép cây, thùng rác, hạn mức dung lượng (người dùng + quản trị), trình soạn thảo có định dạng kèm khóa mềm, sửa trực tiếp `.txt/.md/.csv` — đều đã có trong `/ui`.
- **Bản mới còn hơn bản cũ ở vài điểm**: ngăn **Chi tiết thư mục**, nút **Mở khóa** khi tự mình đang giữ khóa, **Chép văn bản thuần** từ tài liệu soạn thảo, **Xuất Word kèm/không kèm tiêu đề**, cảnh báo **rời trang khi chưa lưu**, hỏi lại trước khi **bỏ phần chưa lưu** lúc "Thử sửa lại", chọn vị trí đích có **tìm kiếm bỏ dấu**, ba ô số dung lượng ở đầu trang, phân trang bảng hạn mức.
- Đợt 26/12/2026 đã làm nốt các dòng 6, 37, 78, 85, 87; mục 2 không còn dòng Một phần / Thiếu.
- **Đổi lược đồ địa chỉ**: bản mới dùng tham số truy vấn `?doc=`, `?text=`, `?file=`, `?folder=` trên cùng một tuyến `/drive`, thay cho tuyến cũ `#/drive/doc/:id`, `#/drive/text/:id`. Hàm `link_of` của máy chủ đã trả đúng kiểu mới (`/drive?folder=..&file=..`), nhưng **liên kết cũ đã lưu trong thông báo / bài viết sẽ không mở được** — cần chuyển hướng tương thích.
- Thiếu rõ nhất so với thiết kế kiểu Lark: **mạch nối Drive → Ký điện tử** (gửi trình ký, huy hiệu khóa trình ký, liên kết hồ sơ ký) — phần này máy chủ cũng chưa có tuyến.
- Theo `docs/song-song/doi-chieu-base-C-office.md`, toàn bộ nhóm chức năng Base Drive đều đã **Native** ở Rust (~95%); không còn khoảng trống phía máy chủ.

## 2. Bảng chức năng (theo giao diện cũ)

### A. Khung trang & điều hướng không gian

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 1 | Đầu trang | Tiêu đề, mô tả; cụm nút **Dung lượng**, **Hạn mức**, **Tạo thư mục**, **Tài liệu soạn thảo**, **Tải lên** | — | **Có** | Nút Hạn mức chỉ hiện khi `quota.can_manage` (quyền `drive.quota.manage`); ba nút tạo/tải chỉ khi `can_add`. Bản mới đổi tiêu đề thành "Kho tệp & Tài liệu" — nên thống nhất lại là **Tài liệu**. |
| 2 | Tab | 7 không gian: **Tài liệu của tôi · Tài liệu phòng · Tài liệu chung cơ quan · Được chia sẻ với tôi · Yêu thích · Gần đây · Thùng rác** | GET /api/drive/list?space= | **Có** | `space` hợp lệ: `my, dept, org, shared, favorites, recent, trash`. Tab Phòng ẩn khi `spaces.depts` rỗng. Máy chủ trả `tab` riêng với `space` (vào thư mục qua chia sẻ thì `tab = shared`). |
| 3 | Nạp khung | Danh sách phòng người dùng được xem + phòng mặc định | GET /api/drive/spaces | **Có** | Trả `{ depts[{ id, name, level, mine }], default_dept, org_manage }`. |
| 4 | Bộ lọc | Ô chọn **phòng** khi được xem nhiều phòng | GET /api/drive/list?space=dept&dept= | **Có** | Chỉ hiện ở gốc tab Phòng và khi `depts.length > 1`; nhãn "(phòng tôi)" theo `mine`. Không thuộc phòng nào → máy chủ trả 400. |
| 5 | Bộ lọc | **Tìm** theo tên thư mục / tên + mô tả tệp, trong phạm vi được xem | GET /api/drive/search?q= | **Có** | Máy chủ bỏ dấu khi so khớp, trả tối đa 200 mục kèm `location` và `link`. Giao diện chờ 350 ms rồi mới gọi. |
| 6 | Bộ lọc | Nút **Xóa tìm kiếm** riêng, kèm tiêu đề "Kết quả tìm kiếm … (N)" | — | **Có** (dòng "Kết quả tìm kiếm … (N)" và nút Xóa tìm kiếm) | Chấm lại 26/12/2026 00:49: dòng "Kết quả tìm kiếm … (N)" và nút Xóa tìm kiếm. Đã bấm thử trên bản mẫu. |
| 7 | Bộ lọc | Nút **Tải lại** danh sách | GET /api/drive/list | **Có** | Mới thêm (bản cũ tải lại bằng cách ghi lại địa chỉ). |
| 8 | Đầu trang | Ba ô số: **Mục đang hiển thị**, **Tài liệu của tôi**, **Phòng tôi** (đã dùng + % hạn mức) | GET /api/drive/quota | **Có** | Mới thêm. Dùng `quota.user` và `quota.depts[].mine`. |
| 9 | Hạn mức | **Thanh hạn mức của vị trí đang xem** (đã dùng / tổng, đổi màu ≥ 80%, ≥ 95%) | GET /api/drive/quota | **Có** | Chỉ xác định được với `space=my` của chính mình (`folder.owner_id` = mình) và `space=dept`; Tài liệu chung không giới hạn. |
| 10 | Nhắc nhở | Dòng "bạn chỉ có quyền xem" ở Tài liệu chung; dòng "thùng rác tự xóa sau N ngày" | GET /api/drive/list?space=trash | **Có** | Theo `can_add` + `spaces.org_manage`; `trash_days` (mặc định 30). |
| 11 | Điều hướng | Tab, phòng, thư mục, từ khóa, tệp/tài liệu đang mở đều nằm trên **địa chỉ** | — | **Có** | `?space=&dept=&folder=&q=&file=&doc=&text=`. **Khác bản cũ** (`#/drive/doc/:id`, `#/drive/text/:id`) → cần chuyển hướng tương thích cho liên kết đã phát trong thông báo. |

### B. Đường dẫn, cây thư mục và bảng danh sách

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 12 | Đường dẫn | Gốc → từng cấp thư mục, bấm để nhảy | GET /api/drive/list?folder= | **Có** | `crumbs[{ id, name }]`. Vào qua chia sẻ (`space_level < 1`) thì máy chủ **cắt bớt** phần cha người dùng không được xem. |
| 13 | Đường dẫn | Huy hiệu **mức quyền** tại thư mục đang mở | GET /api/drive/list?folder= | **Có** | `level`: 0 Không có quyền · 1 Chỉ xem · 2 Xem, thêm mới · 3 Chỉnh sửa · 4 Quản lý. |
| 14 | Đường dẫn | Nút **Yêu thích**, **Liên kết**, **Chi tiết**, **Chia sẻ** cho thư mục đang mở | POST /api/drive/favorites · GET /api/drive/folders/{id} | **Có** | Chia sẻ hiện theo `folder.can.manage`. Nút "Chi tiết" là mới. |
| 15 | Đường dẫn | **Mô tả thư mục** hiện ngay dưới đường dẫn | GET /api/drive/list?folder= | **Có** | |
| 16 | Cây thư mục | Khung **Cây thư mục** bên phải: chỉ mở nhánh chứa thư mục đang xem, hiện số thư mục con khi nhánh đóng | GET /api/drive/tree?space=&dept= | **Có** | Chỉ hiện ở 3 tab duyệt (`my`, `dept`, `org`). Trả `[{ id, parent_id, name }]` sắp theo tên. |
| 17 | Bảng | **Bộ cột đổi theo tab**: duyệt / được chia sẻ / yêu thích / gần đây / thùng rác / kết quả tìm | GET /api/drive/list | **Có** | Duyệt: Tên · Người tạo · Cập nhật · Kích thước. Tìm kiếm: Tên · Quyền · Cập nhật · Kích thước. |
| 18 | Bảng | Ô **Tên**: biểu tượng theo loại, nhãn **Soạn thảo**, nhãn **vN**, dấu **sao**, dấu **đang chia sẻ**, mô tả, vị trí | GET /api/drive/list | **Có** | `type` (folder/file), `kind` (`doc`/`file`), `version`, `favorite`, `shared`, `description`, `location`. Thư mục hiện "N mục" (`item_count`), tệp hiện dung lượng. |
| 19 | Bảng | Cột riêng: **thùng rác** (vị trí gốc, người xóa, thời gian xóa, tự xóa sau) và **được chia sẻ** (người chia sẻ + "(qua phòng)", quyền, ngày chia sẻ) | GET /api/drive/list?space=trash\|shared | **Có** | `deleted_by_name`, `deleted_at`, `days_left` (≤ 3 ngày thì đỏ); `shared_by_name`, `share_target`, `shared_at`. |
| 20 | Bảng | Cột thời điểm cho **Gần đây** (`viewed_at`) và **Yêu thích** (`favorited_at`); Gần đây sắp theo lượt xem mới nhất | GET /api/drive/list?space=recent\|favorites | **Có** | Lượt xem ghi tự động khi mở thư mục / chi tiết tệp / tài liệu (`touch_recent`). |
| 21 | Bảng | **Chọn nhiều** + chọn tất cả; thanh thao tác hàng loạt (Sao chép · Di chuyển · Xóa; ở thùng rác: Khôi phục · Xóa vĩnh viễn) | — | **Có** | Nút Di chuyển/Xóa chỉ hiện khi **mọi** mục đã chọn có `can.edit`; Khôi phục/Xóa vĩnh viễn theo `can.restore` / `can.purge`; không đủ thì hiện dòng giải thích. |
| 22 | Bảng | Bấm dòng để mở: thư mục → vào trong, tài liệu soạn thảo → trình soạn, tệp → ngăn chi tiết | — | **Có** | Ở thùng rác chỉ mở chi tiết tệp (không vào thư mục đã xóa — máy chủ trả 404). |
| 23 | Bảng | Thông điệp **rỗng riêng theo tab**; màn báo lỗi khi 403 / 404 | — | **Có** | `StateView` phân biệt `forbidden` / `not-found` / `error`, có nút thử lại. |

### C. Tải lên và tạo mới

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 24 | Tải lên | **Kéo thả nhiều tệp** vào vùng danh sách, hoặc bấm chọn tệp (nhiều tệp) | POST /api/files (Node proxy) → POST /api/drive/files | **Có** | Hai bước: tải lên kho tệp lõi lấy `file_ids[]`, rồi gắn vào vị trí `{ folder_id, space, dept_id, file_ids[] }`. |
| 25 | Tải lên | Tải **theo lô 10 tệp**, hiện tiến độ "Đang tải lên x/N tệp…", báo số tệp đã xong khi lỗi giữa chừng | POST /api/drive/files | **Có** | |
| 26 | Tải lên | **Kiểm hạn mức trước khi tải**: báo còn trống bao nhiêu / cần bao nhiêu, gợi ý dọn thùng rác hoặc xin nâng hạn mức | GET /api/drive/quota | **Có** | Chỉ kiểm được khi biết hạn mức đích (mục 9); nơi khác do máy chủ chặn. |
| 27 | Tải lên | Chặn tải khi không có quyền thêm ở vị trí hiện tại | — | **Có** | `can_add` = `level ≥ 2`. |
| 28 | Tạo mới | **Tạo thư mục** (hỏi tên) | POST /api/drive/folders | **Có** | `{ name, parent_id, space, dept_id }`; máy chủ tự thêm hậu tố khi trùng tên. |
| 29 | Tạo mới | **Tạo tài liệu soạn thảo** rồi mở thẳng trình soạn | POST /api/drive/docs | **Có** | `{ name, folder_id, space, dept_id }` → `{ id }`, chuyển sang `?doc={id}`. |

### D. Menu thao tác trên từng mục (nút ⋯)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 30 | Menu | **Mở thư mục** | — | **Có** | |
| 31 | Menu | **Mở trình soạn thảo / Xem tài liệu** (tài liệu soạn thảo) | — | **Có** | Nhãn đổi theo `can.edit`. |
| 32 | Menu | **Sửa trực tiếp / Xem nội dung** (tệp văn bản) | GET /api/drive/files/{id}/text | **Có** | Điều kiện: đuôi `.txt/.md/.csv` và kích thước ≤ 2 MB. |
| 33 | Menu | **Xem trước**: ảnh mở trong hộp thoại, pdf / text / mp4 / mp3 mở tab mới | GET /api/files/{fid}?inline=1 (Node proxy) | **Có** | `IMG_MIME` = png/jpeg/gif/webp/bmp. Định dạng khác: không có mục Xem trước. |
| 34 | Menu | **Tải xuống** / **Xuất Word (.docx)** | GET /api/files/{fid} (Node proxy) · GET /api/drive/docs/{id}/export | **Có** | Tài liệu soạn thảo xuất `.docx` do Rust dựng. |
| 35 | Menu | **Chi tiết và lịch sử phiên bản** | GET /api/drive/files/{id} · GET /api/drive/folders/{id} | **Có** | |
| 36 | Menu | Bật/tắt **Yêu thích** | POST /api/drive/favorites `{ item_type, item_id, favorite }` | **Có** | Trả `{ favorite }`. |
| 37 | Menu | **Sao chép liên kết nội bộ** | — | **Có** (sao chép liên kết của tệp trỏ tới đúng thư mục chứa (`folder_link`)) | Chấm lại 26/12/2026 00:49: sao chép liên kết của tệp trỏ tới đúng thư mục chứa (`folder_link`). Đã bấm thử trên bản mẫu. |
| 38 | Menu | **Tải phiên bản mới…** (chọn 1 tệp + ghi chú thay đổi) | POST /api/files (Node proxy) → POST /api/drive/files/{id}/versions `{ file_id, note }` | **Có** | Chỉ với tệp thường có `can.edit`; trả `{ version }`. |
| 39 | Menu | **Đổi tên** và **Sửa mô tả** | PUT /api/drive/files/{id} · PUT /api/drive/folders/{id} `{ name }` / `{ description }` | **Có** | Tên ≤ 255, mô tả ≤ 2000 ký tự; trùng tên trong cùng vị trí → máy chủ trả 409. |
| 40 | Menu | **Di chuyển…** | POST /api/drive/move | **Có** | Theo `can.edit`. |
| 41 | Menu | **Sao chép tới…** | POST /api/drive/copy | **Có** | Không cần `can.edit` (bản sao do mình tạo). |
| 42 | Menu | **Chia sẻ…** | GET/POST /api/drive/shares | **Có** | Chỉ khi `can.manage` (level 4). |
| 43 | Menu | **Xóa (vào thùng rác)** có hỏi lại, nêu rõ khôi phục được trong 30 ngày | POST /api/drive/trash `{ items[{type,id}] }` | **Có** | Theo `can.edit`. |

### E. Ngăn chi tiết tệp / thư mục

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 44 | Chi tiết | Mở **chi tiết tệp** theo `?file=` trên địa chỉ (thông báo, tìm kiếm toàn cục dẫn vào) | GET /api/drive/files/{id} | **Có** | Tệp trong thùng rác mà chỉ có quyền xem → 403 kèm thông điệp riêng. |
| 45 | Chi tiết | **Chi tiết thư mục** (vị trí, số mục bên trong, người tạo, mô tả, quyền) | GET /api/drive/folders/{id} | **Có** (`DriveFileDrawer.vue`; `folder_get` đã trả `favorite`) | Mới thêm. |
| 46 | Chi tiết | Dải huy hiệu: **đang ở thùng rác**, **ai đang sửa (khóa đến hh:mm)**, **bạn đang giữ khóa**, **tài liệu soạn thảo**, **đang được chia sẻ**, **yêu thích** | GET /api/drive/files/{id} | **Có** | `trashed`, `lock{ user_id, user_name, expires_at, mine }`, `kind`, `shared`, `favorite`. |
| 47 | Chi tiết | **Ảnh xem trước** trong ngăn + khối thông tin (vị trí, loại/MIME, kích thước, phiên bản hiện hành, người tạo, cập nhật lần cuối, mô tả, quyền của bạn) | GET /api/drive/files/{id} | **Có** | `location`, `mime`, `size`, `version`, `created_by_name`, `updated_by_name`, `level`. |
| 48 | Chi tiết | **Lịch sử phiên bản**: số hiệu, tên tệp tải lên / ghi chú, người lưu, thời gian, kích thước; **tải từng phiên bản**; **khôi phục** phiên bản cũ (có hỏi lại) | GET /api/drive/files/{id} → `versions[]` · POST /api/drive/files/{id}/versions/{vid}/restore | **Có** | Tệp thường lấy từ `drive_versions`, tài liệu soạn thảo từ `drive_doc_versions` (không tải/khôi phục trong ngăn — làm trong trình soạn). |
| 49 | Chi tiết | Cụm nút chân ngăn: Chia sẻ · Yêu thích · Liên kết · Đổi tên · Sửa mô tả · **Mở khóa** · Tải phiên bản mới · Sửa trực tiếp · Mở trình soạn · Xem trước · Tải xuống / Xuất Word | POST /api/drive/files/{id}/unlock | **Có** | Ẩn/hiện theo `can.manage`, `can.edit`, `text_editable`, `kind`, `lock.mine`. Nút **Mở khóa** là mới (tự nhả khóa mình đang giữ ở máy khác). Mục trong thùng rác không hiện cụm nút. |
| 50 | Chi tiết | **Xem trước PDF ngay trong ngăn** (không phải mở tab mới) | — | **Có** (`<iframe>` `/api/files/{id}?inline=1` trong `DriveFileDrawer.vue`) | Thiết kế Lark đặt khung xem PDF ở ngăn bên phải. |

### F. Chia sẻ

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 51 | Chia sẻ | Danh sách **đang được chia sẻ**: chia sẻ trực tiếp (ai, người đặt, thời gian) và **kế thừa** (ghi rõ từ thư mục nào) | GET /api/drive/shares?item_type=&item_id= | **Có** | `{ item{ name, owner_id }, direct[{ id, target_type, target_id, target_name, permission, created_by_name, created_at }], inherited[{ …, from_folder_name }] }`. |
| 52 | Chia sẻ | **Thêm chia sẻ** cho nhiều người dùng và/hoặc nhiều phòng, chọn quyền **Xem** / **Chỉnh sửa** | POST /api/drive/shares `{ item_type, item_id, user_ids[], dept_ids[], permission }` | **Có** | Trả `{ count }`; người được chia sẻ nhận thông báo. Danh bạ qua `GET /api/directory/users` (Node proxy). |
| 53 | Chia sẻ | **Đổi quyền** của một dòng chia sẻ | PUT /api/drive/shares/{sid} `{ permission }` | **Có** | |
| 54 | Chia sẻ | **Ngừng chia sẻ** (có hỏi lại, nêu tên người/phòng) | DELETE /api/drive/shares/{sid} | **Có** | |
| 55 | Chia sẻ | Loại trừ **chính mình và chủ sở hữu** khỏi ô chọn người; đoạn giải thích ý nghĩa hai mức quyền và việc chia sẻ thư mục áp cho toàn bộ bên trong | — | **Có** | `excludeIds` lấy từ phiên hiện tại + `item.owner_id` (mới so với bản cũ). |

### G. Di chuyển và sao chép

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 56 | Di chuyển | Lấy danh sách **vị trí đích được phép** (đường dẫn đầy đủ) | GET /api/drive/targets | **Có** | `[{ key, label, space, dept_id, folder_id }]`; rỗng thì hiện trạng thái "không có vị trí nào bạn được phép chuyển tới". |
| 57 | Di chuyển | Ô chọn đích có **tìm kiếm bỏ dấu** | — | **Có** | Mới (bản cũ là ô chọn phẳng). |
| 58 | Di chuyển | **Di chuyển** nhiều mục; nhắc rằng chuyển sang không gian khác cần quyền quản lý | POST /api/drive/move `{ items[], folder_id, space, dept_id }` | **Có** | Trả `{ moved }`; bằng 0 thì báo "Tài liệu đã ở vị trí này". |
| 59 | Sao chép | **Sao chép** nhiều mục, thư mục thì gồm cả cây con (bản hiện hành); nhắc dung lượng tính vào hạn mức nơi nhận | POST /api/drive/copy `{ items[], folder_id, space, dept_id }` | **Có** | Trả `{ folders, files }`. Bản sao không mang theo chia sẻ cũ. |

### H. Thùng rác

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 60 | Thùng rác | **Khôi phục** một mục hoặc nhiều mục đã chọn | POST /api/drive/restore `{ items[] }` | **Có** | Theo `can.restore`; trả `{ count }`. |
| 61 | Thùng rác | **Xóa vĩnh viễn** (hỏi lại, nêu rõ gồm toàn bộ nội dung bên trong và mọi phiên bản, không hoàn tác được) | POST /api/drive/purge `{ items[] }` | **Có** | Theo `can.purge`; tệp đang trình ký bị khóa xóa kể cả quản trị (kiểm ở lõi). |
| 62 | Thùng rác | **Dọn sạch thùng rác** (mọi mục mình có quyền xóa) | POST /api/drive/purge `{ all: true }` | **Có** | Nút chỉ hiện khi có ít nhất một dòng `can.purge`. |

### I. Tài liệu soạn thảo (`/drive?doc=:id`)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 63 | Trình soạn | Mở tài liệu: tên, vị trí, nội dung, trạng thái lưu, phiên bản | GET /api/drive/docs/{id} | **Có** | `{ html, rev, saved_at, saved_by_name, version, lock, location, folder_link, lock_minutes, favorite, can{} }`. |
| 64 | Trình soạn | **Thanh công cụ**: kiểu đoạn (đoạn văn, Tiêu đề 1–4, trích dẫn, định dạng sẵn), đậm / nghiêng / gạch chân / gạch ngang, **chỉ số trên – dưới**, danh sách chấm / số, kẻ ngang, xóa định dạng, hoàn tác / làm lại | — | **Có** | Nhiều hơn bản cũ (thêm H4, `pre`, chỉ số trên/dưới). Thanh công cụ ẩn khi ở chế độ chỉ đọc. |
| 65 | Trình soạn | **Chèn bảng** (số dòng ≤ 50, số cột ≤ 12, tùy chọn dòng đầu là tiêu đề) và **chèn / bỏ liên kết** có kiểm địa chỉ an toàn | — | **Có** | Chỉ chấp nhận `http`, `https`, `mailto`, `tel` hoặc đường dẫn nội bộ. |
| 66 | Trình soạn | **Dán chỉ lấy chữ thuần**; chặn thả tệp vào vùng soạn; **Ctrl + nhấp** mở liên kết khi đang sửa | — | **Có** | HTML được làm sạch hai lớp: danh sách trắng ở giao diện (`sanitizeHtml`) khớp danh sách trắng `mod html` của `drive.rs`. |
| 67 | Trình soạn | **Tự lưu** sau 1,5 giây ngừng gõ; dòng trạng thái Chỉ đọc / Đang lưu / Có thay đổi chưa lưu / Đã lưu hh:mm | PUT /api/drive/docs/{id}/content `{ html, rev }` | **Có** | Trả `{ rev, saved_at, version, sanitized }`; chỉ thay nội dung bằng bản đã làm sạch khi con trỏ không nằm trong vùng soạn. 413 (quá dài) hiện thông báo riêng. |
| 68 | Trình soạn | **Xung đột (409)** → chuyển chỉ đọc + dải cảnh báo ai đang sửa + nút **Thử sửa lại** | PUT /api/drive/docs/{id}/content | **Có** | Bản mới còn **hỏi lại trước khi bỏ phần chưa lưu** khi nạp bản mới từ máy chủ. |
| 69 | Trình soạn | **Khóa mềm**: xin khóa khi mở, gia hạn mỗi 60 giây khi tab đang hiển thị, lưu nốt rồi nhả khóa khi rời trang (gửi kiểu `keepalive` lúc đóng tab) | POST /api/drive/files/{id}/lock · POST /api/drive/files/{id}/unlock | **Có** | Khóa tự hết hạn sau `lock_minutes` (cấu hình `drive.lock_minutes`, 1–60 phút, mặc định 3). Chỉ mất khóa khi máy chủ trả 409/403; lỗi mạng thì thử lại nhịp sau. |
| 70 | Trình soạn | Cảnh báo của trình duyệt khi **rời trang lúc còn thay đổi chưa lưu**; khi lưu lỗi có nút **Lưu lại** | — | **Có** | Mới thêm. |
| 71 | Trình soạn | **Đổi tên** tài liệu | PUT /api/drive/files/{id} `{ name }` | **Có** | Theo `can.edit`. |
| 72 | Trình soạn | **Lưu phiên bản** kèm ghi chú | POST /api/drive/docs/{id}/versions `{ note }` | **Có** | Trả `{ version }`. Tự lưu không tạo phiên bản. |
| 73 | Trình soạn | **Lịch sử phiên bản**: danh sách (ghi chú, người lưu, thời gian, kích thước), **Xem** nội dung một phiên bản, **Khôi phục** | GET /api/drive/docs/{id}/versions · GET /api/drive/docs/{id}/versions/{vid} · POST /api/drive/docs/{id}/versions/{vid}/restore | **Có** | Khôi phục chỉ hiện khi `can.edit` và đang giữ khóa; nội dung hiện hành vẫn được giữ trong lịch sử. |
| 74 | Trình soạn | **In** bản A4 (quốc hiệu/định dạng in riêng, Times New Roman 13pt) | — (cửa sổ in của trình duyệt) | **Có** | Báo khi trình duyệt chặn cửa sổ bật lên. |
| 75 | Trình soạn | **Xuất Word**: *Chỉ nội dung* hoặc *Kèm tên tài liệu làm tiêu đề* | GET /api/drive/docs/{id}/export?title=1 | **Có** | Lựa chọn tiêu đề là mới; tên tệp do máy chủ đặt (`Content-Disposition`). |
| 76 | Trình soạn | **Chép văn bản thuần** vào bộ nhớ tạm | GET /api/drive/docs/{id}/text | **Có** | Mới thêm (bản cũ không dùng tuyến này). |
| 77 | Trình soạn | **Yêu thích** và **Sao chép liên kết** ngay trong trình soạn | POST /api/drive/favorites | **Có** | |
| 78 | Trình soạn | **Quay về thư mục chứa** bằng đường dẫn bấm được | GET /api/drive/docs/{id} → `folder_link` | **Có** (đường dẫn về thư mục chứa trên trình soạn) | Chấm lại 26/12/2026 00:49: đường dẫn về thư mục chứa trên trình soạn. Đã bấm thử trên bản mẫu. |

### J. Sửa trực tiếp tệp văn bản (`/drive?text=:id`)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 79 | Sửa văn bản | Mở nội dung `.txt/.md/.csv` (≤ 2 MB), nhận biết BOM, hiện phiên bản | GET /api/drive/files/{id}/text | **Có** | Trả `{ name, version, text, bom, can_edit, lock, lock_minutes, updated_at }`. |
| 80 | Sửa văn bản | Ô soạn thảo thuần, **chỉ đọc khi chưa xin được khóa**; dòng trạng thái Chỉ đọc / Chưa lưu / Đã lưu | POST /api/drive/files/{id}/lock | **Có** | |
| 81 | Sửa văn bản | **Lưu (Ctrl+S)**, hỏi ghi chú thay đổi, mỗi lần lưu tạo **một phiên bản mới** | PUT /api/drive/files/{id}/text `{ text, note, bom, version }` | **Có** | Gửi kèm `version` để máy chủ phát hiện ghi đè; trả `{ version }`. |
| 82 | Sửa văn bản | **Xem dạng bảng** cho `.csv` (500 dòng đầu, tự nhận dấu phẩy hoặc chấm phẩy) | — | **Có** | |
| 83 | Sửa văn bản | **Tải xuống** bản hiện hành | GET /api/files/{fid} (Node proxy) | **Có** | `current_file_id` lấy từ `GET /api/drive/files/{id}`. |
| 84 | Sửa văn bản | Khóa mềm + dải cảnh báo ai đang sửa + nút **Thử sửa lại**; hỏi lại khi rời trang lúc chưa lưu | POST /api/drive/files/{id}/lock · /unlock | **Có** | Hỏi khi rời trang là mới. |
| 85 | Sửa văn bản | Hiện sẵn **ai đang giữ khóa** và thời hạn khóa ngay khi mở (trước khi thử xin khóa) | GET /api/drive/files/{id}/text → `lock`, `lock_minutes` | **Có** (người chỉ xem thấy ai đang giữ khóa và hạn khóa; người sửa thấy số phút khóa tự hết hạn) | Chấm lại 26/12/2026 00:49: người chỉ xem thấy ai đang giữ khóa và hạn khóa; người sửa thấy số phút khóa tự hết hạn. Đã bấm thử trên bản mẫu. |

### K. Dung lượng và hạn mức

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 86 | Thống kê | Hộp **Thống kê dung lượng**: từng không gian (số tệp, bản hiện hành, gồm phiên bản cũ, thùng rác) + dòng tổng cá nhân và tổng chung; kèm thanh hạn mức của tôi và từng phòng | GET /api/drive/stats · GET /api/drive/quota | **Có** | `{ items[], personal_total, total }` mỗi mục có `label, files, size, all_size, trash_files, trash_size`. |
| 87 | Thống kê | **Thanh so sánh trực quan** dung lượng giữa các không gian (cột tỷ lệ theo mức lớn nhất) | — | **Có** (thanh so sánh dung lượng theo mức lớn nhất trong hộp Thống kê) | Chấm lại 26/12/2026 00:49: thanh so sánh dung lượng theo mức lớn nhất trong hộp Thống kê. Đã bấm thử trên bản mẫu. |
| 88 | Hạn mức | Quản trị hạn mức: **mặc định** mỗi người / mỗi phòng (MB, 0 = không giới hạn); bảng **theo người** / **theo phòng** có lọc tên bỏ dấu và phân trang; **đổi hạn mức riêng** từng người / phòng hoặc trả về mặc định | GET /api/drive/quotas · PUT /api/drive/quotas/defaults `{ user_mb, dept_mb }` · PUT /api/drive/quotas `{ scope, target_id, quota_mb }` | **Có** | Quyền `drive.quota.manage` (`quota.can_manage`). Mỗi dòng có `used, quota_mb, custom, unlimited, pct`; `quota_mb = null` nghĩa là theo mặc định. Hạn mức tính cả phiên bản cũ và mục trong thùng rác. Phân trang là mới. |

**Điều cần biết thêm về máy chủ**

- Quyền riêng của phân hệ: `drive.org.manage` (cập nhật Tài liệu chung cơ quan) và `drive.quota.manage` (hạn mức). Mọi thứ còn lại chạy theo **mức quyền per-object 0..4** (`level`) kế thừa theo thư mục cha, kèm `can{ view, add, edit, manage, purge }` do máy chủ tính sẵn trong từng mục — **không tự suy quyền từ trạng thái ở giao diện**.
- Tuyến lõi do **Node phục vụ qua cổng**: `POST /api/files` (tải tệp), `GET /api/files/{id}` (tải xuống, `?inline=1` để xem), `GET /api/directory/users` (danh bạ cho ô chọn người). Toàn bộ 34 tuyến `/api/drive/*` đều **đã có trong Rust** (`crates/platform-web/src/drive.rs`), kể cả xuất `.docx` và khóa mềm.
- Mọi lời gọi ghi cần tiêu đề CSRF (`X-Requested-With: qtdh`) — kể cả lời gọi `keepalive` lúc đóng tab.
- `GET /api/drive/list` không nhận tham số sắp xếp hay phân trang: máy chủ trả toàn bộ nội dung một thư mục, sắp theo tên. Sắp xếp và lọc phía giao diện làm trên dữ liệu đã tải.
- Thành phần nên dựng dùng chung cho phân hệ khác: trình soạn có định dạng + bộ làm sạch HTML (Bảng tin, trang Đơn vị, bài tri thức dùng lại), thanh hạn mức, cây thư mục, ngăn chi tiết có lịch sử phiên bản, hộp Chia sẻ (người + phòng + quyền).

## 3. Màn hình và bố cục nên có

1. **Kho tài liệu** (`/drive`) — đầu trang (Dung lượng · Hạn mức · Tạo thư mục · Tài liệu soạn thảo · Tải lên) → hàng tab 7 không gian → ba ô số dung lượng → thanh lọc (tìm, chọn phòng, Tải lại, Dọn sạch thùng rác) → thanh hạn mức vị trí hiện tại → đường dẫn + nút của thư mục đang mở → thanh thao tác hàng loạt → **hai cột: bảng danh sách (trái) + cây thư mục (phải, 250px)**; dưới 1024px cây thư mục xuống dưới.
2. **Ngăn chi tiết bên phải** (640px) cho tệp và thư mục — huy hiệu trạng thái → ảnh xem trước → khối thông tin → lịch sử phiên bản → cụm nút chân ngăn. Nên bổ sung **khung xem trước PDF** và khối **Hồ sơ ký điện tử liên quan**.
3. **Hộp thoại Chia sẻ** — thêm người/phòng + quyền ở trên, danh sách đang chia sẻ (trực tiếp, kế thừa) ở dưới, chú thích ý nghĩa quyền ở cuối.
4. **Hộp thoại Di chuyển / Sao chép** — một ô chọn vị trí đích có tìm kiếm, kèm đoạn nhắc hệ quả (quyền, hạn mức).
5. **Hộp thoại Tải phiên bản mới** — chọn tệp + ghi chú thay đổi.
6. **Hộp thoại Thống kê dung lượng** — thanh hạn mức của tôi và từng phòng, rồi bảng theo không gian (nên thêm lại cột thanh so sánh).
7. **Hộp thoại Hạn mức dung lượng** (quản trị) — khối mặc định → tab Theo người / Theo phòng → ô lọc → bảng có phân trang → hộp con "Đổi hạn mức".
8. **Trình soạn tài liệu** (`/drive?doc=:id`; còn thiếu đường dẫn về thư mục) — đầu trang (Quay lại · Đổi tên · Phiên bản · Lưu phiên bản · Yêu thích · Liên kết · Chép văn bản · In · Xuất Word) → dòng trạng thái lưu → dải cảnh báo khóa → thanh công cụ + vùng soạn A4 → ghi chú về tự lưu và khóa mềm. Cần thêm **đường dẫn bấm được về thư mục chứa**.
9. **Trình sửa tệp văn bản** (`/drive?text=:id`) — đầu trang (Quay lại · Xem dạng bảng · Tải xuống · Lưu) → dòng trạng thái → dải cảnh báo khóa → ô soạn đơn sắc.
10. **Điện thoại (≤ 768px)** — danh sách dạng thẻ, ẩn cây thư mục, ngăn chi tiết chiếm toàn màn, vùng chạm nút ≥ 44px; trình soạn thảo thu gọn thanh công cụ thành nhóm cuộn ngang.

## 4. Base / Lark có mà hệ thống CHƯA có (cả máy chủ lẫn giao diện)

Theo `docs/song-song/doi-chieu-base-C-office.md`, **mọi nhóm chức năng của Base Drive đều đã Native ở Rust (~95%)** — không còn dòng "Thiếu" hay "Một phần" nào cho phân hệ này. Khoảng trống còn lại đến từ đặc tả kiểu Lark (`docs/lark/drive-esign.md`):

| Chức năng | Nguồn (Base app / Lark) | Mức cần | Ghi chú | Chấm lại |
|---|---|---|---|---|
| **"Gửi trình ký" ngay từ tệp PDF trong Drive**, tự bật khóa xóa tệp nguồn | Lark Drive & Sign | Cao | **Máy chủ đã có** `POST /api/drive/files/{id}/send-to-esign`, **giao diện chưa gọi** — giao việc được ngay. | **Đã làm** — 28/12/2026 10:03 (w5). Menu và ngăn chi tiết có "Gửi trình ký"; máy chủ ghi liên kết và khóa tệp nguồn khi người gửi có quyền sửa. |
| **Huy hiệu "Khóa trình ký"** trên dòng tệp và trong ngăn chi tiết | Lark Drive | Cao | Lõi đã chặn xóa/ghi đè tệp đang trình ký kể cả quản trị, nhưng danh sách Drive chưa trả cờ đó nên người dùng chỉ biết khi thao tác bị từ chối. | **Đã làm** — 28/12/2026 10:03 (w5). Cờ `sign_locked`; chặn xóa, thay phiên bản, khôi phục phiên bản, sửa chữ, kể cả quản trị. |
| Khối **Hồ sơ ký điện tử liên quan** trong ngăn chi tiết (mã hồ sơ, trạng thái, người ký, biên bản hoàn tất) | Lark Drive & Sign | Vừa | Cần một tuyến tra hồ sơ ký theo `file_id`. | **Đã làm** — 28/12/2026 10:03 (w5). Người ngoài cuộc chỉ thấy mã và trạng thái hồ sơ. |
| **Đặt khung chữ ký / mã QR trực tiếp trên trang PDF** | Lark Sign | Vừa | Thuộc phân hệ `esign`, nhưng khởi đầu từ Drive. | **Một phần** — 28/12/2026 10:03 (w5). Đặt khung chữ ký trên trang PDF đã có trong hộp "Trình ký" (phân hệ `esign`). Chèn mã QR chưa làm: thuộc gói của `esign`. |
| **Kéo thả mục vào thư mục trên cây** để di chuyển | Lark Drive | Vừa | Hiện phải qua hộp thoại Di chuyển (bản cũ cũng vậy). | **Đã làm** — 28/12/2026 10:03 (w5). Kéo mục từ danh sách thả vào cây; bàn phím dùng hộp "Di chuyển". |
| **Tải lên cả thư mục** (giữ nguyên cấu trúc) và tải nhiều tệp về dạng nén | Lark Drive | Thấp | Cần tuyến mới ở máy chủ. | **Đã làm** — 28/12/2026 10:03 (w5). "Tải thư mục lên" (tối đa 500 tệp/lần) và `GET /api/drive/zip` (tối đa 1.000 tệp / 200 MB). |
| Xem trước **Word / Excel** trong ứng dụng | Lark Drive | Thấp | Cơ quan nhỏ, tải về mở bằng Office là đủ. | **Chưa làm** — 28/12/2026 10:03 (w5). Giữ nguyên nhận định "tải về mở bằng Office là đủ"; dựng xem trước Office cần thêm thư viện, trái luật không thêm phụ thuộc. |
| **Xuất danh sách tài liệu ra Excel** (kiểm kê theo không gian) | — (không có ở Base/Lark, nhu cầu nội bộ) | Thấp | Hiện chỉ có hộp Thống kê dung lượng. | **Đã làm** — 28/12/2026 10:03 (w5). "Kiểm kê Excel" (`GET /api/drive/export`), có cột Khóa trình ký, ghi nhật ký. |

## 5. Thứ tự làm đề nghị

1. **Sửa 4 điểm dở dang** (chi phí thấp, lợi ích ngay): dùng `folder_link` cho nút Sao chép liên kết; đường dẫn bấm được trong trình soạn; hiện sẵn tình trạng khóa ở trình sửa tệp văn bản; tiêu đề kết quả tìm.
2. **Chuyển hướng tương thích địa chỉ cũ**: `#/drive/doc/:id` → `/drive?doc=:id`, `#/drive/text/:id` → `/drive?text=:id`, để liên kết đã phát trong thông báo và bài viết không chết.
3. **Xem trước Word/Excel** bằng cách tải về khi không hỗ trợ.
4. **Mạch Drive → Ký điện tử**: huy hiệu "Khóa trình ký" trên danh sách (cần máy chủ trả cờ), khối Hồ sơ ký trong ngăn chi tiết, nút **Gửi trình ký** từ tệp PDF (cần tuyến mới).
5. **Thanh so sánh dung lượng** trong hộp Thống kê; cân nhắc thêm xuất Excel danh sách kiểm kê.
6. **Hoàn thiện bảng danh sách**: bật sắp xếp theo cột (tên, kích thước, cập nhật) và nhớ lựa chọn sắp xếp; cân nhắc phân trang cho thư mục nhiều mục.
7. **Bố cục điện thoại**: danh sách dạng thẻ, ngăn chi tiết toàn màn, thanh công cụ trình soạn cuộn ngang.
8. **Kéo thả di chuyển trên cây thư mục**; tải lên cả thư mục.
9. Tách các thành phần dùng chung (trình soạn có định dạng, bộ làm sạch HTML, thanh hạn mức, ngăn chi tiết có phiên bản, hộp Chia sẻ) thành thành phần chung cho Bảng tin, trang Đơn vị và kho tri thức.
