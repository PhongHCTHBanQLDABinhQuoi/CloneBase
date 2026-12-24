'use strict';
/**
 * Danh mục dùng chung của module Văn bản – Văn thư.
 * Loại văn bản & chữ viết tắt theo Phụ lục III Nghị định 30/2020/NĐ-CP.
 * tl = 1: loại văn bản Trưởng phòng HCTH được ký thừa lệnh (TL.) Giám đốc
 *         (điểm o khoản 2 Điều 7 QĐ 08/QĐ-BQLDA-HCTH: giấy mời, giấy giới thiệu, sao y,
 *          thông báo kết luận chỉ đạo hằng tuần, giấy xác nhận).
 * scope 'in': chỉ dùng khi vào sổ văn bản đến (văn bản của cơ quan khác).
 */
const TYPE_LIST = [
  // code,  tên loại,                                  viết tắt, tl, scope
  ['CV', 'Công văn', '', 0],
  ['QD', 'Quyết định', 'QĐ', 0],
  ['TB', 'Thông báo', 'TB', 0],
  ['TBKL', 'Thông báo kết luận chỉ đạo hằng tuần', 'TB', 1],
  ['BC', 'Báo cáo', 'BC', 0],
  ['TTR', 'Tờ trình', 'TTr', 0],
  ['KH', 'Kế hoạch', 'KH', 0],
  ['BB', 'Biên bản', 'BB', 0],
  ['HD', 'Hướng dẫn', 'HD', 0],
  ['CTR', 'Chương trình', 'CTr', 0],
  ['QC', 'Quy chế', 'QC', 0],
  ['QYD', 'Quy định', 'QyĐ', 0],
  ['HDONG', 'Hợp đồng', 'HĐ', 0],
  ['GM', 'Giấy mời', 'GM', 1],
  ['GGT', 'Giấy giới thiệu', 'GGT', 1],
  ['GUQ', 'Giấy ủy quyền', 'GUQ', 0],
  ['GNP', 'Giấy nghỉ phép', 'GNP', 0],
  ['GXN', 'Giấy xác nhận', 'GXN', 1],
  ['SY', 'Bản sao y', 'SY', 1],
  ['SL', 'Bản sao lục', 'SL', 0],
  ['TRS', 'Bản trích sao', 'TrS', 0],
  ['NQ', 'Nghị quyết (cá biệt)', 'NQ', 0],
  ['CT', 'Chỉ thị', 'CT', 0],
  ['TC', 'Thông cáo', 'TC', 0],
  ['PA', 'Phương án', 'PA', 0],
  ['DEAN', 'Đề án', 'ĐA', 0],
  ['DUAN', 'Dự án', 'DA', 0],
  ['CD', 'Công điện', 'CĐ', 0],
  ['BGN', 'Bản ghi nhớ', 'BGN', 0],
  ['BTT', 'Bản thỏa thuận', 'BTT', 0],
  ['PG', 'Phiếu gửi', 'PG', 0],
  ['PC', 'Phiếu chuyển', 'PC', 0],
  ['PB', 'Phiếu báo', 'PB', 0],
  ['LUAT', 'Luật', '', 0, 'in'],
  ['ND', 'Nghị định', 'NĐ', 0, 'in'],
  ['TT', 'Thông tư', 'TT', 0, 'in'],
  ['KHAC', 'Văn bản khác', '', 0, 'in'],
];
const TYPES = TYPE_LIST.map(([code, name, abbr, tl, scope]) => ({ code, name, abbr, tl: !!tl, scope: scope || 'all' }));
const TYPE = Object.fromEntries(TYPES.map((t) => [t.code, t]));
const IN_TYPE_CODES = TYPES.map((t) => t.code);
const OUT_TYPE_CODES = TYPES.filter((t) => t.scope === 'all').map((t) => t.code);

const URGENCY = { normal: 'Thường', urgent: 'Khẩn', very_urgent: 'Thượng khẩn', flash: 'Hỏa tốc' };
const SECRECY = { normal: 'Thường', confidential: 'Mật', secret: 'Tối mật', top_secret: 'Tuyệt mật' };
const CHANNEL = { qlvb: 'Hệ thống QLVB', email: 'Thư điện tử công vụ', post: 'Bưu chính', direct: 'Trực tiếp' };
const IN_STATUS = { registered: 'Đã vào sổ', pending_direction: 'Chờ chỉ đạo', processing: 'Đang xử lý', done: 'Đã xử lý', archived: 'Lưu' };
const OUT_STATUS = {
  draft: 'Dự thảo', reviewing: 'Chờ ký nháy', signing: 'Chờ ký', signed: 'Đã ký – chờ cấp số, phát hành',
  issued: 'Đã phát hành', returned: 'Bị trả lại',
};
const SIGN_MODE = { gd: 'Giám đốc ký', kt: 'KT. Giám đốc – Phó Giám đốc ký thay', tl: 'TL. Giám đốc – Trưởng phòng HCTH ký thừa lệnh' };
const ROLE = { main: 'Chủ trì', collab: 'Phối hợp', handler: 'Cá nhân giải quyết', info: 'Để biết' };
const URGENCY_PRIORITY = { normal: 'normal', urgent: 'high', very_urgent: 'urgent', flash: 'urgent' };

