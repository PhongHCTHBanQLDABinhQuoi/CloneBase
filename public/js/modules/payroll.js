// Giao diện module LƯƠNG: kỳ lương (bảng lương), phiếu lương của tôi, ứng lương, thắc mắc phiếu lương, mẫu bảng lương.
// Quyền lương kiểm tra trực tiếp trên mã quyền payroll.* — tài khoản quản trị hệ thống ('*') không tự động xem được số liệu.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, $, $$, on, icon, avatar, badge, statusBadge, fmtDate, fmtDateTime, relTime, pageHead, tabs, empty, formModal, modal,
  confirmDialog, promptDialog, toast, toastError, download, qs, fmtNum, textToHtml, unaccent, dropdownMenu,
} from '../core/ui.js';
import { historyTimeline } from '../core/components.js';

const has = (p) => !!store.me && Array.isArray(store.me.perms) && store.me.perms.includes(p);
const canManage = () => has('payroll.manage');
const canApprove = () => has('payroll.approve');
const canRead = () => canManage() || canApprove() || has('payroll.view_all');

const STATUS = { draft: ['Nháp', 'gray'], pending: ['Chờ duyệt', 'orange'], approved: ['Đã duyệt', 'green'], sent: ['Đã gửi phiếu', 'blue'] };
const ADV = { pending: ['Chờ duyệt', 'orange'], approved: ['Đã duyệt', 'green'], rejected: ['Không duyệt', 'red'], cancelled: ['Đã hủy', 'gray'] };
const INQ = { open: ['Chờ phản hồi', 'orange'], answered: ['Đã phản hồi', 'green'], closed: ['Đã đóng', 'gray'] };
const GROUPS = { info: 'Thông tin', income: 'Thu nhập', deduction: 'Khấu trừ', total: 'Tổng' };
const KINDS = { money: 'Tiền', number: 'Số', coef: 'Hệ số', text: 'Văn bản' };
const mm = (p) => `${String(p.month).padStart(2, '0')}/${p.year}`;

function fmtVal(v, kind) {
  if (v === null || v === undefined || v === '') return '';
  if (kind === 'text') return String(v);
  if (kind === 'money') return fmtNum(v, 0);
  if (kind === 'coef') return fmtNum(v, 3);
  return fmtNum(v, 2);
}
const isNumKind = (k) => k !== 'text';

// =========================================================================================== TRANG CHÍNH
async function mainPage(el, ctx) {
  ctx.setTitle('Lương');
  const q = ctx.query;
  const items = [
    canRead() ? { key: 'periods', label: 'Kỳ lương', icon: 'briefcase' } : null,
    { key: 'slips', label: 'Phiếu lương của tôi', icon: 'file-text' },
    { key: 'advances', label: 'Ứng lương', icon: 'send' },
    canManage() ? { key: 'inquiries', label: 'Thắc mắc', icon: 'message' } : null,
    canManage() ? { key: 'templates', label: 'Mẫu bảng lương', icon: 'layers' } : null,
  ].filter(Boolean);
  const tab = items.some((t) => t.key === q.tab) ? q.tab : items[0].key;
  const shell = (actions = '') => html`${pageHead({
    title: 'Lương', sub: canRead() ? 'Lập bảng lương, duyệt, gửi phiếu lương; phiếu lương và ứng lương của cá nhân' : 'Phiếu lương và đề xuất ứng lương của tôi', actions,
  })}${tabs(items.map((t) => ({ ...t, href: `#/payroll${qs({ tab: t.key })}` })), tab)}`;
  const fn = { periods: periodsTab, slips: slipsTab, advances: advancesTab, inquiries: inquiriesTab, templates: templatesTab }[tab];
  await fn(el, ctx, shell);
}

// ------------------------------------------------------------------ Kỳ lương
async function periodsTab(el, ctx, shell) {
  const q = ctx.query;
  const rows = await api.get('/payroll/periods', { year: q.year, status: q.status });
  const y = new Date().getFullYear();
  const years = [y + 1, y, y - 1, y - 2, y - 3];
  el.innerHTML = String(html`${shell(canManage() ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Lập kỳ lương</button>` : '')}
    <div class="filters">
      <select data-f="status"><option value="">Mọi trạng thái</option>${Object.entries(STATUS).map(([k, [l]]) => html`<option value="${k}" ${q.status === k ? html`selected` : ''}>${l}</option>`)}</select>
      <select data-f="year"><option value="">Mọi năm</option>${years.map((n) => html`<option value="${n}" ${String(n) === q.year ? html`selected` : ''}>Năm ${n}</option>`)}</select>
      <span class="small muted ml-auto">${rows.length} kỳ lương</span></div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Kỳ lương</th><th>Tháng</th><th>Mẫu bảng lương</th><th class="num">Số người</th><th>Trạng thái</th><th>Mốc thời gian</th></tr></thead><tbody>
      ${rows.map((p) => html`<tr class="clickable" data-go="/payroll/periods/${p.id}">
        <td><div class="bold">${p.name}</div>${p.note ? html`<div class="small muted">${p.note}</div>` : ''}</td>
        <td class="nowrap">${mm(p)}</td><td class="small">${p.template_name || ''}</td>
        <td class="num">${p.row_count}${p.error_count ? html` ${badge(`${p.error_count} dòng lỗi`, 'red')}` : ''}</td>
        <td>${statusBadge(STATUS, p.status)}</td>
        <td class="small muted nowrap">${p.sent_at ? `Gửi phiếu ${fmtDate(p.sent_at)}` : p.approved_at && p.status === 'approved' ? `Duyệt ${fmtDate(p.approved_at)}` : p.submitted_at && p.status === 'pending' ? `Trình ${fmtDate(p.submitted_at)}` : `Lập ${fmtDate(p.created_at)}${p.created_by_name ? `, ${p.created_by_name}` : ''}`}</td></tr>`)}
      </tbody></table></div>` : html`<div class="card">${empty(q.status || q.year ? 'Không có kỳ lương phù hợp' : 'Chưa có kỳ lương nào', 'briefcase')}</div>`}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-go]', (e, t) => ctx.navigate(t.dataset.go));
  on(el, 'click', '[data-act=new]', () => openPeriodForm(ctx));
}

async function openPeriodForm(ctx) {
  let tpls = [];
  try { tpls = await api.get('/payroll/templates'); } catch (e) { toastError(e); return; }
  if (!tpls.length) { toast('Chưa có mẫu bảng lương. Hãy tạo mẫu ở thẻ "Mẫu bảng lương".', 'warning'); return; }
  const d = new Date();
  const r = await formModal({
    title: 'Lập kỳ lương', submitText: 'Lập kỳ lương',
    values: { template_id: tpls[0].id, month: d.getMonth() + 1, year: d.getFullYear(), add_all: true },
    fields: [
      { name: 'template_id', label: 'Mẫu bảng lương', type: 'select', required: true, numeric: true, full: true, options: tpls.map((t) => ({ value: t.id, label: `${t.name} (${t.column_count} cột)` })) },
      { name: 'month', label: 'Tháng', type: 'select', required: true, numeric: true, options: Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: `Tháng ${i + 1}` })) },
      { name: 'year', label: 'Năm', type: 'number', required: true, min: 2000, max: 2100 },
      { name: 'name', label: 'Tên kỳ lương', full: true, placeholder: 'Để trống sẽ đặt "Bảng lương tháng MM/YYYY"' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      { name: 'add_all', label: 'Danh sách người', type: 'checkbox', checkLabel: 'Thêm sẵn toàn bộ nhân sự đang làm việc' },
    ],
    intro: html`<div class="small muted">Kỳ lương chụp lại cột và hằng số của mẫu tại thời điểm lập; sửa mẫu sau này không làm thay đổi kỳ đã lập (trừ khi bấm "Cập nhật theo mẫu" khi kỳ còn nháp).</div>`,
    onSubmit: (v) => api.post('/payroll/periods', { ...v, add_all: !!v.add_all }),
  });
  if (r && r.id) { toast('Đã lập kỳ lương', 'success'); ctx.navigate(`/payroll/periods/${r.id}`); }
}

// ------------------------------------------------------------------ Phiếu lương của tôi
async function slipsTab(el, ctx, shell) {
  const rows = await api.get('/payroll/slips');
  el.innerHTML = String(html`${shell()}
    <div class="small muted mb">Chỉ bạn xem được phiếu lương của mình. Phiếu xuất hiện sau khi bảng lương được duyệt và gửi phiếu.</div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Phiếu lương</th><th>Tháng</th><th>Ngày gửi</th><th>Tình trạng</th><th>Thắc mắc</th></tr></thead><tbody>
      ${rows.map((s) => html`<tr class="clickable" data-go="/payroll/slips/${s.id}"><td class="bold">${s.name}</td><td class="nowrap">${mm(s)}</td>
        <td class="nowrap">${fmtDate(s.sent_at)}</td><td>${s.viewed ? badge('Đã xem', 'gray') : badge('Mới', 'green')}</td>
        <td>${s.inquiry_status ? statusBadge(INQ, s.inquiry_status) : html`<span class="muted">Không có</span>`}</td></tr>`)}
      </tbody></table></div>` : html`<div class="card">${empty('Chưa có phiếu lương nào được gửi cho bạn', 'file-text')}</div>`}`);
  on(el, 'click', '[data-go]', (e, t) => ctx.navigate(t.dataset.go));
}

