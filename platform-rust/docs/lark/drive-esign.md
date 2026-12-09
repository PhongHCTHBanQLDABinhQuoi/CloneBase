# Đặc tả thiết kế: Kho tài liệu & Ký điện tử nội bộ (Lark Drive & E-Sign)

> **Phân hệ:** `drive` (Kho tài liệu dùng chung) + `esign` (Ký điện tử nội bộ) · **Đích triển khai:** `platform-rust`  
> **Trạng thái đối chiếu:** Kế thừa đầy đủ tính năng đợt 2–3 (`drive` thư mục cây, phân quyền thư mục, thùng rác, hạn mức dung lượng; `esign` ký nháy/ký chính/xác nhận tuần tự hoặc song song, ký hàng loạt, đóng dấu PDF + mã QR xác minh, biên bản ký, `isFileLocked` khóa xóa tệp trình ký kể cả quản trị).  
> **Ranh giới bảo mật:** Đặc tả chỉ mô tả luồng giao diện, bảng mở rộng non-PII và hợp đồng API; toàn bộ kiểm soát tệp vật lý, chặn path-traversal, kiểm tra magic-byte upload, khóa tệp `isFileLocked` và xác thực phiên khi ký do lõi `platform-core` (`files.rs`, `entity.rs`, `auth.rs`, `rbac.rs`) đảm nhiệm.

---

## 1. Bối cảnh & Mục tiêu nâng cấp

CloneBase đã tách bạch rõ giữa Kho tài liệu (`drive`) và Ký điện tử nội bộ (`esign`), đồng thời đã xử lý tốt yêu cầu an toàn cốt lõi: tệp đang trình ký không thể bị xóa bởi bất kỳ ai (kể cả quản trị viên), hỗ trợ đóng dấu PDF tiếng Việt và sinh mã QR xác minh.

Theo cảm hứng **Lark Drive + Sign Workspace**, bản Rust nâng cấp sự liền mạch giữa **Lưu trữ → Trình ký → Xác minh**:
1. **Drive Workspace trực quan (Cây thư mục + Xem trước PDF + Phiên bản & Hạn mức):** Cho phép xem trước PDF tại ngăn bên phải mà không cần tải về, quản lý các phiên bản tải lên (`v1`, `v2`...) và theo dõi hạn mức dung lượng theo thư mục/phòng ban.
2. **Trình đặt khung ký & QR trực tiếp trên trang PDF (Visual Signature Placement):** Thay vì nhập tọa độ thủ công, người trình chọn vùng đặt chữ ký nháy, chữ ký chính và khung mã QR ngay trên khung xem trước trang PDF (`pdfjs`), rồi gán cho từng người trong luồng tuần tự hoặc song song.
3. **Ký hàng loạt & Điểm cắm nhà cung cấp CA (`registerProvider`):** Hỗ trợ chọn nhiều phiếu trình cùng trạng thái chờ ký của tôi để ký hàng loạt 1 lượt (có xác nhận lại ý định), đồng thời giữ sẵn giao diện chuyển đổi sang chữ ký số CA (VNPT SmartCA / Viettel MySign) khi Ban QLDA kết nối hợp đồng sau này.
4. **Biên bản ký & Mã QR xác minh toàn vẹn:** Sau khi bước ký cuối hoàn tất, hệ thống tự ghép tệp PDF đã đóng dấu + mã QR, sinh **Biên bản hoàn tất ký** (lịch sử địa chỉ thời gian, thứ tự ký, hash tệp SHA-256) và khóa chỉnh sửa vĩnh viễn.

---

## 2. Điểm "Cảm hứng Lark" (Lark Drive & E-Sign)

