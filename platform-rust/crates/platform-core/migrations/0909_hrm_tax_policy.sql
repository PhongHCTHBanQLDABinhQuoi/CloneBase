-- Dòng 615: chính sách thuế TNCN RIÊNG từng nhân sự.
-- Biểu thuế lũy tiến là của cả kỳ lương, nhưng không phải ai cũng tính theo biểu đó: hợp đồng
-- dưới 3 tháng khấu trừ khoán 10% trên thu nhập chịu thuế, cá nhân không cư trú 20%, và có
-- người thuộc diện không khấu trừ (tự quyết toán). Hai trường này là chính sách MẶC ĐỊNH của
-- từng người, bảng lương vẫn sửa tay được cho từng kỳ.
--   tax_policy: 0 = biểu lũy tiến (mặc định) | 1 = khấu trừ khoán theo tỷ lệ | 2 = không khấu trừ
--   tax_rate:   tỷ lệ khấu trừ khoán (%), chỉ dùng khi tax_policy = 1; bỏ trống thì lấy tỷ lệ
--               mặc định của bảng lương.
ALTER TABLE hrm_profiles ADD COLUMN tax_policy INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hrm_profiles ADD COLUMN tax_rate REAL;
