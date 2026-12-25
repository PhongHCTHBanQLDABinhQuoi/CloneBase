// Tiện ích dùng chung cho phân hệ Tiếp công dân – Đơn thư (`/api/citizen/*`).
// QUY TẮC PII: không ghi dữ liệu công dân vào console / localStorage / sessionStorage / query string.
// Mọi giá trị hiển thị là đúng giá trị API trả về (đã che theo quyền ở backend).
import { api, request, downloadFile } from '@/api/client';

export { downloadFile };

export const OPEN_STATUS = ['new', 'processing', 'suspended'];

const pad = (n) => String(n).padStart(2, '0');

export function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function nowLocalInput() {
  const d = new Date();
  return `${todayStr()}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtDate(s) {
  if (!s) return '—';
  const p = String(s).slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(s);
}

export function fmtDateTime(s) {
  if (!s) return '—';
  const t = String(s).replace('T', ' ');
  const time = t.slice(11, 16);
  return time ? `${fmtDate(t)} ${time}` : fmtDate(t);
}

/** Nhãn ngắn: bỏ phần chú thích trong ngoặc. */
export function shortLabel(l) {
  return String(l || '').split(' (')[0];
}

export function optsOf(map, short = false) {
  return Object.entries(map || {}).map(([value, label]) => ({ value, label: short ? shortLabel(label) : label }));
}

/** Tra nhãn từ `meta.labels`. */
export function L(meta, group, key) {
  if (key === null || key === undefined || key === '') return '—';
  return meta?.labels?.[group]?.[key] || String(key);
}

export function catLabel(meta, p) {
  if (!p) return '—';
  if (p.category === 'khieu_nai' && Number(p.complaint_round) === 2) return 'Khiếu nại lần hai';
  return L(meta, 'category', p.category);
}

export function dash(v) {
  return v === null || v === undefined || v === '' ? '—' : v;
}

const STATUS_TONE = {
  new: 'review',
  processing: 'doing',
  suspended: 'todo',
  resolved: 'done',
  not_accepted: 'cancelled',
  guided: 'accent',
  forwarded: 'accent',
  returned: 'todo',
  filed: 'todo',
  withdrawn: 'todo',
  terminated: 'cancelled'
};
export function statusTone(s) {
  return STATUS_TONE[s] || 'todo';
}

const CAT_TONE = { khieu_nai: 'review', to_cao: 'danger', kien_nghi: 'info', phan_anh: 'accent', khac: 'todo' };
export function catTone(c) {
  return CAT_TONE[c] || 'todo';
}

export function dueTone(state) {
  if (state === 'overdue') return 'danger';
  if (state === 'soon') return 'review';
  return 'todo';
}
export function dueLabel(state) {
  if (state === 'overdue') return 'Quá hạn';
  if (state === 'soon') return 'Sắp đến hạn';
  return '';
}

export function unitLabel(u) {
  return u === 'work' ? 'ngày làm việc' : 'ngày';
}

/** DELETE có thân JSON (xóa đơn, lượt tiếp cần lý do). */
export function apiDelete(url, body) {
  return request('DELETE', url, body);
}

/** POST multipart (tải mẫu .docx). */
export function uploadForm(url, formData) {
  return request('POST', url, undefined, { form: formData });
}

export function fmtSize(n) {
  const v = Number(n) || 0;
  if (v >= 1048576) return `${(v / 1048576).toFixed(1)} MB`;
  if (v >= 1024) return `${Math.round(v / 1024)} KB`;
  return `${v} B`;
}

/** Danh bạ người dùng đang hoạt động → tùy chọn cho ô chọn. */
export async function loadUserOptions() {
  const res = await api.get('/api/directory/users');
  const list = Array.isArray(res) ? res : (res?.items || res?.users || []);
  return list
    .filter((u) => !u.status || u.status === 'active')
    .map((u) => ({ value: u.id, label: u.department_name ? `${u.full_name} — ${u.department_name}` : (u.full_name || `#${u.id}`) }));
}

/** Chuẩn hóa 1 người (đứng đơn / đại diện) để gửi lên: chỉ các trường biểu mẫu, không gửi lại cột nội bộ. */
export function personBody(x, withRep) {
  const o = {
    full_name: String(x.full_name || '').trim(),
    id_number: String(x.id_number || '').trim() || null,
    address: String(x.address || '').trim() || null,
    phone: String(x.phone || '').trim() || null
  };
  if (withRep) o.is_representative = !!x.is_representative;
  return o;
}

