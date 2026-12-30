# Đối chiếu API Table (bảng dữ liệu): Base ↔ CloneBase

Đo 29/12/2026 từ `documenter.getpostman.com/view/1345096/2sB3QCSYsG`.

## Base: 3 endpoint — mỏng nhất cả bộ

`record/create` · `record/edit` · `table/records`

- **Không có xoá bản ghi.**
- **Không có endpoint liệt kê bảng.** Tài liệu bảo: *"f12 - `Client.pageData.table` để lấy
  được ID của bảng"* — tức phải **mở công cụ nhà phát triển của trình duyệt** mới biết
  `table_id`.
- **Không đọc được cấu trúc cột.** Ô gọi bằng `f1`, `f3`, `f6` — "f1, f2 là ID của cột chứa
  ô đó" — nhưng không endpoint nào cho biết `f3` là cột gì. Phải tự dò.
- Cột đầu tiên đặc biệt, gọi riêng là `_name`.
- `table/records` lọc **chỉ** theo `created_by` và khoảng ngày tạo/cập nhật —
  **không lọc được theo giá trị ô**. 100 bản ghi/trang, `limit` tối đa 500.

## CloneBase: 7 bảng, 26 tuyến

Bảng: `tbl_tables` · `tbl_columns` · `tbl_records` · `tbl_views` · `tbl_members` ·
`tbl_forms` · `tbl_record_history`

12 loại cột (`tables_svc.rs:18`): `text` `longtext` `number` `currency` `date` `select`
`multiselect` `checkbox` `user` `file` `formula` `link`

Tuyến (`tables_http.rs`) có những thứ API của Base không có:

| Nhóm | Tuyến |
|---|---|
| Thùng rác | `records/bulk-delete`, `records/{rid}/restore`, `records/{rid}/purge`, `trash/empty` |
| Nhập/xuất | `import`, `import/parse`, `export` |
| Biểu mẫu | `{id}/forms`, `forms/{fid}/token`, và **`/api/public/tables/forms/{token}`** — biểu mẫu công khai để người ngoài điền |
| Khung nhìn | `{id}/views`, `views/{vid}` |
| Phân quyền | `{id}/members` |
| Cột | `{id}/columns`, `columns/reorder`, `columns/{cid}` |
| Khác | `formula/check`, `{id}/summary`, `{id}/options`, `{id}/meta` |

## ⚠️ GIỚI HẠN CỦA CÁCH ĐO — phải nói rõ

**Tôi đo API công khai, KHÔNG đo sản phẩm.**

Base Table gần như chắc chắn **có** thùng rác, khung nhìn, biểu mẫu, nhập/xuất trong giao
diện của nó. API chỉ hở ra 3 endpoint không có nghĩa sản phẩm chỉ có bấy nhiêu.

Kết luận đúng là: **API Table của Base mỏng**, không phải "Base Table mỏng".

Điều này áp cho **mọi tài liệu đo hôm nay**, ở mức khác nhau:

| Phân hệ | Số endpoint | Học được về sản phẩm |
|---|---|---|
| Account | 13 | Nhiều |
| Workflow | 12 *(`[ĐÍNH CHÍNH 30/12: 14, xem DOI-CHIEU-BASE-API.md:24]`)* | Nhiều |
| Request | 9 *(`[ĐÍNH CHÍNH 30/12: 10, xem DOI-CHIEU-BASE-API.md:25]`)* | Nhiều |
| HRM | 5 | Vừa — payload giàu nhưng chỉ tạo/đọc |
| **Table** | **3** | **Ít** |
| **Office** | **2** | **Ít — nhưng payload tạo văn bản bù lại khá nhiều** |

Nên câu *"ở văn bản CloneBase đi trước Base"* trong `DOI-CHIEU-API-OFFICE.md` phải đọc là:
**đi trước những gì API Office của Base hở ra**. Các mục nghiệp vụ nhà nước (ngạch/bậc,
độ mật, theo dõi đã đọc) thì tôi tin là Base thật sự không có, vì Base bán cho doanh nghiệp.
Nhưng thùng rác hay khung nhìn thì không kết luận được từ API.

Muốn chắc thì phải đọc **tài liệu hướng dẫn sử dụng** của Base (help.base.vn) — đã có sẵn
trong máy, 1270+ bài. Đó là việc tiếp theo, và nó đo đúng thứ cần đo: **sản phẩm**.

## Việc tiếp

- [ ] Đọc tài liệu hướng dẫn sử dụng (help.base.vn) cho các phân hệ API hở ít: Table,
      Office, HRM
- [ ] Lọc bản ghi theo giá trị ô — kiểm `tbl_views` đã làm được chưa