// ------------------------------------------------------------------ Ứng lương
async function advancesTab(el, ctx, shell) {
  const q = ctx.query;
  const scopes = [{ key: 'mine', label: 'Của tôi' }, ...(canRead() ? [{ key: 'pending', label: 'Chờ duyệt' }, { key: 'all', label: 'Tất cả' }] : [])];
  const scope = scopes.some((s) => s.key === q.scope) ? q.scope : 'mine';
  const rows = await api.get('/payroll/advances', { scope, status: scope === 'pending' ? '' : q.status });
  const others = scope !== 'mine';
  el.innerHTML = String(html`${shell(html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Đề xuất ứng lương</button>`)}
    <div class="filters">
      ${scopes.length > 1 ? html`<div class="btn-group">${scopes.map((s) => html`<a class="btn sm ${s.key === scope ? 'active' : ''}" href="#/payroll${qs({ tab: 'advances', scope: s.key })}">${s.label}</a>`)}</div>` : ''}
      ${scope !== 'pending' ? html`<select data-f="status"><option value="">Mọi trạng thái</option>${Object.entries(ADV).map(([k, [l]]) => html`<option value="${k}" ${q.status === k ? html`selected` : ''}>${l}</option>`)}</select>` : ''}
      <span class="small muted ml-auto">${rows.length} đề xuất</span></div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr>${others ? html`<th>Người đề xuất</th>` : ''}<th class="num">Số tiền (đồng)</th><th>Lý do</th><th>Ngày cần nhận</th><th>Ngày đề xuất</th><th>Trạng thái</th><th>Ý kiến xử lý</th><th></th></tr></thead><tbody>
      ${rows.map((a) => html`<tr>
        ${others ? html`<td><div class="bold">${a.user_name || ''}</div><div class="small muted">${a.department_name || ''}</div></td>` : ''}
        <td class="num bold nowrap">${fmtNum(a.amount, 0)}</td><td style="max-width:360px"><div class="pre small">${a.reason || ''}</div></td>
        <td class="nowrap">${a.needed_date ? fmtDate(a.needed_date) : html`<span class="muted">Không nêu</span>`}</td><td class="nowrap small">${fmtDateTime(a.created_at)}</td>
        <td>${statusBadge(ADV, a.status)}</td>
        <td class="small">${a.decided_by_name ? html`<div>${a.decided_by_name}, ${fmtDate(a.decided_at)}</div>` : ''}${a.decision_note ? html`<div class="muted">${a.decision_note}</div>` : ''}</td>
        <td class="nowrap">${a.can_decide ? html`<button class="btn xs success" data-decide="${a.id}" data-ok="1">Duyệt</button> <button class="btn xs" data-decide="${a.id}" data-ok="0">Không duyệt</button>` : ''}
          ${a.can_cancel ? html`<button class="btn xs ghost" data-cancel="${a.id}">Hủy đề xuất</button>` : ''}</td></tr>`)}
      </tbody></table></div>` : html`<div class="card">${empty(scope === 'pending' ? 'Không có đề xuất ứng lương nào chờ duyệt' : 'Chưa có đề xuất ứng lương', 'send')}</div>`}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  const reload = () => ctx.setQuery({}, { replace: true });
  on(el, 'click', '[data-act=new]', async () => {
    const r = await formModal({
      title: 'Đề xuất ứng lương', submitText: 'Gửi đề xuất',
      fields: [
        { name: 'amount', label: 'Số tiền đề nghị ứng (đồng)', type: 'number', required: true, min: 1000, step: 1000 },
        { name: 'needed_date', label: 'Ngày cần nhận', type: 'date' },
        { name: 'reason', label: 'Lý do', type: 'textarea', rows: 3, required: true },
      ],
      intro: html`<div class="small muted">Đề xuất được gửi tới người có quyền duyệt bảng lương. Thông báo không hiển thị số tiền.</div>`,
      onSubmit: (v) => api.post('/payroll/advances', v),
    });
    if (r) { toast('Đã gửi đề xuất ứng lương', 'success'); ctx.setQuery({ scope: 'mine' }, { replace: true }); }
  });
  on(el, 'click', '[data-cancel]', async (e, t) => {
    if (!(await confirmDialog('Hủy đề xuất ứng lương này?', { okText: 'Hủy đề xuất', cancelText: 'Không', danger: true }))) return;
    try { await api.post(`/payroll/advances/${t.dataset.cancel}/cancel`); toast('Đã hủy đề xuất', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-decide]', async (e, t) => {
    const approve = t.dataset.ok === '1';
    const r = await formModal({
      title: approve ? 'Duyệt đề xuất ứng lương' : 'Không duyệt đề xuất ứng lương', size: 'sm', submitText: approve ? 'Duyệt' : 'Không duyệt',
      fields: [{ name: 'note', label: approve ? 'Ý kiến (không bắt buộc)' : 'Lý do không duyệt', type: 'textarea', rows: 3, required: !approve, full: true }],
      onSubmit: (v) => api.post(`/payroll/advances/${t.dataset.decide}/decide`, { approve, note: v.note }),
    });
    if (r) { toast(approve ? 'Đã duyệt' : 'Đã ghi nhận không duyệt', 'success'); reload(); }
  });
}

// ------------------------------------------------------------------ Thắc mắc (người quản lý lương)
function threadHtml(messages) {
  if (!messages || !messages.length) return html`<div class="muted small">Chưa có trao đổi</div>`;
  return html`<div class="comments">${messages.map((m) => html`<div class="cm">${avatar({ full_name: m.user_name, avatar_color: m.avatar_color })}
    <div class="cm-body"><div class="cm-head"><b>${m.user_name || ''}</b> <span class="muted small">${fmtDateTime(m.created_at)}</span></div>
    <div class="cm-text">${textToHtml(m.body)}</div></div></div>`)}</div>`;
}

async function inquiriesTab(el, ctx, shell) {
  const q = ctx.query;
  const rows = await api.get('/payroll/inquiries', { status: q.status });
  el.innerHTML = String(html`${shell()}
    <div class="filters"><select data-f="status"><option value="">Mọi trạng thái</option>${Object.entries(INQ).map(([k, [l]]) => html`<option value="${k}" ${q.status === k ? html`selected` : ''}>${l}</option>`)}</select>
      <span class="small muted ml-auto">${rows.length} thắc mắc</span></div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Người gửi</th><th>Kỳ lương</th><th class="num">Số tin</th><th>Cập nhật</th><th>Trạng thái</th></tr></thead><tbody>
      ${rows.map((i) => html`<tr class="clickable" data-open="${i.id}"><td><div class="bold">${i.user_name || ''}</div><div class="small muted">${i.department_name || ''}</div></td>
        <td>${i.period_name}</td><td class="num">${i.message_count}</td><td class="small nowrap">${relTime(i.last_message_at || i.created_at)}</td><td>${statusBadge(INQ, i.status)}</td></tr>`)}
      </tbody></table></div>` : html`<div class="card">${empty('Chưa có thắc mắc nào về phiếu lương', 'message')}</div>`}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  const reload = () => ctx.setQuery({ open: '' }, { replace: true });
  on(el, 'click', '[data-open]', (e, t) => openInquiry(Number(t.dataset.open), reload));
  if (q.open) { history.replaceState(null, '', `#/payroll${qs({ ...q, open: '' })}`); openInquiry(Number(q.open), reload); }
}

