// Giao diện module LƯƠNG: kỳ lương (bảng lương, kỳ tổng hợp), phiếu lương của tôi (xem, xác nhận, thắc mắc), thu nhập năm của tôi,
// ứng lương, thắc mắc phiếu lương, quyết toán thuế TNCN năm (bảng hỗ trợ), mẫu bảng lương (cột nhập tay, công thức, dữ liệu hệ thống),
// tham số lương – bảo hiểm – thuế, in bảng lương, in phiếu hàng loạt, tệp chuyển khoản ngân hàng.
// Quyền lương kiểm tra trực tiếp trên mã quyền payroll.* — tài khoản quản trị hệ thống ('*') không tự động xem được số liệu.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, $, $$, on, icon, avatar, badge, statusBadge, fmtDate, fmtDateTime, relTime, pageHead, tabs, empty, formModal, modal,
  confirmDialog, promptDialog, toast, toastError, download, qs, fmtNum, textToHtml, unaccent, dropdownMenu, loadCss, progressBar, pager,
} from '../core/ui.js';
import { historyTimeline } from '../core/components.js';

const has = (p) => !!store.me && Array.isArray(store.me.perms) && store.me.perms.includes(p);
const canManage = () => has('payroll.manage');
const canApprove = () => has('payroll.approve');
const canRead = () => canManage() || canApprove() || has('payroll.view_all');
const css = () => loadCss('/css/m-payroll.css');

const STATUS = { draft: ['Nháp', 'gray'], pending: ['Chờ duyệt', 'orange'], approved: ['Đã duyệt', 'green'], sent: ['Đã gửi phiếu', 'blue'] };
const ADV = { pending: ['Chờ duyệt', 'orange'], approved: ['Đã duyệt', 'green'], rejected: ['Không duyệt', 'red'], cancelled: ['Đã hủy', 'gray'] };
const INQ = { open: ['Chờ phản hồi', 'orange'], answered: ['Đã phản hồi', 'green'], closed: ['Đã đóng', 'gray'] };
const GROUPS = { info: 'Thông tin', income: 'Thu nhập', deduction: 'Khấu trừ', total: 'Tổng', employer: 'Đơn vị đóng' };
const KINDS = { money: 'Tiền', number: 'Số', coef: 'Hệ số', text: 'Văn bản' };
const PKIND = { monthly: 'Hằng tháng', summary: 'Tổng hợp' };
const ROLES = {
  gross: 'Tổng thu nhập', taxable: 'Thu nhập chịu thuế', insurance: 'Bảo hiểm bắt buộc', family: 'Giảm trừ gia cảnh', npt: 'Số người phụ thuộc',
  assessable: 'Thu nhập tính thuế', tax: 'Thuế TNCN khấu trừ', net: 'Thực lĩnh (chuyển khoản)',
};
const mm = (p) => `${String(p.month).padStart(2, '0')}/${p.year}`;
const money = (v) => (v === null || v === undefined || v === '' ? '' : fmtNum(v, 0));

function fmtVal(v, kind) {
  if (v === null || v === undefined || v === '') return '';
  if (kind === 'text') return String(v);
  if (kind === 'money') return fmtNum(v, 0);
  if (kind === 'coef') return fmtNum(v, 3);
  return fmtNum(v, 2);
}
const isNumKind = (k) => k !== 'text';
const yearOptions = (extra = []) => { const y = new Date().getFullYear(); return [...new Set([y + 1, y, y - 1, y - 2, y - 3, ...extra.map(Number)])].sort((a, b) => b - a); };

// =========================================================================================== TRANG CHÍNH
async function mainPage(el, ctx) {
  css();
  ctx.setTitle('Lương');
  const q = ctx.query;
  const items = [
    canRead() ? { key: 'periods', label: 'Kỳ lương', icon: 'briefcase' } : null,
    { key: 'slips', label: 'Phiếu lương của tôi', icon: 'file-text' },
    { key: 'income', label: 'Thu nhập năm của tôi', icon: 'bar-chart' },
    { key: 'advances', label: 'Ứng lương', icon: 'send' },
    canManage() ? { key: 'inquiries', label: 'Thắc mắc', icon: 'message' } : null,
    canRead() ? { key: 'tax', label: 'Quyết toán thuế', icon: 'clipboard' } : null,
    canManage() ? { key: 'templates', label: 'Mẫu bảng lương', icon: 'layers' } : null,
    canRead() ? { key: 'config', label: 'Tham số', icon: 'settings' } : null,
  ].filter(Boolean);
  const tab = items.some((t) => t.key === q.tab) ? q.tab : items[0].key;
  const shell = (actions = '') => html`${pageHead({
    title: 'Lương', sub: canRead() ? 'Lập bảng lương, duyệt, gửi phiếu lương; phiếu lương, thu nhập và ứng lương của cá nhân' : 'Phiếu lương, thu nhập năm và đề xuất ứng lương của tôi', actions,
  })}${tabs(items.map((t) => ({ ...t, href: `#/payroll${qs({ tab: t.key })}` })), tab)}`;
  const fn = { periods: periodsTab, slips: slipsTab, income: incomeTab, advances: advancesTab, inquiries: inquiriesTab, tax: taxTab, templates: templatesTab, config: configTab }[tab];
  await fn(el, ctx, shell);
}

// ------------------------------------------------------------------ Kỳ lương
async function periodsTab(el, ctx, shell) {
  const q = ctx.query;
  const rows = await api.get('/payroll/periods', { year: q.year, status: q.status, kind: q.kind });
  const years = yearOptions();
  el.innerHTML = String(html`${shell(canManage() ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Lập kỳ lương</button>` : '')}
    <div class="filters">
      <select data-f="status"><option value="">Mọi trạng thái</option>${Object.entries(STATUS).map(([k, [l]]) => html`<option value="${k}" ${q.status === k ? html`selected` : ''}>${l}</option>`)}</select>
      <select data-f="kind"><option value="">Mọi loại kỳ</option>${Object.entries(PKIND).map(([k, l]) => html`<option value="${k}" ${q.kind === k ? html`selected` : ''}>${l}</option>`)}</select>
      <select data-f="year"><option value="">Mọi năm</option>${years.map((n) => html`<option value="${n}" ${String(n) === q.year ? html`selected` : ''}>Năm ${n}</option>`)}</select>
      <span class="small muted ml-auto">${rows.length} kỳ lương</span></div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Kỳ lương</th><th>Tháng</th><th>Mẫu bảng lương</th><th class="num">Số người</th><th>Trạng thái</th><th>Mốc thời gian</th></tr></thead><tbody>
      ${rows.map((p) => html`<tr class="clickable" data-go="/payroll/periods/${p.id}">
        <td><div class="bold">${p.name} ${p.kind === 'summary' ? badge('Tổng hợp', 'violet') : ''}</div>${p.note ? html`<div class="small muted">${p.note}</div>` : ''}</td>
        <td class="nowrap">${mm(p)}</td><td class="small">${p.template_name || ''}</td>
        <td class="num">${p.row_count}${p.error_count ? html` ${badge(`${p.error_count} dòng lỗi`, 'red')}` : ''}${p.missing_count ? html` ${badge(`${p.missing_count} dòng thiếu dữ liệu`, 'orange')}` : ''}</td>
        <td>${statusBadge(STATUS, p.status)}</td>
        <td class="small muted nowrap">${p.sent_at ? `Gửi phiếu ${fmtDate(p.sent_at)}` : p.approved_at && p.status === 'approved' ? `Duyệt ${fmtDate(p.approved_at)}` : p.submitted_at && p.status === 'pending' ? `Trình ${fmtDate(p.submitted_at)}` : `Lập ${fmtDate(p.created_at)}${p.created_by_name ? `, ${p.created_by_name}` : ''}`}</td></tr>`)}
      </tbody></table></div>` : html`<div class="card">${empty(q.status || q.year || q.kind ? 'Không có kỳ lương phù hợp' : 'Chưa có kỳ lương nào', 'briefcase')}</div>`}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-go]', (e, t) => ctx.navigate(t.dataset.go));
  on(el, 'click', '[data-act=new]', () => openPeriodForm(ctx));
}

/** Danh sách kỳ đã duyệt/đã gửi phiếu làm nguồn cho kỳ tổng hợp. */
async function approvedPeriods(excludeId) {
  const all = await api.get('/payroll/periods');
  return all.filter((p) => ['approved', 'sent'].includes(p.status) && p.id !== excludeId);
}

async function openPeriodForm(ctx) {
  let tpls = []; let srcs = [];
  try { [tpls, srcs] = await Promise.all([api.get('/payroll/templates'), approvedPeriods()]); } catch (e) { toastError(e); return; }
  if (!tpls.length) { toast('Chưa có mẫu bảng lương. Hãy tạo mẫu ở thẻ "Mẫu bảng lương".', 'warning'); return; }
  const d = new Date();
  const vc = tpls.find((t) => /viên chức/i.test(t.name)) || tpls[0];
  const r = await formModal({
    title: 'Lập kỳ lương', submitText: 'Lập kỳ lương', size: 'lg',
    values: { kind: 'monthly', template_id: vc.id, month: d.getMonth() + 1, year: d.getFullYear(), add_all: true, source_ids: [] },
    fields: [
      { name: 'kind', label: 'Loại kỳ', type: 'radio', full: true, options: [{ value: 'monthly', label: 'Hằng tháng' }, { value: 'summary', label: 'Tổng hợp (thu nhập tăng thêm quý/năm, lương tháng 13): cộng các cột từ nhiều kỳ đã duyệt' }] },
      { name: 'template_id', label: 'Mẫu bảng lương', type: 'select', required: true, numeric: true, full: true, options: tpls.map((t) => ({ value: t.id, label: `${t.name} (${t.column_count} cột)` })) },
      { name: 'month', label: 'Tháng', type: 'select', required: true, numeric: true, options: Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: `Tháng ${i + 1}` })) },
      { name: 'year', label: 'Năm', type: 'number', required: true, min: 2000, max: 2100 },
      { name: 'name', label: 'Tên kỳ lương', full: true, placeholder: 'Để trống sẽ đặt "Bảng lương tháng MM/YYYY"' },
      { name: 'source_ids', label: 'Kỳ nguồn (đã duyệt hoặc đã gửi phiếu)', type: 'checks', hidden: true,
        options: srcs.map((p) => ({ value: p.id, label: `${p.name} (${mm(p)}, ${STATUS[p.status][0].toLowerCase()})` })),
        help: srcs.length ? 'Cột lấy dữ liệu "Cộng cột của các kỳ nguồn" sẽ cộng số liệu từ các kỳ này.' : 'Chưa có kỳ lương nào đã duyệt để làm nguồn.' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      { name: 'add_all', label: 'Danh sách người', type: 'checkbox', checkLabel: 'Thêm sẵn người (kỳ hằng tháng: toàn bộ nhân sự đang làm việc; kỳ tổng hợp: người có tên trong kỳ nguồn)' },
    ],
    onChange: (v, form) => form.show('source_ids', v.kind === 'summary'),
    intro: html`<div class="small muted">Kỳ lương chụp lại cột và hằng số của mẫu tại thời điểm lập; hằng số liên kết cấu hình (lương cơ sở, giảm trừ gia cảnh, tỷ lệ bảo hiểm) và biểu thuế lấy theo tháng của kỳ. Cột "Hệ thống" tự lấy dữ liệu từ Hồ sơ nhân sự, Chấm công, Ứng lương.</div>`,
    onSubmit: (v) => {
      if (v.kind === 'summary' && !(v.source_ids || []).length) throw new Error('Kỳ tổng hợp cần chọn ít nhất một kỳ nguồn');
      return api.post('/payroll/periods', { ...v, add_all: !!v.add_all, source_ids: v.kind === 'summary' ? (v.source_ids || []).map(Number) : [] });
    },
  });
  if (r && r.id) {
    toast(r.sync && r.sync.missing_rows ? `Đã lập kỳ lương; ${r.sync.missing_rows} dòng thiếu dữ liệu nguồn` : 'Đã lập kỳ lương', r.sync && r.sync.missing_rows ? 'warning' : 'success');
    ctx.navigate(`/payroll/periods/${r.id}`);
  }
}

// ------------------------------------------------------------------ Phiếu lương của tôi
const SLIP_STATE = (s) => (s.confirmed_at ? badge('Đã xác nhận', 'green') : s.viewed ? badge('Đã xem', 'blue') : badge('Mới', 'orange'));
async function slipsTab(el, ctx, shell) {
  const rows = await api.get('/payroll/slips');
  const pending = rows.filter((s) => !s.confirmed_at).length;
  el.innerHTML = String(html`${shell()}
    <div class="small muted mb">Chỉ bạn xem được phiếu lương của mình. Phiếu xuất hiện sau khi bảng lương được duyệt và gửi phiếu. Sau khi xem, đề nghị bấm "Xác nhận đã nhận phiếu"; nếu có sai sót, gửi thắc mắc ngay trên phiếu.</div>
    ${pending ? html`<div class="notice mb">${pending} phiếu lương chưa xác nhận.</div>` : ''}
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Phiếu lương</th><th>Tháng</th><th>Ngày gửi</th><th>Tình trạng</th><th>Thắc mắc</th></tr></thead><tbody>
      ${rows.map((s) => html`<tr class="clickable" data-go="/payroll/slips/${s.id}"><td class="bold">${s.name} ${s.kind === 'summary' ? badge('Tổng hợp', 'violet') : ''}</td><td class="nowrap">${mm(s)}</td>
        <td class="nowrap">${fmtDate(s.sent_at)}</td><td>${SLIP_STATE(s)}${s.confirmed_at ? html`<div class="small muted">${fmtDateTime(s.confirmed_at)}</div>` : ''}</td>
        <td>${s.inquiry_status ? statusBadge(INQ, s.inquiry_status) : html`<span class="muted">Không có</span>`}</td></tr>`)}
      </tbody></table></div>` : html`<div class="card">${empty('Chưa có phiếu lương nào được gửi cho bạn', 'file-text')}</div>`}`);
  on(el, 'click', '[data-go]', (e, t) => ctx.navigate(t.dataset.go));
}

