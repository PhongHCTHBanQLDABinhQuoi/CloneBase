# Kiểm lại và chấm lại sau đợt Antigravity (26/12/2026)

Nhánh `ui/antigravity-245` đã gộp vào `main` (11 commit, 11 phân hệ: `tasks`, `meetings`,
`workflow`, `recruit`, `training`, `requests`, `onboarding`, `delegation`, `esign`,
`booking`, `assets`). **Mã đã có nhưng bảng đối chiếu CHƯA được chấm lại** — không một
tệp `docs/giao-dien/*.md` nào được sửa trong 11 commit đó.

Vì vậy con số trong `CON-THIEU.md` hiện **cao hơn thực tế**: nhiều dòng còn ghi
"Thiếu" / "Một phần" nhưng mã đã làm xong.

## Việc phải làm cho mỗi phân hệ được giao

1. **Đọc từng dòng còn "Thiếu" hoặc "Một phần"** trong `docs/giao-dien/<phân hệ>.md`.
2. **Mở mã thật** (`platform-rust/web/src/views/<phân hệ>/…`, `api/<phân hệ>.js`) để xem
   dòng đó đã làm chưa. **Không tin mô tả commit** — chỉ tin mã đang có.
3. Nếu **đã làm đủ**: sửa cột 5 thành `**Có**`, ghi rõ tệp và cách làm, kèm
   `chấm lại <ngày>/<tháng>/<năm> <giờ>:<phút>`.
4. Nếu **làm một phần**: giữ `**Một phần**`, viết lại cột 5 cho đúng phần còn khuyết.
5. Nếu **chưa làm**: giữ nguyên, rồi **làm cho xong** theo 6 điều kiện XONG trong
   `giao-viec-base-lark/00-LUAT-CHUNG.md`.
6. Sửa xong một phân hệ thì cập nhật dòng tổng ở mục 1 của tệp đó, rồi chạy
   `node platform-rust/scripts/sinh-con-thieu.mjs` để sinh lại `CON-THIEU.md`.

## Kiểm mẫu đã làm (26/12/2026 01:40)

Ba mục lấy ngẫu nhiên đều **đúng là đã làm**:

| Mục | Kết quả kiểm |
|---|---|
| `assets` #81 trường tùy biến | `api/assets.js` đã có 6 tuyến `custom-fields` / `{id}/custom`; có `views/assets/FieldsModal.vue` |
| `booking` #28 bộ lọc | `BookingListTab.vue` đã gửi `resource_id`, `when`, `limit`, đọc cả từ URL |
| `booking` #69 nút Lịch | `BookingResourcesTab.vue` đã có nút "Lịch" phát `open-week` kèm `row.kind` |

Chất lượng mã có vẻ tốt — nhưng vẫn phải kiểm từng dòng, đừng chấm hàng loạt.

## Ranh giới không đổi

- `CLAUDE.md` §4: 5 phân hệ có dữ liệu cá nhân (`hrm`, `payroll`, `citizen`, `gpmb`, `ipm`)
  **chỉ phiên chạy tại máy** được chạm. Cả 5 hiện đã 100%, đừng sửa nếu không có lý do.
- Không chạm `auth`, `rbac`, `.env`, `data/`.
- `git pull --rebase` trước khi sửa; commit + push vào **đúng nhánh của mình**.