async function openInquiry(id, onChange) {
  let d;
  try { d = await api.get(`/payroll/inquiries/${id}`); } catch (e) { toastError(e); return; }
  let changed = false;
  const m = modal({
    title: `Thắc mắc phiếu lương: ${d.user_name}`, size: 'lg', body: html`<div data-inq></div>`,
    footer: html`<a class="btn" href="#/payroll/periods/${d.period_id}/slip/${d.user_id}">${icon('file-text', 'sm')} Xem phiếu lương</a><button class="btn" data-act="toggle"></button><button class="btn" data-close>Đóng</button>`,
    onClose: () => { if (changed && onChange) onChange(); },
  });
  const render = () => {
    $('[data-inq]', m.el).innerHTML = String(html`<div class="row mb">${statusBadge(INQ, d.status)}<span class="small muted">${d.period_name}</span></div>
      ${threadHtml(d.messages)}
      <div class="mt"><textarea rows="3" data-body placeholder="Trả lời người lao động…"></textarea>
      <div class="row mt"><span class="small muted">Trao đổi riêng, chỉ người gửi và người quản lý lương xem được.</span><button class="btn primary sm ml-auto" data-act="reply">${icon('send', 'sm')} Gửi trả lời</button></div></div>`);
    $('[data-act=toggle]', m.el).textContent = d.status === 'closed' ? 'Mở lại thắc mắc' : 'Đóng thắc mắc';
  };
  render();
  on(m.el, 'click', 'a[href^="#/"]', () => m.close());
  on(m.el, 'click', '[data-act=reply]', async () => {
    const body = $('[data-body]', m.el).value.trim();
    if (!body) return;
    try { const r = await api.post(`/payroll/inquiries/${id}/messages`, { body }); d = { ...d, ...r }; changed = true; render(); } catch (e) { toastError(e); }
  });
  on(m.el, 'click', '[data-act=toggle]', async () => {
    try {
      const reopen = d.status === 'closed';
      await api.post(`/payroll/inquiries/${id}/close`, { reopen });
      d.status = reopen ? 'open' : 'closed'; changed = true; render();
    } catch (e) { toastError(e); }
  });
}

// ------------------------------------------------------------------ Mẫu bảng lương (danh sách)
async function templatesTab(el, ctx, shell) {
  const rows = await api.get('/payroll/templates');
  el.innerHTML = String(html`${shell(html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Tạo mẫu</button>`)}
    <div class="small muted mb">Mẫu khai báo các cột của bảng lương (nhập tay hoặc tính theo công thức) và hằng số dùng chung. Mỗi kỳ lương chụp lại mẫu tại thời điểm lập.</div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Tên mẫu</th><th class="num">Số cột</th><th class="num">Hằng số</th><th class="num">Kỳ lương đã dùng</th><th>Cập nhật</th></tr></thead><tbody>
      ${rows.map((t) => html`<tr class="clickable" data-go="/payroll/templates/${t.id}"><td><div class="bold">${t.name}</div>${t.description ? html`<div class="small muted">${t.description}</div>` : ''}</td>
        <td class="num">${t.column_count}</td><td class="num">${t.constant_count}</td><td class="num">${t.period_count}</td><td class="small nowrap">${fmtDateTime(t.updated_at)}</td></tr>`)}
      </tbody></table></div>` : html`<div class="card">${empty('Chưa có mẫu bảng lương', 'layers')}</div>`}`);
  on(el, 'click', '[data-go]', (e, t) => ctx.navigate(t.dataset.go));
  on(el, 'click', '[data-act=new]', async () => {
    const r = await formModal({
      title: 'Tạo mẫu bảng lương', submitText: 'Tạo mẫu',
      fields: [
        { name: 'name', label: 'Tên mẫu', required: true, full: true },
        { name: 'description', label: 'Mô tả', type: 'textarea', rows: 2 },
        rows.length ? { name: 'copy_from', label: 'Sao chép cột và hằng số từ', type: 'select', numeric: true, full: true, placeholder: 'Không sao chép (mẫu trống)', options: rows.map((t) => ({ value: t.id, label: t.name })) } : null,
      ].filter(Boolean),
      onSubmit: (v) => api.post('/payroll/templates', v),
    });
    if (r && r.id) ctx.navigate(`/payroll/templates/${r.id}`);
  });
}

// =========================================================================================== SOẠN MẪU BẢNG LƯƠNG
const FORMULA_HELP = html`<div class="small">
  <p><b>Cột công thức</b> tự tính cho từng người; để trống ô công thức nghĩa là cột nhập tay (dán từ Excel hoặc sửa trên bảng).</p>
  <p>Viết theo mã cột và mã hằng số, ví dụ <code>ROUND(HSL * LCS, 0)</code>, <code>LUONG_CONG + PC_KHAC</code>, <code>(A + B) * 8%</code>.</p>
  <p>Phép tính: cộng <code>+</code>, trừ <code>-</code>, nhân <code>*</code>, chia <code>/</code> (gõ được cả × ÷), ngoặc <code>( )</code>, phần trăm <code>8%</code>.</p>
  <p>Hàm: <code>ROUND(x, n)</code> làm tròn n chữ số (n = -3 làm tròn đến hàng nghìn), <code>ROUNDUP</code>, <code>ROUNDDOWN</code>, <code>MIN(a, b, …)</code>, <code>MAX(a, b, …)</code>, <code>ABS(x)</code>. Tên tiếng Việt: <code>LAMTRON</code>, <code>LAMTRONLEN</code>, <code>LAMTRONXUONG</code>.</p>
  <p>Ô số để trống được tính là 0. Chia cho 0 báo lỗi ở ô đó (bảng lương có ô lỗi không trình duyệt được). Cột không được tham chiếu vòng lặp (A dùng B, B lại dùng A).</p>
  <p class="muted">Mã cột: chữ không dấu, số, gạch dưới, bắt đầu bằng chữ (VD: LUONG_CB).</p></div>`;

