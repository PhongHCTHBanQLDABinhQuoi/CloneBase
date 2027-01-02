'use strict';
/**
 * Danh mục của module LIÊN KẾT TỰ ĐỘNG: sự kiện chuẩn (hợp đồng liên module ở docs chỉ dẫn đợt 3), cách đọc lại đối tượng
 * qua dịch vụ của module nguồn (có kiểm quyền xem của người chạy luật), phép so sánh, loại hành động, mẫu luật dựng sẵn.
 */

const EVENTS = [
  { name: 'task.created', label: 'Công việc được giao', group: 'Công việc', fields: ['id', 'title', 'actor_id', 'assignee_id', 'assigner_id', 'priority', 'due_date', 'project_id', 'department_id'] },
  { name: 'task.status', label: 'Công việc đổi trạng thái', group: 'Công việc', fields: ['id', 'title', 'from', 'to', 'actor_id', 'task.assignee_id', 'task.priority', 'task.department_id'] },
  { name: 'task.done', label: 'Công việc hoàn thành', group: 'Công việc', fields: ['id', 'title', 'actor_id', 'assignee_id', 'department_id'] },
  { name: 'request.created', label: 'Đề xuất được gửi', group: 'Đề xuất', fields: ['id', 'title', 'code', 'type_id', 'type_name', 'actor_id', 'requester_id', 'department_id'] },
  { name: 'request.approved', label: 'Đề xuất được duyệt', group: 'Đề xuất', fields: ['id', 'title', 'code', 'type_id', 'type_name', 'actor_id', 'requester_id', 'department_id'] },
  { name: 'request.rejected', label: 'Đề xuất bị từ chối', group: 'Đề xuất', fields: ['id', 'title', 'code', 'type_id', 'type_name', 'actor_id', 'requester_id'] },
  { name: 'request.returned', label: 'Đề xuất bị trả lại để bổ sung', group: 'Đề xuất', fields: ['id', 'title', 'code', 'type_id', 'type_name', 'actor_id', 'requester_id'] },
  { name: 'workflow.created', label: 'Phiếu quy trình được tạo', group: 'Quy trình', fields: ['id', 'title', 'code', 'template_id', 'template_name', 'actor_id'] },
  { name: 'workflow.stage', label: 'Phiếu quy trình chuyển bước', group: 'Quy trình', fields: ['id', 'title', 'code', 'template_id', 'template_name', 'step_name', 'actor_id', 'assignee_id'] },
  { name: 'workflow.done', label: 'Phiếu quy trình hoàn thành', group: 'Quy trình', fields: ['id', 'title', 'code', 'template_id', 'template_name', 'actor_id'] },
  { name: 'workflow.failed', label: 'Phiếu quy trình thất bại', group: 'Quy trình', fields: ['id', 'title', 'code', 'template_id', 'template_name', 'reason', 'actor_id'] },
  { name: 'docs.incoming.created', label: 'Văn bản đến được tiếp nhận', group: 'Văn bản', fields: ['id', 'title', 'number', 'symbol', 'issuer', 'urgency', 'actor_id'] },
  { name: 'docs.outgoing.issued', label: 'Văn bản đi được phát hành', group: 'Văn bản', fields: ['id', 'title', 'number', 'symbol', 'actor_id'] },
  { name: 'esign.completed', label: 'Hồ sơ ký số hoàn tất', group: 'Ký số', fields: ['id', 'title', 'code', 'actor_id', 'source_type', 'source_id'] },
  { name: 'timeoff.approved', label: 'Đơn nghỉ phép được duyệt', group: 'Nghỉ phép', fields: ['id', 'title', 'user_id', 'type_name', 'from_date', 'to_date', 'days', 'actor_id'] },
  { name: 'meeting.created', label: 'Cuộc họp được tạo', group: 'Lịch họp', fields: ['id', 'title', 'start_at', 'end_at', 'chair_id', 'actor_id'] },
  { name: 'citizen.petition.created', label: 'Tiếp nhận đơn của công dân', group: 'Tiếp công dân', fields: ['id', 'title', 'code', 'kind', 'actor_id'] },
  { name: 'gpmb.case.updated', label: 'Hồ sơ bồi thường, giải phóng mặt bằng được cập nhật', group: 'Bồi thường, GPMB', fields: ['id', 'title', 'code', 'status', 'actor_id'] },
  { name: 'tables.record.created', label: 'Bản ghi bảng dữ liệu được tạo', group: 'Bảng dữ liệu', fields: ['id', 'title', 'table_id', 'table_name', 'source', 'form_id', 'actor_id'] },
  // Do 02/01/2027: nam su kien duoi day may chu VAN PHAT tu lau (webhook nhan duoc), nhung khong
  // co trong danh sach nay nen nguoi dung KHONG chon duoc lam dieu kien cho luat tu dong hoa.
  { name: 'recruit.hired', label: 'Người trúng tuyển được tiếp nhận thành nhân sự', group: 'Tuyển dụng', fields: ['id', 'user_id', 'actor_id'] },
  { name: 'training.completed', label: 'Học viên hoàn thành khóa đào tạo', group: 'Đào tạo', fields: ['id', 'title', 'course_id', 'user_id', 'actor_id'] },
  { name: 'request.updated', label: 'Đề xuất được sửa', group: 'Đề xuất', fields: ['id', 'actor_id'] },
  { name: 'request.deleted', label: 'Đề xuất bị xóa', group: 'Đề xuất', fields: ['id', 'actor_id'] },
  { name: 'workflow.updated', label: 'Phiếu quy trình được sửa (đổi người xử lý, sửa thông tin)', group: 'Quy trình', fields: ['id', 'title', 'code', 'template_id', 'status', 'step_id', 'assignee_id', 'change', 'actor_id'] },
];
const EVENT_MAP = new Map(EVENTS.map((e) => [e.name, e]));

