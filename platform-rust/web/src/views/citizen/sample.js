// Dữ liệu MẪU TỔNG HỢP cho chế độ xem mẫu (`?preview=sample`) — đúng hình dạng JSON của `/api/citizen/*`.
// Không phải dữ liệu thật: tên kiểu "Công dân mẫu A", CCCD giả `000000000001`.

const TYPE_KIEN_NGHI = {
  label: 'Kiến nghị', initial_days: 10, initial_unit: 'work', initial_max_days: 10, resolve_days: 30, resolve_unit: 'cal',
  complex_days: 0, ext_days: 15, ext_max: 1, basis: 'Thời hạn mẫu: xử lý ban đầu 10 ngày làm việc; giải quyết 30 ngày kể từ ngày thụ lý.'
};
const TYPE_KHIEU_NAI = {
  label: 'Khiếu nại lần đầu', initial_days: 7, initial_unit: 'work', initial_max_days: 7, resolve_days: 30, resolve_unit: 'cal',
  complex_days: 45, ext_days: 0, ext_max: 0, basis: 'Thời hạn mẫu: thụ lý 07 ngày làm việc; giải quyết lần đầu không quá 30 ngày, phức tạp không quá 45 ngày.'
};
const TYPE_TO_CAO = {
  label: 'Tố cáo', initial_days: 7, initial_unit: 'work', initial_max_days: 10, resolve_days: 30, resolve_unit: 'cal',
  complex_days: 0, ext_days: 30, ext_max: 2, basis: 'Thời hạn mẫu: xử lý ban đầu 07 ngày làm việc (kéo dài không quá 10); giải quyết không quá 30 ngày.'
};