| Cơ chế Lark | Áp dụng cho Ban QLDA (`CloneBase`) |
|---|---|
| **Unified Folder Tree + Inspector Rail** | Bố cục 3 phần: cây thư mục (Drive của tôi / Phòng ban / Dự án / Thùng rác), danh sách tệp có huy hiệu `Khóa trình ký`, và ngăn chi tiết bên phải (Quyền chia sẻ, Lịch sử phiên bản, Liên kết hồ sơ E-Sign). |
| **1-Click "Gửi trình ký" từ Drive** | Trên bất kỳ tệp PDF nào trong Drive (đủ quyền biên tập), bấm *"Gửi trình ký E-Sign"* để đẩy thẳng sang `esignService.createFromFile` và bật khóa tệp tự động. |
| **Interactive PDF Signature Canvas** | Khung xem trước PDF có thanh công cụ kéo/chọn vị trí hộp *Ký nháy*, *Ký duyệt*, *Ngày ký*, *Mã QR xác minh* theo từng trang (`page_no`, `x`, `y`, `w`, `h`). |
| **Batch Sign Inbox** | Mục *"Hồ sơ chờ tôi ký"* hỗ trợ lọc theo loại (*Ký nháy* / *Ký duyệt* / *Xác nhận*) và ký hàng loạt nhiều văn bản cùng lúc. |
| **Tamper-evident Completion Certificate** | Lưu hash SHA-256 của bản PDF trước và sau khi đóng dấu chữ ký nội bộ để người quét mã QR đối chiếu tính nguyên vẹn. |

---

## 3. Luồng nghiệp vụ chi tiết

```mermaid
flowchart TD
    UP["1. Tải PDF lên Drive (Kiểm magic-byte ở lõi) / Hoặc từ Đề xuất"] --> REQ["2. Khởi tạo Hồ sơ trình ký (esignService.createFromFile)"]
    REQ --> LOCK["3. Khóa xóa tệp nguồn (isFileLocked = true, kể cả admin)"]
    LOCK --> PLACE["4. Chọn người ký (Tuần tự / Song song) & Đặt vị trí chữ ký + QR"]
    PLACE --> SIGN["5. Từng người ký thực hiện (Ký nháy -> Ký chính -> Xác nhận)"]
    SIGN -->|Từ chối ký| REJ["Kết thúc (Từ chối) + Mở khóa tệp nguồn nếu cấu hình"]
    SIGN -->|Đủ chữ ký| SEAL["6. Đóng dấu PDF + Mã QR + Tính SHA-256 + Sinh Biên bản ký"]
```

---

## 4. Trường dữ liệu đề xuất

> Kế thừa bảng gốc Node (`drive_folders`, `drive_files`, `esign_docs`, `esign_signers`, …). Các bảng mở rộng quản lý phiên bản Drive, hạn mức và tọa độ đặt khung ký đặt tiền tố `rs_`:

### 4.1. Phiên bản tệp Drive (`rs_drive_versions`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `INTEGER` / `BIGINT` | `PK AUTOINCREMENT` | ID phiên bản tệp |
| `drive_file_id` | `INTEGER` / `BIGINT` | `NOT NULL`, index | ID tệp trong Drive |
| `version_no` | `INTEGER` | `NOT NULL` | Số thứ tự phiên bản (`1, 2, 3...`) |
| `storage_file_id` | `INTEGER` / `BIGINT` | `NOT NULL` | Tham chiếu bảng `files` ở lõi |
| `size_bytes` | `INTEGER` / `BIGINT` | `NOT NULL` | Dung lượng (dùng tính hạn mức) |
| `note` | `TEXT` | `NULL` | Ghi chú cập nhật phiên bản |
| `uploaded_by` | `INTEGER` / `BIGINT` | `NOT NULL` | Người tải lên |
| `created_at` | `TEXT` / `TIMESTAMPTZ` | `NOT NULL` | Thời điểm tải |

### 4.2. Tọa độ khung ký & Xác minh QR (`rs_esign_placements`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `INTEGER` / `BIGINT` | `PK AUTOINCREMENT` | ID khung ký |
| `esign_doc_id` | `INTEGER` / `BIGINT` | `NOT NULL`, index | ID hồ sơ trình ký |
| `signer_id` | `INTEGER` / `BIGINT` | `NULL` | ID người ký (`NULL` nếu là khung mã QR chung) |
| `field_kind` | `TEXT` | `NOT NULL` | `initial` (ký nháy) \| `signature` (ký chính) \| `qr` \| `signed_date` |
| `page_no` | `INTEGER` | `NOT NULL` | Số trang PDF (`>= 1`) |
| `rect_json` | `TEXT` / `JSONB` | `NOT NULL` | Tọa độ chuẩn hóa `{ x_pct, y_pct, w_pct, h_pct }` |