/**
 * Đối tượng đọc lại theo tiền tố tên sự kiện. load(ctx, payload) → hàng CSDL | null; canView(ctx, user, obj) → bool;
 * link(obj, payload) → đường dẫn giao diện. Dịch vụ có thể chưa có (module chưa cài) → bỏ qua.
 */
const OBJECTS = [
  {
    prefix: 'task.', entity: 'task', label: 'Công việc', has: (ctx) => !!ctx.tasksService,
    load: (ctx, p) => ctx.tasksService.get(p.id), canView: (ctx, u, o) => ctx.tasksService.canView(u, o), link: (o) => `/tasks/${o.id}`,
    fields: ['title', 'status', 'priority', 'progress', 'assignee_id', 'assigner_id', 'department_id', 'project_id', 'due_date', 'start_date', 'source_type', 'source_id', 'created_by'],
  },
  {
    prefix: 'request.', entity: 'request', label: 'Đề xuất', has: (ctx) => !!ctx.requestsService,
    load: (ctx, p) => ctx.requestsService.get(p.id), canView: (ctx, u, o) => ctx.requestsService.canView(u, o), link: (o) => `/requests/${o.id}`,
    fields: ['code', 'title', 'type_id', 'type_name', 'status', 'urgent', 'requester_id', 'department_id', 'submitted_at', 'decided_at', 'data.<mã trường>'],
  },
  {
    prefix: 'workflow.', entity: 'workflow_job', label: 'Phiếu quy trình', has: (ctx) => !!ctx.workflowService,
    load: (ctx, p) => ctx.workflowService.get(p.id), canView: (ctx, u, o) => ctx.workflowService.canView(u, o), link: (o) => `/workflow/jobs/${o.id}`,
    fields: ['code', 'title', 'template_id', 'status', 'current_step_id', 'assignee_id', 'department_id', 'created_by', 'urgent', 'fail_reason', 'step_due_at', 'data.<mã trường>'],
  },
  {
    prefix: 'docs.incoming.', entity: 'doc_incoming', label: 'Văn bản đến', has: (ctx) => !!(ctx.docsService && ctx.docsService.getIn),
    load: (ctx, p) => ctx.docsService.getIn(p.id), canView: (ctx, u, o) => ctx.entities.canView(u, 'doc_incoming', o.id), link: (o) => `/docs/incoming/${o.id}`,
    fields: ['number', 'symbol', 'issuer', 'type_code', 'summary', 'urgency', 'status', 'due_date', 'leader_id', 'main_user_id', 'main_dept_id'],
  },
  {
    prefix: 'docs.outgoing.', entity: 'doc_outgoing', label: 'Văn bản đi', has: (ctx) => !!(ctx.docsService && ctx.docsService.getOut),
    load: (ctx, p) => ctx.docsService.getOut(p.id), canView: (ctx, u, o) => ctx.entities.canView(u, 'doc_outgoing', o.id), link: (o) => `/docs/outgoing/${o.id}`,
    fields: ['number', 'symbol', 'type_code', 'summary', 'urgency', 'status', 'dept_id', 'drafter_id', 'signer_id', 'issued_date'],
  },
  {
    prefix: 'esign.', entity: 'esign_doc', label: 'Hồ sơ ký số', has: (ctx) => !!(ctx.esignService && ctx.esignService.get),
    load: (ctx, p) => ctx.esignService.get(p.id), canView: (ctx, u, o) => ctx.entities.canView(u, 'esign_doc', o.id), link: (o) => `/esign/${o.id}`,
    fields: ['code', 'title', 'status', 'source_type', 'source_id', 'due_date', 'created_by', 'completed_at'],
  },
  {
    prefix: 'timeoff.', entity: 'timeoff_request', label: 'Đơn nghỉ phép', has: (ctx) => !!(ctx.timeoffService && ctx.timeoffService.get),
    load: (ctx, p) => ctx.timeoffService.get(p.id), canView: (ctx, u, o) => ctx.entities.canView(u, 'timeoff_request', o.id), link: (o) => `/timeoff/${o.id}`,
    fields: ['user_id', 'department_id', 'type_name', 'from_date', 'to_date', 'days', 'status', 'handover_user_id', 'decided_by'],
  },
  {
    prefix: 'meeting.', entity: 'meeting', label: 'Cuộc họp', has: (ctx) => !!(ctx.meetingsService && ctx.meetingsService.get),
    load: (ctx, p) => ctx.meetingsService.get(p.id), canView: (ctx, u, o) => ctx.entities.canView(u, 'meeting', o.id), link: (o) => `/meetings/${o.id}`,
    fields: ['title', 'kind', 'start_at', 'end_at', 'room_id', 'location', 'chair_id', 'secretary_id', 'department_id', 'status'],
  },
  {
    prefix: 'tables.record.', entity: 'tables_record', label: 'Bản ghi bảng dữ liệu', has: (ctx) => !!ctx.tablesService,
    load: (ctx, p) => (p.table_id ? ctx.tablesService.getRecord(p.table_id, p.id) : null),
    canView: (ctx, u, o) => ctx.tablesService.canViewTable(u, o.table_id), link: (o) => `/tables/${o.table_id}?record=${o.id}`,
    fields: ['label', 'table_id', 'table_name', 'seq', 'source', 'created_by', 'values.<Tên cột>'],
  },
  // Tiếp công dân: chỉ đọc các trường thủ tục (mã, nguồn, phân loại, trạng thái, hạn) — KHÔNG đọc tên, địa chỉ, nội dung đơn
  {
    prefix: 'citizen.', entity: 'citizen_petition', label: 'Đơn của công dân', has: (ctx) => !!(ctx.citizenService && ctx.citizenService.getPetition),
    load: (ctx, p) => ctx.citizenService.getPetition(p.id),
    canView: (ctx, u, o) => !!ctx.citizenService.canViewPetition(u, o), link: (o) => `/citizen/${o.id}`,
    pick: ['id', 'code', 'received_date', 'source', 'category', 'field', 'status', 'handler_id', 'handler_dept_id', 'resolve_due', 'is_complex', 'confidential'],
    fields: ['code', 'received_date', 'source', 'category', 'field', 'status', 'handler_id', 'handler_dept_id', 'resolve_due'],
  },
  // Bồi thường – GPMB: dịch vụ không công bố hàm đọc hồ sơ (thông tin người dân) → chỉ dùng dữ liệu sự kiện (mã hồ sơ)
  {
    prefix: 'gpmb.', entity: null, label: 'Hồ sơ GPMB', has: () => false,
    load: () => null, canView: () => false, link: (o) => `/gpmb/${o.id}`, fields: [],
  },
];
const objectFor = (eventName) => OBJECTS.find((o) => String(eventName).startsWith(o.prefix)) || null;