// ------------------------------------------------------------------ Thu nhập năm của tôi
async function incomeTab(el, ctx, shell) {
  const year = Number(ctx.query.year) || new Date().getFullYear();
  const d = await api.get('/payroll/my/income', { year });
  const me = d.row;
  const years = yearOptions(d.years);
  const tot = (k) => d.detail.reduce((s, x) => s + (typeof x[k] === 'number' ? x[k] : 0), 0);
  const au = d.authorization || {};
  el.innerHTML = String(html`${shell()}
    <div class="filters"><select data-f="year">${years.map((n) => html`<option value="${n}" ${n === year ? html`selected` : ''}>Năm ${n}</option>`)}</select>
      <span class="small muted ml-auto">Số liệu từ các phiếu lương đã gửi cho bạn trong năm ${year}. Chỉ bạn xem được.</span></div>
    ${!d.detail.length ? html`<div class="card">${empty(`Chưa có phiếu lương nào trong năm ${year}`, 'bar-chart')}</div>` : html`
    <div class="grid c4 mb">
      <div class="card stat"><div><div class="val">${money(me.gross)}</div><div class="lbl">Tổng thu nhập (đồng)</div></div></div>
      <div class="card stat"><div><div class="val">${money(me.insurance)}</div><div class="lbl">Bảo hiểm bắt buộc đã đóng</div></div></div>
      <div class="card stat"><div><div class="val">${money(me.withheld)}</div><div class="lbl">Thuế TNCN đã khấu trừ</div></div></div>
      <div class="card stat tone-green"><div><div class="val">${money(me.net)}</div><div class="lbl">Thực lĩnh</div></div></div></div>
    <div class="card mb"><div class="card-head">${icon('calendar', 'sm')}<h3>Theo từng kỳ</h3></div>
      <div class="table-wrap" style="border:0;border-radius:0"><table class="table"><thead><tr><th>Kỳ lương</th><th>Tháng</th><th class="num">Tổng thu nhập</th><th class="num">Thu nhập chịu thuế</th><th class="num">Bảo hiểm</th><th class="num">Thuế TNCN</th><th class="num">Thực lĩnh</th></tr></thead><tbody>
        ${d.detail.map((x) => html`<tr class="clickable" data-go="/payroll/slips/${x.period_id}"><td>${x.name} ${x.kind === 'summary' ? badge('Tổng hợp', 'violet') : ''}</td><td class="nowrap">${String(x.month).padStart(2, '0')}/${year}</td>
          <td class="num">${money(x.gross)}</td><td class="num">${money(x.taxable)}</td><td class="num">${money(x.insurance)}</td><td class="num">${money(x.tax)}</td><td class="num bold">${money(x.net)}</td></tr>`)}
        <tr class="pr-total"><td colspan="2" class="bold">Cộng năm ${year}</td><td class="num bold">${money(tot('gross'))}</td><td class="num bold">${money(tot('taxable'))}</td><td class="num bold">${money(tot('insurance'))}</td><td class="num bold">${money(tot('tax'))}</td><td class="num bold">${money(tot('net'))}</td></tr>
      </tbody></table></div></div>
    <div class="grid c2">
      <div class="card"><div class="card-head">${icon('clipboard', 'sm')}<h3>Ước tính quyết toán thuế TNCN năm ${year}</h3></div><div class="card-body">
        <div class="detail-grid">
          <div class="k">Thu nhập chịu thuế</div><div>${money(me.taxable)}</div>
          <div class="k">Giảm trừ bản thân (12 tháng)</div><div>${money((d.gt.self || 0) * 12)}</div>
          <div class="k">Giảm trừ người phụ thuộc</div><div>${money((d.gt.npt || 0) * me.npt_months)} <span class="small muted">(${me.npt_months} tháng người phụ thuộc)</span></div>
          <div class="k">Bảo hiểm bắt buộc được trừ</div><div>${money(me.insurance)}</div>
          <div class="k">Thu nhập tính thuế</div><div>${money(me.assessable)}</div>
          <div class="k">Thuế phải nộp cả năm</div><div>${money(me.tax_due)}</div>
          <div class="k">Thuế đã khấu trừ</div><div>${money(me.withheld)}</div>
          <div class="k">Chênh lệch</div><div class="bold">${me.payable ? html`Phải nộp thêm ${money(me.payable)}${me.exempt_small ? ' (thuộc diện được miễn)' : ''}` : me.refund ? `Nộp thừa ${money(me.refund)}` : 'Không chênh lệch'}</div>
        </div>
        <div class="small muted mt">Ước tính từ phiếu lương tại đơn vị, chưa gồm thu nhập nơi khác, khoản từ thiện, khuyến học. ${d.tax ? `Biểu thuế: ${d.tax.basis}.` : ''}</div></div></div>
      <div class="card"><div class="card-head">${icon('user-check', 'sm')}<h3>Ủy quyền quyết toán thay</h3></div><div class="card-body">
        <div class="mb">${au.authorized ? html`${badge('Đã đăng ký ủy quyền', 'green')} <span class="small muted">${au.self_registered ? 'Bạn tự đăng ký' : 'Phòng phụ trách đã đánh dấu'}${au.at ? `, ${fmtDateTime(au.at)}` : ''}</span>` : badge('Chưa ủy quyền', 'gray')}</div>
        <div class="small muted mb">Cá nhân chỉ có thu nhập tiền lương, tiền công tại đơn vị (hoặc thêm thu nhập vãng lai bình quân tháng không quá mức quy định) có thể ủy quyền cho đơn vị quyết toán thay. Sau khi đăng ký, nộp giấy ủy quyền theo mẫu 08/UQ-QTT-TNCN cho Phòng phụ trách.</div>
        <button class="btn ${au.authorized ? '' : 'primary'}" data-act="auth">${au.authorized ? 'Hủy đăng ký ủy quyền' : 'Đăng ký ủy quyền quyết toán năm ' + year}</button></div></div>
    </div>`}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-go]', (e, t) => ctx.navigate(t.dataset.go));
  on(el, 'click', '[data-act=auth]', async () => {
    const next = !au.authorized;
    if (!(await confirmDialog(next ? `Đăng ký ủy quyền cho đơn vị quyết toán thuế TNCN năm ${year}?` : `Hủy đăng ký ủy quyền quyết toán năm ${year}?`, { okText: next ? 'Đăng ký' : 'Hủy đăng ký' }))) return;
    try { await api.post('/payroll/my/tax-authorization', { year, authorized: next }); toast(next ? 'Đã đăng ký ủy quyền' : 'Đã hủy đăng ký', 'success'); ctx.setQuery({}, { replace: true }); } catch (e) { toastError(e); }
  });
}

// ------------------------------------------------------------------ Ứng lương
function monthOptions(around = new Date()) {
  const out = [];
  for (let i = -2; i <= 6; i++) {
    const d = new Date(around.getFullYear(), around.getMonth() + i, 1);
    const v = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    out.push({ value: v, label: `Tháng ${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` });
  }
  return out;
}
const ymLabel = (ym) => (ym ? `${ym.slice(5, 7)}/${ym.slice(0, 4)}` : '');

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
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr>${others ? html`<th>Người đề xuất</th>` : ''}<th class="num">Số tiền (đồng)</th><th>Lý do</th><th>Ngày cần nhận</th><th>Ngày đề xuất</th><th>Trạng thái</th><th>Ý kiến xử lý</th><th>Khấu trừ</th><th></th></tr></thead><tbody>
      ${rows.map((a) => html`<tr>
        ${others ? html`<td><div class="bold">${a.user_name || ''}</div><div class="small muted">${a.department_name || ''}</div></td>` : ''}
        <td class="num bold nowrap">${fmtNum(a.amount, 0)}</td><td style="max-width:360px"><div class="pre small">${a.reason || ''}</div></td>
        <td class="nowrap">${a.needed_date ? fmtDate(a.needed_date) : html`<span class="muted">Không nêu</span>`}</td><td class="nowrap small">${fmtDateTime(a.created_at)}</td>
        <td>${statusBadge(ADV, a.status)}</td>
        <td class="small">${a.decided_by_name ? html`<div>${a.decided_by_name}, ${fmtDate(a.decided_at)}</div>` : ''}${a.decision_note ? html`<div class="muted">${a.decision_note}</div>` : ''}</td>
        <td class="small nowrap">${a.status === 'approved' ? html`${a.deduct_ym ? `Lương tháng ${ymLabel(a.deduct_ym)}` : 'Chưa xác định'}${a.deducted_period_name ? html`<div class="muted">Đã đưa vào: ${a.deducted_period_name}</div>` : ''}` : ''}</td>
        <td class="nowrap">${a.can_decide ? html`<button class="btn xs success" data-decide="${a.id}" data-ok="1">Duyệt</button> <button class="btn xs" data-decide="${a.id}" data-ok="0">Không duyệt</button>` : ''}
          ${a.can_cancel ? html`<button class="btn xs ghost" data-cancel="${a.id}">Hủy đề xuất</button>` : ''}
          ${a.can_set_deduct ? html`<button class="btn xs ghost" data-deduct="${a.id}" data-ym="${a.deduct_ym || ''}" title="Đổi tháng khấu trừ">${icon('calendar', 'sm')}</button>` : ''}</td></tr>`)}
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
      intro: html`<div class="small muted">Đề xuất được gửi tới người có quyền duyệt bảng lương. Thông báo không hiển thị số tiền. Khoản ứng đã duyệt được tự động khấu trừ vào kỳ lương của tháng khấu trừ.</div>`,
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
    const a = rows.find((x) => String(x.id) === t.dataset.decide) || {};
    const defYm = a.needed_date ? a.needed_date.slice(0, 7) : monthOptions()[2].value;
    const opts = monthOptions();
    if (!opts.some((o) => o.value === defYm)) opts.unshift({ value: defYm, label: `Tháng ${ymLabel(defYm)}` });
    const r = await formModal({
      title: approve ? 'Duyệt đề xuất ứng lương' : 'Không duyệt đề xuất ứng lương', size: 'sm', submitText: approve ? 'Duyệt' : 'Không duyệt',
      values: { deduct_ym: defYm },
      fields: [
        approve ? { name: 'deduct_ym', label: 'Khấu trừ vào lương tháng', type: 'select', required: true, full: true, options: opts } : null,
        { name: 'note', label: approve ? 'Ý kiến (không bắt buộc)' : 'Lý do không duyệt', type: 'textarea', rows: 3, required: !approve, full: true },
      ].filter(Boolean),
      onSubmit: (v) => api.post(`/payroll/advances/${t.dataset.decide}/decide`, { approve, note: v.note, deduct_ym: approve ? v.deduct_ym : undefined }),
    });
    if (r) { toast(approve ? 'Đã duyệt' : 'Đã ghi nhận không duyệt', 'success'); reload(); }
  });
  on(el, 'click', '[data-deduct]', async (e, t) => {
    const cur = t.dataset.ym || monthOptions()[2].value;
    const opts = monthOptions();
    if (!opts.some((o) => o.value === cur)) opts.unshift({ value: cur, label: `Tháng ${ymLabel(cur)}` });
    const r = await formModal({
      title: 'Đổi tháng khấu trừ', size: 'sm', submitText: 'Lưu', values: { deduct_ym: cur },
      intro: html`<div class="small muted">Nếu khoản ứng đã được đưa vào một kỳ lương nháp, hãy bấm "Cập nhật dữ liệu nguồn" ở kỳ đó để tính lại.</div>`,
      fields: [{ name: 'deduct_ym', label: 'Khấu trừ vào lương tháng', type: 'select', required: true, full: true, options: opts }],
      onSubmit: (v) => api.put(`/payroll/advances/${t.dataset.deduct}/deduct`, v),
    });
    if (r) { toast('Đã đổi tháng khấu trừ', 'success'); reload(); }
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

// ------------------------------------------------------------------ Quyết toán thuế TNCN năm (bảng hỗ trợ)
async function taxTab(el, ctx, shell) {
  const q = ctx.query;
  const year = Number(q.year) || new Date().getFullYear() - (new Date().getMonth() < 3 ? 1 : 0);
  const d = await api.get('/payroll/tax/settlement', { year });
  const st = { q: '', f: q.f || '', page: 1, size: 50 };
  const T = d.totals;
  function filtered() {
    const nq = unaccent(st.q.trim());
    return d.rows.filter((x) => (!nq || unaccent(`${x.full_name} ${x.username} ${x.department_name || ''}`).includes(nq))
      && (!st.f || (st.f === 'auth' && x.authorized) || (st.f === 'noauth' && !x.authorized) || (st.f === 'payable' && x.payable > 0) || (st.f === 'refund' && x.refund > 0)));
  }
  function tableHtml() {
    const list = filtered();
    const pages = Math.max(1, Math.ceil(list.length / st.size));
    if (st.page > pages) st.page = pages;
    const shown = list.slice((st.page - 1) * st.size, st.page * st.size);
    if (!list.length) return html`<div class="card">${empty(d.rows.length ? 'Không có người phù hợp bộ lọc' : `Chưa có kỳ lương nào năm ${year} đã duyệt`, 'clipboard')}</div>`;
    return html`<div class="table-wrap"><table class="table"><thead><tr><th>Họ và tên</th><th class="num">Số kỳ</th><th class="num">Thu nhập chịu thuế</th><th class="num">NPT</th><th class="num">Giảm trừ gia cảnh</th><th class="num">Bảo hiểm</th><th class="num">Thu nhập tính thuế</th><th class="num">Thuế phải nộp</th><th class="num">Đã khấu trừ</th><th class="num">Nộp thêm / được hoàn</th><th class="center">Ủy quyền</th></tr></thead><tbody>
      ${shown.map((x) => html`<tr data-uid="${x.user_id}"><td><a href="#/payroll?tab=tax" data-detail="${x.user_id}" class="bold">${x.full_name}</a><div class="small muted">${x.department_name || ''}</div></td>
        <td class="num">${x.periods}</td><td class="num">${money(x.taxable)}</td><td class="num" title="${x.npt_months} tháng người phụ thuộc">${x.npt_count}</td><td class="num">${money(x.family)}</td><td class="num">${money(x.insurance)}</td>
        <td class="num">${money(x.assessable)}</td><td class="num">${money(x.tax_due)}</td><td class="num">${money(x.withheld)}</td>
        <td class="num nowrap">${x.payable ? html`<span class="text-danger">+${money(x.payable)}</span>${x.exempt_small ? html`<div class="small muted">được miễn</div>` : ''}` : x.refund ? html`<span class="text-success">-${money(x.refund)}</span>` : '0'}</td>
        <td class="center">${d.can_edit ? html`<input type="checkbox" data-auth="${x.user_id}" ${x.authorized ? html`checked` : ''} title="Cá nhân ủy quyền quyết toán thay">` : x.authorized ? badge('Có', 'green') : ''}${x.self_registered && x.authorized ? html`<div class="small muted">tự đăng ký</div>` : ''}</td></tr>`)}
      </tbody></table></div>${list.length > st.size ? pager({ page: st.page, size: st.size, total: list.length }) : ''}`;
  }
  el.innerHTML = String(html`${shell(d.can_edit ? html`<button class="btn" data-act="export">${icon('download', 'sm')} Xuất Excel theo 05-1/BK-QTT-TNCN</button>` : '')}
    <div class="notice mb">Bảng hỗ trợ tổng hợp số liệu quyết toán thuế TNCN năm từ các kỳ lương đã duyệt. Tờ khai 05/QTT-TNCN và phụ lục 05-1/BK-QTT-TNCN chính thức lập trên phần mềm của cơ quan thuế.
      Giảm trừ bản thân tính đủ 12 tháng (${money(d.gt.self)} đồng/tháng), người phụ thuộc ${money(d.gt.npt)} đồng/tháng × số tháng ${d.dependents_source === 'hrm' ? 'theo danh sách người phụ thuộc trong Hồ sơ nhân sự' : 'theo cột Số người phụ thuộc của các kỳ lương'}.
      ${d.tax ? `Biểu thuế: ${d.tax.basis}.` : ''}</div>
    ${d.warnings.length ? html`<div class="card card-body mb pr-warn-box"><b>Lưu ý số liệu</b><ul class="small">${d.warnings.map((w) => html`<li>${w}</li>`)}</ul></div>` : ''}
    <div class="grid c4 mb">
      <div class="card stat"><div><div class="val">${T.count}</div><div class="lbl">Người có thu nhập (${d.periods.length} kỳ)</div></div></div>
      <div class="card stat"><div><div class="val">${T.authorized}</div><div class="lbl">Người ủy quyền quyết toán</div></div></div>
      <div class="card stat tone-red"><div><div class="val">${money(T.payable)}</div><div class="lbl">Tổng phải nộp thêm</div></div></div>
      <div class="card stat tone-green"><div><div class="val">${money(T.refund)}</div><div class="lbl">Tổng nộp thừa</div></div></div></div>
    <div class="filters">
      <select data-y>${yearOptions().map((n) => html`<option value="${n}" ${n === year ? html`selected` : ''}>Năm ${n}</option>`)}</select>
      <input type="search" placeholder="Tìm theo tên, phòng…" data-q>
      <select data-ff><option value="">Tất cả</option><option value="auth">Ủy quyền quyết toán</option><option value="noauth">Chưa ủy quyền</option><option value="payable">Phải nộp thêm</option><option value="refund">Nộp thừa</option></select>
      <span class="small muted ml-auto">Đơn vị: đồng</span></div>
    <div data-tbl>${tableHtml()}</div>`);
  const host = $('[data-tbl]', el);
  const rerender = () => { host.innerHTML = String(tableHtml()); };
  $('[data-y]', el).addEventListener('change', (e) => ctx.setQuery({ year: e.target.value }, { replace: true }));
  $('[data-q]', el).addEventListener('input', (e) => { st.q = e.target.value; st.page = 1; rerender(); });
  $('[data-ff]', el).addEventListener('change', (e) => { st.f = e.target.value; st.page = 1; rerender(); });
  on(el, 'click', '[data-page]', (e, b) => { st.page = Number(b.dataset.page); rerender(); });
  on(el, 'click', '[data-act=export]', () => download(`/api/payroll/tax/settlement/export?year=${year}`));
  on(el, 'change', '[data-auth]', async (e, i) => {
    const uid = Number(i.dataset.auth);
    try {
      await api.put('/payroll/tax/settlement/authorize', { year, user_id: uid, authorized: i.checked });
      const x = d.rows.find((r) => r.user_id === uid); if (x) { x.authorized = i.checked; x.self_registered = false; }
      toast(i.checked ? 'Đã đánh dấu ủy quyền quyết toán' : 'Đã bỏ đánh dấu ủy quyền', 'success');
    } catch (err) { i.checked = !i.checked; toastError(err); }
  });
  on(el, 'click', '[data-detail]', (e, a) => {
    e.preventDefault();
    const x = d.rows.find((r) => r.user_id === Number(a.dataset.detail));
    if (!x) return;
    modal({
      title: `Thu nhập năm ${year}: ${x.full_name}`, size: 'lg',
      body: html`<div class="table-wrap"><table class="table"><thead><tr><th>Kỳ lương</th><th>Tháng</th><th class="num">Thu nhập chịu thuế</th><th class="num">Bảo hiểm</th><th class="num">NPT</th><th class="num">Thuế đã khấu trừ</th></tr></thead><tbody>
        ${x.detail.map((p) => html`<tr><td>${p.name} ${p.kind === 'summary' ? badge('Tổng hợp', 'violet') : ''}</td><td>${String(p.month).padStart(2, '0')}/${year}</td><td class="num">${money(p.taxable)}</td><td class="num">${money(p.insurance)}</td><td class="num">${p.npt ?? ''}</td><td class="num">${money(p.tax)}</td></tr>`)}
        <tr class="pr-total"><td colspan="2" class="bold">Cộng</td><td class="num bold">${money(x.taxable)}</td><td class="num bold">${money(x.insurance)}</td><td></td><td class="num bold">${money(x.withheld)}</td></tr></tbody></table></div>
        <div class="detail-grid mt"><div class="k">Giảm trừ gia cảnh</div><div>${money(x.family)} (${x.npt_months} tháng người phụ thuộc)</div><div class="k">Thu nhập tính thuế</div><div>${money(x.assessable)}</div>
        <div class="k">Thuế phải nộp cả năm</div><div>${money(x.tax_due)}</div><div class="k">Chênh lệch</div><div class="bold">${x.payable ? `Phải nộp thêm ${money(x.payable)}` : x.refund ? `Nộp thừa ${money(x.refund)}` : 'Không chênh lệch'}</div></div>`,
      footer: html`<button class="btn" data-close>Đóng</button>`,
    });
  });
}

// ------------------------------------------------------------------ Tham số lương, bảo hiểm, thuế
const pct = (v) => `${fmtNum(Number(v) * 100, 3)}%`;
const cfgVal = (it, v) => (v === null || v === undefined ? '' : it.kind === 'rate' ? pct(v) : it.kind === 'money' ? `${fmtNum(v, 0)} ${it.unit ? it.unit : ''}` : `${fmtNum(v, 3)}${it.unit ? ` ${it.unit}` : ''}`);
async function configTab(el, ctx, shell) {
  const d = await api.get('/payroll/config');
  const st = { items: Object.fromEntries(d.items.map((i) => [i.key, i.versions.map((v) => ({ ...v }))])), tax: d.tax.map((t) => ({ ...t, brackets: t.brackets.map((b) => ({ ...b })) })), signers: { ...d.signers } };
  const edit = d.can_edit;
  const cur = d.current;
  const save = async (msg) => {
    try { await api.put('/payroll/config', st); toast(msg || 'Đã lưu tham số', 'success'); ctx.setQuery({}, { replace: true }); return true; } catch (e) { toastError(e); return false; }
  };
  el.innerHTML = String(html`${shell(edit ? html`<button class="btn" data-act="reset">${icon('refresh', 'sm')} Khôi phục mặc định</button>` : '')}
    <div class="notice mb">Tham số dùng cho hằng số "liên kết cấu hình" của mẫu bảng lương, hàm THUE_TNCN và quyết toán thuế năm. Mỗi tham số có thể có nhiều mức theo ngày áp dụng; kỳ lương lấy mức áp dụng tại ngày đầu tháng của kỳ.
      Giá trị mặc định tra cứu ngày 08/12/2026, đề nghị Phòng HCTH và Kế toán xác nhận lại theo văn bản hiện hành.${d.updated_at ? ` Cập nhật lần cuối ${fmtDateTime(d.updated_at)}${d.updated_by_name ? `, ${d.updated_by_name}` : ''}.` : ' Đang dùng giá trị mặc định.'}</div>
    <div class="card mb"><div class="card-head">${icon('settings', 'sm')}<h3>Lương cơ sở, giảm trừ gia cảnh, bảo hiểm</h3></div>
      <div class="table-wrap" style="border:0;border-radius:0"><table class="table"><thead><tr><th>Tham số</th><th class="num">Đang áp dụng</th><th>Từ ngày</th><th>Căn cứ</th><th class="center">Số mức</th><th></th></tr></thead><tbody>
        ${d.items.map((it) => { const b = cur.basis[it.key]; return html`<tr><td class="bold">${it.name}<div class="small muted">cfg.${it.key}</div></td><td class="num nowrap">${cfgVal(it, cur.values[it.key])}</td>
          <td class="nowrap">${b ? fmtDate(b.from) : ''}</td><td class="small">${b ? b.basis : html`<span class="text-danger">Chưa có mức áp dụng</span>`}</td><td class="center">${st.items[it.key].length}</td>
          <td><button class="btn xs" data-item="${it.key}">${edit ? 'Sửa' : 'Xem'}</button></td></tr>`; })}
      </tbody></table></div></div>
    <div class="card mb"><div class="card-head">${icon('pie-chart', 'sm')}<h3>Biểu thuế TNCN lũy tiến từng phần (thu nhập tính thuế tháng)</h3>${edit ? html`<div class="actions"><button class="btn sm" data-act="addtax">${icon('plus', 'sm')} Thêm biểu thuế mới</button></div>` : ''}</div>
      <div class="card-body"><div class="grid c2">${st.tax.slice().reverse().map((t) => { const idx = st.tax.indexOf(t); return html`<div class="pr-taxbox ${cur.tax && cur.tax.from === t.from ? 'current' : ''}">
        <div class="row between"><b>Áp dụng từ ${fmtDate(t.from)}</b>${cur.tax && cur.tax.from === t.from ? badge('Đang áp dụng', 'green') : ''}</div>
        <div class="small muted mb">${t.basis || ''}</div>
        <table class="table"><thead><tr><th>Bậc</th><th>Phần thu nhập tính thuế/tháng</th><th class="num">Thuế suất</th></tr></thead><tbody>
          ${t.brackets.map((b, i) => html`<tr><td>${i + 1}</td><td>${b.to === null && i === 0 ? 'Toàn bộ thu nhập tính thuế' : i === 0 ? `Đến ${money(b.to)} đồng` : b.to === null ? `Trên ${money(t.brackets[i - 1].to)} đồng` : `Trên ${money(t.brackets[i - 1].to)} đến ${money(b.to)} đồng`}</td><td class="num">${pct(b.rate)}</td></tr>`)}
        </tbody></table>${edit ? html`<div class="row mt"><button class="btn xs" data-tax="${idx}">${icon('edit', 'sm')} Sửa</button>${st.tax.length > 1 ? html`<button class="btn xs ghost" data-deltax="${idx}">${icon('trash', 'sm')} Xóa</button>` : ''}</div>` : ''}</div>`; })}</div></div></div>
    <div class="card"><div class="card-head">${icon('edit', 'sm')}<h3>Khối chữ ký khi in bảng lương</h3></div><div class="card-body">
      <div class="form-grid">
        <div class="field"><label class="lbl">Chức danh người lập</label><input data-sg="preparer_title" value="${st.signers.preparer_title}" ${edit ? '' : html`disabled`}></div>
        <div class="field"><label class="lbl">Chức danh kế toán</label><input data-sg="accountant_title" value="${st.signers.accountant_title}" ${edit ? '' : html`disabled`}></div>
        <div class="field"><label class="lbl">Họ tên kế toán</label><input data-sg="accountant_name" value="${st.signers.accountant_name}" ${edit ? '' : html`disabled`} placeholder="Để trống: ký tay"></div>
        <div class="field"><label class="lbl">Chức danh thủ trưởng</label><input data-sg="head_title" value="${st.signers.head_title}" ${edit ? '' : html`disabled`}></div>
        <div class="field"><label class="lbl">Họ tên thủ trưởng đơn vị</label><input data-sg="head_name" value="${st.signers.head_name}" ${edit ? '' : html`disabled`} placeholder="Để trống: lấy Giám đốc trong cấu hình đơn vị"></div>
      </div>${edit ? html`<div class="row mt"><button class="btn primary sm ml-auto" data-act="signers">Lưu khối chữ ký</button></div>` : ''}<div class="small muted mt">Người lập lấy theo người trình duyệt (hoặc người lập kỳ lương).</div></div></div>`);

  on(el, 'click', '[data-act=reset]', async () => {
    if (!(await confirmDialog('Khôi phục toàn bộ tham số và biểu thuế về giá trị mặc định? Các mức đã sửa sẽ mất. Kỳ lương đã lập giữ nguyên hằng số đã chụp, chỉ thay đổi khi bấm "Cập nhật dữ liệu nguồn".', { danger: true, okText: 'Khôi phục' }))) return;
    try { await api.post('/payroll/config/reset'); toast('Đã khôi phục mặc định', 'success'); ctx.setQuery({}, { replace: true }); } catch (e) { toastError(e); }
  });
  on(el, 'click', '[data-act=signers]', async () => { $$('[data-sg]', el).forEach((i) => { st.signers[i.dataset.sg] = i.value; }); await save('Đã lưu khối chữ ký'); });
  on(el, 'click', '[data-item]', (e, b) => {
    const it = d.items.find((x) => x.key === b.dataset.item);
    const vs = st.items[it.key];
    const m = modal({
      title: it.name, size: 'lg',
      body: html`<div class="small muted mb">${it.kind === 'rate' ? 'Nhập tỷ lệ dạng thập phân (8% nhập 0,08).' : it.unit ? `Đơn vị: ${it.unit}.` : ''} Mức có ngày áp dụng gần nhất trước hoặc bằng ngày đầu tháng của kỳ lương sẽ được dùng.</div><div data-vs></div>`,
      footer: edit ? html`<button class="btn left" data-addv>${icon('plus', 'sm')} Thêm mức</button><button class="btn" data-close>Hủy</button><button class="btn primary" data-savev>Lưu</button>` : html`<button class="btn" data-close>Đóng</button>`,
    });
    const rowsHtml = () => html`<table class="table"><thead><tr><th>Áp dụng từ ngày</th><th class="num">Giá trị</th><th>Căn cứ</th><th></th></tr></thead><tbody>
      ${vs.map((v, i) => html`<tr data-vi="${i}"><td><input type="date" data-k="from" value="${v.from}" ${edit ? '' : html`disabled`}></td>
        <td><input data-k="value" value="${v.value}" style="text-align:right" ${edit ? '' : html`disabled`}></td>
        <td><input data-k="basis" value="${v.basis || ''}" maxlength="500" ${edit ? '' : html`disabled`}></td>
        <td>${edit && vs.length > 1 ? html`<button class="btn xs ghost" data-delv="${i}" title="Xóa mức">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table>`;
    const render = () => { $('[data-vs]', m.el).innerHTML = String(rowsHtml()); };
    const collect = () => $$('[data-vi]', m.el).forEach((tr) => { const v = vs[Number(tr.dataset.vi)]; $$('[data-k]', tr).forEach((i) => { v[i.dataset.k] = i.dataset.k === 'value' ? String(i.value).replace(',', '.') : i.value; }); });
    render();
    on(m.el, 'click', '[data-addv]', () => { collect(); vs.push({ from: new Date().toISOString().slice(0, 10), value: vs.length ? vs[vs.length - 1].value : 0, basis: '' }); render(); });
    on(m.el, 'click', '[data-delv]', (ev, x) => { collect(); vs.splice(Number(x.dataset.delv), 1); render(); });
    on(m.el, 'click', '[data-savev]', async () => { collect(); vs.forEach((v) => { v.value = Number(v.value); }); if (await save()) m.close(); });
  });
  const editTax = (idx) => {
    const isNew = idx === null;
    const base = isNew ? st.tax[st.tax.length - 1] : st.tax[idx];
    const t = { from: isNew ? `${new Date().getFullYear() + 1}-01-01` : base.from, basis: isNew ? '' : base.basis, brackets: base.brackets.map((b) => ({ ...b })) };
    const m = modal({
      title: isNew ? 'Thêm biểu thuế mới' : `Biểu thuế áp dụng từ ${fmtDate(t.from)}`, size: 'lg',
      body: html`<div class="form-grid mb"><div class="field"><label class="lbl">Áp dụng từ ngày (kỳ tính thuế)</label><input type="date" data-tf value="${t.from}"></div>
        <div class="field"><label class="lbl">Căn cứ</label><input data-tb value="${t.basis}" maxlength="500"></div></div>
        <div class="small muted mb">Ngưỡng là thu nhập tính thuế THÁNG (quyết toán năm tự nhân 12). Bậc cuối để trống ngưỡng (phần vượt). Thuế suất nhập theo phần trăm.</div><div data-br></div>`,
      footer: html`<button class="btn left" data-addb>${icon('plus', 'sm')} Thêm bậc</button><button class="btn" data-close>Hủy</button><button class="btn primary" data-savet>Lưu</button>`,
    });
    const render = () => { $('[data-br]', m.el).innerHTML = String(html`<table class="table"><thead><tr><th>Bậc</th><th class="num">Ngưỡng trên (đồng/tháng)</th><th class="num">Thuế suất (%)</th><th></th></tr></thead><tbody>
      ${t.brackets.map((b, i) => html`<tr data-bi="${i}"><td>${i + 1}</td><td><input data-k="to" value="${i === t.brackets.length - 1 ? '' : b.to ?? ''}" style="text-align:right" ${i === t.brackets.length - 1 ? html`disabled placeholder="Phần vượt"` : ''}></td>
        <td><input data-k="rate" value="${b.rate === null || b.rate === undefined ? '' : Number((b.rate * 100).toPrecision(10))}" style="text-align:right"></td>
        <td>${t.brackets.length > 1 ? html`<button class="btn xs ghost" data-delb="${i}">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table>`); };
    const collect = () => $$('[data-bi]', m.el).forEach((tr) => {
      const b = t.brackets[Number(tr.dataset.bi)];
      const to = $('[data-k=to]', tr).value.replace(/[.\s]/g, '').replace(',', '.');
      const rate = $('[data-k=rate]', tr).value.replace(',', '.');
      b.to = to === '' ? null : Number(to); b.rate = rate === '' ? null : Number(rate) / 100;
    });
    render();
    on(m.el, 'click', '[data-addb]', () => { collect(); const last = t.brackets[t.brackets.length - 1]; const prev = t.brackets.length > 1 ? t.brackets[t.brackets.length - 2].to || 0 : 0; last.to = prev ? prev * 2 : 10000000; t.brackets.push({ to: null, rate: last.rate }); render(); });
    on(m.el, 'click', '[data-delb]', (ev, x) => { collect(); t.brackets.splice(Number(x.dataset.delb), 1); t.brackets[t.brackets.length - 1].to = null; render(); });
    on(m.el, 'click', '[data-savet]', async () => {
      collect();
      t.from = $('[data-tf]', m.el).value; t.basis = $('[data-tb]', m.el).value;
      t.brackets[t.brackets.length - 1].to = null;
      const backup = st.tax.slice();
      if (isNew) st.tax.push(t); else st.tax[idx] = t;
      if (await save('Đã lưu biểu thuế')) m.close(); else st.tax = backup;
    });
  };
  on(el, 'click', '[data-act=addtax]', () => editTax(null));
  on(el, 'click', '[data-tax]', (e, b) => editTax(Number(b.dataset.tax)));
  on(el, 'click', '[data-deltax]', async (e, b) => {
    const t = st.tax[Number(b.dataset.deltax)];
    if (!(await confirmDialog(`Xóa biểu thuế áp dụng từ ${fmtDate(t.from)}?`, { danger: true, okText: 'Xóa' }))) return;
    st.tax.splice(Number(b.dataset.deltax), 1);
    await save('Đã xóa biểu thuế');
  });
}

// ------------------------------------------------------------------ Mẫu bảng lương (danh sách)
async function templatesTab(el, ctx, shell) {
  const [rows, src] = await Promise.all([api.get('/payroll/templates'), api.get('/payroll/sources')]);
  el.innerHTML = String(html`${shell(html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Tạo mẫu</button>`)}
    <div class="small muted mb">Mẫu khai báo các cột của bảng lương (nhập tay, tính theo công thức hoặc lấy dữ liệu hệ thống) và hằng số dùng chung. Mỗi kỳ lương chụp lại mẫu tại thời điểm lập.</div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Tên mẫu</th><th class="num">Số cột</th><th class="num">Hằng số</th><th class="num">Kỳ lương đã dùng</th><th>Cập nhật</th></tr></thead><tbody>
      ${rows.map((t) => html`<tr class="clickable" data-go="/payroll/templates/${t.id}"><td><div class="bold">${t.name}</div>${t.description ? html`<div class="small muted pr-clamp">${t.description}</div>` : ''}</td>
        <td class="num">${t.column_count}</td><td class="num">${t.constant_count}</td><td class="num">${t.period_count}</td><td class="small nowrap">${fmtDateTime(t.updated_at)}</td></tr>`)}
      </tbody></table></div>` : html`<div class="card">${empty('Chưa có mẫu bảng lương', 'layers')}</div>`}`);
  on(el, 'click', '[data-go]', (e, t) => ctx.navigate(t.dataset.go));
  on(el, 'click', '[data-act=new]', async () => {
    const r = await formModal({
      title: 'Tạo mẫu bảng lương', submitText: 'Tạo mẫu', values: { from: 'blank' },
      fields: [
        { name: 'from', label: 'Tạo từ', type: 'radio', full: true, options: [
          { value: 'blank', label: 'Mẫu trống' },
          ...(rows.length ? [{ value: 'copy', label: 'Sao chép một mẫu đang có' }] : []),
          { value: 'preset', label: 'Mẫu dựng sẵn' },
        ] },
        { name: 'copy_from', label: 'Sao chép cột và hằng số từ', type: 'select', numeric: true, full: true, hidden: true, options: rows.map((t) => ({ value: t.id, label: t.name })) },
        { name: 'preset', label: 'Mẫu dựng sẵn', type: 'select', full: true, hidden: true, options: src.presets.map((p) => ({ value: p.key, label: `${p.name} (${p.columns} cột)` })) },
        { name: 'name', label: 'Tên mẫu', required: true, full: true },
        { name: 'description', label: 'Mô tả', type: 'textarea', rows: 2, placeholder: 'Để trống với mẫu dựng sẵn sẽ dùng mô tả có sẵn' },
      ],
      onChange: (v, form) => { form.show('copy_from', v.from === 'copy'); form.show('preset', v.from === 'preset'); },
      onSubmit: (v) => {
        if (v.from === 'copy' && !v.copy_from) throw new Error('Chọn mẫu cần sao chép');
        if (v.from === 'preset' && !v.preset) throw new Error('Chọn mẫu dựng sẵn');
        return api.post('/payroll/templates', { name: v.name, description: v.description, copy_from: v.from === 'copy' ? v.copy_from : null, preset: v.from === 'preset' ? v.preset : null });
      },
    });
    if (r && r.id) ctx.navigate(`/payroll/templates/${r.id}`);
  });
}

// =========================================================================================== SOẠN MẪU BẢNG LƯƠNG
const FORMULA_HELP = html`<div class="small">
  <p><b>Ba loại cột:</b> nhập tay (dán từ Excel hoặc sửa trên bảng), công thức (tự tính cho từng người), hệ thống (tự lấy dữ liệu từ Hồ sơ nhân sự, Chấm công, Ứng lương, tham số cấu hình hoặc cộng từ các kỳ nguồn). Chọn ở cột "Nguồn dữ liệu"; để "Nhập tay hoặc công thức" và để trống ô công thức là cột nhập tay.</p>
  <p>Viết công thức theo mã cột và mã hằng số, ví dụ <code>ROUND(HSL * LCS, 0)</code>, <code>LUONG_CONG + PC_KHAC</code>, <code>(A + B) * 8%</code>.</p>
  <p>Phép tính: cộng <code>+</code>, trừ <code>-</code>, nhân <code>*</code>, chia <code>/</code> (gõ được cả × ÷), ngoặc <code>( )</code>, phần trăm <code>8%</code>. So sánh: <code>=</code>, <code>&lt;&gt;</code>, <code>&lt;</code>, <code>&gt;</code>, <code>&lt;=</code>, <code>&gt;=</code> (đúng = 1, sai = 0).</p>
  <p>Hàm: <code>IF(điều_kiện, giá_trị_đúng, giá_trị_sai)</code>, <code>AND(a, b, …)</code>, <code>OR(a, b, …)</code>, <code>NOT(x)</code>, <code>SUM(a, b, …)</code>, <code>MIN</code>, <code>MAX</code>, <code>ABS(x)</code>, <code>ROUND(x, n)</code> (n = -3 làm tròn đến hàng nghìn), <code>ROUNDUP</code>, <code>ROUNDDOWN</code>,
    <code>THUE_TNCN(thu_nhập_tính_thuế)</code> tính thuế TNCN tháng theo biểu lũy tiến ở thẻ "Tham số". Tên tiếng Việt: <code>NEU</code>, <code>VA</code>, <code>HOAC</code>, <code>KHONG</code>, <code>TONG</code>, <code>LAMTRON</code>, <code>LAMTRONLEN</code>, <code>LAMTRONXUONG</code>.</p>
  <p>Ví dụ: <code>IF(NGAY_KHONG_LUONG &gt;= 14, 0, ROUND(LUONG_DONG_BH * TL_BHXH, 0))</code>; <code>MAX(0, TN_CHIU_THUE - BH_BAT_BUOC - GIAM_TRU_GC)</code>; <code>ROUND(THUE_TNCN(TN_TINH_THUE), 0)</code>.</p>
  <p>Ô số để trống được tính là 0. Chia cho 0 báo lỗi ở ô đó (bảng lương có ô lỗi không trình duyệt được). IF chỉ tính nhánh được chọn. Cột không được tham chiếu vòng lặp (A dùng B, B lại dùng A).</p>
  <p><b>Vai trò cột</b> (mỗi vai trò một cột) dùng cho quyết toán thuế năm, "Thu nhập năm của tôi" và tệp chuyển khoản: Thực lĩnh, Thu nhập chịu thuế, Bảo hiểm bắt buộc, Thuế TNCN khấu trừ, Số người phụ thuộc…</p>
  <p><b>Hằng số liên kết cấu hình</b> (lương cơ sở, giảm trừ gia cảnh, tỷ lệ bảo hiểm) tự lấy theo tháng của kỳ lương.</p>
  <p class="muted">Mã cột: chữ không dấu, số, gạch dưới, bắt đầu bằng chữ (VD: LUONG_CB). Tên hàm đứng trước dấu "(" là hàm, nên có thể đặt cột mã THUE_TNCN mà vẫn gọi hàm THUE_TNCN(...).</p></div>`;

async function templatePage(el, ctx) {
  css();
  if (!canManage()) { el.innerHTML = String(html`<div class="card">${empty('Bạn không có quyền quản lý mẫu bảng lương', 'lock')}</div>`); return; }
  const id = Number(ctx.params.id);
  const [t, src] = await Promise.all([api.get(`/payroll/templates/${id}`), api.get('/payroll/sources')]);
  ctx.setTitle(t.name);
  const cfgItems = (src.groups.find((g) => g.key === 'cfg') || { items: [] }).items;
  const st = {
    name: t.name, description: t.description || '',
    columns: t.columns.map((c) => ({ id: c.id, code: c.code, name: c.name, kind: c.kind, grp: c.grp, formula: c.formula || '', source: c.source || '', role: c.role || '', show_on_slip: !!c.show_on_slip, note: c.note || '' })),
    constants: t.constants.map((c) => ({ id: c.id, code: c.code, name: c.name, value: String(c.value), source: c.source || '', note: c.note || '' })),
    errors: t.errors || [], dirty: false,
  };
  const cfgNow = t.config_values || {};
  const payload = () => ({
    name: st.name, description: st.description,
    columns: st.columns.map((c) => ({ ...c, show_on_slip: c.show_on_slip ? 1 : 0, source: c.source || null, role: c.role || null })),
    constants: st.constants.map((c) => ({ ...c, source: c.source || null, value: c.source ? null : c.value })),
  });
  const errFor = (code) => st.errors.filter((x) => x.code && String(x.code).toUpperCase() === String(code || '').toUpperCase());
  const sel = (name, value, opts) => html`<select data-field="${name}">${Object.entries(opts).map(([k, l]) => html`<option value="${k}" ${k === value ? html`selected` : ''}>${l}</option>`)}</select>`;
  const srcSelect = (c) => {
    const v = c.source || '';
    const isSum = v.startsWith('sum:');
    const known = src.groups.some((g) => g.items.some((it) => it.key === v)) || isSum || !v;
    return html`<select data-field="source" title="Nguồn dữ liệu">
      <option value="">Nhập tay hoặc công thức</option>
      ${src.groups.map((g) => html`<optgroup label="${g.label}">${g.items.map((it) => html`<option value="${it.key}" ${(it.key === v || (it.pattern && isSum)) ? html`selected` : ''}>${it.label}${it.available ? '' : ' (chưa sẵn sàng)'}</option>`)}</optgroup>`)}
      ${known ? '' : html`<option value="${v}" selected>${v}</option>`}</select>
      ${isSum ? html`<input data-field="sumcode" value="${v.slice(4)}" placeholder="Mã cột của kỳ nguồn" maxlength="30" style="text-transform:uppercase;margin-top:4px">` : ''}`;
  };

  function colRows() {
    if (!st.columns.length) return html`<tr><td colspan="10" class="muted">Chưa có cột. Bấm "Thêm cột".</td></tr>`;
    return st.columns.map((c, i) => {
      const errs = errFor(c.code);
      const bad = (f) => (errs.some((x) => x.field === f) ? 'border-color:var(--danger)' : '');
      return html`<tr data-ci="${i}" class="${c.source ? 'pr-sys-row' : ''}">
        <td class="num small muted">${i + 1}</td>
        <td style="min-width:170px"><input data-field="code" value="${c.code}" maxlength="30" style="text-transform:uppercase;${bad('code')}" placeholder="MA_COT"></td>
        <td style="min-width:200px"><input data-field="name" value="${c.name}" maxlength="120" style="${bad('name')}" placeholder="Tên hiển thị"></td>
        <td style="min-width:110px">${sel('kind', c.kind, KINDS)}</td><td style="min-width:135px">${sel('grp', c.grp, GROUPS)}</td>
        <td style="min-width:220px">${srcSelect(c)}</td>
        <td style="min-width:300px"><input data-field="formula" value="${c.source ? '' : c.formula}" maxlength="500" placeholder="${c.source ? 'Lấy dữ liệu hệ thống' : 'Để trống: nhập tay'}" style="font-family:monospace;${bad('formula')}" ${c.kind === 'text' || c.source ? html`disabled` : ''}>
          ${errs.length ? html`<div class="small text-danger">${errs.map((x) => x.message).join('; ')}</div>` : ''}</td>
        <td style="min-width:150px"><select data-field="role" style="${bad('role')}"><option value="">Không</option>${Object.entries(ROLES).map(([k, l]) => html`<option value="${k}" ${k === c.role ? html`selected` : ''}>${l}</option>`)}</select></td>
        <td class="center"><input type="checkbox" data-field="show_on_slip" ${c.show_on_slip ? html`checked` : ''} title="Hiện trên phiếu lương"></td>
        <td class="nowrap"><button class="btn xs ghost" data-move="-1" title="Lên" ${i === 0 ? html`disabled` : ''}>${icon('arrow-up', 'sm')}</button><button class="btn xs ghost" data-move="1" title="Xuống" ${i === st.columns.length - 1 ? html`disabled` : ''}>${icon('arrow-down', 'sm')}</button><button class="btn xs ghost" data-delcol title="Xóa cột">${icon('trash', 'sm')}</button></td></tr>`;
    });
  }
  function constRows() {
    if (!st.constants.length) return html`<tr><td colspan="6" class="muted">Chưa có hằng số.</td></tr>`;
    return st.constants.map((c, i) => {
      const errs = errFor(c.code);
      const linked = c.source && c.source.startsWith('cfg.');
      const cv = linked ? cfgNow[c.source.slice(4)] : null;
      return html`<tr data-ki="${i}">
        <td style="min-width:130px"><input data-kfield="code" value="${c.code}" maxlength="30" style="text-transform:uppercase;${errs.length ? 'border-color:var(--danger)' : ''}" placeholder="MA"></td>
        <td style="min-width:200px"><input data-kfield="name" value="${c.name}" maxlength="120" placeholder="Tên hằng số"></td>
        <td style="min-width:200px"><select data-kfield="source"><option value="">Nhập giá trị</option>${cfgItems.map((it) => html`<option value="${it.key}" ${it.key === c.source ? html`selected` : ''}>${it.label}</option>`)}</select></td>
        <td style="min-width:140px"><input data-kfield="value" value="${linked ? (cv ?? '') : c.value}" class="num" placeholder="0" style="text-align:right" ${linked ? html`disabled title="Lấy theo cấu hình (giá trị hiện hành)"` : ''}></td>
        <td style="min-width:220px"><input data-kfield="note" value="${c.note}" maxlength="300" placeholder="Ghi chú, căn cứ">
          ${errs.length ? html`<div class="small text-danger">${errs.map((x) => x.message).join('; ')}</div>` : ''}</td>
        <td><button class="btn xs ghost" data-delconst title="Xóa hằng số">${icon('trash', 'sm')}</button></td></tr>`;
    });
  }

  function render() {
    el.innerHTML = String(html`${pageHead({
      crumbs: html`<a href="#/payroll?tab=templates">Mẫu bảng lương</a>`, title: st.name || 'Mẫu bảng lương',
      sub: `${st.columns.length} cột (${st.columns.filter((c) => c.source).length} cột hệ thống), ${st.constants.length} hằng số`,
      actions: html`<button class="btn" data-act="test">${icon('activity', 'sm')} Tính thử</button><button class="btn" data-act="check">${icon('check', 'sm')} Kiểm tra công thức</button>
        <button class="btn primary" data-act="save">${icon('check-square', 'sm')} Lưu mẫu</button><button class="btn ghost" data-act="more" title="Thao tác khác">${icon('more')}</button>`,
    })}
    ${st.errors.length ? html`<div class="card card-body mb pr-err-box"><b class="text-danger">Mẫu còn ${st.errors.length} lỗi, chưa lưu được:</b>
      <ul class="small" style="margin:6px 0 0 18px;padding:0">${st.errors.map((x) => html`<li>${x.message}</li>`)}</ul></div>` : ''}
    <div class="stack">
      <div class="card card-body"><div class="form-grid">
        <div class="field"><label class="lbl">Tên mẫu <span class="req">*</span></label><input data-head="name" value="${st.name}" maxlength="200"></div>
        <div class="field"><label class="lbl">Mô tả</label><input data-head="description" value="${st.description}" maxlength="2000"></div></div></div>
      <div class="card"><div class="card-head">${icon('columns', 'sm')}<h3>Cột của bảng lương</h3><div class="actions"><button class="btn sm" data-act="addcol">${icon('plus', 'sm')} Thêm cột</button></div></div>
        <div class="table-wrap" style="border:0;border-radius:0"><table class="table"><thead><tr><th class="num">#</th><th>Mã cột</th><th>Tên cột</th><th>Kiểu</th><th>Nhóm</th><th>Nguồn dữ liệu</th><th>Công thức</th><th>Vai trò</th><th class="center">Trên phiếu</th><th></th></tr></thead>
          <tbody data-cols>${colRows()}</tbody></table></div></div>
      <div class="card"><div class="card-head">${icon('hash', 'sm')}<h3>Hằng số</h3><div class="actions"><button class="btn sm" data-act="addconst">${icon('plus', 'sm')} Thêm hằng số</button></div></div>
        <div class="table-wrap" style="border:0;border-radius:0"><table class="table"><thead><tr><th>Mã</th><th>Tên</th><th>Liên kết cấu hình</th><th class="num">Giá trị</th><th>Ghi chú</th><th></th></tr></thead>
          <tbody data-consts>${constRows()}</tbody></table></div>
        <div class="card-body small muted" style="padding-top:8px">Hằng số liên kết cấu hình lấy giá trị ở thẻ "Tham số" theo tháng của kỳ lương (ô giá trị hiển thị mức hiện hành). Hằng số nhập giá trị có thể sửa riêng cho từng kỳ lương khi kỳ còn nháp.</div></div>
      <div class="card"><div class="card-head">${icon('help', 'sm')}<h3>Cách viết công thức, nguồn dữ liệu</h3></div><div class="card-body">${FORMULA_HELP}</div></div>
    </div>`);
  }
  render();

  const markDirty = () => { st.dirty = true; };
  on(el, 'input', '[data-head]', (e, i) => { st[i.dataset.head] = i.value; markDirty(); });
  const setColField = (i) => {
    const c = st.columns[Number(i.closest('[data-ci]').dataset.ci)];
    const f = i.dataset.field;
    if (f === 'sumcode') { c.source = `sum:${i.value.trim().toUpperCase()}`; return c; }
    c[f] = i.type === 'checkbox' ? i.checked : i.value;
    return c;
  };
  on(el, 'input', '[data-ci] [data-field]', (e, i) => { if (i.tagName !== 'SELECT') { setColField(i); markDirty(); } });
  on(el, 'change', '[data-ci] [data-field]', (e, i) => {
    const c = setColField(i);
    const f = i.dataset.field;
    if (f === 'kind' && c.kind === 'text') { c.formula = ''; c.source = ''; c.role = ''; }
    if (f === 'source') {
      if (c.source) c.formula = '';
      const it = src.groups.flatMap((g) => g.items).find((x) => x.key === c.source || (x.pattern && c.source.startsWith('sum:')));
      // Cột mới (chưa đặt tên): gợi ý tên và kiểu theo nguồn
      if (it && !c.name) { c.name = it.label; if (it.kind) c.kind = it.kind; }
    }
    if (['kind', 'source'].includes(f)) render();
    markDirty();
  });
  on(el, 'input', '[data-ki] [data-kfield]', (e, i) => { if (i.tagName !== 'SELECT') { st.constants[Number(i.closest('[data-ki]').dataset.ki)][i.dataset.kfield] = i.value; markDirty(); } });
  on(el, 'change', '[data-ki] [data-kfield=source]', (e, i) => {
    const c = st.constants[Number(i.closest('[data-ki]').dataset.ki)];
    c.source = i.value;
    if (c.source) { const v = cfgNow[c.source.slice(4)]; if (v !== undefined && v !== null) c.value = String(v); const it = cfgItems.find((x) => x.key === c.source); if (it && !c.name) c.name = it.label; }
    render(); markDirty();
  });
  on(el, 'click', '[data-act=addcol]', () => {
    st.columns.push({ code: '', name: '', kind: 'money', grp: 'income', formula: '', source: '', role: '', show_on_slip: true, note: '' });
    render(); markDirty();
    const inputs = $$('[data-ci] [data-field=code]', el); if (inputs.length) inputs[inputs.length - 1].focus();
  });
  on(el, 'click', '[data-act=addconst]', () => {
    st.constants.push({ code: '', name: '', value: '0', source: '', note: '' });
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
  on(el, 'click', '[data-delconst]', async (e, b) => {
    const i = Number(b.closest('[data-ki]').dataset.ki);
    const c = st.constants[i];
    if (c.code && !(await confirmDialog(`Xóa hằng số "${c.name || c.code}" khỏi mẫu?`, { danger: true, okText: 'Xóa hằng số' }))) return;
    st.constants.splice(i, 1); render(); markDirty();
  });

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
  const formulas = st.columns.filter((c) => c.formula && !c.source);
  const m = modal({
    title: 'Tính thử công thức', size: 'lg',
    body: html`<div class="small muted mb">Nhập số liệu giả định cho các cột nhập tay và cột hệ thống để kiểm tra công thức. Hằng số liên kết cấu hình và biểu thuế lấy theo ngày hôm nay. Dữ liệu tính thử không được lưu.</div>
      <div class="form-grid">${inputs.map((c) => html`<div class="field"><label class="lbl">${c.name} <span class="muted small">(${c.code}, ${KINDS[c.kind].toLowerCase()}${c.source ? ', hệ thống' : ''})</span></label><input data-sample="${c.code}" placeholder="0"></div>`)}</div>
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
  css();
  if (!canRead()) { el.innerHTML = String(html`<div class="card">${empty('Bạn không có quyền xem bảng lương', 'lock')}</div>`); return; }
  const id = Number(ctx.params.id);
  const d = await api.get(`/payroll/periods/${id}`);
  const p = d.period;
  const can = d.can;
  const cols = d.def.columns;
  const srcLabel = d.source_labels || {};
  ctx.setTitle(p.name);
  const flt = { q: '', dept: '', errorsOnly: false, missingOnly: false };
  const reload = () => ctx.navigate(`/payroll/periods/${id}`);

  // Nhóm cột liền kề để dựng hàng tiêu đề nhóm
  const spans = [];
  for (const c of cols) { if (spans.length && spans[spans.length - 1].grp === c.grp) spans[spans.length - 1].n++; else spans.push({ grp: c.grp, n: 1 }); }
  const deptOptions = d.totals.departments;
  const errorRows = () => d.rows.filter((r) => Object.keys(r.errors || {}).length).length;
  const missingRows = () => d.rows.filter((r) => Object.keys(r.warnings || {}).length).length;

  const steps = ['draft', 'pending', 'approved', 'sent'];
  const stepIdx = steps.indexOf(p.status);
  const actions = [
    can.sync && d.has_sources ? html`<button class="btn" data-act="sync" title="Lấy lại dữ liệu từ Hồ sơ nhân sự, Chấm công, Ứng lương, tham số cấu hình">${icon('refresh', 'sm')} Cập nhật dữ liệu nguồn</button>` : '',
    can.edit ? html`<button class="btn" data-act="import">${icon('upload', 'sm')} Nhập từ Excel</button><button class="btn" data-act="add">${icon('plus', 'sm')} Thêm người</button>` : '',
    can.submit ? html`<button class="btn primary" data-act="submit">${icon('send', 'sm')} Trình duyệt</button>` : '',
    can.withdraw ? html`<button class="btn" data-act="withdraw">${icon('undo', 'sm')} Rút lại để sửa</button>` : '',
    can.approve ? html`<button class="btn success" data-act="approve">${icon('user-check', 'sm')} Duyệt</button>` : '',
    can.return ? html`<button class="btn warning" data-act="return">${icon('undo', 'sm')} Trả lại</button>` : '',
    can.send ? html`<button class="btn primary" data-act="send">${icon('send', 'sm')} Gửi phiếu lương</button>` : '',
    can.reopen ? html`<button class="btn" data-act="reopen">${icon('unlock', 'sm')} Mở lại</button>` : '',
    html`<button class="btn" data-act="out" title="In, xuất tệp">${icon('printer', 'sm')} In, xuất</button>`,
    html`<button class="btn ghost" data-act="more" title="Thao tác khác">${icon('more')}</button>`,
  ];

  const cellHtml = (r, c) => {
    const v = c.formula ? r.calc[c.code] : r.data[c.code];
    const err = r.errors && r.errors[c.code];
    const warn = r.warnings && r.warnings[c.code];
    const editable = can.edit && !c.formula;
    const cls = `${isNumKind(c.kind) ? 'num' : ''} nowrap ${c.formula ? 'pr-calc' : ''} ${c.source ? 'pr-sys' : ''} ${warn ? 'pr-warn' : ''} ${editable ? 'pr-edit' : ''} ${c.kind === 'text' ? 'pr-text' : ''}`;
    const title = err || warn || (c.source ? `Hệ thống: ${srcLabel[c.code] || c.source}${editable ? '. Bấm để nhập tay' : ''}` : editable ? 'Bấm để sửa' : c.formula ? `Tự tính: ${c.formula}` : '');
    return html`<td class="${cls}" title="${title}"
      ${editable ? html`data-edit="1" data-row="${r.id}" data-code="${c.code}" tabindex="0"` : ''}>${err ? html`<span class="text-danger bold">Lỗi</span>` : warn && (v === null || v === undefined || v === '') ? html`<span class="pr-miss">Thiếu</span>` : fmtVal(v, c.kind)}</td>`;
  };
  const sumRow = (label, sums, strong) => html`<tr class="pr-sum ${strong ? 'strong' : ''}">
    <td></td><td class="${strong ? 'bold' : 'bold small'} nowrap">${label}</td>
    ${cols.map((c) => html`<td class="num nowrap ${strong ? 'bold' : ''}">${c.kind === 'money' || c.kind === 'number' ? fmtVal(sums[c.code] ?? 0, c.kind) : ''}</td>`)}<td></td></tr>`;

  function visibleRows() {
    const nq = unaccent(flt.q.trim());
    return d.rows.filter((r) => (!nq || unaccent(`${r.full_name} ${r.username}`).includes(nq))
      && (!flt.dept || String(r.department_id || 0) === flt.dept)
      && (!flt.errorsOnly || Object.keys(r.errors || {}).length)
      && (!flt.missingOnly || Object.keys(r.warnings || {}).length));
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
        const miss = Object.keys(r.warnings || {}).length;
        out.push(html`<tr data-rid="${r.id}" class="${miss ? 'pr-row-missing' : ''}"><td class="num small muted">${stt}</td>
          <td class="nowrap pr-name"><div class="bold">${r.full_name}</div><div class="small muted">${r.username}${r.title ? `, ${r.title}` : ''}</div>${miss ? html`<div class="small pr-miss-text" title="${Object.values(r.warnings).join('; ')}">${icon('alert', 'sm')} Thiếu ${miss} dữ liệu</div>` : ''}</td>
          ${cols.map((c) => cellHtml(r, c))}
          <td class="nowrap"><button class="btn xs ghost" data-slip="${r.user_id}" title="Xem phiếu lương">${icon('file-text', 'sm')}</button>${can.edit ? html`<button class="btn xs ghost" data-delrow="${r.id}" title="Bỏ khỏi bảng lương">${icon('x', 'sm')}</button>` : ''}</td></tr>`);
      }
      out.push(sumRow(`Cộng ${dep.department_name} (${dep.count} người)`, dep.sums, false));
    }
    out.push(sumRow(`Tổng cộng toàn Ban (${d.totals.all.count} người)`, d.totals.all.sums, true));
    return html`${out}`;
  }

  const sync = d.sync;
  const ack = d.acks;
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/payroll?tab=periods">Lương</a>`, title: html`${p.name} ${p.kind === 'summary' ? badge('Kỳ tổng hợp', 'violet') : ''}`,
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
  ${p.kind === 'summary' ? html`<div class="card card-body mb"><div class="row wrap between"><div><b>Kỳ nguồn (${d.sources.length}):</b>
      ${d.sources.length ? d.sources.map((s, i) => html`${i ? ', ' : ' '}<a href="#/payroll/periods/${s.id}">${s.name}</a> ${statusBadge(STATUS, s.status)}`) : html`<span class="text-danger">chưa chọn</span>`}</div>
      ${can.edit ? html`<button class="btn sm" data-act="sources">${icon('edit', 'sm')} Sửa kỳ nguồn</button>` : ''}</div>
    <div class="small muted mt">Cột "Cộng cột của các kỳ nguồn" lấy tổng số liệu từ các kỳ trên (chỉ kỳ đã duyệt hoặc đã gửi phiếu).</div></div>` : ''}
  ${d.has_sources && (sync || can.sync) ? html`<div class="card card-body mb ${sync && sync.warnings && sync.warnings.length ? 'pr-warn-box' : ''}">
    <div class="row wrap between"><div><b>Dữ liệu nguồn</b> <span class="small muted">${sync ? `cập nhật ${fmtDateTime(sync.at)}${sync.by_name ? `, ${sync.by_name}` : ''}` : 'chưa lấy dữ liệu nguồn'}</span></div>
      ${missingRows() ? html`<span class="small text-warning bold">${icon('alert', 'sm')} ${missingRows()} dòng thiếu dữ liệu</span>` : sync ? html`<span class="small text-success">Đủ dữ liệu</span>` : ''}</div>
    ${sync && sync.warnings && sync.warnings.length ? html`<ul class="small" style="margin:6px 0 0 18px;padding:0">${sync.warnings.map((w) => html`<li>${w}</li>`)}</ul>` : ''}
    <div class="small muted mt">Ô nền xanh nhạt là cột hệ thống (tự lấy dữ liệu; nguồn chưa có dữ liệu thì nhập tay được). ${can.sync ? 'Bấm "Cập nhật dữ liệu nguồn" sau khi Hồ sơ nhân sự, bảng chấm công hoặc khoản ứng lương thay đổi.' : ''}</div></div>` : ''}
  ${ack ? html`<div class="card card-body mb"><div class="row wrap between"><div><b>Xác nhận phiếu lương</b> <span class="small muted">Đã xem ${ack.viewed}/${d.rows.length}, đã xác nhận ${ack.confirmed}/${d.rows.length}</span></div>
      <div class="row"><button class="btn sm" data-act="acks">${icon('eye', 'sm')} Theo dõi chi tiết</button>${can.remind && ack.confirmed < d.rows.length ? html`<button class="btn sm" data-act="remind">${icon('bell', 'sm')} Nhắc người chưa xác nhận</button>` : ''}</div></div>
    <div class="mt">${progressBar(d.rows.length ? Math.round((ack.confirmed * 100) / d.rows.length) : 0, 'green')}</div></div>` : ''}
  <div class="filters">
    <input type="search" placeholder="Tìm theo tên, tên đăng nhập…" data-flt="q">
    <select data-flt="dept"><option value="">Mọi phòng</option>${deptOptions.map((x) => html`<option value="${x.department_id || 0}">${x.department_name}</option>`)}</select>
    <label class="check"><input type="checkbox" data-flt="errorsOnly"> Chỉ dòng có lỗi</label>
    ${d.has_sources ? html`<label class="check"><input type="checkbox" data-flt="missingOnly"> Chỉ dòng thiếu dữ liệu</label>` : ''}
    <span class="small muted ml-auto">${can.edit ? 'Bấm vào ô để sửa (Enter: lưu và xuống dòng, Tab: sang ô bên). ' : ''}Ô nền xám là cột tự tính.</span></div>
  <div class="table-wrap pr-grid-wrap"><table class="table pr-grid">
    <thead><tr><th rowspan="2">STT</th><th rowspan="2">Họ và tên</th>${spans.map((s) => html`<th colspan="${s.n}" class="center pr-grp">${GROUPS[s.grp] || s.grp}</th>`)}<th rowspan="2"></th></tr>
      <tr>${cols.map((c) => html`<th class="${isNumKind(c.kind) ? 'num' : ''} ${c.source ? 'pr-sys-h' : ''}" title="${c.source ? `Hệ thống: ${srcLabel[c.code] || c.source}` : c.formula ? `Công thức: ${c.formula}` : 'Nhập tay'}">${c.name}<div class="small muted" style="font-weight:400">${c.code}${c.formula ? ', tự tính' : c.source ? ', hệ thống' : ''}</div></th>`)}</tr></thead>
    <tbody data-tbody>${tbodyHtml()}</tbody></table></div>
  <div class="grid c2 mt">
    <div class="card"><div class="card-head">${icon('hash', 'sm')}<h3>Hằng số của kỳ</h3>${can.edit && d.def.constants.length ? html`<div class="actions"><button class="btn sm" data-act="constants">${icon('edit', 'sm')} Sửa</button></div>` : ''}</div>
      <div class="card-body">${d.def.constants.length ? html`<div class="detail-grid">${d.def.constants.map((c) => html`<div class="k">${c.name}<div class="small">${c.code}${c.source ? ', liên kết cấu hình' : ''}</div></div><div><b>${fmtNum(c.value, 4)}</b>${c.note ? html`<div class="small muted">${c.note}</div>` : ''}</div>`)}</div>` : html`<span class="muted small">Mẫu không có hằng số</span>`}
      ${d.def.tax ? html`<div class="small muted mt">Biểu thuế TNCN của kỳ: áp dụng từ ${fmtDate(d.def.tax.from)}, ${d.def.tax.basis}</div>` : ''}</div></div>
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử</h3></div><div class="card-body" style="max-height:360px;overflow:auto">${historyTimeline(d.logs)}</div></div>
  </div>`);

  const tbody = $('[data-tbody]', el);
  const rerender = () => { tbody.innerHTML = String(tbodyHtml()); };
  on(el, 'input', '[data-flt=q]', (e, i) => { flt.q = i.value; rerender(); });
  on(el, 'change', '[data-flt=dept]', (e, i) => { flt.dept = i.value; rerender(); });
  on(el, 'change', '[data-flt=errorsOnly]', (e, i) => { flt.errorsOnly = i.checked; rerender(); });
  on(el, 'change', '[data-flt=missingOnly]', (e, i) => { flt.missingOnly = i.checked; rerender(); });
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
    input.className = `pr-cell-input ${isNumKind(col.kind) ? 'num' : ''}`;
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
  on(el, 'click', '[data-act=sync]', async () => {
    const btn = $('[data-act=sync]', el);
    btn.disabled = true;
    try {
      const r = await api.post(`/payroll/periods/${id}/sync`);
      toast(`Đã cập nhật dữ liệu nguồn cho ${r.rows} người${r.missing_rows ? `, ${r.missing_rows} dòng thiếu dữ liệu` : ''}${r.warnings.length ? `, ${r.warnings.length} cảnh báo` : ''}`, r.missing_rows || r.warnings.length ? 'warning' : 'success', 6000);
      reload();
    } catch (e) { toastError(e); btn.disabled = false; }
  });
  on(el, 'click', '[data-act=sources]', async () => {
    let srcs;
    try { srcs = await approvedPeriods(id); } catch (e) { toastError(e); return; }
    const r = await formModal({
      title: 'Kỳ nguồn của kỳ tổng hợp', size: 'lg', submitText: 'Lưu và cập nhật',
      values: { source_ids: d.sources.map((s) => String(s.id)), add_people: true },
      fields: [
        { name: 'source_ids', label: 'Kỳ nguồn (đã duyệt hoặc đã gửi phiếu)', type: 'checks', required: true, options: srcs.map((s) => ({ value: s.id, label: `${s.name} (${mm(s)})` })) },
        { name: 'add_people', label: 'Người', type: 'checkbox', checkLabel: 'Thêm người có tên trong kỳ nguồn nhưng chưa có trong bảng' },
      ],
      onSubmit: (v) => api.put(`/payroll/periods/${id}/sources`, { source_ids: (v.source_ids || []).map(Number), add_people: !!v.add_people }),
    });
    if (r) { toast(`Đã cập nhật kỳ nguồn${r.added ? `, thêm ${r.added} người` : ''}`, 'success'); reload(); }
  });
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
      intro: html`<div class="small muted">Chỉ áp dụng cho kỳ lương này; mẫu bảng lương không đổi. Toàn bộ cột công thức được tính lại. Hằng số liên kết cấu hình sẽ lấy lại giá trị cấu hình khi bấm "Cập nhật dữ liệu nguồn".</div>`,
      fields: d.def.constants.map((c) => ({ name: c.code, label: `${c.name} (${c.code})`, value: String(c.value), required: true, help: `${c.source ? 'Liên kết cấu hình. ' : ''}${c.note || ''}` })),
      onSubmit: (v) => api.put(`/payroll/periods/${id}/constants`, { values: v }),
    });
    if (r) { toast(r.changed ? `Đã sửa ${r.changed} hằng số và tính lại bảng lương` : 'Không có thay đổi', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=submit]', async () => {
    const miss = missingRows();
    if (!(await confirmDialog(`Trình "${p.name}" để duyệt? Sau khi trình, bảng lương bị khóa sửa cho đến khi được trả lại hoặc rút lại.${miss ? `\n\nLưu ý: còn ${miss} dòng thiếu dữ liệu nguồn.` : ''}`, { okText: 'Trình duyệt' }))) return;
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
    if (!(await confirmDialog(`Gửi phiếu lương cho ${d.rows.length} người? Mỗi người nhận thông báo và email "có phiếu lương mới" kèm liên kết (không kèm số tiền), chỉ xem được phiếu của mình và xác nhận đã nhận.`, { okText: 'Gửi phiếu lương' }))) return;
    act(() => api.post(`/payroll/periods/${id}/send`), 'Đã gửi phiếu lương');
  });
  on(el, 'click', '[data-act=reopen]', async () => {
    const reason = await promptDialog({
      title: 'Mở lại bảng lương', okText: 'Mở lại', multiline: true, required: true,
      label: p.status === 'sent' ? 'Lý do mở lại (người lao động tạm thời không xem được phiếu cho đến khi gửi lại; phải xác nhận lại sau khi gửi lại)' : 'Lý do mở lại',
    });
    if (reason) act(() => api.post(`/payroll/periods/${id}/reopen`, { reason }), 'Đã mở lại bảng lương về trạng thái nháp');
  });
  on(el, 'click', '[data-act=acks]', () => openAcks(id, can));
  on(el, 'click', '[data-act=remind]', async () => {
    if (!(await confirmDialog(`Gửi thông báo nhắc ${d.rows.length - ack.confirmed} người chưa xác nhận phiếu lương? Thông báo không kèm số tiền.`, { okText: 'Gửi nhắc' }))) return;
    try { const r = await api.post(`/payroll/periods/${id}/remind`); toast(`Đã nhắc ${r.recipients} người`, 'success'); } catch (e) { toastError(e); }
  });
  on(el, 'click', '[data-act=out]', (e, b) => dropdownMenu(b, [
    { label: 'In bảng lương', icon: 'printer', onClick: () => ctx.navigate(`/payroll/periods/${id}/print`) },
    { label: 'In phiếu lương hàng loạt', icon: 'file-text', onClick: () => ctx.navigate(`/payroll/periods/${id}/print-slips`) },
    { sep: true },
    { label: 'Xuất Excel', icon: 'download', onClick: () => download(`/api/payroll/periods/${id}/export?format=xlsx`) },
    { label: 'Xuất CSV', icon: 'download', onClick: () => download(`/api/payroll/periods/${id}/export`) },
    can.bank ? { label: 'Tệp chuyển khoản ngân hàng', icon: 'download', onClick: () => openBank(id, p) } : null,
  ]));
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
      if (!(await confirmDialog('Lấy lại cột và hằng số theo mẫu bảng lương hiện tại rồi tính lại toàn bộ? Hằng số đã sửa riêng cho kỳ này sẽ bị thay bằng giá trị của mẫu (hằng số liên kết cấu hình lấy theo tháng của kỳ). Số liệu đã nhập ở các cột còn giữ nguyên.', { okText: 'Cập nhật' }))) return;
      act(() => api.post(`/payroll/periods/${id}/refresh`), 'Đã cập nhật theo mẫu');
    } } : null,
    can.remove ? { sep: true } : null,
    can.remove ? { label: 'Xóa kỳ lương', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog(`Xóa kỳ lương "${p.name}"? Các khoản ứng lương đã đưa vào kỳ này sẽ được trả lại để khấu trừ ở kỳ khác.`, { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/payroll/periods/${id}`); toast('Đã xóa kỳ lương', 'success'); ctx.navigate('/payroll?tab=periods'); } catch (err) { toastError(err); }
    } } : null,
  ]));
}

