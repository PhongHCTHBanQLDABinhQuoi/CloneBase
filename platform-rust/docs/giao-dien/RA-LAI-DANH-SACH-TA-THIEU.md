# Rà lại toàn bộ danh sách "ta thiếu X"

> **Vì sao có tài liệu này.** Trong một ngày tôi đã **năm lần** viết "CloneBase thiếu X" rồi phải
> rút lại, lần nào cũng cùng một kiểu lỗi: đếm `grep` thay vì đọc khai báo. Tỷ lệ sai 5/5 nghĩa là
> **cả danh sách không đáng tin**, nên không thể bắt HCTH chọn phase dựa trên nó. Đây là bản rà lại
> từng mục bằng mã.
>
> **Phát hiện cốt lõi của lần rà này:** tôi tìm năng lực theo **tên của từng phân hệ**
> (`wf_comments`, `pr_print`…), trong khi CloneBase đặt năng lực dùng chung ở **tầng lõi khoá theo
> thực thể**. Tìm sai tầng thì bao giờ cũng ra "không có".

---

## 1. Bảy module lõi dùng chung — nguồn gốc của cả năm lần sai

| Module | Phục vụ | Khoá theo |
|---|---|---|
| [`core_comments.rs`](../../crates/platform-web/src/core_comments.rs) | Bình luận | `entity` + `entity_id`, **31 loại thực thể** |
| [`core_files.rs`](../../crates/platform-web/src/core_files.rs) | Tệp đính kèm | thực thể |
| [`core_notifications.rs`](../../crates/platform-web/src/core_notifications.rs) | Thông báo (đọc / đánh dấu đã đọc) | người dùng |
| [`core_search.rs`](../../crates/platform-web/src/core_search.rs) | Tìm toàn cục `GET /api/search` | — |
| [`core_directory.rs`](../../crates/platform-web/src/core_directory.rs) | Danh bạ người / phòng ban / chức vụ | — |
| [`core_home.rs`](../../crates/platform-web/src/core_home.rs) | Thẻ tổng quan trang chủ | — |
| [`core_overview.rs`](../../crates/platform-web/src/core_overview.rs) | Phần chung của `search` + `home` | — |

Và hai động cơ dùng chung nữa, **không** mang tiền tố `core_` nên càng dễ bỏ sót:

| Module | Phục vụ | Ai đang dùng |
|---|---|---|
| [`docx_template.rs`](../../crates/platform-web/src/docx_template.rs) | **Điền mẫu Word** — `render_docx`, `list_placeholders` | `citizen/tpl.rs`, `gpmb/extra.rs`, `hrm/tpl.rs`, `ipm/extra.rs`, `meetings/extra.rs`, `timeoff/tpl.rs` — **6 phân hệ** |
| [`assets_xlsx.rs`](../../crates/platform-web/src/assets_xlsx.rs) + `assets_import.rs` | Đọc/ghi Excel | `assets` |

**Quy tắc rút ra, thay cho quy tắc 3 cũ:** trước khi viết "phân hệ P thiếu năng lực N", phải hỏi
**"N có phải năng lực lõi khoá theo thực thể không?"** Nếu có, tìm ở tầng lõi trước, rồi mới xem
**P đã nối vào đó chưa**. Hai câu trả lời đó khác nhau hoàn toàn về khối lượng việc.

---

## 2. Kết quả rà — ba nhóm

### 2.1 SAI — năng lực đã có sẵn (đã sửa trong tài liệu gốc)

| # | Tôi từng viết | Thực tế | Sửa ở |
|---|---|---|---|
| 1 | *"Tầng bài đăng + bình luận vắng ở **mọi** phân hệ"* — **việc số 1 trình HCTH** | `comments` đa hình từ **migration 0003**; `core_comments.rs` đủ CRUD, quyền 2 lớp; `NATIVE` có **`workflow_job`** và **`request`** | [DOI-CHIEU-INSIDE.md](DOI-CHIEU-INSIDE.md) |
| 2 | *"Chỗ hở thật **duy nhất**: động cơ công thức kiểu Excel"* | `payroll/formula.rs` 810 dòng, AST thật, 19 hàm, `pr_columns.formula` | [DOI-CHIEU-PAYROLL.md](DOI-CHIEU-PAYROLL.md) |
| 3 | *"Chưa có trường tùy chỉnh ở văn bản, quy trình, đề xuất"* | Cả ba đều có: `req_types.fields`, `field_types()` 20 loại, `doc_custom_fields` | [SUA-DANH-SACH-VIEC.md](SUA-DANH-SACH-VIEC.md) |
| 4 | *"CloneBase đi trước Base khá xa"* (Office) | Base có trình ký, SLA, thùng rác, cây thư mục, theo dõi bản cứng | [DOI-CHIEU-SAN-PHAM-OFFICE.md](DOI-CHIEU-SAN-PHAM-OFFICE.md) |
| 5 | *"Hai hệ lương khác nhau"* (HRM) | Base có động cơ công thức + hệ quyết định nhân sự | [KET-LUAN-BASE-LA-CAI-KHUON.md](KET-LUAN-BASE-LA-CAI-KHUON.md) |
| 6 | *"`tables_formula.rs` là mã chết"* (suýt viết) | Đang chạy, gọi qua bí danh `as F` / `as FM` | [HAI-DONG-CO-CONG-THUC.md](HAI-DONG-CO-CONG-THUC.md) |

### 2.2 ĐÚNG VỀ SỰ VIỆC, SAI VỀ KHỐI LƯỢNG — hạ tầng có rồi, chỉ chưa nối

Đây là nhóm **mới phát hiện trong lần rà này**, và là nhóm quan trọng nhất: việc không phải *dựng*,
mà là *nối*.

