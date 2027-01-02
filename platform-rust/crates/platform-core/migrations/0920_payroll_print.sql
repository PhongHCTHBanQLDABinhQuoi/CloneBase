-- Dòng 617 — MẪU IN PHIẾU LƯƠNG bằng tệp Word (.docx) do chính cơ quan tự thiết kế.
--
-- Trước đây chỉ xuất được .xlsx theo khuôn cố định. Nay HC-TH tự soạn phiếu lương trong Word, đặt các
-- chỗ điền dạng {{ma_cot}}, tải lên làm mẫu, rồi in ra cho từng người.
--
-- `placeholders` lưu danh sách chỗ điền đọc được từ chính tệp, để màn hình báo ngay chỗ nào chưa có
-- số liệu tương ứng — thay vì in ra rồi mới thấy ô trống.
CREATE TABLE IF NOT EXISTS pr_print_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  file_id INTEGER NOT NULL,
  placeholders TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_pr_print_tpl_name ON pr_print_templates(name) WHERE deleted_at IS NULL;