/** Theo dõi tình hình xem, xác nhận phiếu lương của kỳ. */
async function openAcks(id, can) {
  let d;
  try { d = await api.get(`/payroll/periods/${id}/acks`); } catch (e) { toastError(e); return; }
  const st = { f: '' };
  const m = modal({
    title: 'Theo dõi xác nhận phiếu lương', size: 'lg',
    body: html`<div class="grid c3 mb">
        <div class="card stat"><div><div class="val">${d.viewed}/${d.total}</div><div class="lbl">Đã xem</div></div></div>
        <div class="card stat tone-green"><div><div class="val">${d.confirmed}/${d.total}</div><div class="lbl">Đã xác nhận</div></div></div>
        <div class="card stat"><div><div class="val">${fmtNum(d.rate, 1)}%</div><div class="lbl">Tỷ lệ xác nhận</div></div></div></div>
      ${d.last_remind_at ? html`<div class="small muted mb">Lần nhắc gần nhất: ${fmtDateTime(d.last_remind_at)}</div>` : ''}
      <div class="filters"><select data-f><option value="">Tất cả</option><option value="new">Chưa xem</option><option value="viewed">Đã xem, chưa xác nhận</option><option value="confirmed">Đã xác nhận</option></select></div>
      <div data-list></div>`,
    footer: html`<button class="btn" data-close>Đóng</button>`,
  });
  const list = () => d.rows.filter((r) => !st.f || (st.f === 'new' && !r.viewed_at) || (st.f === 'viewed' && r.viewed_at && !r.confirmed_at) || (st.f === 'confirmed' && r.confirmed_at));
  const render = () => {
    const rows = list();
    $('[data-list]', m.el).innerHTML = String(rows.length ? html`<div class="table-wrap" style="max-height:50vh"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng</th><th>Đã xem</th><th>Xác nhận</th><th>Thắc mắc</th></tr></thead><tbody>
      ${rows.map((r) => html`<tr><td class="bold">${r.full_name}</td><td class="small">${r.department_name || ''}</td><td class="small nowrap">${r.viewed_at ? fmtDateTime(r.viewed_at) : html`<span class="muted">Chưa xem</span>`}</td>
        <td class="small">${r.confirmed_at ? html`${badge('Đã xác nhận', 'green')} <span class="muted nowrap">${fmtDateTime(r.confirmed_at)}</span>${r.confirm_note ? html`<div class="muted">${r.confirm_note}</div>` : ''}` : badge('Chưa', 'orange')}</td>
        <td>${r.inquiry_status ? statusBadge(INQ, r.inquiry_status) : ''}</td></tr>`)}</tbody></table></div>` : empty('Không có người phù hợp', 'users'));
  };
  render();
  $('[data-f]', m.el).addEventListener('change', (e) => { st.f = e.target.value; render(); });
}