async function templatePage(el, ctx) {
  if (!canManage()) { el.innerHTML = String(html`<div class="card">${empty('Bạn không có quyền quản lý mẫu bảng lương', 'lock')}</div>`); return; }
  const id = Number(ctx.params.id);
  const t = await api.get(`/payroll/templates/${id}`);
  ctx.setTitle(t.name);
  const st = {
    name: t.name, description: t.description || '',
    columns: t.columns.map((c) => ({ id: c.id, code: c.code, name: c.name, kind: c.kind, grp: c.grp, formula: c.formula || '', show_on_slip: !!c.show_on_slip, note: c.note || '' })),
    constants: t.constants.map((c) => ({ id: c.id, code: c.code, name: c.name, value: String(c.value), note: c.note || '' })),
    errors: t.errors || [], dirty: false,
  };
  const payload = () => ({
    name: st.name, description: st.description,
    columns: st.columns.map((c) => ({ ...c, show_on_slip: c.show_on_slip ? 1 : 0 })), constants: st.constants,
  });
  const errFor = (code) => st.errors.filter((x) => x.code && String(x.code).toUpperCase() === String(code || '').toUpperCase());
  const sel = (name, value, opts) => html`<select data-field="${name}">${Object.entries(opts).map(([k, l]) => html`<option value="${k}" ${k === value ? html`selected` : ''}>${l}</option>`)}</select>`;

  function colRows() {
    if (!st.columns.length) return html`<tr><td colspan="8" class="muted">Chưa có cột. Bấm "Thêm cột".</td></tr>`;
    return st.columns.map((c, i) => {
      const errs = errFor(c.code);
      const bad = (f) => (errs.some((x) => x.field === f) ? 'border-color:var(--danger)' : '');
      return html`<tr data-ci="${i}">
        <td class="num small muted">${i + 1}</td>
        <td style="min-width:130px"><input data-field="code" value="${c.code}" maxlength="30" style="text-transform:uppercase;${bad('code')}" placeholder="MA_COT"></td>
        <td style="min-width:200px"><input data-field="name" value="${c.name}" maxlength="120" style="${bad('name')}" placeholder="Tên hiển thị"></td>
        <td style="min-width:110px">${sel('kind', c.kind, KINDS)}</td><td style="min-width:120px">${sel('grp', c.grp, GROUPS)}</td>
        <td style="min-width:340px"><input data-field="formula" value="${c.formula}" maxlength="500" placeholder="Để trống: nhập tay" style="font-family:monospace;${bad('formula')}" ${c.kind === 'text' ? html`disabled` : ''}>
          ${errs.length ? html`<div class="small text-danger">${errs.map((x) => x.message).join('; ')}</div>` : ''}</td>
        <td class="center"><input type="checkbox" data-field="show_on_slip" ${c.show_on_slip ? html`checked` : ''} title="Hiện trên phiếu lương"></td>
        <td class="nowrap"><button class="btn xs ghost" data-move="-1" title="Lên" ${i === 0 ? html`disabled` : ''}>${icon('arrow-up', 'sm')}</button><button class="btn xs ghost" data-move="1" title="Xuống" ${i === st.columns.length - 1 ? html`disabled` : ''}>${icon('arrow-down', 'sm')}</button><button class="btn xs ghost" data-delcol title="Xóa cột">${icon('trash', 'sm')}</button></td></tr>`;
    });
  }
  function constRows() {
    if (!st.constants.length) return html`<tr><td colspan="5" class="muted">Chưa có hằng số.</td></tr>`;
    return st.constants.map((c, i) => {
      const errs = errFor(c.code);
      return html`<tr data-ki="${i}">
        <td style="min-width:130px"><input data-kfield="code" value="${c.code}" maxlength="30" style="text-transform:uppercase;${errs.length ? 'border-color:var(--danger)' : ''}" placeholder="MA"></td>
        <td style="min-width:200px"><input data-kfield="name" value="${c.name}" maxlength="120" placeholder="Tên hằng số"></td>
        <td style="min-width:140px"><input data-kfield="value" value="${c.value}" class="num" placeholder="0" style="text-align:right"></td>
        <td style="min-width:240px"><input data-kfield="note" value="${c.note}" maxlength="300" placeholder="Ghi chú (VD: kiểm tra mức hiện hành)">
          ${errs.length ? html`<div class="small text-danger">${errs.map((x) => x.message).join('; ')}</div>` : ''}</td>
        <td><button class="btn xs ghost" data-delconst title="Xóa hằng số">${icon('trash', 'sm')}</button></td></tr>`;
    });
  }
  const generalErrors = () => st.errors.filter((x) => !x.code || (!st.columns.some((c) => c.code.toUpperCase() === String(x.code).toUpperCase()) && !st.constants.some((c) => c.code.toUpperCase() === String(x.code).toUpperCase())));

  function render() {
    el.innerHTML = String(html`${pageHead({
      crumbs: html`<a href="#/payroll?tab=templates">Mẫu bảng lương</a>`, title: st.name || 'Mẫu bảng lương',
      sub: `${st.columns.length} cột, ${st.constants.length} hằng số`,
      actions: html`<button class="btn" data-act="test">${icon('activity', 'sm')} Tính thử</button><button class="btn" data-act="check">${icon('check', 'sm')} Kiểm tra công thức</button>
        <button class="btn primary" data-act="save">${icon('check-square', 'sm')} Lưu mẫu</button><button class="btn ghost" data-act="more" title="Thao tác khác">${icon('more')}</button>`,
    })}
    ${st.errors.length ? html`<div class="card card-body mb" style="border-left:4px solid var(--danger)"><b class="text-danger">Mẫu còn ${st.errors.length} lỗi, chưa lưu được:</b>
      <ul class="small" style="margin:6px 0 0 18px;padding:0">${st.errors.map((x) => html`<li>${x.message}</li>`)}</ul></div>` : ''}
    <div class="stack">
      <div class="card card-body"><div class="form-grid">
        <div class="field"><label class="lbl">Tên mẫu <span class="req">*</span></label><input data-head="name" value="${st.name}" maxlength="200"></div>
        <div class="field"><label class="lbl">Mô tả</label><input data-head="description" value="${st.description}" maxlength="2000"></div></div></div>
      <div class="card"><div class="card-head">${icon('columns', 'sm')}<h3>Cột của bảng lương</h3><div class="actions"><button class="btn sm" data-act="addcol">${icon('plus', 'sm')} Thêm cột</button></div></div>
        <div class="table-wrap" style="border:0;border-radius:0"><table class="table"><thead><tr><th class="num">#</th><th>Mã cột</th><th>Tên cột</th><th>Kiểu</th><th>Nhóm</th><th>Công thức</th><th class="center">Trên phiếu</th><th></th></tr></thead>
          <tbody data-cols>${colRows()}</tbody></table></div></div>
      <div class="card"><div class="card-head">${icon('hash', 'sm')}<h3>Hằng số</h3><div class="actions"><button class="btn sm" data-act="addconst">${icon('plus', 'sm')} Thêm hằng số</button></div></div>
        <div class="table-wrap" style="border:0;border-radius:0"><table class="table"><thead><tr><th>Mã</th><th>Tên</th><th class="num">Giá trị</th><th>Ghi chú</th><th></th></tr></thead>
          <tbody data-consts>${constRows()}</tbody></table></div>
        <div class="card-body small muted" style="padding-top:8px">Giá trị hằng số (lương cơ sở, tỷ lệ bảo hiểm…) là giá trị nhập vào mẫu; hãy kiểm tra mức hiện hành theo quy định. Có thể sửa riêng cho từng kỳ lương khi kỳ còn nháp.</div></div>
      <div class="card"><div class="card-head">${icon('help', 'sm')}<h3>Cách viết công thức</h3></div><div class="card-body">${FORMULA_HELP}</div></div>
    </div>`);
  }
  render();

  const markDirty = () => { st.dirty = true; };
  on(el, 'input', '[data-head]', (e, i) => { st[i.dataset.head] = i.value; markDirty(); });
  on(el, 'input', '[data-ci] [data-field]', (e, i) => {
    const c = st.columns[Number(i.closest('[data-ci]').dataset.ci)];
    c[i.dataset.field] = i.type === 'checkbox' ? i.checked : i.value;
    markDirty();
  });
  on(el, 'change', '[data-ci] [data-field]', (e, i) => {
    const c = st.columns[Number(i.closest('[data-ci]').dataset.ci)];
    c[i.dataset.field] = i.type === 'checkbox' ? i.checked : i.value;
    if (i.dataset.field === 'kind' && c.kind === 'text') c.formula = '';
    if (i.dataset.field === 'kind') render();
    markDirty();
  });
  on(el, 'input', '[data-ki] [data-kfield]', (e, i) => { st.constants[Number(i.closest('[data-ki]').dataset.ki)][i.dataset.kfield] = i.value; markDirty(); });
  on(el, 'click', '[data-act=addcol]', () => {
    st.columns.push({ code: '', name: '', kind: 'money', grp: 'income', formula: '', show_on_slip: true, note: '' });
    render(); markDirty();
    const inputs = $$('[data-ci] [data-field=code]', el); if (inputs.length) inputs[inputs.length - 1].focus();
  });
  on(el, 'click', '[data-act=addconst]', () => {
    st.constants.push({ code: '', name: '', value: '0', note: '' });
    render(); markDirty();
    const inputs = $$('[data-ki] [data-kfield=code]', el); if (inputs.length) inputs[inputs.length - 1].focus();
  });
  on(el, 'click', '[data-move]', (e, b) => {
    const i = Number(b.closest('[data-ci]').dataset.ci); const j = i + Number(b.dataset.move);
    if (j < 0 || j >= st.columns.length) return;
    [st.columns[i], st.columns[j]] = [st.columns[j], st.columns[i]];
    render(); markDirty();
  });
  on(el, 'click', '[data-delcol]', async (e, b) => {
    const i = Number(b.closest('[data-ci]').dataset.ci);
    const c = st.columns[i];
    if (c.code && !(await confirmDialog(`Xóa cột "${c.name || c.code}" khỏi mẫu? Các kỳ lương đã lập không bị ảnh hưởng.`, { danger: true, okText: 'Xóa cột' }))) return;
    st.columns.splice(i, 1); render(); markDirty();
  });
  on(el, 'click', '[data-delconst]', (e, b) => { st.constants.splice(Number(b.closest('[data-ki]').dataset.ki), 1); render(); markDirty(); });

  async function check(silent) {
    try {
      const r = await api.post('/payroll/templates/validate', payload());
      st.errors = r.errors || [];
      render();
      if (!silent) {
        if (r.ok) toast('Công thức hợp lệ, không có vòng lặp tham chiếu', 'success');
        else if (!st.errors.length) toast('Mẫu cần ít nhất một cột', 'warning');
      }
      return r.ok;
    } catch (e) { toastError(e); return false; }
  }
  on(el, 'click', '[data-act=check]', () => check(false));
  on(el, 'click', '[data-act=save]', async () => {
    try {
      await api.put(`/payroll/templates/${id}`, payload());
      st.errors = []; st.dirty = false; render();
      toast('Đã lưu mẫu bảng lương', 'success');
    } catch (e) {
      if (e.details && Array.isArray(e.details.errors)) { st.errors = e.details.errors; render(); }
      toastError(e);
    }
  });
  on(el, 'click', '[data-act=test]', async () => {
    if (!(await check(true))) { toast('Mẫu còn lỗi, hãy sửa trước khi tính thử', 'warning'); return; }
    openTestModal(st, payload);
  });
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    { label: 'Nhân bản mẫu', icon: 'copy', onClick: async () => {
      if (st.dirty && !(await confirmDialog('Mẫu đang có thay đổi chưa lưu. Bản sao sẽ lấy theo bản đã lưu. Tiếp tục?'))) return;
      try { const r = await api.post('/payroll/templates', { name: `${st.name} (bản sao)`, description: st.description, copy_from: id }); toast('Đã nhân bản', 'success'); ctx.navigate(`/payroll/templates/${r.id}`); } catch (err) { toastError(err); }
    } },
    { label: 'Xóa mẫu', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog(`Xóa mẫu "${st.name}"? Các kỳ lương đã lập theo mẫu này vẫn giữ nguyên.`, { danger: true, okText: 'Xóa mẫu' }))) return;
      try { await api.del(`/payroll/templates/${id}`); toast('Đã xóa mẫu', 'success'); ctx.navigate('/payroll?tab=templates'); } catch (err) { toastError(err); }
    } },
  ]));
}