export const SAMPLE_META = {
  perms: {
    view: true, receive: true, handle: true, manage: true, secret: false, see_all: true, can_receive: true, can_handle: true,
    report: true, edit_schedule: true, config: true
  },
  labels: {
    category: { khieu_nai: 'Khiếu nại', to_cao: 'Tố cáo', kien_nghi: 'Kiến nghị', phan_anh: 'Phản ánh' },
    reception_category: { khieu_nai: 'Khiếu nại', to_cao: 'Tố cáo', kien_nghi: 'Kiến nghị', phan_anh: 'Phản ánh', khac: 'Hỏi, đề nghị hướng dẫn, nội dung khác' },
    source: {
      direct: 'Trực tiếp (nộp tại Ban, qua buổi tiếp công dân)', post: 'Qua dịch vụ bưu chính', transfer: 'Cơ quan, tổ chức khác chuyển đến',
      mailbox: 'Hộp thư góp ý của Ban', portal: 'Cổng thông tin điện tử, thư điện tử', other: 'Hình thức khác'
    },
    petitioner_kind: { individual: 'Cá nhân', group: 'Nhiều người (đơn tập thể)', organization: 'Cơ quan, tổ chức' },
    reception_kind: { regular: 'Tiếp thường xuyên (Tổ Tiếp dân)', periodic: 'Tiếp định kỳ của lãnh đạo Ban', adhoc: 'Tiếp đột xuất' },
    schedule_status: { planned: 'Theo kế hoạch', done: 'Đã tiếp', cancelled: 'Hủy, hoãn' },
    reception_result: {
      guided: 'Hướng dẫn, giải thích', answered: 'Trả lời trực tiếp', petition: 'Tiếp nhận đơn, vào sổ đơn thư',
      forwarded: 'Hướng dẫn đến cơ quan có thẩm quyền', report: 'Báo cáo lãnh đạo xin ý kiến chỉ đạo', refused: 'Từ chối tiếp'
    },
    refuse_reason: {
      no_id: 'Không xuất trình được căn cước, giấy tờ tùy thân khi được yêu cầu',
      disorder: 'Đe dọa, xúc phạm người tiếp công dân, vi phạm nội quy nơi tiếp công dân',
      other: 'Trường hợp khác theo quy định của pháp luật'
    },
    status: {
      new: 'Chờ xử lý ban đầu', processing: 'Đang giải quyết', suspended: 'Tạm đình chỉ', resolved: 'Đã giải quyết', not_accepted: 'Không thụ lý',
      guided: 'Đã hướng dẫn', forwarded: 'Đã chuyển đơn', returned: 'Đã trả đơn', filed: 'Lưu đơn', withdrawn: 'Đã rút đơn', terminated: 'Đình chỉ giải quyết'
    },
    result: { correct: 'Đúng toàn bộ', partly: 'Đúng một phần', incorrect: 'Sai toàn bộ', accepted: 'Tiếp thu, giải quyết', explained: 'Giải thích, trả lời', other: 'Kết quả khác' },
    result_for: {
      khieu_nai: ['correct', 'partly', 'incorrect', 'other'], to_cao: ['correct', 'partly', 'incorrect', 'other'],
      kien_nghi: ['accepted', 'explained', 'other'], phan_anh: ['accepted', 'explained', 'other']
    },
    delivery_method: { direct: 'Trực tiếp (biên bản giao nhận)', post: 'Qua bưu điện (phiếu báo phát)', posting: 'Niêm yết (biên bản niêm yết)' },
    delivery_status: { pending: 'Đang tống đạt', done: 'Đã tống đạt', returned: 'Bị chuyển hoàn, không giao được' },
    doc_kind: {
      guide: 'Phiếu hướng dẫn', forward: 'Phiếu chuyển đơn', accept: 'Thông báo thụ lý', reject: 'Thông báo không thụ lý',
      extend: 'Văn bản gia hạn giải quyết', suspend: 'Quyết định tạm đình chỉ', terminate: 'Quyết định đình chỉ', answer: 'Văn bản trả lời',
      decision: 'Quyết định giải quyết, kết luận', returned: 'Văn bản trả đơn', other: 'Văn bản khác'
    },
    followup_kind: { complaint2: 'Khiếu nại lần hai, khiếu nại tiếp', denounce_again: 'Tố cáo tiếp', lawsuit: 'Khởi kiện vụ án hành chính', other: 'Theo dõi khác' },
    template_kind: {
      guide: 'Phiếu hướng dẫn (Mẫu số 02, 05 Thông tư 05/2021/TT-TTCP)', forward: 'Phiếu chuyển đơn (Mẫu số 03, 04 Thông tư 05/2021/TT-TTCP)',
      accept: 'Thông báo thụ lý giải quyết', reject: 'Thông báo không thụ lý giải quyết'
    },
    file_reason: {
      duplicate: 'Đơn trùng nội dung đã được hướng dẫn, trả lời hoặc đang xử lý', anonymous: 'Đơn nặc danh, mạo danh, không rõ họ tên, địa chỉ',
      unclear: 'Nội dung không rõ ràng, không cụ thể', other: 'Lý do khác'
    },
    action: {
      create: 'vào sổ', update: 'cập nhật thông tin', accept: 'thụ lý', reject: 'không thụ lý', guide: 'hướng dẫn', forward: 'chuyển đơn',
      return: 'trả đơn', file: 'lưu đơn', withdraw: 'rút đơn', suspend: 'tạm đình chỉ', resume: 'tiếp tục giải quyết', terminate: 'đình chỉ',
      extend: 'gia hạn', extend_initial: 'kéo dài thời hạn xử lý ban đầu', resolve: 'ghi kết quả giải quyết', reopen: 'mở lại',
      followup: 'theo dõi sau giải quyết', note: 'ghi chú', assign: 'giao xử lý', delivery: 'tống đạt', workflow: 'tạo phiếu quy trình', set_due: 'điều chỉnh hạn'
    }
  },
  open_status: ['new', 'processing', 'suspended'],
  conditions: [
    { key: 'signed', label: 'Có chữ ký gốc hoặc điểm chỉ của người viết đơn (không nhận chữ ký sao chụp)' },
    { key: 'identified', label: 'Ghi rõ họ tên, địa chỉ người viết đơn' },
    { key: 'dated', label: 'Ghi ngày, tháng, năm viết đơn' },
    { key: 'vietnamese', label: 'Viết bằng tiếng Việt (hoặc kèm bản dịch có công chứng)' },
    { key: 'single_target', label: 'Không đồng thời gửi nhiều nơi trong đó có cơ quan có thẩm quyền giải quyết' },
    { key: 'not_guided_before', label: 'Chưa được hướng dẫn, trả lời theo quy định (cùng nội dung)' },
    { key: 'in_time', label: 'Còn thời hiệu khiếu nại (chỉ áp dụng cho đơn khiếu nại)', only: 'khieu_nai' }
  ],
  not_accept_reasons: ['Đơn không có chữ ký hoặc điểm chỉ của người khiếu nại', 'Không thuộc thẩm quyền giải quyết của Ban'],
  authorities: [
    { value: 'ban', label: 'Thuộc thẩm quyền giải quyết của Giám đốc Ban QLDA' },
    { value: 'other', label: 'Thuộc thẩm quyền cơ quan, tổ chức khác' }
  ],
  fields: ['Bồi thường, hỗ trợ, tái định cư', 'Đầu tư xây dựng, chất lượng công trình', 'Trật tự xây dựng, môi trường', 'Lĩnh vực khác'],
  types: { khieu_nai: TYPE_KHIEU_NAI, kien_nghi: TYPE_KIEN_NGHI, phan_anh: { ...TYPE_KIEN_NGHI, label: 'Phản ánh' }, to_cao: TYPE_TO_CAO },
  remind_days: 3,
  public_lookup: false,
  lookup_url: '/api/public/citizen/',
  has_projects: false,
  has_tasks: true,
  has_workflow: false,
  create_task_default: true,
  today: '2026-12-24'
};

