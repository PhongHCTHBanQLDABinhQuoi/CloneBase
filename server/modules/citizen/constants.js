'use strict';
/**
 * Hằng số, nhãn và cấu hình mặc định của module TIẾP CÔNG DÂN – ĐƠN THƯ.
 *
 * Căn cứ pháp lý (mọi thời hạn đều CẤU HÌNH ĐƯỢC tại Cấu hình của module; HCTH rà soát khi pháp luật thay đổi):
 *  - Luật Tiếp công dân 42/2013/QH13; Luật Khiếu nại 02/2011/QH13; Luật Tố cáo 25/2018/QH14 — đều được sửa đổi, bổ sung
 *    bởi Luật số 136/2025/QH15 ngày 10/12/2025 (hiệu lực 01/7/2026).
 *  - Nghị định 124/2020/NĐ-CP (khiếu nại); Thông tư 05/2021/TT-TTCP (quy trình xử lý đơn, mẫu phiếu);
 *    Thông tư 04/2021/TT-TTCP (quy trình tiếp công dân); Nội quy tiếp công dân của Ban (QĐ 14/QĐ-BQLDA-HCTH ngày 29/5/2026).
 *  - Mô hình chính quyền địa phương 2 cấp: không còn cấp huyện; Ban là đơn vị sự nghiệp công lập trực thuộc UBND phường.
 */

const PERM = {
  view: 'citizen.view',
  receive: 'citizen.receive',
  handle: 'citizen.handle',
  manage: 'citizen.manage',
  secret: 'citizen.denunciation',
};

/** Phân loại nội dung (đơn và lượt tiếp). */
const CATEGORY = {
  khieu_nai: 'Khiếu nại',
  to_cao: 'Tố cáo',
  kien_nghi: 'Kiến nghị',
  phan_anh: 'Phản ánh',
};
const RECEPTION_CATEGORY = { ...CATEGORY, khac: 'Hỏi, đề nghị hướng dẫn, nội dung khác' };

/** Nguồn tiếp nhận đơn. */
const SOURCE = {
  direct: 'Trực tiếp (nộp tại Ban, qua buổi tiếp công dân)',
  post: 'Qua dịch vụ bưu chính',
  transfer: 'Cơ quan, tổ chức khác chuyển đến',
  mailbox: 'Hộp thư góp ý của Ban',
  portal: 'Cổng thông tin điện tử, thư điện tử',
  other: 'Hình thức khác',
};

const PETITIONER_KIND = { individual: 'Cá nhân', group: 'Nhiều người (đơn tập thể)', organization: 'Cơ quan, tổ chức' };

/** Hình thức tiếp công dân, loại lịch tiếp. */
const RECEPTION_KIND = {
  regular: 'Tiếp thường xuyên (Tổ Tiếp dân)',
  periodic: 'Tiếp định kỳ của lãnh đạo Ban',
  adhoc: 'Tiếp đột xuất',
};
const SCHEDULE_STATUS = { planned: 'Theo kế hoạch', done: 'Đã tiếp', cancelled: 'Hủy, hoãn' };

/** Hướng xử lý tại buổi tiếp. */
const RECEPTION_RESULT = {
  guided: 'Hướng dẫn, giải thích',
  answered: 'Trả lời trực tiếp',
  petition: 'Tiếp nhận đơn, vào sổ đơn thư',
  forwarded: 'Hướng dẫn đến cơ quan có thẩm quyền',
  report: 'Báo cáo lãnh đạo xin ý kiến chỉ đạo',
  refused: 'Từ chối tiếp',
};
/** Điều 9 Luật Tiếp công dân (sđbs 2025); Điều 7 Nội quy tiếp công dân của Ban. */
const REFUSE_REASON = {
  resolved_case: 'Vụ việc đã được giải quyết đúng pháp luật, đã thông báo hợp lệ nhưng vẫn cố tình khiếu nại, tố cáo kéo dài',
  no_id: 'Không xuất trình được căn cước, giấy tờ tùy thân khi được yêu cầu',
  incapacity: 'Say do dùng chất kích thích, mắc bệnh làm mất khả năng nhận thức, điều khiển hành vi',
  disorder: 'Đe dọa, xúc phạm người tiếp công dân, vi phạm nội quy nơi tiếp công dân',
  other: 'Trường hợp khác theo quy định của pháp luật',
};