| # | Mục | Hạ tầng đã có | Ai đã nối | Ai chưa |
|---|---|---|---|---|
| 7 | **Mẫu in Word** cho bảng lương | `docx_template.rs` (`render_docx`, `list_placeholders`) | 6 phân hệ: citizen, gpmb, hrm, ipm, meetings, timeoff | **`payroll`** (không có route in/xuất nào) |
| 8 | **Nhập/xuất Excel** hồ sơ ứng viên | `assets_xlsx.rs` + `assets_import.rs`; route `export` đã có ở admin, citizen, dashboard, drive | `assets`, `citizen`, `dashboard`, `drive` | **`recruit`** (không có route in/xuất nào) |
| 9 | **Bình luận ở giao diện Quy trình / Đề xuất** | `core_comments.rs`, `workflow_job` + `request` đã trong `NATIVE` | tầng dữ liệu xong | **giao diện** — chưa kiểm đã gọi `/api/comments` chưa |

### 2.3 ĐÚNG — chỗ thiếu thật, đã kiểm lại bằng mã

| # | Mục | Bằng chứng kiểm lại |
|---|---|---|
| 10 | **Đề xuất "direct"** — nộp đề xuất khi chưa cấu hình loại nào | `requests/flow.rs:987`: `get_type(db, o.type_id)` **bắt buộc** và phải `is_active`, không có đường vòng |
| 11 | **Hai hành động nối phân hệ**: tạo phiếu quy trình, tạo đề xuất | `WF_OPS = ["advance","rollback","fail","complete"]` — không có tạo. Đã kiểm từng kết quả `grep create_*` (5 kết quả, **không** cái nào liên quan). Phiên `noi-phan-he` đang làm |
| 12 | **Trạng thái kênh mở/đóng** (Inside) | `news_channels` không có cột `status`/`closed`/`is_open` nào |
| 13 | **SLA từng vòng tuyển dụng** | `rc_rounds` không có cột `due`/`sla`/`deadline` nào |
| 14 | **Gộp hồ sơ trùng** (E-hiring) | Có `find_duplicates` để **dò**, không có đường **gộp** |
| 15 | **Đơn ứng tuyển công khai** (E-hiring) | Không route `public`/`apply`/`portal` nào; `rc_candidates.source DEFAULT 'manual'` |
| 16 | **Talent pool** | `rc_candidates.campaign_id` **NOT NULL** — hồ sơ buộc thuộc một đợt |
| 17 | **Tính lương cắt chặng** | `pr_periods` một khoảng/kỳ |
| 18 | **Bù chéo bộ hàm hai động cơ công thức** | `tables` thiếu 9 hàm, `payroll` thiếu 5 — đã liệt kê đủ ở [HAI-DONG-CO-CONG-THUC.md](HAI-DONG-CO-CONG-THUC.md) |

---

## 3. Danh sách việc THẬT, sau khi rà

Trước khi rà, danh sách của tôi có 6 mục, trong đó **hai mục lớn nhất là sai**. Sau khi rà:

**Rẻ và rõ — làm được ngay, không đụng kiến trúc:**
1. ~~**Bù chéo bộ hàm** hai động cơ công thức (mục 18).~~ **KHÔNG RẺ — mục này SAI.**
   Cả hai động cơ Rust là **bản port khớp chính xác với Node**; sự khác nhau giữa hai bộ hàm là
   **thừa kế từ Node**. Thêm hàm vào Rust mà Node không có là tự phá cổng đối chiếu. Đây là
   **đề xuất sản phẩm, không phải việc dọn dẹp** — xem
   [HAI-DONG-CO-CONG-THUC.md](HAI-DONG-CO-CONG-THUC.md) mục 2b.
2. **Trạng thái kênh mở/đóng** (mục 12) — một cột.
3. **SLA từng vòng tuyển dụng** (mục 13) — một cột.
4. **Nối `payroll` và `recruit` vào `docx_template.rs`** (mục 7, 8) — hạ tầng có, 6 phân hệ đã dùng.
5. **Kiểm giao diện Quy trình/Đề xuất đã gọi `/api/comments` chưa** (mục 9) — có thể đã xong rồi.

**Việc thật, cần thiết kế:**
6. **Đề xuất "direct"** (mục 10) — chặn vì `requests/flow.rs` đang do phiên `noi-phan-he` giữ.
7. **Hai hành động nối phân hệ** (mục 11) — **phiên `noi-phan-he` đang làm**.
8. **Đơn ứng tuyển công khai** (mục 15) — đáng giá nhất, nhưng **chạm PII**, phải xét phân quyền kỹ
   trước khi mở route công khai.
9. **Gộp hồ sơ trùng** (mục 14), **tính lương cắt chặng** (mục 17).

**Chỉ cần nếu bán ra ngoài ngành:** talent pool (16), jobsite, blacklist, chấm AI, Base Reward.

---

## 4. Điều đáng nói nhất với HCTH

**Danh sách việc đang NGẮN ĐI chứ không dài ra.** Càng đọc kỹ mã, càng thấy CloneBase có sẵn nhiều
hơn tôi tưởng — và thứ thiếu thật thì phần lớn là **nối hạ tầng đã có**, không phải dựng mới.

Nghĩa là câu hỏi *"còn bao nhiêu % nữa mới bằng Base"* mà HCTH hỏi trước đây, tôi đã trả lời bằng
một con số quá bi quan, vì tôi đo bằng `grep`. Con số thật cao hơn — nhưng tôi **chưa** đưa con số
mới ở đây, vì mới rà 10/45 phân hệ. Đưa con số lúc này là lặp lại đúng cái lỗi vừa sửa.
