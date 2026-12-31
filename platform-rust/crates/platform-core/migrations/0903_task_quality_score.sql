-- Chấm điểm công việc theo THANG ĐIỂM khi duyệt hoàn thành.
-- Trước đây chỉ có `quality` hai giá trị Đạt / Không đạt, nên không xếp được thứ hạng
-- và không tính được điểm trung bình của một người hay một phòng trong kỳ.
-- Thang điểm bật/tắt bằng cấu hình `tasks.quality_scale` (0 = tắt, giữ nguyên Đạt/Không đạt);
-- khi bật thì `quality` vẫn được ghi, suy ra từ `tasks.quality_pass`, để báo cáo cũ không hỏng.
ALTER TABLE tasks ADD COLUMN quality_score REAL;