### 4.3. Dấu niêm phong toàn vẹn (`rs_esign_seals`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `esign_doc_id` | `INTEGER` / `BIGINT` | `PK` | ID hồ sơ trình ký |
| `provider_code` | `TEXT` | `NOT NULL DEFAULT 'internal'` | `internal` \| tên provider CA cắm ngoài |
| `signed_sha256` | `TEXT` | `NOT NULL` | Mã băm SHA-256 của tệp PDF sau khi đóng dấu |
| `verify_code` | `TEXT` | `NOT NULL UNIQUE` | Mã tra cứu ngắn gắn vào QR |
| `sealed_at` | `TEXT` / `TIMESTAMPTZ` | `NOT NULL` | Thời điểm hoàn tất đóng dấu |

---

## 5. API đề xuất

### 5.1. Tuyến kế thừa từ Node
- Drive: `GET/POST/PUT/DELETE /api/drive/folders...`, `GET/POST/DELETE /api/drive/files...`, `PUT /api/drive/files/:id/move`, `POST /api/drive/files/:id/share`, `GET /api/drive/trash`
- E-Sign: `GET/POST /api/esign`, `GET /api/esign/:id`, `POST /api/esign/:id/sign|reject`, `POST /api/esign/batch-sign`, `GET /api/esign/:id/certificate`, `GET /api/esign/verify/:code`

### 5.2. Tuyến mở rộng cho Lark Drive & E-Sign

| Method | Đường dẫn | Quyền kiểm tra | Mục đích |
|---|---|---|---|
| `GET` | `/api/drive/quota` | Đăng nhập | Trả về dung lượng đã dùng / hạn mức được cấp của cá nhân và các thư mục phòng ban. |
| `GET` / `POST` | `/api/drive/files/:id/versions` | Quyền xem / biên tập tệp (chặn nếu tệp đang `isFileLocked`) | Xem lịch sử phiên bản hoặc tải lên phiên bản mới thay thế tệp hiện hành. |
| `POST` | `/api/drive/files/:id/send-to-esign` | Quyền biên tập tệp | Tạo nhanh hồ sơ trình ký từ tệp Drive và tự động bật khóa xóa tệp nguồn. |
| `PUT` | `/api/esign/:id/placements` | Người tạo hồ sơ khi trạng thái còn `draft` | Lưu vị trí đặt chữ ký nháy, chữ ký chính và mã QR trên các trang PDF. |
| `GET` | `/api/esign/providers` | Đăng nhập | Liệt kê phương thức ký đang bật (`internal` và các provider CA đã đăng ký nếu có). |

---

## 6. Ràng buộc bảo mật & Lưu ý triển khai Rust

1. **Khóa tệp trình ký tuyệt đối (`isFileLocked`):** Một tệp đã liên kết với hồ sơ `esign` (đang chạy hoặc đã hoàn tất) **không thể bị xóa, ghi đè phiên bản mới, hoặc di chuyển vào thùng rác bởi bất kỳ ai — kể cả quản trị hệ thống** (kiểm tra trong `entity-registry` và `files.rs` do AI chính quản lý).
2. **Không bao giờ đọc hay trả đường dẫn ổ đĩa thật:** API Drive/E-Sign chỉ giao tiếp qua `file_id` trừu tượng; mọi thao tác đọc/ghi đĩa đi qua service tệp an toàn của `platform-core` có kiểm tra magic-byte và path-guard.
3. **Trang xác minh QR (`/api/esign/verify/:code`):** Nếu mở công khai hoặc bán công khai, chỉ trả về trạng thái hợp lệ, mã hiệu văn bản, thời gian đóng dấu và hash SHA-256 rút gọn để đối chiếu — không lộ nội dung tệp nhạy cảm cho người không có quyền.
4. **Hành động ký đòi xác thực phiên chủ động:** Thao tác ký (`sign` / `batch-sign`) bắt buộc đúng người ký được chỉ định ở bước hiện tại và ghi audit trail đầy đủ (`user_id`, thời gian, phương thức ký).