/** Trạng thái đơn. */
const STATUS = {
  new: 'Chờ xử lý ban đầu',
  processing: 'Đang giải quyết',
  suspended: 'Tạm đình chỉ',
  resolved: 'Đã giải quyết',
  not_accepted: 'Không thụ lý',
  guided: 'Đã hướng dẫn',
  forwarded: 'Đã chuyển đơn',
  returned: 'Đã trả đơn',
  filed: 'Lưu đơn',
  withdrawn: 'Đã rút đơn',
  terminated: 'Đình chỉ giải quyết',
};
const OPEN_STATUS = ['new', 'processing', 'suspended'];

/** Điều kiện xử lý đơn (Điều 6 Thông tư 05/2021/TT-TTCP; Điều 6 Nội quy tiếp công dân của Ban). */
const CONDITIONS = [
  { key: 'signed', label: 'Có chữ ký gốc hoặc điểm chỉ của người viết đơn (không nhận chữ ký sao chụp)' },
  { key: 'identified', label: 'Ghi rõ họ tên, địa chỉ người viết đơn' },
  { key: 'dated', label: 'Ghi ngày, tháng, năm viết đơn' },
  { key: 'vietnamese', label: 'Viết bằng tiếng Việt (hoặc kèm bản dịch có công chứng)' },
  { key: 'single_target', label: 'Không đồng thời gửi nhiều nơi trong đó có cơ quan có thẩm quyền giải quyết' },
  { key: 'not_guided_before', label: 'Chưa được hướng dẫn, trả lời theo quy định (cùng nội dung)' },
  { key: 'in_time', label: 'Còn thời hiệu khiếu nại (chỉ áp dụng cho đơn khiếu nại)', only: 'khieu_nai' },
];

/** Lý do không thụ lý khiếu nại (Điều 11 Luật Khiếu nại, sđbs 2025) — dùng gợi ý khi chọn. */
const NOT_ACCEPT_REASON = [
  'Quyết định hành chính, hành vi hành chính mang tính nội bộ để chỉ đạo, tổ chức thực hiện nhiệm vụ, công vụ',
  'Không liên quan trực tiếp đến quyền, lợi ích hợp pháp của người khiếu nại',
  'Người khiếu nại không có năng lực hành vi dân sự đầy đủ mà không có người đại diện hợp pháp',
  'Người đại diện không hợp pháp thực hiện khiếu nại',
  'Đơn không có chữ ký hoặc điểm chỉ của người khiếu nại',
  'Thời hiệu, thời hạn khiếu nại đã hết mà không có lý do chính đáng',
  'Khiếu nại đã có quyết định giải quyết khiếu nại lần hai',
  'Có văn bản thông báo đình chỉ giải quyết mà sau 30 ngày người khiếu nại không tiếp tục khiếu nại',
  'Việc khiếu nại đã được Tòa án thụ lý hoặc đã được giải quyết bằng bản án, quyết định của Tòa án',
  'Không đủ điều kiện thụ lý tố cáo (Điều 29 Luật Tố cáo)',
  'Không thuộc thẩm quyền giải quyết của Ban',
];
/** Lý do lưu đơn (Thông tư 05/2021/TT-TTCP). */
const FILE_REASON = {
  duplicate: 'Đơn trùng nội dung đã được hướng dẫn, trả lời hoặc đang xử lý',
  anonymous: 'Đơn nặc danh, mạo danh, không rõ họ tên, địa chỉ',
  unclear: 'Nội dung không rõ ràng, không cụ thể',
  multi_sent: 'Đơn gửi đồng thời nhiều nơi, trong đó có cơ quan có thẩm quyền giải quyết',
  no_signature: 'Đơn không có chữ ký gốc hoặc điểm chỉ',
  other: 'Lý do khác',
};

/** Kết quả giải quyết. */
const RESULT = {
  correct: 'Đúng toàn bộ',
  partly: 'Đúng một phần',
  incorrect: 'Sai toàn bộ',
  accepted: 'Tiếp thu, giải quyết',
  explained: 'Giải thích, trả lời',
  other: 'Kết quả khác',
};
const RESULT_FOR = {
  khieu_nai: ['correct', 'partly', 'incorrect', 'other'],
  to_cao: ['correct', 'partly', 'incorrect', 'other'],
  kien_nghi: ['accepted', 'explained', 'other'],
  phan_anh: ['accepted', 'explained', 'other'],
};

