# GIAO ANTIGRAVITY — Frontend WAVE 8 (Lane C)

> HCTH giao thêm việc cho Antigravity (16/12/2026). Backend WAVE 8.2 vừa bổ sung rất nhiều endpoint
> native (news/workflow/admin); giao diện Vue cần theo kịp. **CloneBase + Lark gộp chung 1 ứng dụng** →
> UI phải đủ sâu như Base/Lark. **DB CHƯA có dữ liệu thật** nên cứ chạy đầy đủ, nhưng giữ lằn ranh kỹ thuật.

## Phạm vi (chỉ FRONTEND)
Nhánh **`frontend/vue-ui`** (KHÔNG tự merge `main`). Làm **sâu 29 trang `web/src/views/*View.vue`** đã có
khung, cho khớp 100% với backend native hiện tại. Theo **`platform-rust/DESIGN.md`** + **Naive UI (MIT)** +
AppShell/SideNav/PageHeader/StatTile; gọi **API thật ở `/ui`**; ẩn/hiện nút theo cờ `perm` backend trả về;
**không chế màu/nút ngoài design system**.

### Ưu tiên 1 — bám tính năng mới WAVE 8.2
- **NewsView** (Base Inside): kênh (channels), bình chọn (polls), sự kiện (events), kiểm duyệt/duyệt bài,
  trang công ty + CEO letter, Q&A + điểm/bảng xếp hạng, **Kho tri thức (KB)** cây wiki + thư viện.
- **WorkflowView** (Base Workflow): sửa nhiệm vụ, checklist, liên kết Request/Wework, eSign, lưu trữ,
  tags & followers, báo cáo/thống kê quy trình.
- **AdminView** (Base Account + nền tảng): bảng cấu hình email SMTP, sao lưu (backups), API token + nhật ký,
  webhooks (+deliveries), service account, bàn giao (handover), usage, logo; quản lý phòng ban/chức danh.

### Ưu tiên 2 — các module còn mỏng (theo khảo sát `docs/song-song/DOI-CHIEU-TINH-NANG-BASE.md`)
booking (rules/batch), goals (scoreboard/viewers), requests (mẫu/liên kết), docs, meetings (series/stats),
rồi vét các module ≥90% cho đủ nút/bảng/biểu mẫu khớp API.

## ⛔ LẰN RANH KỸ THUẬT (bất kể có dữ liệu hay không — vì tính đúng-đắn & bảo mật)
- **KHÔNG** chạm backend Rust (`crates/**`), `.env`, `data/`, secret/token, logic auth/rbac, migration (.sql).
- Frontend **chỉ gọi API**; UI ẩn/hiện theo `perm` — KHÔNG tự "nới quyền" ở client.
- **Chỉ dùng gói MIT** (Naive UI + lucide-vue-next); KHÔNG thư viện đòi license (đã dính PrimeVue trước đây).
- Build phải **sạch watermark + console** (`npm run build`), Light/Dark chạy OK.
- KHÔNG dữ liệu giả lẫn vào vận hành; KHÔNG tự merge vào `main` (Claude Nền review rồi merge).
- Nguồn tính năng để bám: đọc route trong `crates/platform-web/src/<module>*` (chỉ ĐỌC) hoặc gọi thử API.

## Giao nộp
Mỗi module xong một trang "chất": commit nhánh `frontend/vue-ui`, ghi vào HANG-DOI Lane C, báo Nền review+merge.
Làm mẫu news/workflow/admin "đẹp + đủ" trước rồi nhân pattern ra các module khác.