function openTestModal(st, payload) {
  const inputs = st.columns.filter((c) => !c.formula && c.kind !== 'text');
  const formulas = st.columns.filter((c) => c.formula);
  const m = modal({
    title: 'Tính thử công thức', size: 'lg',
    body: html`<div class="small muted mb">Nhập số liệu giả định cho các cột nhập tay để kiểm tra công thức. Dữ liệu tính thử không được lưu.</div>
      <div class="form-grid">${inputs.map((c) => html`<div class="field"><label class="lbl">${c.name} <span class="muted small">(${c.code}, ${KINDS[c.kind].toLowerCase()})</span></label><input data-sample="${c.code}" placeholder="0"></div>`)}</div>
      ${inputs.length ? '' : html`<div class="muted small">Mẫu không có cột số nhập tay.</div>`}
      <div data-result class="mt"></div>`,
    footer: html`<button class="btn" data-close>Đóng</button><button class="btn primary" data-act="calc">${icon('activity', 'sm')} Tính</button>`,
  });
  on(m.el, 'click', '[data-act=calc]', async () => {
    const sample = {};
    $$('[data-sample]', m.el).forEach((i) => { sample[i.dataset.sample] = i.value; });
    try {
      const r = await api.post('/payroll/templates/validate', { ...payload(), sample });
      const res = r.sample || { calc: {}, errors: {} };
      $('[data-result]', m.el).innerHTML = String(html`<div class="table-wrap"><table class="table"><thead><tr><th>Cột công thức</th><th>Công thức</th><th class="num">Kết quả</th></tr></thead><tbody>
        ${formulas.map((c) => html`<tr><td>${c.name} <span class="small muted">${c.code}</span></td><td class="small" style="font-family:monospace">${c.formula}</td>
          <td class="num nowrap">${res.errors[c.code] ? html`<span class="text-danger">${res.errors[c.code]}</span>` : html`<b>${fmtVal(res.calc[c.code], c.kind)}</b>`}</td></tr>`)}</tbody></table></div>`);
    } catch (e) { toastError(e); }
  });
}

