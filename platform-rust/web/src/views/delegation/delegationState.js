// Trạng thái suy ra từ máy chủ (trường `state`); nhãn lấy từ /meta, đây chỉ là dự phòng.
export const STATE_LABELS = { upcoming: 'Chưa đến hiệu lực', active: 'Đang hiệu lực', expired: 'Đã hết hạn', cancelled: 'Đã hủy' };
export const STATE_TONES = { upcoming: 'info', active: 'done', expired: 'todo', cancelled: 'cancelled' };
