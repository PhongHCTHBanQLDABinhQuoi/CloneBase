# Giao Antigravity — đợt 4: bốn gói, làm tuần tự, đừng dừng giữa chừng

> Ngày giao: 28/12/2026. Worktree `D:\code banqlda\CloneBase-ag`, nhánh `docs/antigravity-dot4`.
> **Vẫn KHÔNG sửa mã.** Chỉ `docs/so-tay/**`, `docs/lark/**`, `mockups/**`.
> Khoảng **39 sản phẩm**. Làm hết gói 1 mới sang gói 2, cứ thế. Mỗi sản phẩm một commit, push ngay.

## Vì sao đợt này dài

Ba đợt trước giao ít quá nên hết việc sớm. Đợt này giao trọn, xếp theo thứ tự giá trị giảm dần:
hệ thống sắp bàn giao cho **93 cán bộ** (số thật, xem `docs/06-KHAO-SAT-THUC-TE-BASE.md`),
nên tài liệu tập huấn và màn hình điện thoại đáng làm trước, dọn dẹp để sau.

---

## Gói 1 — Giáo án tập huấn theo vai trò (4 sản phẩm)

Hệ thống đã có 25 sổ tay (`docs/so-tay/`) nhưng **không có gì để đứng lớp**. Viết
`platform-rust/docs/so-tay/tap-huan/<vai-trò>.md` cho 4 vai trò:

| Tệp | Dành cho | Thời lượng |
|---|---|---|
| `01-can-bo.md` | Cán bộ, viên chức dùng hằng ngày | 90 phút |
| `02-truong-phong-duyet.md` | Người duyệt: trưởng phòng, tổ trưởng, phó giám đốc | 60 phút |
| `03-van-thu.md` | Văn thư: văn bản đến/đi, ký số, kho tài liệu | 90 phút |
| `04-quan-tri-he-thong.md` | Quản trị: tài khoản, vai trò, tự động hóa, nhật ký | 120 phút |

Mỗi giáo án theo khuôn: **Mục tiêu buổi học** → **Chuẩn bị** (tài khoản thử, thiết bị) →
**Nội dung theo mốc thời gian** (mỗi mốc: giảng gì, cho học viên bấm gì, lỗi hay gặp) →
**Bài thực hành** (3–5 tình huống thật của Ban QLDA) → **Câu hỏi kiểm tra** (5 câu, có đáp án) →
**Phát tay** (trỏ tới sổ tay nào trong `docs/so-tay/`).

Dựa trên sổ tay đã có, **không viết lại nội dung sổ tay** — giáo án là kịch bản đứng lớp.

## Gói 2 — Bản vẽ điện thoại cho 10 luồng dùng nhiều nhất (10 sản phẩm)

`mockups/d13-mobile-shell.html` mới có khung vỏ, chưa có màn thật nào. Dựng
`platform-rust/mockups/mobile/<tên>.html`, bề rộng **375px**, theo `platform-rust/DESIGN.md`:

`01-duyet-de-xuat.html` · `02-viec-cua-toi.html` · `03-cham-cong.html` · `04-xin-nghi.html` ·
`05-ky-so.html` · `06-tin-nhan.html` · `07-thong-bao.html` · `08-dat-phong-xe.html` ·
`09-lich-hop.html` · `10-tra-van-ban.html`

Thứ tự này theo số người dùng thật trong khảo sát (Wework 71 · Workflow 71 · Request 37 ·
Sign 35 · Message toàn bộ). Mỗi màn phải có: trạng thái **đang tải**, **rỗng**, **lỗi**, và
vùng bấm tối thiểu 44×44px. Đọc màn thật trong `web/src/views/<phân hệ>/` để lấy đúng tên nút.

## Gói 3 — Từ điển thuật ngữ và rà chữ trên giao diện (1 sản phẩm lớn)

`platform-rust/docs/lark/TU-DIEN-THUAT-NGU.md`.