const PERM = {
  inManage: 'docs.incoming.manage',
  outIssue: 'docs.outgoing.issue',
  direct: 'docs.direct',
  viewAll: 'docs.view_all',
  intIssue: 'docs.internal.issue',
  archive: 'docs.archive.manage',
  /** Tải BẢN GỐC tệp văn bản mật (ngoài bản có dấu chìm) — dữ liệu nhạy cảm: kiểm user.perms.has trực tiếp. */
  secretOriginal: 'docs.secret.original',
};

/**
 * Độ mật theo Luật Bảo vệ bí mật nhà nước 2018 (Điều 8): Tuyệt mật, Tối mật, Mật.
 * Thời hạn bảo vệ bí mật nhà nước mặc định (Điều 19 Luật BVBMNN 2018): Tuyệt mật 30 năm, Tối mật 20 năm, Mật 10 năm
 * — cấu hình được (docs.secret_term_years), HCTH cần xác nhận khi pháp luật thay đổi.
 */
const SECRET_TERM_YEARS = { confidential: 10, secret: 20, top_secret: 30 };
/** Chỉ dẫn phạm vi lưu hành kèm dấu độ mật (Phụ lục I NĐ 30, ô số 11; Luật BVBMNN 2018). */
const SECRET_MARK = { recall: 'Tài liệu thu hồi', named: 'Chỉ người có tên mới được bóc bì' };

/** Liên kết văn bản: văn bản MỚI (from) thay thế / sửa đổi, bổ sung / bãi bỏ văn bản CŨ (to). */
const REL_TYPE = { replace: 'Thay thế', amend: 'Sửa đổi, bổ sung', repeal: 'Bãi bỏ' };
const REL_INVERSE = { replace: 'Bị thay thế bởi', amend: 'Được sửa đổi, bổ sung bởi', repeal: 'Bị bãi bỏ bởi' };
const VALIDITY = { active: 'Còn hiệu lực', pending: 'Chưa có hiệu lực', expired: 'Hết hiệu lực' };

/** Yêu cầu giữ số (duyệt cấp số trước). */
const RES_STATUS = { pending: 'Chờ duyệt cấp số', approved: 'Đã cấp số, chưa dùng', used: 'Đã dùng', rejected: 'Từ chối', cancelled: 'Đã hủy' };
/** Kiểu trường tùy chỉnh theo loại văn bản. */
const CF_TYPES = { text: 'Chữ', textarea: 'Đoạn văn', number: 'Số', date: 'Ngày', select: 'Danh sách chọn' };
const KIND_TABLE = { in: 'doc_incoming', out: 'doc_outgoing', internal: 'doc_internal' };

/** Văn bản nội bộ: dự thảo → trình cấp số → văn thư cấp số theo sổ, ban hành → người nhận đọc, xác nhận. */
const INT_STATUS = { draft: 'Dự thảo', pending: 'Chờ cấp số, ban hành', returned: 'Bị trả lại', issued: 'Đã ban hành' };
/** Hồ sơ lưu trữ (Chương IV NĐ 30/2020/NĐ-CP: lập hồ sơ và nộp lưu hồ sơ vào Lưu trữ cơ quan). */
const ARCHIVE_STATUS = { open: 'Đang lập', closed: 'Đã đóng', submitted: 'Đã nộp lưu' };
const LOAN_STATUS = { borrowed: 'Đang mượn', returned: 'Đã trả' };
const RETENTION_YEARS = [2, 5, 10, 15, 20, 30, 50, 70];
const DOC_KIND = { in: 'Văn bản đến', out: 'Văn bản đi', internal: 'Văn bản nội bộ' };
/** Chuỗi trung tính trả thay cho trích yếu/số của văn bản mà người xem KHÔNG có quyền xem (Rust: `docs::NO_VIEW`). */
const NO_VIEW = '(Không có quyền xem)';
/** Lời lỗi khi xóa văn bản đang là nguồn của một hồ sơ ký điện tử chờ ký (Rust: `docs::SIGNING_LOCKED`). */
const SIGNING_LOCKED = 'Văn bản đang được trình ký — không xóa được';

module.exports = {
  TYPES, TYPE, IN_TYPE_CODES, OUT_TYPE_CODES, URGENCY, SECRECY, CHANNEL, IN_STATUS, OUT_STATUS, SIGN_MODE, ROLE,
  URGENCY_PRIORITY, PERM, INT_STATUS, ARCHIVE_STATUS, LOAN_STATUS, RETENTION_YEARS, DOC_KIND,
  SECRET_TERM_YEARS, SECRET_MARK, REL_TYPE, REL_INVERSE, VALIDITY, RES_STATUS, CF_TYPES, KIND_TABLE,
  NO_VIEW, SIGNING_LOCKED,
};