const LIST = [
  {
    id: 9003, code: 'DT-2026-9003', received_date: '2026-12-23', source: 'transfer', category: 'to_cao', complaint_round: 1, is_multi: false,
    petitioner: 'Người tố cáo (được giữ bí mật)', people_count: 1,
    summary: '[Dữ liệu mẫu] Tố cáo hành vi giả định của một cá nhân mẫu trong thi hành công vụ.',
    status: 'new', due: '2027-01-01', due_state: 'ok', handler_id: null, handler_name: '', confidential: true, times_sent: 1, eligible: 1,
    closed_at: null, on_time: null, result_kind: null, authority: 'other'
  },
  {
    id: 9001, code: 'DT-2026-9001', received_date: '2026-12-22', source: 'direct', category: 'kien_nghi', complaint_round: 1, is_multi: false,
    petitioner: 'Công dân mẫu A', people_count: 1,
    summary: '[Dữ liệu mẫu] Kiến nghị xem xét che chắn bụi tại công trường mẫu số 1.',
    status: 'processing', due: '2027-01-22', due_state: 'ok', handler_id: 0, handler_name: 'Chuyên viên mẫu', confidential: false, times_sent: 1, eligible: 1,
    closed_at: null, on_time: null, result_kind: null, authority: 'ban'
  },
  {
    id: 9002, code: 'DT-2026-9002', received_date: '2026-12-08', source: 'post', category: 'khieu_nai', complaint_round: 1, is_multi: false,
    petitioner: 'Công dân mẫu B và 1 người khác', people_count: 2,
    summary: '[Dữ liệu mẫu] Khiếu nại phương án hỗ trợ mẫu đối với thửa đất giả định số 00.',
    status: 'new', due: '2026-12-17', due_state: 'overdue', handler_id: null, handler_name: '', confidential: false, times_sent: 2, eligible: 1,
    closed_at: null, on_time: null, result_kind: null, authority: 'ban'
  },
  {
    id: 9000, code: 'DT-2026-9000', received_date: '2026-11-10', source: 'mailbox', category: 'phan_anh', complaint_round: 1, is_multi: false,
    petitioner: 'Công dân mẫu F', people_count: 1,
    summary: '[Dữ liệu mẫu] Phản ánh tiếng ồn thi công ngoài giờ tại công trường mẫu số 2.',
    status: 'resolved', due: null, due_state: null, handler_id: 0, handler_name: 'Chuyên viên mẫu', confidential: false, times_sent: 1, eligible: 1,
    closed_at: '2026-12-01 10:00:00', on_time: true, result_kind: 'explained', authority: 'ban'
  }
];

