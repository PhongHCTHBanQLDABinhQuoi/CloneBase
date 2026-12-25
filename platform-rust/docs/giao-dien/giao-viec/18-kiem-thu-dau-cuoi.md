# NHIỆM VỤ 18 — Kiểm thử đầu-cuối xuyên phân hệ

Kho `D:\code banqlda\CloneBase`.

    git -C "D:\code banqlda\CloneBase" worktree add -b test/dau-cuoi "D:\code banqlda\CloneBase-e2e" main

## Vì sao
Hiện có kiểm thử đơn vị (Rust 23 + 286), kiểm thử hợp đồng theo phân hệ, và cổng đối chiếu Node↔Rust.
**Không cái nào đi hết một mạch nghiệp vụ thật xuyên nhiều phân hệ.** Đợt vừa rồi có 3 lỗi chồng lên nhau
trên mạch "khóa tệp → trình ký" mà mọi bộ kiểm thử đều xanh — vì không bộ nào đi hết mạch đó.

## Việc
Viết bộ kiểm thử chạy qua HTTP trên **bản mẫu riêng của bạn**: tự dựng thư mục dữ liệu tạm bằng
`platform-rust/scripts/ban-mau.mjs` + `ban-mau-nap.mjs` ở một **cổng khác 8180** — đừng dùng bản mẫu của người khác.
Mỗi mạch chạy bằng **đúng tài khoản theo vai**, người tạo khác người duyệt, và kiểm cả trạng thái cuối trong CSDL.

Bảy mạch bắt buộc:
1. **Đề xuất**: chuyên viên tạo → đính tệp PDF → **khóa tệp** → **trình ký điện tử** → ký → trưởng phòng duyệt →
   giám đốc duyệt → đóng. (Mạch này vừa có 3 lỗi chồng nhau, phủ kỹ nhất.)
2. **Văn thư**: vào sổ văn bản đến → lãnh đạo chỉ đạo → chuyên viên xử lý → soạn văn bản đi trả lời →
   tải bản đã ký → phát hành → vào sổ → lưu trữ → mượn → trả.
3. **Công việc**: giao việc → báo cáo kết quả → **duyệt hoàn thành kèm đánh giá chất lượng** → lên báo cáo KPI.
4. **Nghỉ phép**: nộp đơn (đúng luật trước 3 ngày làm việc) → trưởng phòng duyệt → trừ quỹ phép → hiện trên lịch.
5. **Quy trình**: tạo phiếu → chuyển tiếp qua các bước đúng người → **bước cuối dùng `/complete`** → hoàn tất.
6. **Cuộc họp**: tạo → mời → điểm danh → kết luận → sinh việc từ kết luận.
7. **Tài sản**: ghi tăng → cấp phát → ký biên bản → kiểm kê → chốt đợt.

Ngoài mạch thuận, mỗi mạch phải có ít nhất **2 ca nghịch**: làm sai vai (phải bị chặn) và làm sai thứ tự
(phải bị chặn). Kiểm cả **thông báo lỗi có dễ hiểu không**, chứ không chỉ kiểm mã lỗi.

## Luật
- Đặt bộ kiểm thử trong `tests/` theo cách tổ chức sẵn có. Không thêm phụ thuộc — dùng `fetch`,
  `node:test`, `node:sqlite` sẵn có, giống `tests/contract/`.
- **Ca nghịch là phần giá trị nhất**: một ca nghịch KHÔNG bị chặn nghĩa là có lỗ quyền — ghi ngay vào báo cáo,
  **đừng sửa bộ kiểm thử cho nó xanh**.
- Dữ liệu trong bộ kiểm thử phải là dữ liệu giả do chính nó tạo. Không chép dữ liệu thật vào mã kiểm thử.
- KHÔNG chạm `.env`, `data/`, `data-demo/`. **KHÔNG gọi cổng 8080/8081.** Tự dọn tiến trình và thư mục tạm của mình.
- Không sửa mã sản phẩm trong nhiệm vụ này, trừ khi bộ kiểm thử phơi ra lỗi thật — khi đó sửa và nói rõ.

`git push -u origin test/dau-cuoi`. KHÔNG merge `main`.
Báo cáo: mỗi mạch — số ca thuận/nghịch, đạt bao nhiêu, lỗi thật nào phơi ra.
