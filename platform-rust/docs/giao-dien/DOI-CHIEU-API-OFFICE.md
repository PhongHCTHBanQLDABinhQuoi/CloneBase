# Đối chiếu API Office (văn bản): Base ↔ CloneBase

Đo 29/12/2026 từ `documenter.getpostman.com/view/14010308/UUy4d5eu`.

> ## ⚠️ TÀI LIỆU NÀY ĐÃ NÓI QUÁ — đọc `DOI-CHIEU-SAN-PHAM-OFFICE.md` trước
>
> Viết xong tài liệu này tôi mới đọc **32 bài hướng dẫn sử dụng** của Base Office và
> thấy Base **CÓ** nhiều thứ tôi viết là không có: trình ký lần lượt, SLA người duyệt,
> sổ lưu trữ, xoá tạm/xoá vĩnh viễn, cây thư mục phân quyền, liên kết văn bản.
>
> Phần đo API bên dưới vẫn đúng **về API**. Nhưng câu "CloneBase đi trước Base khá xa"
> là **sai**. Xem bản sửa.

## Base Office: chỉ 2 endpoint

| Endpoint | Ghi chú |
|---|---|
| Tạo văn bản | Gọi vào `{doctype_webhook_url}` — **webhook riêng theo từng loại văn bản**, không phải đường dẫn cố định. `formdata`. |
| `docs/get` | Liệt kê, `access_token_v2`, phân trang. **Phương thức GET**, tham số trên URL — khác mọi app khác của Base (đều POST, tham số trong thân) |

`metatype` có 4 giá trị: `ann` (thông báo) · `doc_received` (văn bản đến) ·
`doc_sent` (văn bản đi) · `internal` (nội bộ).

Payload tạo văn bản lộ nguyên mô hình: `collection_id`, `storage_id`, `scode-prefix`
(ví dụ `scode-counter`, `scode-month`), `team_id`/`teams`, `followers`, `email` (0/1),
`notify` (0/1), `status` (1 = phát hành, 0 = cần duyệt), `approvals`, `tags`, `file-index`
(0→9, tức **tối đa 10 tệp**), `released_date`, `effective_date`, `expired_date`.

## Tôi tưởng thiếu, kiểm lại thì KHÔNG — hai lần nữa

**Ngày hiệu lực / hết hiệu lực.** Base có `effective_date` + `expired_date`, tôi tưởng ta
không có. Kiểm `0014_docs.sql:22`: CloneBase có **`effective_date`, `expiry_date`, VÀ
`validity_note`** — thêm một cột Base không có.

**Thông báo (`ann`).** Base gộp thông báo thành một `metatype` của văn bản. CloneBase tách
hẳn module `news` (`0002_news.sql`, "Bản tin nội bộ"). Cách chia khác, không phải thiếu.

Cộng bốn lần hôm qua và hai lần ở Workflow/Request: **tám lần** tôi suýt ghi nhầm thứ đã có
thành thứ còn thiếu. Lần nào cũng chỉ cần đọc migration.

## Chỗ CloneBase ĐI TRƯỚC — và đi trước nhiều

### Văn bản đi: Base có một bản ghi, CloneBase có cả quy trình trình ký

`doc_outgoing` (`0014_docs.sql:41`): `drafter_id`, `reviewer_id`, `signer_id`, `sign_mode`,
`submitted_at`, `reviewed_at`, `review_note`, `signed_at`, `sign_note`, `returned_at`,
`returned_by`, `returned_step`, `return_reason`, `reply_to_incoming_id`, `copies`

Soạn → trình → duyệt → ký → trả lại (ghi rõ trả ở bước nào, vì sao). Base Office API không
có gì tương đương.

### Cấp số văn bản

`year`, `series`, `number`, `symbol`, `issued_date`, `numbered_by`, `numbered_at`, cộng
bảng `doc_number_seq(year, series, last_number)` và `doc_internal_seq(book_id, year, ...)`,
với khoá duy nhất `idx_doc_int_number(book_id, year, number)`.

Base chỉ có `scode-prefix` — một tiền tố, không có sổ, không có bộ đếm theo sổ.

### Sổ văn bản nội bộ

`doc_internal_books`: `code`, `name`, `type_codes`, `abbr`, `suffix`, **`dept_in_symbol`**
(có chèn mã phòng vào ký hiệu hay không). Base có `collection_id`/`storage_id` nhưng không
có khái niệm ký hiệu dựng theo sổ.

### Theo dõi đã đọc — Base không có gì tương đương

`doc_internal_reads(doc_id, user_id, added_at, read_at, confirmed_at, reminded_at,
remind_count)` cộng `require_confirm` và `read_deadline` trên văn bản.

Ai đã đọc, ai đã xác nhận, nhắc mấy lần, hạn phải đọc. Base Office API không có.

### Thuộc tính nghiệp vụ nhà nước

`urgency` (độ khẩn) và `secrecy` (độ mật) trên **cả ba** loại văn bản, `pages` (số trang),
`channel` (kênh nhận). Base không có trường nào trong số này.

## Chỗ Base có mà CloneBase chưa

1. **Khối liên hệ bên gửi, có cấu trúc** (chỉ cho văn bản đến): `sender_name`, `sender_dept`,
   `sender_email`, `sender_phone`, `sender_address`, `sender_date`, `sender_note` — 7 trường.
   CloneBase chỉ có **`issuer TEXT`** (một dòng tên cơ quan gửi).
2. **Nơi nhận ngoài, có cấu trúc** (chỉ cho văn bản đi): `ext_name_index`, `ext_dept_index`,
   `ext_email_index`, `ext_note_index`, chỉ số 0→9 → **tối đa 10 nơi nhận ngoài, mỗi nơi có
   tên/phòng/email/ghi chú**.
   CloneBase: `doc_outgoing_recipients(user_id, dept_id)` cho nơi nhận **trong** cơ quan là
   có cấu trúc, nhưng nơi nhận **ngoài** chỉ là `recipients TEXT` — văn bản tự do.
3. **Hai trục gom nhóm**: `collection_id` **và** `storage_id`. CloneBase chỉ có `book_id`.
4. Công tắc `email` / `notify` theo từng văn bản.

Mục 1 và 2 là thiếu thật và **đáng làm**: gửi văn bản ra ngoài mà không lưu email/địa chỉ
nơi nhận có cấu trúc thì không tự động gửi được, không thống kê được đã gửi cho ai.

Mục 5 — Base có `status` (phát hành / cần duyệt) + `approvals` cho thông báo. **Chưa kiểm**
module `news` của CloneBase có luồng duyệt không. Không đoán.

## Việc tiếp

- [ ] Khối liên hệ bên gửi có cấu trúc (văn bản đến)
- [ ] Nơi nhận ngoài có cấu trúc (văn bản đi)
- [ ] Kiểm `news` có luồng duyệt trước khi phát hành không
- [ ] HRM, Table API