function baseDetail(row, extra) {
  return {
    ...row,
    summary: row.summary,
    source_org: null, source_doc_no: null, source_doc_date: null, petitioner_kind: 'individual', group_size: null, anonymous: 0,
    categories: [], field: 'Trật tự xây dựng, môi trường', project_ref: null, project_name: null, decision_known_date: null,
    conditions: { signed: true, identified: true, dated: true, vietnamese: true, single_target: true, not_guided_before: true },
    authority_label: 'Thuộc thẩm quyền giải quyết của Giám đốc Ban QLDA', authority_org: null, note: 'Bản ghi mẫu tổng hợp',
    identity_hidden: false, cccd_full: false, lookup_code: 'MAUAA-00001', type_key: row.category, type_cfg: TYPE_KIEN_NGHI,
    handler_dept_name: '', created_by: 0, created_by_name: 'Cán bộ tiếp dân mẫu', created_at: `${row.received_date} 08:30:00`,
    initial_due: row.due, initial_extended: 0, accepted_date: null, accept_doc_no: null, accept_doc_date: null, resolve_due: null,
    is_complex: 0, ext_count: 0, suspended_at: null, suspended_days: 0, closed_due: null,
    close_doc_no: null, close_doc_date: null, close_reason: null, close_to_org: null,
    result_doc_no: null, result_doc_date: null, result_summary: null, resolved_date: null,
    duplicate_of: null, duplicate: null, duplicated_by: [], prev: null, next: null, reception: null, task: null, workflow_job: null,
    deliveries: [], followups: [], files: [],
    history: [{ id: 1, action: 'create', created_at: `${row.received_date} 08:30:00`, user_name: 'Cán bộ tiếp dân mẫu', text: 'vào sổ đơn thư (dữ liệu mẫu)' }],
    can: { edit: true, decide: true, work: true, assign: true, manage: true, receive: true, workflow: false, documents: true },
    ...extra
  };
}

const DETAIL = {
  9001: baseDetail(LIST[1], {
    petitioners: [{ id: 1, full_name: 'Công dân mẫu A', id_number: '********0001', address: 'Số 1 đường Mẫu, khu phố Thử nghiệm', phone: '0900000001', is_representative: 0 }],
    accepted_date: '2026-12-23', accept_doc_no: '01/TB-MAU', accept_doc_date: '2026-12-23', resolve_due: '2027-01-22',
    task: { id: 1, status: 'todo', due_date: '2026-12-30', assignee_id: 0 },
    deliveries: [{
      id: 1, doc_kind: 'accept', doc_no: '01/TB-MAU', doc_date: '2026-12-23', method: 'direct', status: 'done', delivered_date: '2026-12-23',
      recipient: 'Công dân mẫu A', tracking_no: null, note: null, created_by_name: 'Chuyên viên mẫu'
    }],
    history: [
      { id: 1, action: 'create', created_at: '2026-12-22 08:30:00', user_name: 'Cán bộ tiếp dân mẫu', text: 'vào sổ đơn thư (dữ liệu mẫu)' },
      { id: 2, action: 'assign', created_at: '2026-12-22 09:00:00', user_name: 'Lãnh đạo mẫu', text: 'giao Chuyên viên mẫu xử lý, tạo công việc' },
      { id: 3, action: 'accept', created_at: '2026-12-23 10:00:00', user_name: 'Lãnh đạo mẫu', text: 'thụ lý giải quyết từ ngày 23/12/2026; hạn giải quyết 22/01/2027' }
    ]
  }),
  9002: baseDetail(LIST[2], {
    petitioner_kind: 'group', group_size: 6, field: 'Bồi thường, hỗ trợ, tái định cư', decision_known_date: '2026-11-20', type_cfg: TYPE_KHIEU_NAI,
    conditions: { signed: true, identified: true, dated: true, vietnamese: true, single_target: true, not_guided_before: true, in_time: true },
    petitioners: [
      { id: 2, full_name: 'Công dân mẫu B', id_number: '********0002', address: 'Số 2 đường Mẫu, khu phố Thử nghiệm', phone: '0900000002', is_representative: 1 },
      { id: 3, full_name: 'Công dân mẫu C', id_number: '********0003', address: 'Số 3 đường Mẫu, khu phố Thử nghiệm', phone: null, is_representative: 0 }
    ]
  }),
  9003: baseDetail(LIST[0], {
    source_org: 'Cơ quan mẫu X', source_doc_no: '01/PC-MAU', source_doc_date: '2026-12-22', field: 'Cán bộ, viên chức, người lao động',
    authority_label: 'Thuộc thẩm quyền cơ quan, tổ chức khác', authority_org: 'Cơ quan mẫu Y', type_cfg: TYPE_TO_CAO, identity_hidden: true,
    petitioners: [{ id: 4, full_name: '(Được giữ bí mật)', id_number: null, address: null, phone: null, is_representative: 0, hidden: true }]
  }),
  9000: baseDetail(LIST[3], {
    field: 'Đầu tư xây dựng, chất lượng công trình', type_cfg: { ...TYPE_KIEN_NGHI, label: 'Phản ánh' },
    petitioners: [{ id: 5, full_name: 'Công dân mẫu F', id_number: '********0006', address: 'Số 6 đường Mẫu, khu phố Thử nghiệm', phone: '0900000006', is_representative: 0 }],
    accepted_date: '2026-11-12', resolve_due: '2026-12-12', closed_due: '2026-12-12', resolved_date: '2026-12-01',
    result_doc_no: '02/TL-MAU', result_doc_date: '2026-12-01', result_summary: 'Đã giải thích, trả lời (dữ liệu mẫu).',
    can: { edit: false, decide: true, work: true, assign: true, manage: true, receive: true, workflow: false, documents: true },
    followups: [{ id: 1, kind: 'other', date: '2026-12-10', org: null, note: 'Theo dõi mẫu', created_by_name: 'Chuyên viên mẫu' }]
  })
};

