# NHIỆM VỤ 1 — Lớp IN ẤN theo thể thức văn bản (giao Antigravity)

Kho: `D:\code banqlda\CloneBase` — CloneBase, dựng lại Base.vn cho Ban QLDA ĐTXD phường Bình Quới.
Giao diện Vue 3 ở `platform-rust/web`. Máy chủ Rust/Axum (CHỈ ĐỌC, không sửa).

Tạo worktree riêng rồi làm trong đó:
    git -C "D:\code banqlda\CloneBase" worktree add -b fe/in-an "D:\code banqlda\CloneBase-inan" main

## Vì sao
Giao diện cũ in được, giao diện mới KHÔNG. Cơ quan hành chính phải phát hành giấy, nên thiếu bản in là
thiếu sản phẩm cuối. Đây là nhóm thiếu sót nghiệp vụ nặng nhất.

## Việc
1) Dựng MỘT thành phần in dùng chung trong `platform-rust/web/src/components/print/`:
   khổ A4, CSS `@media print`, quốc hiệu – tiêu ngữ, tên cơ quan chủ quản + tên Ban, số/ký hiệu,
   ngày lập, nơi nhận, ô chữ ký. Ẩn thanh điều hướng và bộ lọc khi in. Hỗ trợ cả A4 dọc và A4 ngang.
2) Áp cho 5 phân hệ (CHỈ 5 phân hệ này, không đụng phân hệ khác):
   - `workflow`: bản in A4 "PHIẾU XỬ LÝ CÔNG VIỆC THEO QUY TRÌNH"
   - `meetings`: bản in A4 "LỊCH CÔNG TÁC TUẦN" — sản phẩm HCTH phát hành hằng tuần
   - `kpi`: 5 trang in — Mẫu 1A, Mẫu 1B, Phụ lục I (tổng hợp quý), danh sách xếp loại năm,
     "Phiếu đánh giá và phân loại viên chức", bảng sản phẩm Phụ lục 4
   - `timeoff`: trang xem trước bản in A4 đơn nghỉ phép
   - `recruit`: biên bản tổng hợp kết quả, A4 NGANG

## Lấy thể thức ở đâu
ĐỪNG tự nghĩ ra thể thức. Đọc mã cũ `public/js/modules/<phân hệ>.js` (các hàm sinh HTML in) và
`platform-rust/docs/giao-dien/<phân hệ>.md` — cột "Chức năng" mô tả đủ số cột, thứ tự cột, chỗ ký.
Thể thức phải đúng Nghị định 30/2020/NĐ-CP.

## Luật bắt buộc
- CHỈ sửa trong `platform-rust/web/**`. KHÔNG chạm `crates/**`, `server/**`, `public/**`, `.env`, `data/`, `data-demo/`.
- KHÔNG chạm 5 phân hệ có dữ liệu cá nhân: `hrm`, `payroll`, `citizen`, `gpmb`, `ipm`.
- KHÔNG chạm `src/router/index.js` (nhiệm vụ khác đang sở hữu tệp này).
- Quyền do máy chủ quyết; chỉ ẩn/hiện theo cờ máy chủ trả. Không tự suy diễn quyền ở trình duyệt.
- Không bịa dữ liệu. Thiếu tuyến API thì ghi vào `platform-rust/docs/giao-dien/THIEU-API.md`.
- Không thêm phụ thuộc. Chỉ dùng `vue`, `vue-router`, `pinia`, `naive-ui`, `lucide-vue-next`.
- Không sao chép mã hay thương hiệu Base/Lark. Không `console.log` dữ liệu.

## Thử
Bản mẫu dữ liệu GIẢ chạy ở `http://127.0.0.1:8180` — tài khoản `data-demo/TAI-KHOAN-MAU.txt`,
mật khẩu trong `data-demo/ban-mau.json`. **TUYỆT ĐỐI KHÔNG gọi cổng 8080 / 8081** (hệ thống THẬT).
Mỗi bản in phải xem thử bằng hộp thoại in của trình duyệt, kiểm đúng 1 trang A4 không tràn.

## Xong thì
`cd platform-rust/web && npm run build` phải sạch.
Commit tiếng Việt không dấu, `git push -u origin fe/in-an`. KHÔNG merge vào `main`.
Đổi trạng thái các dòng đã làm trong `docs/giao-dien/<phân hệ>.md` thành **Có**.
Báo cáo: mỗi bản in một dòng — đã làm chưa, lấy thể thức từ đâu, thử thế nào.
