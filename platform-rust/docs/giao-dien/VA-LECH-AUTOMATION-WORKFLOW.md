# Vá lệch Rust–Node: hành động `workflow` của động cơ luật tự động

> **Chỗ lệch do phiên đo Service + Process tìm ra**
> ([DOI-CHIEU-SERVICE-PROCESS.md](DOI-CHIEU-SERVICE-PROCESS.md)), tôi kiểm lại bằng mã rồi vá.

---

## 1. Lệch gì

`automation.rs` có hàm `unsupported()` chặn trước những hành động bản Rust chưa chạy được. Trước bản
vá, danh sách cho phép đúng **sáu** hành động:

```rust
"notify" | "create_task" | "create_record" | "chat" | "create_workflow_job" | "create_request" => None,
```

Nên luật dạng *"khi X thì **chuyển bước** phiếu quy trình"* **bị từ chối ở cổng Rust**, trong khi
**Node chạy được** (`server/modules/automation/engine.js:278`). Ghi chú đầu tệp nói rõ:
*"NỢ: `workflow` (cần `workflow.rs` mở hàm chuyển bước dùng chung)"*.

**Đây không phải thiếu tính năng mà là lệch Rust–Node** — nghĩa là nó **chặn việc rút Node**, nên
thuộc lane Nền chứ không phải việc tính năng. Đó là lý do chọn vá nó trước những việc tính năng khác.

Đáng chú ý: nhánh **kiểm khi LƯU luật** đã có sẵn `"workflow"` từ trước. Tức luật vẫn **lưu được**,
chỉ **chạy** là hỏng — kiểu lệch khó thấy nhất, vì giao diện không báo gì lúc cấu hình.

## 2. Vá thế nào

**Không viết lại nghiệp vụ.** Mọi hàm cần thiết đã có sẵn trong `workflow/engine.rs`:
`can_view` · `forward` · `back` · `complete` · `fail` · `steps_after`. Việc thiếu chỉ là **một lớp
mở giao dịch**, vì `automation` không chạy trong giao dịch của `Wf`.

Thêm `workflow::act_on_job_for_automation`, đặt **cạnh** `create_job_for_automation` và đi **đúng
khuôn** của nó: `open(pool, u.id, true)` → nạp phiếu → `engine::can_view` → gọi hàm nghiệp vụ →
`db.audit` → gửi thư trong **cùng giao dịch** → `commit`.

**Quyền giữ nguyên hai lớp.** Lớp bọc chỉ kiểm `can_view`; còn `forward` / `back` / `complete` /
`fail` **mỗi hàm tự kiểm `can_handle`** của nó. Không nới quyền ở lớp bọc — luật chạy dưới danh nghĩa
**người lưu luật**, nên người đó phải tự làm được thao tác ấy.

## 3. Chỗ Rust–Node dễ lệch nhất, và phải xử riêng

`engine::fail` của Rust **TỪ CHỐI** lý do không có trong `fail_reasons` của mẫu:

```rust
if !reasons.is_empty() && !reasons.iter().any(|r| r.as_str() == Some(reason)) && reason != OTHER_REASON {
    return Err(bad("Lý do thất bại không có trong danh sách cấu hình của quy trình"));
}
```

Còn Node, **ở đường automation**, lại **chuẩn hoá**: dồn lý do lạ vào ghi chú rồi đặt lại thành
*"Khác"* (`engine.js:309`).

Nếu gọi thẳng `engine::fail` thì **cùng một luật sẽ chạy được ở Node mà hỏng ở Rust** — đúng loại
lệch mà cổng đối chiếu sinh ra để bắt. Nên lớp bọc chuẩn hoá **trước** khi gọi, y như Node.

## 4. Kiểm thử

Bộ thử `automation` **không có phép thử nào** cho hành động này
(`grep "workflow"` trên cả hai tệp thử: 0). **Cổng xanh ở trạng thái đó không chứng minh gì về mã
mới** — nên thêm `tests/contract/automation/test-thao-tac-quy-trinh.js`.

**Phạm vi bộ thử:** 19 phép thử phủ **cả bốn thao tác**:

| Thao tác | Phép thử kiểm điều gì |
|---|---|
| `advance` | phiếu **rời bước đầu thật** (so `current_step_id` trước/sau), nhật ký chạy dẫn đúng phiếu |
| `rollback` | sau khi tiến một bước, trả về → phiếu **về đúng bước đầu** |
| `complete` | **chốt chặn**: chưa ở bước cuối thì từ chối và phiếu **giữ nguyên** trạng thái; và **đường thành công**: ở bước cuối thì phiếu sang `done` |
| `fail` | lý do **ngoài danh sách không bị từ chối**, phiếu sang `failed`, và lý do gốc **còn nguyên trong ghi chú** (chỗ lệch ở §3) |
| lạ | thao tác không hợp lệ thì **luật không lưu được** |

| Mốc | Số phép thử |
|---|---|
| Nền (trước vá) | automation **88 đạt / 0 lỗi** · tables-automation **253 / 0** |
| Sau vá, trước khi thêm phép thử | **88 / 0** — không hồi quy, nhưng **không nói gì về mã mới** |
| Sau khi thêm phép thử, lượt 1 (14 phép) | **100 đạt / 1 lỗi** = 101 — tổng khớp, lỗi là do **phép thử** sai (§5.1) |
| Lượt 2, sau khi sửa phép thử | **101 / 1** — tổng 102 khớp; lỗi do bản nhị phân cũ **chưa có dấu** (§5.2) |
| Lượt 3, sau khi build lại | **102 đạt / 0 lỗi** — đúng 88 + 14 |
| **Chốt**, sau khi bù `rollback` + đường thành công của `complete` (19 phép) | **automation 107 đạt / 0 lỗi** · **tables-automation 253 / 0** — đúng **88 + 19** |

> Theo đúng bài học đã ghi: **số phép thử đạt phải TĂNG ĐÚNG BẰNG số phép thử thêm vào. Không khớp
> thì đừng tin con số, dù nó xanh.**

## 5. Hai lỗi của tôi trong lần vá này

1. **Phép thử sai, không phải mã sai.** Lượt chạy đầu: 100 đạt / 1 lỗi. Phép thử *"hoàn thành sớm"*
   trượt vì tôi truyền **id phiếu quy trình** làm payload của sự kiện `task.done`. Phản hồi có
   `"object":{"status":"missing"}` và `"preview"` thay vì `"run"` — động cơ chỉ **xem trước** khi
   không tìm thấy đối tượng. Phiếu đầu tiên trùng may một công việc có thật nên chạy; phiếu thứ hai
   thì không. Sửa: lấy một công việc có thật làm payload.
2. **Chuỗi hiển thị viết không dấu.** Quy tắc bỏ dấu tiếng Việt chỉ áp cho **thông điệp commit**
   (PowerShell làm hỏng chữ có dấu), **không** áp cho mã. Tôi đã viết
   *"Module Quy trinh chua san sang"* trong khi Node ghi *"Module Quy trình chưa sẵn sàng"*. Đã sửa
   toàn bộ chuỗi hiển thị sang tiếng Việt có dấu.
   **Và lần sửa đó lại đẻ thêm một lệch nữa**: tôi viết *"Môđun Quy trình…"* trong khi Node — và chính nhánh
   `create_workflow_job` ngay bên cạnh — đều ghi *"Module Quy trình…"*. Bài học: **vá một chỗ lệch thì đối chiếu
   với nguồn, không đối chiếu với trí nhớ của mình** — tôi đã `grep` chuỗi gốc trong `engine.js:280` rồi mới đặt lại.

3. **Nói quá trong chính tài liệu này.** Bản đầu tôi viết *"kiểm cả bốn thao tác"* trong khi bộ thử lúc đó
   **chưa có phép thử nào** cho `rollback` và cho đường thành công của `complete`. Đã sửa bằng cách **bù đủ phép thử**
   (14 → 19), không phải bằng cách hạ lời văn.

Thêm một lỗi thao tác: sửa tệp CRLF bằng cách **vừa** nối `nl` **vừa** gọi `.replace('\n', nl)` làm
`\r\n` thành `\r\r\n`, và `cargo` báo *"bare CR not allowed in doc-comment"*. Khuôn đúng là **chọn
một trong hai**, không làm cả hai.

## 6. Còn nợ

- **webhook HTTPS** vẫn 400 ở bản Rust (`reqwest` của gateway chưa bật TLS). Không vá ở đây vì đó là
  việc hạ tầng, không phải việc của `automation`.