/** Tống đạt văn bản. */
const DELIVERY_METHOD = { direct: 'Trực tiếp (biên bản giao nhận)', post: 'Qua bưu điện (phiếu báo phát)', posting: 'Niêm yết (biên bản niêm yết)' };
const DELIVERY_STATUS = { pending: 'Đang tống đạt', done: 'Đã tống đạt', returned: 'Bị chuyển hoàn, không giao được' };
const DOC_KIND = {
  guide: 'Phiếu hướng dẫn',
  forward: 'Phiếu chuyển đơn',
  accept: 'Thông báo thụ lý',
  reject: 'Thông báo không thụ lý',
  extend: 'Văn bản gia hạn giải quyết',
  suspend: 'Quyết định tạm đình chỉ',
  terminate: 'Quyết định đình chỉ',
  answer: 'Văn bản trả lời',
  decision: 'Quyết định giải quyết, kết luận',
  returned: 'Văn bản trả đơn',
  other: 'Văn bản khác',
};

/** Theo dõi sau giải quyết. */
const FOLLOWUP_KIND = {
  complaint2: 'Khiếu nại lần hai, khiếu nại tiếp',
  denounce_again: 'Tố cáo tiếp',
  lawsuit: 'Khởi kiện vụ án hành chính',
  other: 'Theo dõi khác',
};

/** Mẫu văn bản (mẫu in mặc định HTML + mẫu .docx do quản trị tải lên). */
const TEMPLATE_KIND = {
  guide: 'Phiếu hướng dẫn (Mẫu số 02, 05 Thông tư 05/2021/TT-TTCP)',
  forward: 'Phiếu chuyển đơn (Mẫu số 03, 04 Thông tư 05/2021/TT-TTCP)',
  accept: 'Thông báo thụ lý giải quyết',
  reject: 'Thông báo không thụ lý giải quyết',
};

const ACTION_LABEL = {
  create: 'vào sổ', update: 'cập nhật thông tin', accept: 'thụ lý', reject: 'không thụ lý', guide: 'hướng dẫn', forward: 'chuyển đơn',
  return: 'trả đơn', file: 'lưu đơn', withdraw: 'rút đơn', suspend: 'tạm đình chỉ', resume: 'tiếp tục giải quyết', terminate: 'đình chỉ',
  extend: 'gia hạn', extend_initial: 'kéo dài thời hạn xử lý ban đầu', resolve: 'ghi kết quả giải quyết', reopen: 'mở lại',
  followup: 'theo dõi sau giải quyết', note: 'ghi chú', assign: 'giao xử lý', delivery: 'tống đạt', workflow: 'tạo phiếu quy trình',
  set_due: 'điều chỉnh hạn',
};

/**
 * Cấu hình mặc định. unit: 'work' = ngày làm việc (lịch làm việc của hệ thống, trừ T7, CN, ngày lễ), 'cal' = ngày theo lịch.
 *  initial_*: thời hạn xử lý ban đầu (phân loại, thụ lý/không thụ lý, hướng dẫn, chuyển đơn) kể từ ngày nhận đơn.
 *  resolve_*: thời hạn giải quyết kể từ ngày thụ lý; complex_days: tối đa khi vụ việc phức tạp (đặt khi gia hạn).
 *  ext_days/ext_max: mỗi lần gia hạn thêm bao nhiêu ngày, tối đa mấy lần (tố cáo).
 */