const OPS = {
  eq: 'bằng', neq: 'khác', contains: 'có chứa', not_contains: 'không chứa', gt: 'lớn hơn', lt: 'nhỏ hơn', gte: 'lớn hơn hoặc bằng',
  lte: 'nhỏ hơn hoặc bằng', empty: 'để trống', not_empty: 'có giá trị',
};

const ACTIONS = {
  create_task: 'Tạo công việc',
  notify: 'Gửi thông báo trong hệ thống',
  workflow: 'Chuyển bước, đánh dấu thất bại phiếu quy trình',
  create_record: 'Tạo bản ghi bảng dữ liệu',
  chat: 'Gửi tin vào kênh Tin nhắn',
  webhook: 'Gọi webhook ngoài (ký HMAC-SHA256)',
};

/** Khóa có thể chứa dữ liệu nhạy cảm: không đưa vào payload, nhật ký, webhook, biến mẫu. */
const SENSITIVE = /(password|passwd|mat_?khau|secret|token|totp|hash|salary|luong|thu_?nhap|cccd|cmnd|can_?cuoc|identity|id_?card|passport|ho_?chieu|bank|tai_?khoan|account_?no|so_?tk|signature_?img|search_text)/i;

/**
 * Mẫu luật dựng sẵn (người dùng chọn, xem lại rồi lưu — luật chạy dưới danh nghĩa người lưu).
 * resolve(ctx) điền id phòng theo mã phòng của cơ cấu tổ chức hiện có.
 */
