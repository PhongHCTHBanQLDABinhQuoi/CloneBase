// Nhãn và hàm mô tả luật bằng chữ, dùng chung trong phân hệ Tự động hóa.
export const RUN_STATUS = {
  success: { label: 'Thành công', tone: 'done' },
  partial: { label: 'Lỗi một phần', tone: 'review' },
  failed: { label: 'Lỗi', tone: 'danger' },
  skipped: { label: 'Bỏ qua', tone: 'cancelled' },
  running: { label: 'Đang chạy', tone: 'doing' }
};
export const runStatus = (s) => RUN_STATUS[s] || { label: s || '—', tone: 'todo' };

export const TRIGGER = { event: 'Sự kiện', manual: 'Chạy thủ công', retry: 'Chạy lại' };

export const RECIPIENT_KINDS = {
  user: 'Người cụ thể',
  dept: 'Phòng',
  role: 'Vai trò',
  var: 'Người trong dữ liệu sự kiện',
  var_head: 'Trưởng phòng của người trong dữ liệu',
  var_leader: 'Lãnh đạo phụ trách của người trong dữ liệu',
  var_dept: 'Trưởng phòng theo mã phòng trong dữ liệu'
};
export const PRIORITY = { low: 'Thấp', normal: 'Bình thường', high: 'Cao', urgent: 'Khẩn' };
export const WF_OPS = {
  advance: 'Chuyển sang bước kế tiếp',
  rollback: 'Trả về bước trước',
  complete: 'Hoàn thành phiếu (đang ở bước cuối)',
  fail: 'Đánh dấu thất bại'
};

export const toOptions = (map) => Object.entries(map || {}).map(([value, label]) => ({ value, label }));

export function scheduleText(s, event) {
  if (event === 'schedule.on.webhook') return 'chạy ngay khi nhận lời gọi';
  if (event.startsWith('schedule.on.')) return event === 'schedule.on.request_overdue' ? `quá ${s.days_before} ngày` : 'quét mỗi phút';
  const parts = [`lúc ${s.time}`];
  if (event === 'schedule.weekly') parts.push(s.weekday === 7 ? 'Chủ nhật' : `thứ ${s.weekday + 1}`);
  if (event === 'schedule.monthly') parts.push(s.day === 'last' ? 'ngày cuối tháng' : `ngày ${s.day}`);
  if (event === 'schedule.date_reminder') parts.push(`trước ${s.days_before} ngày theo ${s.source === 'table' ? 'cột ngày của bảng' : 'hạn công việc'}`);
  return parts.join(', ');
}

export function eventLabel(meta, name) {
  return meta?.events?.find((e) => e.name === name)?.label || name;
}

export function recipientText(meta, dir, r) {
  if (!r?.kind) return '(chưa chọn)';
  if (r.kind === 'user') return r.id ? dir.userName(r.id) : '(chưa chọn người)';
  if (r.kind === 'dept') return `${r.scope === 'head' ? 'Trưởng phòng' : 'Toàn bộ nhân sự'} ${r.id ? dir.deptName(r.id) : '(chưa chọn phòng)'}`;
  if (r.kind === 'role') return `Vai trò ${meta?.roles?.find((x) => x.code === r.code)?.name || r.code || '(chưa chọn)'}`;
  return `${RECIPIENT_KINDS[r.kind] || r.kind} (${r.field || '—'})`;
}

export function conditionText(meta, cond) {
  const groups = (cond?.groups || []).filter((g) => g.items?.length);
  if (!groups.length) return 'Mọi trường hợp';
  return groups
    .map((g) => `(${g.items
      .map((it) => {
        const op = meta?.ops?.[it.op] || it.op;
        const val = ['empty', 'not_empty'].includes(it.op) ? '' : ` “${it.value ?? ''}”`;
        return `${it.source === 'object' ? 'đối tượng.' : ''}${it.field} ${op}${val}`;
      })
      .join(g.match === 'any' ? ' hoặc ' : ' và ')})`)
    .join(cond.match === 'any' ? ' HOẶC ' : ' VÀ ');
}

export function actionText(meta, dir, a) {
  const c = a?.config || {};
  switch (a?.type) {
    case 'create_task': return `Tạo công việc “${c.title || ''}” giao ${recipientText(meta, dir, c.assignee)}`;
    case 'notify': return `Thông báo “${c.title || ''}” tới ${(c.recipients || []).map((r) => recipientText(meta, dir, r)).join(', ') || '(chưa chọn)'}`;
    case 'workflow': return `${WF_OPS[c.op] || c.op} phiếu ${c.job || '{{id}}'}`;
    case 'create_record': return `Tạo bản ghi trong bảng ${meta?.tables?.find((t) => t.id === c.table_id)?.name || `#${c.table_id ?? '—'}`}`;
    case 'chat': return `Nhắn vào kênh ${meta?.conversations?.find((x) => x.id === c.conversation_id)?.name || `#${c.conversation_id ?? '—'}`}`;
    case 'webhook': return `Gọi webhook ${c.url || ''}`;
    default: return meta?.actions?.[a?.type] || a?.type || '—';
  }
}

export function blankAction(type) {
  const config = {
    create_task: { title: 'Xử lý: {{title}}', description: '', assignee: { kind: 'user', id: null }, due: { kind: 'days', days: 3 }, priority: 'normal', followers: [], require_approval: true },
    notify: { recipients: [{ kind: 'user', id: null }], title: '{{event_label}}: {{title}}', body: '', link: '' },
    workflow: { op: 'advance', job: '{{id}}', note: '', reason: '', assignee: null },
    create_record: { table_id: null, values: [] },
    chat: { conversation_id: null, body: '{{event_label}}: {{title}}' },
    webhook: { url: 'https://', secret: '', fields: [] }
  }[type];
  return { type, config };
}

/** Đường dẫn trong ứng dụng có trang tương ứng hay không (tránh mở link rơi về trang chủ). */
export function canOpen(router, link) {
  if (!link || !link.startsWith('/')) return false;
  const m = router.resolve(link).matched;
  return !!m.length && !m[0].path.includes('pathMatch');
}