// =========================================================================================== BẢNG LƯƠNG CỦA KỲ
async function periodPage(el, ctx) {
  if (!canRead()) { el.innerHTML = String(html`<div class="card">${empty('Bạn không có quyền xem bảng lương', 'lock')}</div>`); return; }
  const id = Number(ctx.params.id);
  let d = await api.get(`/payroll/periods/${id}`);
  const p = d.period;
  const can = d.can;
  const cols = d.def.columns;
  ctx.setTitle(p.name);
  const flt = { q: '', dept: '', errorsOnly: false };
  const reload = () => ctx.navigate(`/payroll/periods/${id}`);

  // Nhóm cột liền kề để dựng hàng tiêu đề nhóm
  const spans = [];
  for (const c of cols) { if (spans.length && spans[spans.length - 1].grp === c.grp) spans[spans.length - 1].n++; else spans.push({ grp: c.grp, n: 1 }); }
  const deptOptions = d.totals.departments;
  const errorRows = () => d.rows.filter((r) => Object.keys(r.errors || {}).length).length;

  const steps = ['draft', 'pending', 'approved', 'sent'];
  const stepIdx = steps.indexOf(p.status);
  const actions = [
    can.edit ? html`<button class="btn" data-act="import">${icon('upload', 'sm')} Nhập từ Excel</button><button class="btn" data-act="add">${icon('plus', 'sm')} Thêm người</button>` : '',
    can.submit ? html`<button class="btn primary" data-act="submit">${icon('send', 'sm')} Trình duyệt</button>` : '',
    can.withdraw ? html`<button class="btn" data-act="withdraw">${icon('undo', 'sm')} Rút lại để sửa</button>` : '',
    can.approve ? html`<button class="btn success" data-act="approve">${icon('user-check', 'sm')} Duyệt</button>` : '',
    can.return ? html`<button class="btn warning" data-act="return">${icon('undo', 'sm')} Trả lại</button>` : '',
    can.send ? html`<button class="btn primary" data-act="send">${icon('send', 'sm')} Gửi phiếu lương</button>` : '',
    can.reopen ? html`<button class="btn" data-act="reopen">${icon('unlock', 'sm')} Mở lại</button>` : '',
    html`<button class="btn" data-act="csv" title="Xuất CSV mở bằng Excel">${icon('download', 'sm')} Xuất CSV</button>`,
    html`<button class="btn ghost" data-act="more" title="Thao tác khác">${icon('more')}</button>`,
  ];

  const cellHtml = (r, c) => {
    const v = c.formula ? r.calc[c.code] : r.data[c.code];
    const err = r.errors && r.errors[c.code];
    const editable = can.edit && !c.formula;
    const style = `${c.formula ? 'background:var(--surface-2);' : ''}${editable ? 'cursor:text;' : ''}${c.kind === 'text' ? 'min-width:140px;' : 'min-width:96px;'}padding:6px 10px`;
    return html`<td class="${isNumKind(c.kind) ? 'num' : ''} nowrap" style="${style}" title="${err || (editable ? 'Bấm để sửa' : c.formula ? `Tự tính: ${c.formula}` : '')}"
      ${editable ? html`data-edit="1" data-row="${r.id}" data-code="${c.code}" tabindex="0"` : ''}>${err ? html`<span class="text-danger bold">Lỗi</span>` : fmtVal(v, c.kind)}</td>`;
  };
  const sumRow = (label, sums, strong) => html`<tr style="background:var(--surface-2)${strong ? ';border-top:2px solid var(--line-strong)' : ''}">
    <td></td><td class="${strong ? 'bold' : 'bold small'}" style="white-space:nowrap">${label}</td>
    ${cols.map((c) => html`<td class="num nowrap ${strong ? 'bold' : ''}" style="padding:6px 10px">${c.kind === 'money' || c.kind === 'number' ? fmtVal(sums[c.code] ?? 0, c.kind) : ''}</td>`)}<td></td></tr>`;

  function visibleRows() {
    const nq = unaccent(flt.q.trim());
    return d.rows.filter((r) => (!nq || unaccent(`${r.full_name} ${r.username}`).includes(nq))
      && (!flt.dept || String(r.department_id || 0) === flt.dept)
      && (!flt.errorsOnly || Object.keys(r.errors || {}).length));
  }
  function tbodyHtml() {
    const vis = visibleRows();
    if (!vis.length) return html`<tr><td colspan="${cols.length + 3}" class="muted" style="padding:24px">${d.rows.length ? 'Không có dòng phù hợp bộ lọc' : can.edit ? 'Chưa có người trong bảng lương. Bấm "Thêm người" hoặc "Nhập từ Excel".' : 'Bảng lương chưa có người'}</td></tr>`;
    let stt = 0;
    const out = [];
    for (const dep of d.totals.departments) {
      const rs = vis.filter((r) => (r.department_id || 0) === (dep.department_id || 0));
      if (!rs.length) continue;
      for (const r of rs) {
        stt++;
        out.push(html`<tr data-rid="${r.id}"><td class="num small muted">${stt}</td>
          <td class="nowrap" style="padding:6px 10px"><div class="bold">${r.full_name}</div><div class="small muted">${r.username}${r.title ? `, ${r.title}` : ''}</div></td>
          ${cols.map((c) => cellHtml(r, c))}
          <td class="nowrap"><button class="btn xs ghost" data-slip="${r.user_id}" title="Xem phiếu lương">${icon('file-text', 'sm')}</button>${can.edit ? html`<button class="btn xs ghost" data-delrow="${r.id}" title="Bỏ khỏi bảng lương">${icon('x', 'sm')}</button>` : ''}</td></tr>`);
      }
      out.push(sumRow(`Cộng ${dep.department_name} (${dep.count} người)`, dep.sums, false));
    }
    out.push(sumRow(`Tổng cộng toàn Ban (${d.totals.all.count} người)`, d.totals.all.sums, true));
    return html`${out}`;
  }

  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/payroll?tab=periods">Lương</a>`, title: p.name,
    sub: `Tháng ${mm(p)}, mẫu "${p.template_name || 'đã xóa'}", ${d.rows.length} người`,
    actions,
  })}
  <div class="card card-body mb"><div class="row wrap between">
    <div class="steps">${steps.map((s, i) => html`<div class="step ${i < stepIdx || p.status === 'sent' ? 'done' : i === stepIdx ? 'current' : ''}"><span class="n">${i + 1}</span>${STATUS[s][0]}</div>`)}</div>
    <div class="small muted">${p.submitted_at && p.status !== 'draft' ? html`Trình ${fmtDateTime(p.submitted_at)}${p.submitted_by_name ? `, ${p.submitted_by_name}` : ''}. ` : ''}${p.approved_at && ['approved', 'sent'].includes(p.status) ? html`Duyệt ${fmtDateTime(p.approved_at)}${p.approved_by_name ? `, ${p.approved_by_name}` : ''}. ` : ''}${p.sent_at && p.status === 'sent' ? html`Gửi phiếu ${fmtDateTime(p.sent_at)}.` : ''}</div></div>
    ${p.approve_note && ['approved', 'sent'].includes(p.status) ? html`<div class="small mt"><b>Ý kiến khi duyệt:</b> ${p.approve_note}</div>` : ''}
    ${p.note ? html`<div class="small mt muted">${p.note}</div>` : ''}
    ${!can.edit && p.status !== 'draft' ? html`<div class="small mt muted">${icon('lock', 'sm')} Bảng lương đang khóa sửa (${STATUS[p.status][0].toLowerCase()}).</div>` : ''}
    ${errorRows() ? html`<div class="small mt text-danger bold">${icon('alert', 'sm')} ${errorRows()} dòng có ô tính lỗi (chia cho 0…). Cần sửa trước khi trình duyệt.</div>` : ''}
  </div>
  <div class="filters">
    <input type="search" placeholder="Tìm theo tên, tên đăng nhập…" data-flt="q">
    <select data-flt="dept"><option value="">Mọi phòng</option>${deptOptions.map((x) => html`<option value="${x.department_id || 0}">${x.department_name}</option>`)}</select>
    <label class="check"><input type="checkbox" data-flt="errorsOnly"> Chỉ dòng có lỗi</label>
    <span class="small muted ml-auto">${can.edit ? 'Bấm vào ô để sửa (Enter: lưu và xuống dòng, Tab: sang ô bên). ' : ''}Ô nền xám là cột tự tính.</span></div>
  <div class="table-wrap" style="max-height:calc(100vh - 240px)"><table class="table" style="font-size:14px">
    <thead><tr><th rowspan="2" style="position:static">STT</th><th rowspan="2" style="position:static">Họ và tên</th>${spans.map((s) => html`<th colspan="${s.n}" class="center" style="position:static;border-left:1px solid var(--line)">${GROUPS[s.grp]}</th>`)}<th rowspan="2" style="position:static"></th></tr>
      <tr>${cols.map((c) => html`<th class="${isNumKind(c.kind) ? 'num' : ''}" title="${c.formula ? `Công thức: ${c.formula}` : 'Nhập tay'}" style="padding:6px 10px">${c.name}<div class="small muted" style="font-weight:400">${c.code}${c.formula ? ', tự tính' : ''}</div></th>`)}</tr></thead>
    <tbody data-tbody>${tbodyHtml()}</tbody></table></div>
  <div class="grid c2 mt">
    <div class="card"><div class="card-head">${icon('hash', 'sm')}<h3>Hằng số của kỳ</h3>${can.edit && d.def.constants.length ? html`<div class="actions"><button class="btn sm" data-act="constants">${icon('edit', 'sm')} Sửa</button></div>` : ''}</div>
      <div class="card-body">${d.def.constants.length ? html`<div class="detail-grid">${d.def.constants.map((c) => html`<div class="k">${c.name}<div class="small">${c.code}</div></div><div><b>${fmtNum(c.value, 4)}</b>${c.note ? html`<div class="small muted">${c.note}</div>` : ''}</div>`)}</div>` : html`<span class="muted small">Mẫu không có hằng số</span>`}</div></div>
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử</h3></div><div class="card-body" style="max-height:360px;overflow:auto">${historyTimeline(d.logs)}</div></div>
  </div>`);

  const tbody = $('[data-tbody]', el);
  const rerender = () => { tbody.innerHTML = String(tbodyHtml()); };
  on(el, 'input', '[data-flt=q]', (e, i) => { flt.q = i.value; rerender(); });
  on(el, 'change', '[data-flt=dept]', (e, i) => { flt.dept = i.value; rerender(); });
  on(el, 'change', '[data-flt=errorsOnly]', (e, i) => { flt.errorsOnly = i.checked; rerender(); });
  on(el, 'click', '[data-slip]', (e, b) => ctx.navigate(`/payroll/periods/${id}/slip/${b.dataset.slip}`));

  // ---- Sửa từng ô
  let busy = false;
  function startEdit(td, initial) {
    if (!td || busy || $('input', td)) return;
    const rowId = Number(td.dataset.row); const code = td.dataset.code;
    const row = d.rows.find((r) => r.id === rowId); const col = cols.find((c) => c.code === code);
    if (!row || !col) return;
    const cur = row.data[code];
    const curText = cur === null || cur === undefined ? '' : String(cur);
    const input = document.createElement('input');
    input.value = initial !== undefined ? initial : curText;
    input.style.cssText = `min-width:90px;width:100%;min-height:30px;padding:3px 6px;${isNumKind(col.kind) ? 'text-align:right' : ''}`;
    td.textContent = '';
    td.appendChild(input);
    input.focus();
    if (initial === undefined) input.select();
    let done = false;
    const finish = async (save, move) => {
      if (done) return;
      done = true;
      let target = null;
      if (save && input.value.trim() !== curText) {
        busy = true;
        try {
          const r = await api.put(`/payroll/periods/${id}/rows/${rowId}`, { code, value: input.value });
          const idx = d.rows.findIndex((x) => x.id === rowId);
          if (idx >= 0 && r.row) d.rows[idx] = r.row;
          if (r.totals) d.totals = r.totals;
        } catch (err) { toastError(err); move = null; target = { rowId, code }; }
        busy = false;
      }
      // Xác định ô kế tiếp trước khi dựng lại
      if (move) {
        const tds = $$('td[data-edit]', tbody);
        const i = tds.findIndex((x) => Number(x.dataset.row) === rowId && x.dataset.code === code);
        if (move === 'next' && tds[i + 1]) target = { rowId: Number(tds[i + 1].dataset.row), code: tds[i + 1].dataset.code };
        if (move === 'prev' && tds[i - 1]) target = { rowId: Number(tds[i - 1].dataset.row), code: tds[i - 1].dataset.code };
        if (move === 'down') {
          const trs = $$('tr[data-rid]', tbody);
          const ti = trs.findIndex((x) => Number(x.dataset.rid) === rowId);
          if (trs[ti + 1]) target = { rowId: Number(trs[ti + 1].dataset.rid), code };
        }
      }
      rerender();
      const next = target ? $(`td[data-edit][data-row="${target.rowId}"][data-code="${target.code}"]`, tbody) : $(`td[data-edit][data-row="${rowId}"][data-code="${code}"]`, tbody);
      if (target && next) startEdit(next); else if (next) next.focus();
    };
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); finish(true, 'down'); }
      else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
      else if (ev.key === 'Tab') { ev.preventDefault(); finish(true, ev.shiftKey ? 'prev' : 'next'); }
    });
    input.addEventListener('blur', () => finish(true));
  }
  if (can.edit) {
    on(el, 'click', 'td[data-edit]', (e, td) => startEdit(td));
    on(el, 'keydown', 'td[data-edit]', (e, td) => {
      if (e.target !== td) return;
      if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); startEdit(td); }
      else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); startEdit(td, e.key); }
    });
  }

  // ---- Thao tác
  const act = async (fn, msg) => { try { await fn(); if (msg) toast(msg, 'success'); reload(); } catch (e) { toastError(e); } };
  on(el, 'click', '[data-delrow]', async (e, b) => {
    const r = d.rows.find((x) => x.id === Number(b.dataset.delrow));
    if (!(await confirmDialog(`Bỏ ${r ? r.full_name : 'người này'} khỏi bảng lương?`, { danger: true, okText: 'Bỏ khỏi bảng' }))) return;
    act(() => api.del(`/payroll/periods/${id}/rows/${b.dataset.delrow}`), 'Đã bỏ khỏi bảng lương');
  });
  on(el, 'click', '[data-act=add]', async () => {
    const inPeriod = new Set(d.rows.map((r) => r.user_id));
    const r = await formModal({
      title: 'Thêm người vào bảng lương',
      fields: [
        { name: 'user_ids', label: 'Chọn người', type: 'users', filter: (u) => !inPeriod.has(u.id) && u.username !== 'admin' },
        { name: 'all', label: 'Hoặc', type: 'checkbox', checkLabel: 'Thêm toàn bộ nhân sự đang làm việc chưa có trong bảng' },
      ],
      submitText: 'Thêm',
      onSubmit: (v) => {
        if (!v.all && !(v.user_ids || []).length) throw new Error('Chưa chọn người');
        return api.post(`/payroll/periods/${id}/rows`, { user_ids: v.user_ids || [], all: !!v.all });
      },
    });
    if (r) { toast(r.added ? `Đã thêm ${r.added} người` : 'Không có người mới để thêm', r.added ? 'success' : 'info'); reload(); }
  });
  on(el, 'click', '[data-act=import]', () => openImport(d, id, reload));
  on(el, 'click', '[data-act=constants]', async () => {
    const r = await formModal({
      title: 'Hằng số của kỳ lương', submitText: 'Lưu và tính lại',
      intro: html`<div class="small muted">Chỉ áp dụng cho kỳ lương này; mẫu bảng lương không đổi. Toàn bộ cột công thức được tính lại.</div>`,
      fields: d.def.constants.map((c) => ({ name: c.code, label: `${c.name} (${c.code})`, value: String(c.value), required: true, help: c.note || '' })),
      onSubmit: (v) => api.put(`/payroll/periods/${id}/constants`, { values: v }),
    });
    if (r) { toast(r.changed ? `Đã sửa ${r.changed} hằng số và tính lại bảng lương` : 'Không có thay đổi', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=submit]', async () => {
    if (!(await confirmDialog(`Trình "${p.name}" để duyệt? Sau khi trình, bảng lương bị khóa sửa cho đến khi được trả lại hoặc rút lại.`, { okText: 'Trình duyệt' }))) return;
    act(() => api.post(`/payroll/periods/${id}/submit`), 'Đã trình duyệt');
  });
  on(el, 'click', '[data-act=withdraw]', async () => {
    if (!(await confirmDialog('Rút bảng lương về trạng thái nháp để chỉnh sửa?', { okText: 'Rút lại' }))) return;
    act(() => api.post(`/payroll/periods/${id}/withdraw`), 'Đã rút lại');
  });
  on(el, 'click', '[data-act=approve]', async () => {
    const r = await formModal({
      title: 'Duyệt bảng lương', size: 'sm', submitText: 'Duyệt',
      intro: html`<div class="small muted">Bảng lương "${p.name}" có ${d.rows.length} người. Sau khi duyệt, bảng lương bị khóa sửa và có thể gửi phiếu lương.</div>`,
      fields: [{ name: 'note', label: 'Ý kiến (không bắt buộc)', type: 'textarea', rows: 3, full: true }],
      onSubmit: (v) => api.post(`/payroll/periods/${id}/approve`, v),
    });
    if (r) { toast('Đã duyệt bảng lương', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=return]', async () => {
    const reason = await promptDialog({ title: 'Trả lại bảng lương', label: 'Lý do, nội dung cần chỉnh sửa', multiline: true, required: true, okText: 'Trả lại' });
    if (reason) act(() => api.post(`/payroll/periods/${id}/return`, { reason }), 'Đã trả lại');
  });
  on(el, 'click', '[data-act=send]', async () => {
    if (!(await confirmDialog(`Gửi phiếu lương cho ${d.rows.length} người? Mỗi người nhận thông báo (không kèm số liệu) và chỉ xem được phiếu của mình.`, { okText: 'Gửi phiếu lương' }))) return;
    act(() => api.post(`/payroll/periods/${id}/send`), 'Đã gửi phiếu lương');
  });
  on(el, 'click', '[data-act=reopen]', async () => {
    const reason = await promptDialog({
      title: 'Mở lại bảng lương', okText: 'Mở lại', multiline: true, required: true,
      label: p.status === 'sent' ? 'Lý do mở lại (người lao động tạm thời không xem được phiếu cho đến khi gửi lại)' : 'Lý do mở lại',
    });
    if (reason) act(() => api.post(`/payroll/periods/${id}/reopen`, { reason }), 'Đã mở lại bảng lương về trạng thái nháp');
  });
  on(el, 'click', '[data-act=csv]', () => download(`/api/payroll/periods/${id}/export`));
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    { label: 'Tải tệp mẫu nhập (CSV)', icon: 'download', onClick: () => download(`/api/payroll/periods/${id}/export?kind=input`) },
    can.edit ? { label: 'Sửa tên, ghi chú', icon: 'edit', onClick: async () => {
      const r = await formModal({
        title: 'Sửa thông tin kỳ lương', values: { name: p.name, note: p.note },
        fields: [{ name: 'name', label: 'Tên kỳ lương', required: true, full: true }, { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }],
        onSubmit: (v) => api.put(`/payroll/periods/${id}`, v),
      });
      if (r) reload();
    } } : null,
    can.edit ? { label: 'Cập nhật cột, hằng số theo mẫu', icon: 'refresh', onClick: async () => {
      if (!(await confirmDialog('Lấy lại cột và hằng số theo mẫu bảng lương hiện tại rồi tính lại toàn bộ? Hằng số đã sửa riêng cho kỳ này sẽ bị thay bằng giá trị của mẫu. Số liệu đã nhập ở các cột còn giữ nguyên.', { okText: 'Cập nhật' }))) return;
      act(() => api.post(`/payroll/periods/${id}/refresh`), 'Đã cập nhật theo mẫu');
    } } : null,
    can.remove ? { sep: true } : null,
    can.remove ? { label: 'Xóa kỳ lương', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog(`Xóa kỳ lương "${p.name}"?`, { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/payroll/periods/${id}`); toast('Đã xóa kỳ lương', 'success'); ctx.navigate('/payroll?tab=periods'); } catch (err) { toastError(err); }
    } } : null,
  ]));
}