/** Tệp chuyển khoản ngân hàng (chỉ người có quyền quản lý lương). */
async function openBank(id, p) {
  const defContent = `Thanh toan luong thang ${mm(p)} - {ho_ten}`;
  const m = modal({
    title: 'Tệp chuyển khoản ngân hàng', size: 'lg',
    body: html`<div class="small muted mb">Tệp Excel gồm STT, họ và tên, số tài khoản, ngân hàng, số tiền (cột Thực lĩnh), nội dung. Số tài khoản lấy từ Hồ sơ nhân sự (trường nhạy cảm); việc xuất tệp được ghi nhật ký, không ghi số tiền.</div>
      <div class="form-grid">
        <div class="field full"><label class="lbl">Nội dung chuyển khoản</label><input data-content value="${defContent}" maxlength="200"><div class="help">Dùng {ho_ten} cho họ tên, {thang} cho tháng, {ten_dang_nhap} cho tên đăng nhập.</div></div>
        <div class="field"><label class="check"><input type="checkbox" data-plain checked> Bỏ dấu tiếng Việt (ngân hàng thường yêu cầu)</label></div>
        <div class="field"><label class="check"><input type="checkbox" data-zero> Gồm cả người có số tiền bằng 0</label></div>
      </div><div data-check class="mt"></div>`,
    footer: html`<button class="btn" data-close>Đóng</button><button class="btn" data-act="check">${icon('check', 'sm')} Kiểm tra</button><button class="btn primary" data-act="dl">${icon('download', 'sm')} Tải tệp Excel</button>`,
  });
  const params = () => qs({ content: $('[data-content]', m.el).value, plain: $('[data-plain]', m.el).checked ? '1' : '0', include_zero: $('[data-zero]', m.el).checked ? '1' : '' });
  const check = async () => {
    try {
      const r = await api.get(`/payroll/periods/${id}/bank-check${params()}`);
      $('[data-check]', m.el).innerHTML = String(html`<div class="card card-body ${r.missing.length ? 'pr-warn-box' : ''}"><div><b>${r.count} người</b>, tổng ${money(r.total)} đồng${r.skipped ? `, bỏ qua ${r.skipped} người có số tiền bằng 0` : ''}.</div>
        <div class="small mt">Ví dụ nội dung: <code>${r.sample_content}</code></div>
        ${r.missing.length ? html`<div class="small mt text-warning"><b>${r.missing.length} người chưa có số tài khoản trong hồ sơ</b> (dòng để trống số tài khoản): ${r.missing.map((x) => x.full_name).join(', ')}</div>` : html`<div class="small mt text-success">Mọi người đều có số tài khoản.</div>`}</div>`);
    } catch (e) { $('[data-check]', m.el).innerHTML = String(html`<div class="card card-body text-danger">${e.message}</div>`); }
  };
  on(m.el, 'click', '[data-act=check]', check);
  on(m.el, 'click', '[data-act=dl]', () => download(`/api/payroll/periods/${id}/bank-file${params()}`));
  check();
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
      Dòng đầu là tiêu đề, bắt buộc có cột <b>Tên đăng nhập</b> để khớp người; tiêu đề các cột khác phải trùng tên hoặc mã cột của bảng lương. Cột công thức được bỏ qua vì tự tính. Cột hệ thống nhập được (lần cập nhật dữ liệu nguồn sau sẽ ghi đè nếu nguồn có dữ liệu).
      Cột tiền hiểu "12.500.000" hoặc "12,500,000" là mười hai triệu năm trăm nghìn đồng; cột số, hệ số dùng dấu phẩy hoặc dấu chấm làm dấu thập phân (VD: 2,34). Ô để trống sẽ xóa giá trị cũ của ô đó.</div>
      <div class="row wrap mb"><label class="btn sm">${icon('upload', 'sm')} Chọn tệp CSV<input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" hidden data-file></label>
        <button class="btn sm ghost" type="button" data-act="tpl">${icon('download', 'sm')} Tải tệp mẫu nhập</button><span class="small muted" data-fname></span></div>
      <textarea rows="8" data-text placeholder="Dán dữ liệu từ Excel vào đây (Ctrl+V)" class="pr-paste"></textarea>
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
          ${shown.map((x) => html`<tr class="${x.errors.length ? 'pr-row-error' : ''}"><td class="num">${x.line}</td><td>${x.username}</td><td>${x.full_name || ''}</td>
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
function slipSheet(s, extraClass = '') {
  const p = s.period;
  return html`<div class="print-sheet pr-slip ${extraClass}">
    <div class="pr-slip-head">
      <div class="center"><div>${s.org.parent}</div><div class="bold">${s.org.name}</div></div>
      <div class="center italic">Tháng ${mm(p)}</div></div>
    <h2 class="pr-slip-title">Phiếu lương</h2>
    <div class="center pr-slip-sub">${p.name}</div>
    <table><tbody>
      <tr><td style="width:38%">Họ và tên</td><td class="bold">${s.person.full_name}</td></tr>
      <tr><td>Chức danh</td><td>${s.person.title || ''}</td></tr>
      <tr><td>Phòng, đơn vị</td><td>${s.person.department_name || ''}</td></tr>
    </tbody></table>
    ${s.groups.map((g) => html`<div class="bold pr-slip-grp">${g.label}</div>
      <table><tbody>${g.items.map((it) => html`<tr><td style="width:62%">${it.name}</td>
        <td class="${isNumKind(it.kind) ? 'right' : ''} ${g.grp === 'total' ? 'bold' : ''}">${it.error ? 'Lỗi tính' : fmtVal(it.value, it.kind)}</td></tr>`)}</tbody></table>`)}
    ${s.net ? html`<div class="pr-words">${s.net.name}: <b>${fmtNum(s.net.value, 0)} đồng</b>. Bằng chữ: <i>${s.net.words}.</i></div>` : ''}
    <div class="pr-slip-foot">Đơn vị tiền: đồng. Phiếu lương gửi qua hệ thống${p.sent_at ? ` ngày ${fmtDate(p.sent_at)}` : ''}. Thông tin lương là riêng tư, đề nghị không chia sẻ.</div>
  </div>`;
}

async function mySlipPage(el, ctx) {
  css();
  const s = await api.get(`/payroll/slips/${ctx.params.id}`);
  ctx.setTitle(`Phiếu lương ${mm(s.period)}`);
  let inq = s.inquiry;
  let ack = s.ack || {};
  const ackHtml = () => html`<div class="card-body row wrap between">
      <div>${ack.confirmed_at ? html`${badge('Đã xác nhận', 'green')} <span class="small muted">Bạn đã xác nhận nhận phiếu lúc ${fmtDateTime(ack.confirmed_at)}${ack.confirm_note ? `. Ghi chú: ${ack.confirm_note}` : ''}</span>`
        : html`${badge('Chưa xác nhận', 'orange')} <span class="small muted">Đề nghị kiểm tra phiếu và bấm xác nhận đã nhận. Nếu có sai sót, gửi thắc mắc bên dưới trước.</span>`}</div>
      ${ack.confirmed_at ? '' : html`<button class="btn primary" data-act="confirm">${icon('check', 'sm')} Xác nhận đã nhận phiếu</button>`}</div>`;
  const renderInq = () => html`<div class="card-head">${icon('message', 'sm')}<h3>Thắc mắc về phiếu lương</h3>${inq ? html`<div class="actions">${statusBadge(INQ, inq.status)}</div>` : ''}</div>
    <div class="card-body"><div class="small muted mb">Trao đổi riêng giữa bạn và người quản lý lương; người khác không xem được.</div>
      ${inq ? threadHtml(inq.messages) : ''}
      <div class="mt"><textarea rows="3" data-body placeholder="Nêu khoản mục cần giải đáp…"></textarea>
      <div class="row mt"><button class="btn primary sm ml-auto" data-act="ask">${icon('send', 'sm')} ${inq ? 'Gửi thêm' : 'Gửi thắc mắc'}</button></div></div></div>`;
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/payroll?tab=slips">Phiếu lương của tôi</a>`, title: s.period.name, sub: `Tháng ${mm(s.period)}`,
    actions: html`<button class="btn" data-act="print">${icon('printer', 'sm')} In phiếu</button>`,
  })}</div>
  <div class="card no-print mb pr-narrow" data-ack>${ackHtml()}</div>
  ${slipSheet(s)}
  <div class="card no-print mt pr-narrow" data-inq>${renderInq()}</div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=confirm]', async () => {
    const r = await formModal({
      title: 'Xác nhận đã nhận phiếu lương', size: 'sm', submitText: 'Xác nhận',
      intro: html`<div class="small muted">Xác nhận bạn đã nhận và xem phiếu lương ${s.period.name}. Sau khi xác nhận vẫn gửi thắc mắc được nếu phát hiện sai sót.</div>`,
      fields: [{ name: 'note', label: 'Ghi chú (không bắt buộc)', type: 'textarea', rows: 2, full: true }],
      onSubmit: (v) => api.post(`/payroll/slips/${ctx.params.id}/confirm`, v),
    });
    if (r) { ack = { ...ack, confirmed_at: r.confirmed_at }; $('[data-ack]', el).innerHTML = String(ackHtml()); toast('Đã xác nhận phiếu lương', 'success'); }
  });
  on(el, 'click', '[data-act=ask]', async () => {
    const body = $('[data-body]', el).value.trim();
    if (!body) { toast('Nhập nội dung thắc mắc', 'warning'); return; }
    try { inq = await api.post(`/payroll/slips/${ctx.params.id}/inquiry`, { body }); $('[data-inq]', el).innerHTML = String(renderInq()); toast('Đã gửi thắc mắc', 'success'); } catch (e) { toastError(e); }
  });
}