export function samplePetitions() {
  return { items: LIST.map((x) => ({ ...x })), total: LIST.length, page: 1, size: 500, can_create: true, see_all: true };
}
export function samplePetition(id) {
  const d = DETAIL[id];
  return d ? JSON.parse(JSON.stringify(d)) : null;
}

export const SAMPLE_OVERVIEW = {
  perms: SAMPLE_META.perms,
  counts: { new: 2, processing: 1, suspended: 0, overdue: 1, soon: 0, mine_open: 1, receptions_month: 2, received_month: 3 },
  mine: [],
  schedules: []
};

const RECEPTIONS = [
  {
    id: 9101, code: 'TD-2026-9101', received_at: '2026-12-23 09:15:00', kind: 'regular', schedule_id: null, receiver_id: 0, host_id: null,
    receiver_name: 'Cán bộ tiếp dân mẫu', host_name: '', co_receivers: [], full_name: 'Công dân mẫu E', address: 'Số 5 đường Mẫu, khu phố Thử nghiệm',
    phone: '0900000005', id_number: '********0005', identity_hidden: false, is_group: false, group_size: null, representatives: [],
    category: 'phan_anh', field: 'Đầu tư xây dựng, chất lượng công trình', project_ref: null, project_name: null,
    content: '[Dữ liệu mẫu] Phản ánh tiếng ồn thi công ngoài giờ tại công trường mẫu số 2.',
    result: 'guided', refuse_reason: null, to_org: null, confidential: false, petition_id: null, petition_code: null,
    created_by: 0, created_by_name: 'Cán bộ tiếp dân mẫu', created_at: '2026-12-23 09:40:00', updated_at: '2026-12-23 09:40:00'
  },
  {
    id: 9102, code: 'TD-2026-9102', received_at: '2026-12-21 14:00:00', kind: 'periodic', schedule_id: 9201, receiver_id: 0, host_id: 0,
    receiver_name: 'Cán bộ tiếp dân mẫu', host_name: 'Lãnh đạo mẫu', co_receivers: [], full_name: '(Được giữ bí mật)', address: null,
    phone: null, id_number: null, identity_hidden: true, is_group: false, group_size: null, representatives: [],
    category: 'to_cao', field: null, project_ref: null, project_name: null,
    content: '[Dữ liệu mẫu] Trình bày nội dung tố cáo giả định (bản ghi được giữ bí mật danh tính).',
    result: 'petition', refuse_reason: null, to_org: null, confidential: true, petition_id: 9003, petition_code: 'DT-2026-9003',
    created_by: 0, created_by_name: 'Cán bộ tiếp dân mẫu', created_at: '2026-12-21 15:00:00', updated_at: '2026-12-21 15:00:00'
  }
];