function templates(ctx) {
  const dept = (code) => ctx.db.get('SELECT id, name FROM departments WHERE code = ? AND deleted_at IS NULL', code);
  const khtc = dept('KHTC');
  const hcth = dept('HCTH');
  return [
    {
      key: 'request_purchase_task', title: 'Đề xuất Mua sắm được duyệt thì giao việc cho Phòng Kế hoạch – Tài chính',
      description: 'Khi một đề xuất loại "Mua sắm" được duyệt xong, tự tạo công việc cho trưởng Phòng KH-TC thực hiện mua sắm, hạn 5 ngày làm việc.',
      rule: {
        name: 'Giao việc mua sắm sau khi đề xuất được duyệt', event: 'request.approved',
        conditions: { match: 'all', groups: [{ match: 'any', items: [
          { source: 'payload', field: 'type_name', op: 'contains', value: 'Mua sắm' },
          { source: 'object', field: 'type_name', op: 'contains', value: 'Mua sắm' },
        ] }] },
        actions: [{ type: 'create_task', config: {
          title: 'Thực hiện mua sắm theo đề xuất {{code}}: {{title}}',
          description: 'Công việc tạo tự động khi đề xuất {{code}} được duyệt. Xem đề xuất tại {{link}}.',
          assignee: khtc ? { kind: 'dept', id: khtc.id, scope: 'head' } : { kind: 'var', field: 'actor_id' },
          due: { kind: 'days', days: 5 }, priority: 'normal', followers: [{ kind: 'var', field: 'requester_id' }],
        } }],
      },
    },
    {
      key: 'workflow_failed_notify', title: 'Phiếu quy trình thất bại thì báo người phụ trách phòng',
      description: 'Khi phiếu quy trình bị đánh dấu thất bại, gửi thông báo cho trưởng phòng của người tạo phiếu và người tạo phiếu.',
      rule: {
        name: 'Báo trưởng phòng khi phiếu quy trình thất bại', event: 'workflow.failed',
        conditions: { match: 'all', groups: [] },
        actions: [{ type: 'notify', config: {
          recipients: [{ kind: 'var_head', field: 'obj.created_by' }, { kind: 'var', field: 'obj.created_by' }],
          title: 'Phiếu {{obj.code}} thất bại: {{title}}', body: 'Lý do: {{obj.fail_reason}}. Đề nghị xem xét, chỉ đạo xử lý.', link: '',
        } }],
      },
    },
    {
      key: 'incoming_urgent_notify', title: 'Văn bản đến khẩn thì báo Phòng Hành chính – Tổng hợp',
      description: 'Khi tiếp nhận văn bản đến có độ khẩn, gửi thông báo cho trưởng Phòng HCTH để kịp trình xử lý.',
      rule: {
        name: 'Báo văn bản đến khẩn', event: 'docs.incoming.created',
        conditions: { match: 'all', groups: [{ match: 'any', items: [
          { source: 'object', field: 'urgency', op: 'neq', value: 'normal' },
          { source: 'payload', field: 'urgency', op: 'contains', value: 'urgent' },
          { source: 'payload', field: 'urgency', op: 'eq', value: 'flash' },
        ] }] },
        actions: [{ type: 'notify', config: {
          recipients: hcth ? [{ kind: 'dept', id: hcth.id, scope: 'head' }] : [{ kind: 'role', code: 'clerk' }],
          title: 'Văn bản đến khẩn: {{title}}', body: 'Số đến {{obj.number}}, nơi gửi {{obj.issuer}}.', link: '',
        } }],
      },
    },
    {
      key: 'form_record_task', title: 'Có phản hồi biểu mẫu công khai thì giao việc xử lý',
      description: 'Khi bảng dữ liệu nhận bản ghi mới từ biểu mẫu công khai, tạo công việc cho người được chọn xem xét, phản hồi trong 3 ngày làm việc.',
      rule: {
        name: 'Giao xử lý phản hồi biểu mẫu', event: 'tables.record.created',
        conditions: { match: 'all', groups: [{ match: 'all', items: [{ source: 'payload', field: 'source', op: 'eq', value: 'form' }] }] },
        actions: [{ type: 'create_task', config: {
          title: 'Xem xét phản hồi biểu mẫu: {{title}}', description: 'Bảng {{table_name}}. Mở bản ghi: {{link}}',
          assignee: { kind: 'user', id: null }, due: { kind: 'days', days: 3 }, priority: 'normal', followers: [],
        } }],
      },
    },
    {
      key: 'timeoff_chat', title: 'Đơn nghỉ phép được duyệt thì nhắn vào kênh của phòng',
      description: 'Khi đơn nghỉ phép được duyệt, gửi tin vào kênh Tin nhắn được chọn để các đồng nghiệp biết, chủ động bố trí công việc.',
      rule: {
        name: 'Thông báo lịch nghỉ vào kênh phòng', event: 'timeoff.approved',
        conditions: { match: 'all', groups: [] },
        actions: [{ type: 'chat', config: { conversation_id: null, body: '{{user_id|name}} nghỉ từ {{from_date|date}} đến {{to_date|date}}.' } }],
      },
    },
    {
      key: 'request_rejected_webhook', title: 'Đề xuất bị từ chối thì gửi webhook sang hệ thống khác',
      description: 'Ví dụ tích hợp: gửi dữ liệu sự kiện (đã rút gọn, không có nội dung nhạy cảm) tới địa chỉ webhook, có chữ ký HMAC-SHA256.',
      rule: {
        name: 'Webhook đề xuất bị từ chối', event: 'request.rejected',
        conditions: { match: 'all', groups: [] },
        actions: [{ type: 'webhook', config: { url: 'https://', secret: '', fields: [{ key: 'ma_de_xuat', value: '{{code}}' }] } }],
      },
    },
  ];
}

module.exports = { EVENTS, EVENT_MAP, OBJECTS, objectFor, OPS, ACTIONS, SENSITIVE, templates };