export function personRow(x = {}) {
  return {
    full_name: x.full_name || '',
    id_number: x.id_number || '',
    address: x.address || '',
    phone: x.phone || '',
    is_representative: !!x.is_representative
  };
}

// ───────────────────────────── thao tác xử lý đơn (khớp `action_def` ở backend) ─────────────────────────────
const CLOSE_NOTE = 'Thao tác này kết thúc xử lý đơn. Muốn xử lý tiếp phải do người quản lý công tác tiếp công dân mở lại đơn.';

/** Định nghĩa biểu mẫu cho từng thao tác `POST /petitions/{id}/action/{act}`. */
export function actionDefs(meta, p) {
  const t = p.type_cfg || {};
  const today = todayStr();
  const doc = (suffix = '') => [
    { name: 'doc_no', label: `Số văn bản${suffix}`, type: 'text', max: 100 },
    { name: 'doc_date', label: `Ngày văn bản${suffix}`, type: 'date' }
  ];
  const resultOpts = (meta?.labels?.result_for?.[p.category] || []).map((k) => ({ value: k, label: L(meta, 'result', k) }));
  const needDocNo = ['khieu_nai', 'to_cao'].includes(p.category);
  const extIntro = Number(t.complex_days) > Number(t.resolve_days) && !p.is_complex
    ? `Vụ việc phức tạp: thời hạn giải quyết không quá ${t.complex_days} ${unitLabel(t.resolve_unit)} kể từ ngày thụ lý.`
    : Number(t.ext_max) > Number(p.ext_count || 0)
      ? `Gia hạn lần ${Number(p.ext_count || 0) + 1}/${t.ext_max}, mỗi lần không quá ${t.ext_days} ${unitLabel(t.resolve_unit)}.`
      : 'Đã hết số lần gia hạn theo cấu hình cho loại đơn này.';
  return {
    accept: {
      label: 'Thụ lý', variant: 'accent', title: 'Thụ lý giải quyết đơn',
      intro: `Hạn giải quyết: ${t.resolve_days} ${unitLabel(t.resolve_unit)} kể từ ngày thụ lý${Number(t.complex_days) ? `; vụ việc phức tạp không quá ${t.complex_days} ${unitLabel(t.resolve_unit)}` : ''}.`,
      fields: [{ name: 'accepted_date', label: 'Ngày thụ lý', type: 'date', value: today, required: true }, ...doc(' thông báo thụ lý'), { name: 'note', label: 'Ghi chú', type: 'textarea' }]
    },
    reject: {
      label: 'Không thụ lý', variant: 'secondary', title: 'Không thụ lý giải quyết', closing: true,
      fields: [
        { name: 'pick', label: 'Lý do thường gặp', type: 'select', options: (meta?.not_accept_reasons || []).map((r) => ({ value: r, label: r })), placeholder: 'Chọn để điền nhanh', fill: 'reason', transient: true },
        { name: 'reason', label: 'Lý do không thụ lý', type: 'textarea', required: true },
        ...doc()
      ]
    },
    guide: {
      label: 'Hướng dẫn', variant: 'secondary', title: 'Hướng dẫn người gửi đơn (đơn không thuộc thẩm quyền)', closing: true,
      intro: 'Việc hướng dẫn chỉ thực hiện một lần đối với đơn cùng nội dung (Thông tư 05/2021/TT-TTCP).',
      fields: [{ name: 'to_org', label: 'Cơ quan, người có thẩm quyền', type: 'text', required: true, value: p.authority_org || '' }, ...doc(' phiếu hướng dẫn'), { name: 'note', label: 'Ghi chú', type: 'textarea' }]
    },
    forward: {
      label: 'Chuyển đơn', variant: 'secondary', title: 'Chuyển đơn đến cơ quan có thẩm quyền', closing: true,
      intro: p.category === 'to_cao' ? 'Tố cáo không thuộc thẩm quyền: chuyển trong 05 ngày làm việc kể từ ngày nhận và thông báo cho người tố cáo; giữ bí mật danh tính người tố cáo.' : '',
      fields: [{ name: 'to_org', label: 'Cơ quan nhận đơn chuyển', type: 'text', required: true, value: p.authority_org || '' }, ...doc(' phiếu chuyển'), { name: 'note', label: 'Ghi chú', type: 'textarea' }]
    },
    file: {
      label: 'Lưu đơn', variant: 'secondary', title: 'Lưu đơn (không xử lý)', closing: true,
      fields: [{ name: 'reason_code', label: 'Lý do lưu đơn', type: 'select', options: optsOf(meta?.labels?.file_reason), required: true }, { name: 'reason', label: 'Ghi rõ', type: 'textarea' }]
    },
    return: {
      label: 'Trả đơn', variant: 'secondary', title: 'Trả lại đơn, tài liệu cho người gửi', closing: true,
      fields: [{ name: 'reason', label: 'Lý do trả đơn', type: 'textarea', required: true }, ...doc()]
    },
    withdraw: {
      label: 'Rút đơn', variant: 'secondary', title: 'Ghi nhận rút đơn', closing: true,
      intro: 'Việc rút đơn phải bằng đơn rút hoặc biên bản ghi nhận ý kiến có chữ ký hoặc điểm chỉ của người gửi đơn.',
      fields: [
        { name: 'partial', label: 'Phạm vi', type: 'checkbox', checkLabel: 'Chỉ rút một phần nội dung (phần còn lại tiếp tục giải quyết)' },
        { name: 'date', label: 'Ngày rút', type: 'date', value: today },
        { name: 'note', label: 'Nội dung rút, căn cứ (đơn rút, biên bản)', type: 'textarea', required: true }
      ]
    },
    suspend: {
      label: 'Tạm đình chỉ', variant: 'secondary', title: 'Tạm đình chỉ giải quyết',
      intro: 'Thời gian tạm đình chỉ không tính vào thời hạn giải quyết.',
      fields: [{ name: 'date', label: 'Từ ngày', type: 'date', value: today }, { name: 'reason', label: 'Lý do tạm đình chỉ', type: 'textarea', required: true }, ...doc(' quyết định')]
    },
    resume: {
      label: 'Tiếp tục giải quyết', variant: 'accent', title: 'Tiếp tục giải quyết',
      fields: [{ name: 'date', label: 'Ngày tiếp tục', type: 'date', value: today }, { name: 'note', label: 'Ghi chú', type: 'textarea' }]
    },
    terminate: {
      label: 'Đình chỉ', variant: 'danger', title: 'Đình chỉ giải quyết', closing: true,
      fields: [{ name: 'reason', label: 'Lý do đình chỉ', type: 'textarea', required: true }, ...doc(' quyết định')]
    },
    extend: {
      label: 'Gia hạn', variant: 'secondary', title: 'Gia hạn giải quyết', intro: extIntro,
      fields: [{ name: 'reason', label: 'Lý do gia hạn', type: 'textarea', required: true }, ...doc(' gia hạn')]
    },
    extend_initial: {
      label: 'Kéo dài hạn xử lý ban đầu', variant: 'secondary', title: 'Kéo dài thời hạn xử lý ban đầu',
      intro: `Áp dụng khi phải kiểm tra, xác minh tại nhiều địa điểm (tối đa ${t.initial_max_days} ${unitLabel(t.initial_unit)}).`,
      fields: [{ name: 'reason', label: 'Lý do kéo dài', type: 'textarea', required: true }]
    },
    resolve: {
      label: 'Ghi kết quả giải quyết', variant: 'ok', title: 'Kết quả giải quyết', closing: true,
      fields: [
        { name: 'result_kind', label: 'Kết quả giải quyết', type: 'select', options: resultOpts, required: true },
        { name: 'doc_no', label: p.category === 'khieu_nai' ? 'Số quyết định giải quyết khiếu nại' : p.category === 'to_cao' ? 'Số kết luận nội dung tố cáo' : 'Số văn bản trả lời', type: 'text', required: needDocNo, max: 100 },
        { name: 'doc_date', label: 'Ngày ban hành', type: 'date' },
        { name: 'date', label: 'Ngày hoàn thành', type: 'date', value: today },
        { name: 'summary', label: 'Tóm tắt kết quả', type: 'textarea' }
      ]
    },
    set_due: {
      label: 'Điều chỉnh hạn', variant: 'secondary', title: 'Điều chỉnh hạn (quản lý)',
      fields: [{ name: 'due', label: 'Hạn mới', type: 'date', required: true, value: p.due || '' }, { name: 'reason', label: 'Lý do điều chỉnh', type: 'textarea', required: true }]
    },
    reopen: {
      label: 'Mở lại đơn', variant: 'secondary', title: 'Mở lại đơn đã kết thúc',
      intro: 'Đơn trở về trạng thái trước khi kết thúc; lịch sử xử lý được giữ nguyên.',
      fields: [{ name: 'reason', label: 'Lý do mở lại', type: 'textarea', required: true }]
    },
    note: {
      label: 'Ghi chú tiến độ', variant: 'secondary', title: 'Ghi chú tiến độ xử lý',
      fields: [{ name: 'text', label: 'Nội dung', type: 'textarea', required: true }]
    }
  };
}

