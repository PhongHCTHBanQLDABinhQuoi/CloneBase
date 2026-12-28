-- Gói 3: người đứng đầu phê duyệt kết quả trúng tuyển trước khi công bố (tùy chọn, mặc định tắt).
ALTER TABLE rc_campaigns ADD COLUMN approved_at TEXT;
ALTER TABLE rc_campaigns ADD COLUMN approved_by INTEGER;
