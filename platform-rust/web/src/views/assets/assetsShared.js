import { onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { api } from '@/api/client';
import { useToastStore } from '@/stores/toast';
import { fmtDate, fmtMoney } from '@/utils/format';

export { fmtDate, fmtMoney };

export const STATUS_TONE = {
  in_use: 'done', unused: 'info', broken: 'danger', repairing: 'review',
  pending_disposal: 'review', disposed: 'cancelled', lost: 'danger'
};
export const MOVE_TONE = { pending: 'review', in_progress: 'doing', done: 'done', rejected: 'danger', cancelled: 'cancelled' };
export const RESULT_TONE = { pending: 'todo', found: 'done', missing: 'danger', broken: 'review', surplus: 'info' };

export const opts = (map) => Object.entries(map || {}).map(([value, label]) => ({ value, label }));
export const rowOpts = (rows) => (rows || []).map((r) => ({ value: r.id, label: r.name }));
export const dash = (v) => (v === null || v === undefined || v === '' ? '—' : v);

export const DISPOSE_METHODS = ['Bán thanh lý', 'Phá dỡ, hủy bỏ', 'Điều chuyển cho cơ quan, đơn vị khác', 'Hình thức khác'];

/** Tải tệp chưa gắn thực thể lên, trả về danh sách mã tệp để gửi kèm `file_ids` / `photo_file_id`. */
export async function uploadPending(files) {
  if (!files?.length) return [];
  const res = await api.upload(files);
  return (res || []).map((f) => f.id);
}

/** Bỏ các khóa rỗng (null) trước khi gửi máy chủ. */
export const compact = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== null && v !== undefined));

/** Số nguyên từ tham số địa chỉ; `none` giữ nguyên (máy chủ hiểu là "chưa có"). */
export const idParam = (v) => (v === 'none' ? 'none' : Number(v) > 0 ? Number(v) : null);

/** Kiểm tham số id trên địa chỉ; `none` là giá trị máy chủ hiểu là "chưa có". */
export const idOrNone = (v) => v === 'none' || /^\d+$/.test(String(v));

/** Mọi khóa lọc của các thẻ — xóa khi chuyển thẻ để bộ lọc không lẫn sang nhau. */
export const FILTER_KEYS = ['q', 'status', 'kind', 'category_id', 'department_id', 'holder_id', 'location_id', 'source_id', 'scope', 'sort', 'maintenance_due', 'page', 'size', 'type', 'from', 'to', 'mine', 'year', 'part', 'result'];

/** Gọi `load` (chờ 300ms) mỗi khi tham số truy vấn đổi. */
export function onFilterChange(query, load) {
  let timer = null;
  watch(() => JSON.stringify(query()), () => {
    clearTimeout(timer);
    timer = setTimeout(() => load(), 300);
  });
  onBeforeUnmount(() => clearTimeout(timer));
}

/** Tải dữ liệu có trạng thái cho StateView; bỏ qua phản hồi cũ. */
export function useLoader(fn) {
  const data = shallowRef(null);
  const state = ref('loading');
  const error = ref('');
  let seq = 0;
  async function load(silent = false) {
    const mine = ++seq;
    if (!silent) state.value = 'loading';
    error.value = '';
    try {
      const res = await fn();
      if (mine !== seq) return;
      data.value = res;
      state.value = 'ready';
    } catch (e) {
      if (mine !== seq) return;
      data.value = null;
      error.value = e?.message || 'Không tải được dữ liệu';
      state.value = e?.status === 403 ? 'forbidden' : e?.status === 404 ? 'not-found' : 'error';
    }
  }
  return { data, state, error, load };
}

/** Chạy một thao tác ghi/tải tệp, báo kết quả bằng toast. `lastError` để hiện ngay trong hộp thoại. */
export function useAction() {
  const toast = useToastStore();
  const busy = ref(false);
  const lastError = ref('');
  async function run(fn, okMessage) {
    if (busy.value) return false;
    busy.value = true;
    lastError.value = '';
    try {
      const res = await fn();
      if (okMessage) toast.push(okMessage, 'ok');
      return res ?? true;
    } catch (e) {
      lastError.value = e?.message || 'Thao tác thất bại';
      toast.push(lastError.value, 'danger');
      return false;
    } finally {
      busy.value = false;
    }
  }
  return { busy, run, toast, lastError };
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export { esc };

/**
 * Nguồn ảnh an toàn cho tem QR khi in: chỉ chấp nhận ảnh CÙNG NGUỒN hoặc `data:image/`.
 * Địa chỉ ngoài bị loại để mỗi lần in không gọi ra ngoài kèm dấu vết. Giá trị khác → rỗng (bỏ ảnh).
 */
function safeImgSrc(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  const s = raw.trim();
  if (/^data:image\//i.test(s)) return s;
  try {
    const u = new URL(s, window.location.href);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.origin === window.location.origin ? s : '';
  } catch (_) {
    return '';
  }
}
export { safeImgSrc };

/** Mở cửa sổ in (gọi trước await để không bị chặn popup). */
export function openPrint() {
  const w = window.open('', '_blank');
  if (!w) return null;
  w.document.write('<p>Đang chuẩn bị bản in…</p>');
  return (title, body) => {
    w.document.open();
    w.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
      body{font-family:'Times New Roman',serif;font-size:13px;margin:16mm;color:#000}
      h2{text-align:center;font-size:16px;margin:14px 0 4px;text-transform:uppercase}
      .c{text-align:center}.r{text-align:right}.head{display:flex;justify-content:space-between;gap:20px;text-align:center}
      table{border-collapse:collapse;width:100%;margin:10px 0}th,td{border:1px solid #000;padding:4px 6px;vertical-align:top}
      .sign{display:flex;justify-content:space-around;text-align:center;margin-top:24px;min-height:110px}
      .labels{display:grid;grid-template-columns:repeat(var(--cols,3),1fr);gap:6px}
      .label{border:1px solid #000;padding:6px;display:flex;gap:8px;break-inside:avoid;font-size:11px}
      .label img{width:78px;height:78px}@media print{body{margin:8mm}}
    </style></head><body>${body}</body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 400);
  };
}

export async function printLabels(fetcher, toast, { columns = 3, showHolder = true } = {}) {
  const out = openPrint();
  if (!out) return toast.push('Trình duyệt đã chặn cửa sổ in.', 'warn');
  try {
    const list = await fetcher();
    out('Tem tài sản', `<div class="labels" style="--cols:${Number(columns) || 3}">${list.map((a) => {
      const src = safeImgSrc(a.qr);
      const img = src ? `<img src="${esc(src)}" alt="QR">` : '';
      return `<div class="label">${img}<div>
      <b>${esc(a.code)}</b><br>${esc(a.name)}<br>${esc(a.department_name || a.location_name || '')}
      ${showHolder && a.holder_name ? `<br>${esc(a.holder_name)}` : ''}${a.in_use_year ? `<br>Năm SD: ${esc(a.in_use_year)}` : ''}</div></div>`;
    }).join('')}</div>`);
  } catch (e) {
    out('Lỗi', `<p>${esc(e?.message || 'Không tạo được tem')}</p>`);
  }
}