export function sampleReceptions() {
  return { items: RECEPTIONS.map((x) => ({ ...x })), total: RECEPTIONS.length, page: 1, size: 500, can_create: true };
}
export function sampleReception(id) {
  const x = RECEPTIONS.find((r) => r.id === id);
  if (!x) return null;
  return {
    ...x,
    result_note: x.result === 'guided' ? 'Đã hướng dẫn, giải thích (dữ liệu mẫu).' : null,
    can_edit: true, can_delete: true, can_petition: !x.petition_id && !x.identity_hidden,
    history: [{ id: 1, action: 'create', created_at: x.created_at, user_name: 'Cán bộ tiếp dân mẫu', text: 'vào sổ tiếp công dân' }],
    files: [], visits: 0, schedule: null, warnings: []
  };
}

export function sampleSchedules(from, to) {
  return {
    from, to, can_edit: true,
    items: [
      {
        id: 9201, kind: 'periodic', title: 'Tiếp công dân định kỳ (lịch mẫu)', date: `${from.slice(0, 7)}-21`, start_time: '14:00', end_time: '16:30',
        location: 'Phòng Tiếp công dân (mẫu)', host_id: 0, host_name: 'Lãnh đạo mẫu', member_ids: [], status: 'done', note: null, series_id: null, reception_count: 1
      },
      {
        id: 9202, kind: 'regular', title: 'Tiếp thường xuyên (lịch mẫu)', date: `${from.slice(0, 7)}-28`, start_time: '07:30', end_time: '11:30',
        location: 'Phòng Tiếp công dân (mẫu)', host_id: null, host_name: '', member_ids: [], status: 'planned', note: 'Lịch mẫu tổng hợp', series_id: null, reception_count: 0
      }
    ]
  };
}

export function sampleTemplates() {
  return {
    kinds: SAMPLE_META.labels.template_kind,
    can_manage: true,
    items: [{
      id: 9301, code: 'accept', name: 'Thông báo thụ lý giải quyết', file_id: 1, original_name: 'mau-thong-bao-thu-ly.docx', size: 18432,
      updated_by_name: 'Quản lý mẫu', created_at: '2026-12-01 09:00:00', updated_at: '2026-12-01 09:00:00',
      vars: ['ma_don', 'ngay_nhan_don', 'nguoi_dung_don', 'noi_dung'], unknown: []
    }]
  };
}

export function sampleReport() {
  return {
    range: { from: '2026-12-01', to: '2026-12-31', label: 'Tháng 12 năm 2026 (dữ liệu mẫu)' },
    totals: { receptions: 2, people: 2, petitions: 4, incoming: 3, resolved: 1, open: 3, overdue: 1 },
    rows: [
      { group: true, label: 'I. Công tác tiếp công dân' },
      { label: 'Tổng số lượt tiếp công dân', value: 2, note: 'lượt' },
      { label: 'Số người được tiếp', value: 2, note: 'người' },
      { group: true, label: 'II. Tiếp nhận, xử lý đơn thư' },
      { label: 'Đơn tiếp nhận trong kỳ', value: 3, note: 'đơn' },
      { label: 'Đơn đã giải quyết', value: 1, note: 'đơn' }
    ],
    byType: [
      { category: 'khieu_nai', label: 'Khiếu nại', prior: 0, incoming: 1, total: 1, resolved: 0, on_time: 0, late: 0, closed_other: 0, open: 1 },
      { category: 'to_cao', label: 'Tố cáo', prior: 0, incoming: 1, total: 1, resolved: 0, on_time: 0, late: 0, closed_other: 0, open: 1 },
      { category: 'kien_nghi', label: 'Kiến nghị', prior: 0, incoming: 1, total: 1, resolved: 0, on_time: 0, late: 0, closed_other: 0, open: 1 },
      { category: 'phan_anh', label: 'Phản ánh', prior: 1, incoming: 0, total: 1, resolved: 1, on_time: 1, late: 0, closed_other: 0, open: 0 }
    ],
    list: []
  };
}

export const SAMPLE_USERS = [
  { id: 0, full_name: 'Chuyên viên mẫu', department_name: 'Phòng mẫu', status: 'active' }
];
