# Bước song song cho Quy trình — thiết kế, đo ngày 29/12/2026

Mục **cuối cùng** còn thiếu so với Base sau khi đã đính chính năm lần đo nhầm trong ngày
(rẽ nhánh, khối song song ở Đề xuất, lưu trữ nhiệm vụ, vai trò, lookup — đều đã có sẵn).

Đề xuất (`requests`) đã có song song. Quy trình (`workflow`) chưa.

## Vì sao không bắt tay làm ngay trong phiên này

Không phải vì khó, mà vì nó đổi **bất biến lõi**: *"một phiếu ở đúng một bước, đúng một
người giữ"*. Sai ở đây là **sai phân quyền** — ai được duyệt phiếu — trên hệ thống đang
chạy với hồ sơ công dân. 150 phép thử hợp đồng hiện có chỉ chứng minh **không hồi quy**,
chúng KHÔNG chứng minh song song chạy đúng; phải viết thêm phép thử cho ngữ nghĩa mới.

Tôi chọn ghi lại chỗ nghẽn đã đo được thay vì làm dở. Phần khó nhất là tìm ra chúng, và
nó nằm dưới đây.

## Lưu trữ: KHÔNG cần bảng mới

`wf_visits` (`0021_workflow.sql:46`) **không có ràng buộc UNIQUE** nào chặn nhiều lượt mở
cùng lúc cho một phiếu. Cột đã đủ: `job_id, step_id, assignee_id, started_at, ended_at,
result`.

→ **N lượt mở song song = N dòng `wf_visits` có `ended_at IS NULL`.** Không thêm bảng,
không thêm cột. Đây là khác biệt lớn so với `requests`, vốn phải dựng hẳn bảng
`req_approvers` với `grp` + `status`.

## Chỗ nghẽn THẬT (đo, không đoán)

### 1. `is_handler` là hàm ĐỒNG BỘ — đây là chỗ khó nhất

```rust
// engine.rs:287
pub fn is_handler(db: &Db, u: &User, job: &Value) -> bool {
    n(job, "assignee_id") == Some(u.id) || on_behalf_of(db, u, job).is_some()
}
```

Nó **không async**, nên không đọc được CSDL để hỏi "tôi có nằm trong N người đang giữ
không". Mọi kiểm quyền hành động đều đi qua đây.

**Cách giải:** cho danh sách người giữ **đi kèm dòng phiếu**, đừng hỏi CSDL trong hàm.
`LIST_SELECT` (`jobs.rs:125`) đã có sẵn subselect (`tags_str`), thêm một cái nữa:

```sql
(SELECT group_concat(v.assignee_id, '|') FROM wf_visits v
   WHERE v.job_id = j.id AND v.ended_at IS NULL) AS holders
```

rồi `is_handler` kiểm tư cách thành viên trong chuỗi đó — vẫn đồng bộ, không truy vấn thêm.
**Nếu bỏ qua điểm này thì phải đổi `is_handler` thành async, kéo theo mọi nơi gọi nó.**

### 2. Các điểm phải sửa, theo thứ tự

| Chỗ | Hiện tại | Phải thành |
|---|---|---|
| `start_visit` (engine.rs:637) | chèn MỘT lượt, đặt `assignee_id` của phiếu | mode song song → chèn N lượt |
| `end_visit` (668) | đóng `current_visit_id` | đóng lượt CỦA NGƯỜI ĐÓ, không phải của phiếu |
| `is_handler` (287) | so `assignee_id` | thành viên trong `holders` (xem trên) |
| `visible_where` (337) | lọc theo `assignee_id` | thêm `EXISTS` trên lượt mở |
| `forward` (880), `complete` (1023) | chuyển ngay | `parallel`: đợi ĐỦ; `any`: người đầu xong thì đóng phần còn lại |
| `reassign` (989), `back` (944), `reopen` (1127) | giả định một lượt | phải chọn đúng lượt |
| `cron.rs` (5 chỗ `current_visit_id`) | nhắc quá hạn một người | nhắc từng người giữ |

Đếm được: **13 chỗ đọc `current_visit_id`**, **70 chỗ dùng `assignee_id`** trong `workflow/`.
Con số 70 nghe to nhưng phần lớn là hiển thị và lọc danh sách, không phải quyết định quyền.

### 3. Giữ `current_visit_id`, đừng xoá

Để nguyên nghĩa "lượt duy nhất khi bước là tuần tự". Nguồn sự thật cho bước song song là
các lượt có `ended_at IS NULL`. Xoá cột sẽ đụng cả 13 chỗ mà chẳng được gì.

## Ngữ nghĩa, dùng lại từ vựng của Đề xuất

`requests/flow.rs:26` `STEP_MODES` đã chốt ba chế độ — **dùng y nguyên tên, đừng đặt mới**:

- `sequential` — "Tuần tự – lần lượt từng người" → **mặc định, chính là hành vi hôm nay**
- `parallel` — "Song song – tất cả cùng nhận, phải đồng ý hết"
- `any` — "Một người bất kỳ đồng ý là đủ"

## Vì sao rủi ro THẤP hơn thoạt nhìn

Mặc định `sequential` = đúng hành vi hiện tại. Cơ quan phải tự bật `parallel`/`any` cho
từng bước. Nghĩa là **hành vi cũ không thể hồi quy**, và 150 phép thử hợp đồng chứng minh
điều đó. Rủi ro gói gọn trong đường đi mới.

## Thứ tự làm, mỗi bước một cổng kiểm sạch

1. Tuỳ chọn `mode` trên bước + kiểm hợp lệ trong `tpl.rs` (chưa đụng động cơ) → gate
2. `holders` vào `LIST_SELECT` + `is_handler` + `visible_where` → gate (hành vi KHÔNG đổi,
   vì vẫn đúng một lượt mở)
3. `start_visit` toả N lượt khi mode song song → gate
4. `forward`/`complete` hội tụ (đợi đủ / người đầu thắng) → gate
5. `reassign`/`back`/`reopen`/`cron` → gate
6. **Viết phép thử hợp đồng cho ngữ nghĩa mới** — không có bước này thì chưa xong

Bước 1–2 không đổi hành vi, an toàn làm trước bất cứ lúc nào.

## Chưa chốt, cần HCTH quyết khi tới nơi

- `parallel` mà một người **từ chối** thì sao: phiếu hỏng luôn, hay quay về bước trước?
  Base cho giai đoạn `Failed` riêng; Quy trình của ta có `fail` — nhưng "một người phản
  đối là hỏng cả phiếu" là quyết định nghiệp vụ, không phải kỹ thuật.
- Hạn `step_due_at` khi N người giữ: chung một hạn, hay mỗi người một hạn.
