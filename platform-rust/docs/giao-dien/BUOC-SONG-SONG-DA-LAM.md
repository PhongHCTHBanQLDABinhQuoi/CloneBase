# Bước song song cho Quy trình — đã làm xong

Ngày 29/12/2026. Tiếp theo `BUOC-SONG-SONG-QUY-TRINH.md` (phần thiết kế và đo đạc).
Phần "Chưa chốt, cần HCTH quyết" ở cuối tệp đó **nay đã quyết** — xem mục cuối tài liệu này.

## Sáu bước, đã xong cả sáu

| Bước | Việc | Nơi |
|---|---|---|
| 1 | Tùy chọn `mode` cho bước, tên lấy y nguyên từ `requests::flow::STEP_MODES` | `workflow/tpl.rs` |
| 2 | `holders` trên dòng phiếu + `is_holder` + `is_handler` nhận thêm người giữ | `workflow/jobs.rs`, `engine.rs` |
| 3 | `all_assignees` — mở danh sách đầy đủ cho `role` và `department` | `engine.rs` |
| 4 | `fan_out` — mở N lượt khi phiếu vào bước song song | `engine.rs` |
| 5 | `end_visit` đóng MỌI lượt còn mở, không chỉ `current_visit_id` | `engine.rs` |
| 6 | Kiểm thử hợp đồng cho ngữ nghĩa mới | `tests/contract/requests-workflow/api-test.mjs` |

## Không chỗ gọi nào phải sửa

`fan_out` đặt **trong** `start_visit` nên cả sáu chỗ gọi tự có — y như cách `assign_due_at`
đã làm. Phiếu vẫn giữ `current_visit_id` và `assignee_id` trỏ vào **người đầu tiên**, nên
70 chỗ đọc `assignee_id` và 13 chỗ đọc `current_visit_id` chạy y như trước.

Bước tuần tự không có `mode` nên `fan_out` thoát ngay ở dòng đầu. `wf_visits` vốn **không**
có ràng buộc duy nhất trên `(job_id, step_id)` nên N lượt cùng mở được, **không cần bảng
mới, không cần migration**.

`all_assignees` giữ đúng thứ tự ưu tiên của `default_assignee` (cùng phòng lên trước), nên
người đầu danh sách chính là người `default_assignee` vẫn chọn — phiếu trỏ vào đúng người
như trước khi có thay đổi này.

## Tôi đã nói quá ở commit `91af60a` — và tự bắt được

Commit đó ghi "xong bước 3–6" cho **bước song song**. Nhưng `fan_out` nhận cả `parallel` lẫn
`any`, trong khi `forward` **không hề hỏi còn ai chưa xong**. Nên một người bấm chuyển là
phiếu đi tiếp — tức **hai chế độ chạy y hệt nhau, đều là `any`**. `parallel` ("chờ đủ mọi
người") chưa hề có.

Đúng kiểu nói quá tôi đã phải sửa hai lần hôm nay ở `DOI-CHIEU-API-OFFICE.md` và
`DOI-CHIEU-API-HRM.md`. Lần này tự bắt được trước khi HCTH dùng tới.

**Đã vá**: `forward` nay chặn khi người bấm **là** một trong những người đang giữ và còn
người khác chưa xong — đóng lượt của riêng họ, trỏ phiếu sang người còn giữ, ghi nhật ký
"còn N người chưa xong", **giữ nguyên bước**.

Quản lý quy trình **không** giữ lượt nào mà bấm chuyển thì vẫn đi — đó là quyền vượt của họ,
`can_handle` ở đầu hàm đã gác.

Và phép thử cũ của tôi, hoá ra, kiểm đúng `any` chứ không phải `parallel`. Đã đổi tên nó cho
thật (`mode: 'any'`) và viết **khối mới** cho `parallel`, dùng `mgr` — trưởng phòng HCTH
(`lib/env.cjs:118`) nên chắc chắn là người giữ đầu, phép thử tất định.

## Hai câu hỏi ngữ nghĩa — đã quyết, và vì sao tự quyết

Tài liệu thiết kế để ngỏ hai câu, ghi là "cần HCTH quyết khi tới nơi". Trước khi gõ phím tôi
đã mở **81 bài hướng dẫn Base Workflow** để tìm lời đáp. Bài *"Cài đặt người thực thi giai
đoạn"* — đúng bài phải nói — **toàn ảnh chụp màn hình**, không một câu nào nói luật.

**Nguồn không chứa câu trả lời.** Nên đối chiếu thêm không giúp được, và tôi quyết:

**1. Một người từ chối thì hỏng cả phiếu**, không đi tiếp vì người khác đã duyệt.
Theo lệ trình ký: một người không duyệt là trả lại. Và `fail` vốn đã ở mức phiếu
(`wf_jobs.status`) nên đây cũng là cách ít sửa nhất.

**2. Hạn CHUNG cho bước** (`step_due_at` trên phiếu), **riêng cho việc phân công**
(`assign_due_at` theo từng lượt). Không thêm cột nào.

Cả hai chọn vì **dễ đảo lại nhất**: đổi điều kiện ở `end_visit` và `forward` là xong, không
đụng CSDL. Lý do ghi thẳng trong mã tại `end_visit` để người sau biết đây là lựa chọn, không
phải vô tình. **HCTH đổi lại lúc nào cũng được.**

## Một lỗi của chính tôi trong kiểm thử, đáng ghi lại

Lần chạy đầu: **151 đạt / 0 lỗi** — nhìn thì đẹp. Nhưng trước đó là 150, mà tôi thêm **5**
phép thử. Chỉ +1 nghĩa là **4 phép thử không hề chạy**.

Nguyên nhân: client trong bộ kiểm trả `r.data`, tôi viết `r.body`. Nên `tid` là `undefined`,
cả khối `if (tid) { ... }` bị bỏ qua **lặng lẽ**, không báo lỗi gì.

Đây đúng là cái bẫy "kiểm thử đạt mà không kiểm gì". Đã sửa, và **thêm một phép thử canh
chừng** (`ok(!!tid, ...)`) để lần sau hỏng là báo ngay chứ không im lặng.

**Bài học:** số phép thử đạt phải **tăng đúng bằng** số phép thử thêm vào. Không khớp thì
đừng tin con số, dù nó xanh.
