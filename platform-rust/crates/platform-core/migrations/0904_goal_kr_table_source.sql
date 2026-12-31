-- Kết quả then chốt lấy số tự động từ một ô tổng hợp của Bảng dữ liệu.
-- `src_user_id` là người được chỉ định: con số luôn tính THEO QUYỀN CỦA NGƯỜI NÀY,
-- không phải người đang xem mục tiêu, để không lọt dữ liệu bảng mà họ không được xem.
ALTER TABLE gl_key_results ADD COLUMN src_table_id INTEGER;
ALTER TABLE gl_key_results ADD COLUMN src_field TEXT;
ALTER TABLE gl_key_results ADD COLUMN src_user_id INTEGER;
ALTER TABLE gl_key_results ADD COLUMN src_error TEXT;
ALTER TABLE gl_key_results ADD COLUMN src_at TEXT;
