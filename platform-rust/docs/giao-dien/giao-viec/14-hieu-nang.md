# NHIỆM VỤ 14 — Hiệu năng và giới hạn dữ liệu

Kho `D:\code banqlda\CloneBase`.

    git -C "D:\code banqlda\CloneBase" worktree add -b perf/gioi-han "D:\code banqlda\CloneBase-perf" main

## Vì sao
Nhiều tuyến trả **mảng phẳng không phân trang** hoặc chặn cứng ở một con số. Hôm nay dữ liệu còn ít nên chưa thấy;
đủ một năm vận hành là màn hình treo hoặc **mất dữ liệu trong im lặng** (người dùng tưởng chỉ có bấy nhiêu).

## Việc
1. **Rà toàn bộ tuyến danh sách** ở `platform-rust/crates/platform-web/src/` tìm hai kiểu nguy hiểm:
   - trả mảng phẳng, không `limit`/`offset`, không tổng số;
   - có `LIMIT` chặn cứng mà **không báo cho giao diện biết là đã bị cắt**.
   Đã biết: `GET /api/hrm/people` không phân trang (bảng ở giao diện mới cũng bỏ phân trang);
   `/api/assets/moves` chặn 500; `training /courses` 500, `/grading` 300, `/reports?by=detail` 5000.
   Lập bảng đầy đủ trước, rồi mới sửa.
2. **Với tuyến bị cắt**: ít nhất phải trả cờ kiểu `truncated: true` + tổng số thật, và giao diện phải
   **nói rõ cho người dùng** ("đang hiện 500 trên tổng 1.234 — hãy lọc hẹp lại"). Không được im lặng.
3. **Với tuyến cần phân trang**: thêm `limit`/`offset` (giữ mặc định cũ để không phá bên gọi hiện có),
   trả tổng số, rồi nối phân trang ở giao diện.
4. **Đo trước và sau.** Nạp dữ liệu giả nhiều lên trong một thư mục dữ liệu TẠM của riêng bạn
   (dùng `platform-rust/scripts/ban-mau-nap.mjs` làm mẫu, đừng chạy vào `data-demo` của người khác),
   rồi đo thời gian đáp của các tuyến nặng nhất. Ghi số vào báo cáo.
5. Gói giao diện: `platform-rust/web/dist/assets/index-*.js` đang ~440 KB (gzip ~127 KB). Xem có tách gói
   theo tuyến được nữa không — **chỉ làm nếu không phải thêm phụ thuộc và không phá cách dựng hiện tại**.

## Luật
- **Phân trang không được làm lộ dữ liệu.** Tổng số và số trang phải tính SAU khi đã lọc theo quyền của
  người gọi, nếu không thì chính con số tổng đã tiết lộ có bao nhiêu bản ghi mà họ không được xem.
- Rust và Node phải khớp nhau: thêm trường ở đâu thì thêm ở CẢ HAI, cùng tên, cùng vị trí — nếu không GATE báo hỏng.
- Không nới quyền. KHÔNG chạm `.env`, `data/`, `data-demo/`. KHÔNG gọi cổng 8080/8081.
- Mốc phải giữ: Rust **23 + 286 đạt**; hợp đồng không hỏng thêm ca nào.

`git push -u origin perf/gioi-han`. KHÔNG merge `main`.
Báo cáo: bảng tuyến đã rà, tuyến nào sửa gì, số đo trước/sau.