Rà chuỗi chữ hiển thị trong `web/src/views/` của **24 phân hệ không có dữ liệu cá nhân**, rồi:

1. Lập **từ điển**: mỗi khái niệm một dòng — chữ chuẩn, các biến thể đang dùng, nên dùng chữ nào.
2. Chỉ ra **chỗ không nhất quán** kèm tên tệp và dòng. Ví dụ cần kiểm: *Xóa / Gỡ / Hủy bỏ*,
   *Đề xuất / Phiếu đề xuất*, *Người duyệt / Người phê duyệt*, *Tệp / Tập tin / File*,
   *Lưu / Ghi lại / Lưu lại*, *Đóng / Thoát / Hủy*.
3. Đề nghị **một chuẩn duy nhất** cho mỗi khái niệm, theo cách nói hành chính nhà nước Việt Nam.

**Chỉ lập danh sách, KHÔNG tự sửa chuỗi trong mã.** Việc sửa để phiên viết mã làm sau.

## Gói 4 — Rà 24 bản vẽ cũ so với giao diện thật (24 sản phẩm)

Các bản vẽ trong `mockups/` được dựng khi giao diện còn thiếu hơn 500 mục; nay chỉ còn 1 mục.
Nhiều bản vẽ đã lạc hậu so với màn thật.

Với **từng phân hệ trong 24 phân hệ được phép**, mở bản vẽ cũ và màn thật
(`web/src/views/<phân hệ>/`), rồi ghi vào `platform-rust/docs/lark/ra-soat/<phân hệ>.md`:
bản vẽ có mà màn thật không có · màn thật có mà bản vẽ thiếu · chỗ hai bên khác nhau.
**Chưa sửa bản vẽ** ở bước này — chỉ ghi khác biệt. Sửa hay bỏ bản vẽ nào là quyết định sau.

Xong 24 tệp thì viết `platform-rust/docs/lark/ra-soat/00-TONG-HOP.md` tổng kết.

---

## Ba vùng cấm tuyệt đối (giữ nguyên như các đợt trước)

### 1. Năm phân hệ KHÔNG được mở
`hrm` · `payroll` · `citizen` · `gpmb` · `ipm` — `CLAUDE.md` §4, Antigravity gửi dữ liệu về Google.
Không đọc, không mở, không mô tả trường dữ liệu của chúng. Trong giáo án và bản vẽ, nếu buộc phải
nhắc thì chỉ nêu tên phân hệ.

**24 phân hệ được phép:** `admin` `assets` `attendance` `automation` `booking` `chat` `dashboard`
`delegation` `docs` `drive` `esign` `goals` `kpi` `meetings` `news` `onboarding` `portal` `recruit`
`requests` `tables` `tasks` `timeoff` `training` `workflow`

### 2. Không sửa mã, không chạm dữ liệu
Chỉ ghi vào `docs/so-tay/**`, `docs/lark/**`, `mockups/**`.
Không sửa `crates/**`, `web/src/**`, `migrations/**`, `scripts/**`.
Không mở `.env`, `data/`, `data-demo/`; không chạm `auth`, `rbac`.
Được **đọc** `web/src/views/**` của 24 phân hệ trên — đọc thôi.

### 3. Không bịa, không chép
Mọi nút, mọi bước phải có thật trên màn hình — đợt 2 đã kiểm chéo 6 chuỗi trong `booking.md`
và đều có thật, giữ đúng mức đó. Không chép bố cục, màu, biểu tượng hay tên khối của Base/Lark.
Ví dụ cần tên người thì đặt tên giả ("Nguyễn Văn A", "Phòng Kỹ thuật"); không dùng tên người thật,
không dùng dữ liệu thật.

## Xong thì làm gì

Mỗi sản phẩm một commit, push ngay vào nhánh `docs/antigravity-dot4`.
Không `checkout` nhánh khác, không đụng `main`, không xóa worktree nào. Không đẩy NotebookLM.
Hết gói 4 thì dừng và báo, đừng tự tìm việc ngoài bốn gói trên.