// ------------------------------------------------------------------ Nhập dữ liệu (dán từ Excel / CSV)
const HEADER_BADGE = {
  username: ['Khớp người', 'blue'], fullname: ['Đối chiếu họ tên', 'gray'], column: ['', 'green'], formula: ['Cột công thức, bỏ qua', 'orange'],
  unknown: ['Không nhận diện, bỏ qua', 'red'], duplicate: ['Trùng cột, bỏ qua', 'red'], ignored: ['Bỏ qua', 'gray'],
};
function openImport(d, id, onDone) {
  const cols = d.def.columns;
  let previewed = null;
  const m = modal({
    title: 'Nhập dữ liệu bảng lương', size: 'xl',
    body: html`<div class="small muted mb">Chọn vùng dữ liệu trong Excel (kể cả dòng tiêu đề), sao chép rồi dán vào ô dưới; hoặc chọn tệp CSV mã hóa UTF-8.
      Dòng đầu là tiêu đề, bắt buộc có cột <b>Tên đăng nhập</b> để khớp người; tiêu đề các cột khác phải trùng tên hoặc mã cột của bảng lương. Cột công thức được bỏ qua vì tự tính.
      Cột tiền hiểu "12.500.000" hoặc "12,500,000" là mười hai triệu năm trăm nghìn đồng; cột số, hệ số dùng dấu phẩy hoặc dấu chấm làm dấu thập phân (VD: 2,34). Ô để trống sẽ xóa giá trị cũ của ô đó.</div>
      <div class="row wrap mb"><label class="btn sm">${icon('upload', 'sm')} Chọn tệp CSV<input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" hidden data-file></label>
        <button class="btn sm ghost" type="button" data-act="tpl">${icon('download', 'sm')} Tải tệp mẫu nhập</button><span class="small muted" data-fname></span></div>
      <textarea rows="8" data-text placeholder="Dán dữ liệu từ Excel vào đây (Ctrl+V)" style="font-family:monospace;font-size:13px;white-space:pre;overflow:auto"></textarea>
      <div class="small muted mt">Các cột nhập tay của bảng: ${cols.filter((c) => !c.formula).map((c) => c.name).join(', ') || 'không có'}.</div>
      <div data-preview class="mt"></div>`,
    footer: html`<button class="btn" data-close>Hủy</button><button class="btn" data-act="preview">${icon('eye', 'sm')} Xem trước</button><button class="btn primary" data-act="commit" disabled>Nhập dữ liệu</button>`,
  });
  const ta = $('[data-text]', m.el);
  const commitBtn = $('[data-act=commit]', m.el);
  const reset = () => { previewed = null; commitBtn.disabled = true; commitBtn.textContent = 'Nhập dữ liệu'; };
  ta.addEventListener('input', reset);
  on(m.el, 'click', '[data-act=tpl]', () => download(`/api/payroll/periods/${id}/export?kind=input`));
  $('[data-file]', m.el).addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    if (f.size > 3 * 1024 * 1024) { toast('Tệp quá lớn (tối đa 3 MB)', 'error'); return; }
    ta.value = (await f.text()).replace(/^﻿/, '');
    $('[data-fname]', m.el).textContent = f.name;
    e.target.value = '';
    reset();
    preview();
  });
  async function preview() {
    const text = ta.value;
    if (!text.trim()) { toast('Chưa có dữ liệu', 'warning'); return; }
    const host = $('[data-preview]', m.el);
    try {
      const r = await api.post(`/payroll/periods/${id}/import/preview`, { text });
      previewed = text;
      const mapped = r.headers.filter((h) => h.status === 'column');
      const shown = r.rows.slice(0, 300);
      const delim = { tab: 'dấu tab (dán từ Excel)', comma: 'dấu phẩy', semicolon: 'dấu chấm phẩy' }[r.delimiter];
      host.innerHTML = String(html`<div class="card card-body mb"><div class="row wrap"><span><b>${r.valid} dòng hợp lệ</b>${r.invalid ? html`<span class="text-danger bold">, ${r.invalid} dòng lỗi (sẽ bỏ qua)</span>` : ''}${r.new_people ? `, ${r.new_people} người chưa có trong bảng sẽ được thêm` : ''}</span>
          <span class="small muted ml-auto">Tách cột bằng ${delim}</span></div>
        <div class="row wrap mt" style="gap:6px 10px">${r.headers.map((h) => html`<span class="small">${h.text || html`<i class="muted">(trống)</i>`}: ${badge(h.status === 'column' ? `Cột ${h.name}` : HEADER_BADGE[h.status][0], HEADER_BADGE[h.status][1])}</span>`)}</div></div>
        <div class="table-wrap" style="max-height:340px"><table class="table" style="font-size:13.5px"><thead><tr><th class="num">Dòng</th><th>Tên đăng nhập</th><th>Họ và tên</th>
          ${mapped.map((h) => { const c = cols.find((x) => x.code === h.code); return html`<th class="${c && isNumKind(c.kind) ? 'num' : ''}">${h.name}</th>`; })}<th>Kết quả</th></tr></thead><tbody>
          ${shown.map((x) => html`<tr style="${x.errors.length ? 'background:var(--danger-50)' : ''}"><td class="num">${x.line}</td><td>${x.username}</td><td>${x.full_name || ''}</td>
            ${mapped.map((h) => { const c = cols.find((y) => y.code === h.code); return html`<td class="${c && isNumKind(c.kind) ? 'num' : ''} nowrap">${h.code in x.values ? fmtVal(x.values[h.code], c ? c.kind : 'text') : ''}</td>`; })}
            <td class="small">${x.errors.length ? html`<span class="text-danger">${x.errors.join('; ')}</span>` : html`<span class="text-success">Hợp lệ${x.in_period ? '' : ', thêm mới'}</span>`}${x.warnings.length ? html`<div class="text-warning">${x.warnings.join('; ')}</div>` : ''}</td></tr>`)}
          </tbody></table></div>${r.rows.length > shown.length ? html`<div class="small muted mt">Chỉ hiển thị ${shown.length}/${r.rows.length} dòng đầu.</div>` : ''}`);
      commitBtn.disabled = !r.valid;
      commitBtn.textContent = r.valid ? `Nhập ${r.valid} dòng hợp lệ` : 'Không có dòng hợp lệ';
    } catch (e) { reset(); host.innerHTML = String(html`<div class="card card-body text-danger">${e.message}</div>`); }
  }
  on(m.el, 'click', '[data-act=preview]', preview);
  on(m.el, 'click', '[data-act=commit]', async () => {
    if (!previewed || previewed !== ta.value) { preview(); return; }
    commitBtn.disabled = true;
    try {
      const r = await api.post(`/payroll/periods/${id}/import`, { text: previewed });
      toast(`Đã nhập ${r.imported} dòng${r.added ? `, thêm ${r.added} người` : ''}${r.skipped ? `, bỏ qua ${r.skipped} dòng lỗi` : ''}`, 'success', 6000);
      m.close();
      onDone();
    } catch (e) { toastError(e); commitBtn.disabled = false; }
  });
  ta.focus();
}