async function staffSlipPage(el, ctx) {
  css();
  if (!canRead()) { el.innerHTML = String(html`<div class="card">${empty('Bạn không có quyền xem phiếu lương của người khác', 'lock')}</div>`); return; }
  const s = await api.get(`/payroll/periods/${ctx.params.id}/slips/${ctx.params.userId}`);
  ctx.setTitle(`Phiếu lương ${s.person.full_name}`);
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/payroll?tab=periods">Lương</a>, <a href="#/payroll/periods/${s.period.id}">${s.period.name}</a>`, title: `Phiếu lương: ${s.person.full_name}`,
    sub: html`${statusBadge(STATUS, s.period.status)} ${s.period.status !== 'sent' ? 'Phiếu chưa gửi cho người lao động' : ''}`,
    actions: html`<button class="btn" data-act="print">${icon('printer', 'sm')} In phiếu</button>`,
  })}</div>${slipSheet(s)}`);
  on(el, 'click', '[data-act=print]', () => window.print());
}

/** In phiếu lương hàng loạt (mỗi phiếu một trang). */
async function printSlipsPage(el, ctx) {
  css();
  if (!canRead()) { el.innerHTML = String(html`<div class="card">${empty('Bạn không có quyền in phiếu lương', 'lock')}</div>`); return; }
  const id = Number(ctx.params.id);
  const d = await api.get(`/payroll/periods/${id}/slips-all`);
  ctx.setTitle(`In phiếu lương ${mm(d.period)}`);
  const st = { q: '' };
  const render = () => {
    const nq = unaccent(st.q.trim());
    const list = d.slips.filter((s) => !nq || unaccent(`${s.person.full_name} ${s.person.department_name || ''}`).includes(nq));
    $('[data-slips]', el).innerHTML = String(list.length ? html`${list.map((s, i) => slipSheet(s, i < list.length - 1 ? 'pr-page-break' : ''))}` : html`<div class="card">${empty('Không có phiếu phù hợp', 'file-text')}</div>`);
    $('[data-count]', el).textContent = `${list.length} phiếu`;
  };
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/payroll?tab=periods">Lương</a>, <a href="#/payroll/periods/${id}">${d.period.name}</a>`, title: 'In phiếu lương hàng loạt',
    sub: html`${statusBadge(STATUS, d.period.status)} Mỗi phiếu in trên một trang A4.`,
    actions: html`<button class="btn primary" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}<div class="filters"><input type="search" placeholder="Lọc theo tên, phòng…" data-q><span class="small muted ml-auto" data-count></span></div></div>
  <div data-slips class="pr-slips"></div>`);
  render();
  $('[data-q]', el).addEventListener('input', (e) => { st.q = e.target.value; render(); });
  on(el, 'click', '[data-act=print]', () => window.print());
}

