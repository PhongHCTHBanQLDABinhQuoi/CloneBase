-- Mức tự tin RIÊNG TỪNG kết quả then chốt (KR).
-- Trước đây mỗi lượt check-in chỉ có MỘT mức tự tin cho cả mục tiêu, nên một mục tiêu
-- có KR đang chệch hướng lẫn KR đúng hướng thì người phụ trách phải chọn một mức chung.
-- Hai cột dưới đây giữ mức tự tin của từng KR: giá trị hiện tại trên chính KR, và giá
-- trị tại thời điểm check-in trong bảng giá trị của lượt check-in đó.
ALTER TABLE gl_key_results ADD COLUMN confidence TEXT;
ALTER TABLE gl_checkin_values ADD COLUMN confidence TEXT;