export function closingNote(def) {
  return def && def.closing ? CLOSE_NOTE : '';
}

/** Thao tác khả dụng theo trạng thái + cờ quyền `can` mà API trả (ẩn/hiện, backend vẫn kiểm lại). */
export function availableActions(p) {
  const c = p?.can || {};
  const t = p?.type_cfg || {};
  const open = OPEN_STATUS.includes(p?.status);
  const list = [];
  if (c.decide) {
    if (p.status === 'new') {
      list.push('accept', 'reject', 'guide', 'forward', 'file', 'return');
      if (!p.initial_extended && Number(t.initial_max_days) > Number(t.initial_days)) list.push('extend_initial');
      list.push('withdraw', 'terminate');
    } else if (p.status === 'processing') list.push('extend', 'suspend', 'withdraw', 'return', 'terminate');
    else if (p.status === 'suspended') list.push('resume', 'withdraw', 'terminate');
  }
  if (c.work && p.status === 'processing') list.unshift('resolve');
  if (c.work && open) list.push('note');
  if (c.manage && ['new', 'processing'].includes(p.status)) list.push('set_due');
  if (c.manage && !open) list.push('reopen');
  return list;
}

// ───────────────────────────── lịch, danh bạ, lấy đủ sổ để in ─────────────────────────────
const WEEKDAY_NAMES = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
export function weekdayName(d) {
  const [y, m, day] = String(d || '').slice(0, 10).split('-').map(Number);
  return y ? WEEKDAY_NAMES[new Date(y, m - 1, day).getDay()] : '';
}

