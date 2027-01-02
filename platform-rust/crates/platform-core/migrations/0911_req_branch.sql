-- Dòng 624 / 636: luồng duyệt RẼ NHÁNH dạng cây.
-- Trước đây điều kiện của một bước chỉ làm được một việc: BỎ QUA bước đó. Không có cách nào cho
-- luồng đi hai đường khác nhau rồi nhập lại, kiểu "dưới 20 triệu thì trưởng phòng duyệt là xong,
-- từ 20 triệu trở lên phải qua kế toán trưởng rồi giám đốc".
--   branch_json: [{ "cond": <cây điều kiện>, "goto": "<mã bước đích>" }, ...] + "goto_else"
-- Đích LUÔN là bước ĐỨNG SAU (chặn ngay lúc lưu mẫu), nên luồng không bao giờ chạy vòng.
ALTER TABLE req_steps ADD COLUMN branch_json TEXT;