/** In bảng lương: chọn cột, cộng theo phòng, dòng tổng, số tiền bằng chữ, khối chữ ký. */
async function printPage(el, ctx) {
  css();
  if (!canRead()) { el.innerHTML = String(html`<div class="card">${empty('Bạn không có quyền in bảng lương', 'lock')}</div>`); return; }
  const id = Number(ctx.params.id);
  const d = await api.get(`/payroll/periods/${id}/print`);
  const p = d.period;
  ctx.setTitle(`In ${p.name}`);
  // Mặc định in các cột tiền thuộc nhóm thu nhập, khấu trừ, tổng (cột thông tin, đơn vị đóng chọn thêm nếu cần)
  const chosen = new Set(d.columns.filter((c) => c.kind === 'money' && c.show_on_slip && ['income', 'deduction', 'total'].includes(c.grp)).map((c) => c.code));
  if (d.roles.net) chosen.add(d.roles.net);
  const st = { depts: true, sign: true };
  const sheet = () => {
    const cols = d.columns.filter((c) => chosen.has(c.code));
    const deps = d.totals.departments;
    let stt = 0;
    const body = [];
    for (const dep of deps) {
      const rs = d.rows.filter((r) => (r.department_id || 0) === (dep.department_id || 0));
      if (!rs.length) continue;
      if (st.depts) body.push(html`<tr class="pr-dep"><td colspan="${cols.length + 4}">${dep.department_name}</td></tr>`);
      for (const r of rs) {
        stt++;
        body.push(html`<tr><td class="center">${stt}</td><td class="pr-pname">${r.full_name}${r.title ? html`<div class="pr-sm">${r.title}</div>` : ''}</td>
          ${cols.map((c) => html`<td class="${isNumKind(c.kind) ? 'right' : ''}">${fmtVal(r.v[c.code], c.kind)}</td>`)}<td></td></tr>`);
      }
      if (st.depts) body.push(html`<tr class="pr-subtotal"><td></td><td>Cộng ${dep.department_name}</td>${cols.map((c) => html`<td class="right">${c.kind === 'money' || c.kind === 'number' ? fmtVal(dep.sums[c.code] ?? 0, c.kind) : ''}</td>`)}<td></td></tr>`);
    }
    const today = new Date();
    return html`<div class="print-sheet landscape pr-print">
      <div class="pr-print-head"><div class="center"><div>${d.org.parent}</div><div class="bold">${d.org.name}</div></div><div></div></div>
      <h2 class="pr-print-title">Bảng thanh toán tiền lương</h2>
      <div class="center pr-print-sub">${p.name}${p.kind === 'summary' ? '' : ` (tháng ${mm(p)})`}</div>
      <table class="pr-print-table"><thead><tr><th>STT</th><th>Họ và tên</th>${cols.map((c) => html`<th>${c.name}</th>`)}<th>Ký nhận</th></tr></thead>
        <tbody>${body}
          <tr class="pr-grand"><td></td><td>Tổng cộng (${d.totals.all.count} người)</td>${cols.map((c) => html`<td class="right">${c.kind === 'money' || c.kind === 'number' ? fmtVal(d.totals.all.sums[c.code] ?? 0, c.kind) : ''}</td>`)}<td></td></tr>
        </tbody></table>
      ${d.words.net ? html`<div class="pr-words">Tổng số tiền thực lĩnh (viết bằng chữ): <i>${d.words.net}.</i></div>` : d.words.gross ? html`<div class="pr-words">Tổng thu nhập (viết bằng chữ): <i>${d.words.gross}.</i></div>` : ''}
      ${st.sign ? html`<div class="pr-date">Bình Quới, ngày ${String(today.getDate()).padStart(2, '0')} tháng ${String(today.getMonth() + 1).padStart(2, '0')} năm ${today.getFullYear()}</div>
      <div class="pr-sign">
        <div><b>${d.signers.preparer_title}</b><div class="pr-sm">(Ký, ghi rõ họ tên)</div><div class="pr-sign-name">${d.signers.preparer_name || ''}</div></div>
        <div><b>${d.signers.accountant_title}</b><div class="pr-sm">(Ký, ghi rõ họ tên)</div><div class="pr-sign-name">${d.signers.accountant_name || ''}</div></div>
        <div><b>${d.signers.head_title}</b><div class="pr-sm">(Ký, họ tên, đóng dấu)</div><div class="pr-sign-name">${d.signers.head_name || ''}</div></div>
      </div>` : ''}
    </div>`;
  };
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/payroll?tab=periods">Lương</a>, <a href="#/payroll/periods/${id}">${p.name}</a>`, title: 'In bảng lương',
    sub: html`${statusBadge(STATUS, p.status)} Khổ A4 ngang. Chọn cột cần in rồi bấm In.`,
    actions: html`<button class="btn primary" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}
  <div class="card card-body mb"><div class="small bold mb">Cột in</div><div class="checks pr-colpick">${d.columns.filter((c) => c.kind !== 'text').map((c) => html`<label class="check"><input type="checkbox" data-col="${c.code}" ${chosen.has(c.code) ? html`checked` : ''}> ${c.name}</label>`)}</div>
    <div class="row wrap mt"><label class="check"><input type="checkbox" data-opt="depts" checked> Nhóm và cộng theo phòng</label><label class="check"><input type="checkbox" data-opt="sign" checked> Khối chữ ký</label>
      <span class="small muted ml-auto">Họ tên người ký sửa ở thẻ "Tham số".</span></div></div></div>
  <div data-sheet></div>`);
  const draw = () => { $('[data-sheet]', el).innerHTML = String(sheet()); };
  draw();
  on(el, 'change', '[data-col]', (e, i) => { if (i.checked) chosen.add(i.dataset.col); else chosen.delete(i.dataset.col); draw(); });
  on(el, 'change', '[data-opt]', (e, i) => { st[i.dataset.opt] = i.checked; draw(); });
  on(el, 'click', '[data-act=print]', () => window.print());
}

export default {
  routes: [
    { path: '/payroll', render: mainPage },
    { path: '/payroll/periods/:id', render: periodPage },
    { path: '/payroll/periods/:id/print', render: printPage },
    { path: '/payroll/periods/:id/print-slips', render: printSlipsPage },
    { path: '/payroll/periods/:id/slip/:userId', render: staffSlipPage },
    { path: '/payroll/slips/:id', render: mySlipPage },
    { path: '/payroll/templates/:id', render: templatePage },
  ],
};