/** id → họ tên (kể cả tài khoản đã khóa, để lịch và sổ cũ vẫn hiện đúng người). */
export async function loadUserNames() {
  const res = await api.get('/api/directory/users', { query: { all: '1' } });
  const list = Array.isArray(res) ? res : (res?.items || res?.users || []);
  return new Map(list.map((u) => [u.id, u.full_name || `#${u.id}`]));
}

export async function loadDeptOptions() {
  const res = await api.get('/api/directory/departments');
  const list = Array.isArray(res) ? res : (res?.items || []);
  return list.map((d) => ({ value: d.id, label: d.name }));
}

/**
 * Lấy MỌI trang của sổ (máy chủ giới hạn 1.000 dòng/trang) để in. Có từ khóa thì đi qua POST …/search.
 * `complete = false` nghĩa là sổ chưa đủ — bản in phải nói rõ.
 */
export async function fetchAllPages(path, params, maxPages = 20) {
  const byId = new Map();
  let total = 0;
  for (let page = 1; page <= maxPages; page++) {
    const p = { ...params, size: '1000', page: String(page) };
    const res = p.q ? await api.post(`${path}/search`, p) : await api.get(`${path}?${new URLSearchParams(p).toString()}`);
    const items = Array.isArray(res?.items) ? res.items : [];
    for (const x of items) byId.set(x.id, x);
    total = Number(res?.total) || byId.size;
    if (byId.size >= total || !items.length) break;
  }
  return { items: [...byId.values()], total, complete: byId.size >= total };
}

const KIND_TONE = { periodic: 'accent', regular: 'info', adhoc: 'review' };
export function kindTone(k) {
  return KIND_TONE[k] || 'todo';
}