// =========================================================================================== PHIẾU LƯƠNG
function slipSheet(s) {
  const p = s.period;
  return html`<div class="print-sheet">
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px;font-size:12pt">
      <div style="text-align:center"><div>${s.org.parent}</div><div style="font-weight:bold">${s.org.name}</div></div>
      <div style="text-align:center;font-style:italic">Tháng ${mm(p)}</div></div>
    <h2 style="margin:10px 0 2px">Phiếu lương</h2>
    <div style="text-align:center;margin-bottom:14px">${p.name}</div>
    <table><tbody>
      <tr><td style="width:38%">Họ và tên</td><td style="font-weight:bold">${s.person.full_name}</td></tr>
      <tr><td>Chức danh</td><td>${s.person.title || ''}</td></tr>
      <tr><td>Phòng, đơn vị</td><td>${s.person.department_name || ''}</td></tr>
    </tbody></table>
    ${s.groups.map((g) => html`<div style="font-weight:bold;margin:14px 0 6px">${g.label}</div>
      <table><tbody>${g.items.map((it) => html`<tr><td style="width:62%">${it.name}</td>
        <td class="${isNumKind(it.kind) ? 'right' : ''}" style="${g.grp === 'total' ? 'font-weight:bold' : ''}">${it.error ? 'Lỗi tính' : fmtVal(it.value, it.kind)}</td></tr>`)}</tbody></table>`)}
    <div style="margin-top:14px;font-size:11pt;font-style:italic">Đơn vị tiền: đồng. Phiếu lương gửi qua hệ thống${p.sent_at ? ` ngày ${fmtDate(p.sent_at)}` : ''}. Thông tin lương là riêng tư, đề nghị không chia sẻ.</div>
  </div>`;
}

async function mySlipPage(el, ctx) {
  const s = await api.get(`/payroll/slips/${ctx.params.id}`);
  ctx.setTitle(`Phiếu lương ${mm(s.period)}`);
  let inq = s.inquiry;
  const renderInq = () => html`<div class="card-head">${icon('message', 'sm')}<h3>Thắc mắc về phiếu lương</h3>${inq ? html`<div class="actions">${statusBadge(INQ, inq.status)}</div>` : ''}</div>
    <div class="card-body"><div class="small muted mb">Trao đổi riêng giữa bạn và người quản lý lương; người khác không xem được.</div>
      ${inq ? threadHtml(inq.messages) : ''}
      <div class="mt"><textarea rows="3" data-body placeholder="Nêu khoản mục cần giải đáp…"></textarea>
      <div class="row mt"><button class="btn primary sm ml-auto" data-act="ask">${icon('send', 'sm')} ${inq ? 'Gửi thêm' : 'Gửi thắc mắc'}</button></div></div></div>`;
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/payroll?tab=slips">Phiếu lương của tôi</a>`, title: s.period.name, sub: `Tháng ${mm(s.period)}`,
    actions: html`<button class="btn" data-act="print">${icon('printer', 'sm')} In phiếu</button>`,
  })}</div>
  ${slipSheet(s)}
  <div class="card no-print mt" data-inq style="max-width:210mm;margin-left:auto;margin-right:auto">${renderInq()}</div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=ask]', async () => {
    const body = $('[data-body]', el).value.trim();
    if (!body) { toast('Nhập nội dung thắc mắc', 'warning'); return; }
    try { inq = await api.post(`/payroll/slips/${ctx.params.id}/inquiry`, { body }); $('[data-inq]', el).innerHTML = String(renderInq()); toast('Đã gửi thắc mắc', 'success'); } catch (e) { toastError(e); }
  });
}

async function staffSlipPage(el, ctx) {
  if (!canRead()) { el.innerHTML = String(html`<div class="card">${empty('Bạn không có quyền xem phiếu lương của người khác', 'lock')}</div>`); return; }
  const s = await api.get(`/payroll/periods/${ctx.params.id}/slips/${ctx.params.userId}`);
  ctx.setTitle(`Phiếu lương ${s.person.full_name}`);
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/payroll?tab=periods">Lương</a> › <a href="#/payroll/periods/${s.period.id}">${s.period.name}</a>`, title: `Phiếu lương: ${s.person.full_name}`,
    sub: html`${statusBadge(STATUS, s.period.status)} ${s.period.status !== 'sent' ? 'Phiếu chưa gửi cho người lao động' : ''}`,
    actions: html`<button class="btn" data-act="print">${icon('printer', 'sm')} In phiếu</button>`,
  })}</div>${slipSheet(s)}`);
  on(el, 'click', '[data-act=print]', () => window.print());
}

export default {
  routes: [
    { path: '/payroll', render: mainPage },
    { path: '/payroll/periods/:id', render: periodPage },
    { path: '/payroll/periods/:id/slip/:userId', render: staffSlipPage },
    { path: '/payroll/slips/:id', render: mySlipPage },
    { path: '/payroll/templates/:id', render: templatePage },
  ],
};