const DEFAULT_CONFIG = {
  types: {
    khieu_nai: {
      label: 'Khiếu nại lần đầu',
      initial_days: 7, initial_unit: 'work', initial_max_days: 7,
      resolve_days: 30, resolve_unit: 'cal', complex_days: 45, ext_days: 0, ext_max: 0,
      basis: 'Thụ lý: 07 ngày làm việc (Điều 27 Luật Khiếu nại, sđbs bởi Luật 136/2025/QH15). Giải quyết lần đầu: không quá 30 ngày kể từ ngày thụ lý, vụ việc phức tạp không quá 45 ngày (Điều 28).',
    },
    khieu_nai_2: {
      label: 'Khiếu nại lần hai',
      initial_days: 7, initial_unit: 'work', initial_max_days: 7,
      resolve_days: 45, resolve_unit: 'cal', complex_days: 60, ext_days: 0, ext_max: 0,
      basis: 'Thụ lý: 07 ngày làm việc (Điều 36 Luật Khiếu nại, sđbs 2025). Giải quyết lần hai: không quá 45 ngày, phức tạp không quá 60 ngày (Điều 37). Lưu ý mô hình 2 cấp: lần hai đối với quyết định của Chủ tịch UBND cấp xã do Chủ tịch UBND cấp tỉnh giải quyết (khoản 2 Điều 21).',
    },
    to_cao: {
      label: 'Tố cáo',
      initial_days: 7, initial_unit: 'work', initial_max_days: 10,
      resolve_days: 30, resolve_unit: 'cal', complex_days: 0, ext_days: 30, ext_max: 2,
      basis: 'Xử lý ban đầu: 07 ngày làm việc, kéo dài không quá 10 ngày làm việc (Điều 24 Luật Tố cáo); chuyển đơn không thuộc thẩm quyền: 05 ngày làm việc. Giải quyết: không quá 30 ngày kể từ ngày thụ lý; phức tạp gia hạn 01 lần, đặc biệt phức tạp 02 lần, mỗi lần không quá 30 ngày (Điều 30).',
    },
    kien_nghi: {
      label: 'Kiến nghị',
      initial_days: 10, initial_unit: 'work', initial_max_days: 10,
      resolve_days: 30, resolve_unit: 'cal', complex_days: 0, ext_days: 15, ext_max: 1,
      basis: 'Xử lý ban đầu: 10 ngày (Điều 28 Luật Tiếp công dân; Thông tư 05/2021/TT-TTCP) — cần đối chiếu bản hợp nhất về cách tính ngày. Thời hạn giải quyết kiến nghị chưa có quy định chung: Ban tự quy định, HCTH xác nhận.',
    },
    phan_anh: {
      label: 'Phản ánh',
      initial_days: 10, initial_unit: 'work', initial_max_days: 10,
      resolve_days: 30, resolve_unit: 'cal', complex_days: 0, ext_days: 15, ext_max: 1,
      basis: 'Như kiến nghị: xử lý ban đầu 10 ngày (Điều 28 Luật Tiếp công dân); thời hạn giải quyết do Ban quy định, HCTH xác nhận.',
    },
  },
  remind_days: 3,                  // nhắc trước hạn (ngày làm việc)
  shift_holiday: true,             // hạn tính theo ngày lịch rơi vào ngày nghỉ → ngày làm việc kế tiếp (Điều 148 Bộ luật Dân sự 2015)
  limitation_days: 90,             // thời hiệu khiếu nại (Điều 9 Luật Khiếu nại)
  appeal_days: 30,                 // thời hạn khiếu nại lần hai kể từ khi nhận quyết định lần đầu (Điều 33)
  forward_days: 5,                 // chuyển đơn tố cáo không thuộc thẩm quyền (khoản 2 Điều 24 Luật Tố cáo) — ngày làm việc, để nhắc
  report_period: 'calendar',       // 'calendar' = theo tháng dương lịch; 'cutoff15' = từ ngày 15 tháng trước đến ngày 14 tháng cuối kỳ
  public_lookup: false,            // tra cứu tình trạng đơn bằng mã tra cứu (mặc định TẮT)
  lookup_limit: 10,                // số lượt tra cứu tối đa mỗi địa chỉ IP trong khung thời gian
  lookup_window_min: 15,
  create_task_default: true,       // giao xử lý thì tạo công việc
  place: 'Bình Quới',
  signer_title: 'GIÁM ĐỐC',
  signer_name: '',
  doc_symbol: 'BQLDA-HCTH',
  authorities: [
    { value: 'ban', label: 'Thuộc thẩm quyền giải quyết của Giám đốc Ban QLDA' },
    { value: 'ubnd_phuong', label: 'Thuộc thẩm quyền Chủ tịch UBND phường Bình Quới (Ban tham mưu hoặc chuyển đơn)' },
    { value: 'ubnd_tp', label: 'Thuộc thẩm quyền UBND Thành phố, sở, ngành Thành phố' },
    { value: 'court', label: 'Thuộc thẩm quyền Tòa án, cơ quan tiến hành tố tụng' },
    { value: 'other', label: 'Thuộc thẩm quyền cơ quan, tổ chức khác' },
  ],
  fields: [
    'Bồi thường, hỗ trợ, tái định cư', 'Đất đai', 'Đầu tư xây dựng, chất lượng công trình', 'Trật tự xây dựng, môi trường',
    'Chế độ, chính sách', 'Cán bộ, viên chức, người lao động', 'Lĩnh vực khác',
  ],
};

module.exports = {
  PERM, CATEGORY, RECEPTION_CATEGORY, SOURCE, PETITIONER_KIND, RECEPTION_KIND, SCHEDULE_STATUS, RECEPTION_RESULT, REFUSE_REASON,
  STATUS, OPEN_STATUS, CONDITIONS, NOT_ACCEPT_REASON, FILE_REASON, RESULT, RESULT_FOR, DELIVERY_METHOD, DELIVERY_STATUS, DOC_KIND,
  FOLLOWUP_KIND, TEMPLATE_KIND, ACTION_LABEL, DEFAULT_CONFIG,
};
