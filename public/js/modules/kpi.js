// Giao diện module ĐÁNH GIÁ, XẾP LOẠI CHẤT LƯỢNG THEO HIỆU QUẢ CÔNG VIỆC (KPI) — QĐ 09/QĐ-BQLDA-HCTH ngày 28/5/2026.
// Trang: phiếu của tôi, phiếu đánh giá (Mẫu 1A/1B + bản in), kỳ đánh giá, sổ theo dõi vi phạm, tổng hợp quý (Phụ lục I), đánh giá đồng nghiệp (Mẫu 2A/2B).
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, userCell, badge, fmtDate, fmtDateTime, fmtNum, pageHead, tabs, empty, modal, formModal, confirmDialog,
  promptDialog, toast, toastError, textToHtml, download, qs, todayStr, dropdownMenu, loadCss, esc, unaccent, debounce, pager, userPicker,
} from '../core/ui.js';
import { mountAttachments, mountComments, historyTimeline, simpleTable } from '../core/components.js';

// ------------------------------------------------------------------ Hằng số, tiện ích
const STATUS = {
  draft: ['Chưa nộp', 'orange'], submitted: ['Chờ trưởng phòng nhận xét', 'blue'], dept_reviewed: ['Chờ Phòng HCTH tổng hợp', 'cyan'],
  hr_reviewed: ['Chờ Giám đốc phê duyệt', 'violet'], approved: ['Đã phê duyệt', 'green'],
};
const STEPS = ['draft', 'submitted', 'dept_reviewed', 'hr_reviewed', 'approved'];
const RANK = {
  HTXS: ['Hoàn thành xuất sắc nhiệm vụ', 'green', 'HTXSNV', 'Từ 90 đến 100 điểm'], HTT: ['Hoàn thành tốt nhiệm vụ', 'blue', 'HTTNV', 'Từ 75 đến dưới 90 điểm'],
  HT: ['Hoàn thành nhiệm vụ', 'orange', 'HTNV', 'Từ 50 đến dưới 75 điểm'], KHT: ['Không hoàn thành nhiệm vụ', 'red', 'KHTNV', 'Dưới 50 điểm'],
};
const RANK_ORDER = ['KHT', 'HT', 'HTT', 'HTXS'];
const TNTT = { HTXS: 100, HTT: 80, HT: 0, KHT: 0 };
const GROUPS = { I: 'Ý thức tổ chức kỷ luật, phẩm chất đạo đức', II: 'Năng lực và kỹ năng', III: 'Kết quả thực hiện chức trách, nhiệm vụ được giao' };
const COL_LABEL = { self: 'Tự chấm', dept: 'Trưởng phòng đề xuất', hr: 'Phòng HCTH', final: 'Điểm thực tế' };
const RETURN_LABEL = { draft: 'Cá nhân (tự đánh giá lại)', submitted: 'Trưởng phòng (nhận xét lại)', dept_reviewed: 'Phòng HCTH (rà soát lại)' };
const ROMAN = ['', 'I', 'II', 'III', 'IV'];
const PB = 'border:1px solid #000;padding:3px 6px;vertical-align:top'; // ô bảng bản in

const sc = (n) => (n === null || n === undefined || n === '' ? '—' : fmtNum(n, 2));
const rankBadge = (r, short = false) => (r && RANK[r] ? badge(short ? RANK[r][2] : RANK[r][0], RANK[r][1]) : html`<span class="muted">—</span>`);
const statusBadge = (s) => badge((STATUS[s] || [s])[0], (STATUS[s] || [0, 'gray'])[1]);
const round2 = (x) => Math.round(parseFloat((Number(x) * 100).toPrecision(12))) / 100;
const pad = (n) => String(n).padStart(2, '0');
const parseNum = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));

let META = null;
async function meta() { if (!META) META = await api.get('/kpi/meta'); return META; }

function kpiTabs(active, m) {
  const items = [{ key: 'home', label: 'Phiếu của tôi', href: '#/kpi', icon: 'award' }];
  if (m.perms.viewAll || m.perms.manage || (m.perms.managedDeptIds || []).length) items.push({ key: 'periods', label: 'Kỳ đánh giá', href: '#/kpi/periods', icon: 'calendar' });
  items.push({ key: 'violations', label: 'Sổ theo dõi vi phạm', href: '#/kpi/violations', icon: 'flag' });
  items.push({ key: 'quarter', label: 'Tổng hợp quý', href: '#/kpi/quarter', icon: 'bar-chart' });
  // Đợt 3
  items.push({ key: 'annual', label: 'Đánh giá năm', href: '#/kpi/annual', icon: 'award' });
  items.push({ key: 'compare', label: 'So sánh kỳ', href: '#/kpi/compare', icon: 'activity' });
  if (m.perms.viewAll || m.perms.manage || m.perms.approve || (m.perms.managedDeptIds || []).length) items.push({ key: 'matrix', label: 'Ma trận 9 ô', href: '#/kpi/matrix', icon: 'grid' });
  items.push({ key: 'products', label: 'Sản phẩm công việc', href: '#/kpi/products', icon: 'list' });
  loadCss('/css/m-kpi.css');
  return tabs(items, active);
}

// Xếp loại tạm tính phía giao diện (cùng quy tắc với máy chủ — máy chủ là căn cứ chính thức)
function rankFromScore(s) { if (s === null || s === undefined) return null; return s >= 90 ? 'HTXS' : s >= 75 ? 'HTT' : s >= 50 ? 'HT' : 'KHT'; }
function classifyLocal(score, flags, override) {
  let r = rankFromScore(score);
  if (!r) return null;
  const cq = Math.max(flags.criticismsQuarter || 0, flags.criticisms || 0);
  if (flags.discipline) r = 'KHT';
  else {
    if (cq >= 2 && RANK_ORDER.indexOf(r) > 1) r = 'HT';
    else if ((flags.criticisms || 0) >= 1 && r === 'HTXS') r = 'HTT';
    if (flags.demote) r = RANK_ORDER[Math.max(0, RANK_ORDER.indexOf(r) - 1)];
  }
  if (override && RANK_ORDER.indexOf(override) < RANK_ORDER.indexOf(r)) r = override;
  return r;
}
function previewColumn(form, scores, deducted, extra) {
  let total = 0; let complete = true;
  for (const c of form.criteria) {
    const v = parseNum(scores[c.key]);
    if (v === null) { complete = false; continue; }
    total += Math.max(0, Math.min(v, Math.max(0, c.max - (deducted[c.key] || 0))));
  }
  total = round2(total);
  return { total, official: round2(Math.max(0, total - (extra || 0))), complete };
}

// ================================================================== /kpi — Phiếu của tôi
async function homePage(el, ctx) {
  ctx.setTitle('Đánh giá xếp loại');
  const [m, d] = await Promise.all([meta(), api.get('/kpi/home')]);
  const cur = d.current;
  el.innerHTML = String(html`${pageHead({
    title: 'Đánh giá, xếp loại chất lượng theo hiệu quả công việc',
    sub: 'QĐ 09/QĐ-BQLDA-HCTH ngày 28/5/2026 — đánh giá hằng tháng, tổng hợp quý làm căn cứ chi thu nhập tăng thêm',
    actions: m.perms.manage ? html`<button class="btn primary" data-act="new-period">${icon('plus', 'sm')} Mở kỳ đánh giá</button>` : '',
  })}${kpiTabs('home', m)}
  <div class="grid side"><div class="stack">
    <div class="card"><div class="card-head">${icon('award', 'sm')}<h3>Phiếu tự đánh giá kỳ hiện tại</h3></div><div class="card-body">
      ${cur ? html`<div class="row wrap mb"><b style="font-size:16px">${cur.period_name}</b> ${statusBadge(cur.status)} ${cur.returned_at && cur.status === 'draft' ? badge('Bị trả lại', 'red') : ''}</div>
        ${cur.returned_at && cur.status === 'draft' ? html`<div class="small text-danger mb">Lý do trả lại: ${cur.return_note || ''}</div>` : ''}
        <div class="detail-grid mb"><div class="k">Hạn nộp</div><div>${fmtDate(cur.deadline) || '—'}</div>
          <div class="k">Mẫu phiếu</div><div>${(m.forms[cur.form_code] || {}).name || cur.form_code}</div>
          <div class="k">Điểm tự chấm</div><div>${sc(cur.selfOfficial)} ${cur.selfRank ? rankBadge(cur.selfRank, true) : ''}</div>
          <div class="k">Điểm chính thức</div><div><b>${sc(cur.official)}</b> ${rankBadge(cur.rank)} ${cur.provisional && cur.official !== null ? html`<span class="small muted">(tạm tính)</span>` : ''}</div></div>
        <a class="btn primary" href="#/kpi/evaluations/${cur.id}">${icon(cur.status === 'draft' ? 'edit' : 'eye', 'sm')} ${cur.status === 'draft' ? 'Tự chấm điểm, nộp phiếu' : 'Xem phiếu'}</a>`
    : empty('Chưa có kỳ đánh giá đang mở', 'award')}</div></div>
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử đánh giá của tôi</h3></div>
      ${d.history.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Kỳ</th><th>Trạng thái</th><th class="num">Tự chấm</th><th class="num">Điểm chính thức</th><th>Xếp loại</th><th class="num">TNTT</th></tr></thead>
        <tbody>${d.history.map((h) => html`<tr class="clickable" data-ev="${h.id}"><td class="bold">${h.period_name}</td><td>${statusBadge(h.status)}</td><td class="num">${sc(h.selfOfficial)}</td>
          <td class="num bold">${sc(h.official)}${h.provisional && h.official !== null ? html`<div class="small muted">tạm tính</div>` : ''}</td><td>${rankBadge(h.rank)}${h.demoted ? html` ${badge('Hạ bậc', 'red')}` : ''}</td><td class="num">${h.rank ? `${h.tntt}%` : '—'}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card-body">${empty('Chưa có phiếu đánh giá')}</div>`}</div>
    ${d.quarters.length ? html`<div class="card"><div class="card-head">${icon('bar-chart', 'sm')}<h3>Kết quả xếp loại quý đã công bố</h3></div><div class="card-body tight"><div class="list">
      ${d.quarters.map((q) => html`<a class="list-item" href="#/kpi/quarter?year=${q.year}&quarter=${q.quarter}"><div class="grow"><div class="title">${q.period_name}</div><div class="small muted">Điểm bình quân ${sc(q.average)}, TNTT ${q.rank ? `${q.tntt}%` : '—'}</div></div>${rankBadge(q.rank)}</a>`)}</div></div></div>` : ''}
  </div>
  <div class="stack">
    <div class="card"><div class="card-head">${icon('inbox', 'sm')}<h3>Việc cần tôi xử lý (${d.inbox.length})</h3></div><div class="card-body tight">
      ${d.inbox.length ? html`<div class="list">${d.inbox.map((it) => html`<a class="list-item" href="#${it.link}"><div class="grow"><div class="title">${it.title}</div><div class="small muted ellipsis">${it.subtitle || ''}</div></div>${badge(it.badge, it.badgeColor)}</a>`)}</div>`
    : empty('Không có việc chờ xử lý', 'check')}</div></div>
    <div class="card card-body small"><div class="bold mb">${icon('help', 'sm')} Quy trình (Quy chế Điều 10)</div>
      <div class="steps" style="flex-direction:column;align-items:flex-start">
        <div class="step"><span class="n">1</span> Cá nhân tự chấm điểm, lập báo cáo tự đánh giá (Mẫu 1A/1B)</div>
        <div class="step"><span class="n">2</span> Trưởng phòng nhận xét, đề xuất điểm; lấy ý kiến đồng nghiệp (Mẫu 2A/2B)</div>
        <div class="step"><span class="n">3</span> Phòng HCTH rà soát, tổng hợp, trình Giám đốc</div>
        <div class="step"><span class="n">4</span> Giám đốc chấm điểm thực tế, xếp loại, phê duyệt</div>
        <div class="step"><span class="n">5</span> Công khai — kiến nghị trong 03 ngày làm việc</div></div>
      <hr><table class="table"><tbody>${RANK_ORDER.slice().reverse().map((r) => html`<tr><td>${rankBadge(r, true)}</td><td>${RANK[r][3]}</td><td class="num">TNTT ${TNTT[r]}%</td></tr>`)}</tbody></table>
      <div class="muted mt">Có văn bản phê bình → không HTXS; ≥ 02 văn bản phê bình trong quý → không HTT; kỷ luật → KHT (Điều 8). HTT hưởng tối đa 80% mức TNTT của HTXS (Điều 11).</div></div>
  </div></div>`);
  on(el, 'click', '[data-ev]', (e, t) => ctx.navigate(`/kpi/evaluations/${t.dataset.ev}`));
  on(el, 'click', '[data-act=new-period]', async () => { const r = await openPeriodForm(); if (r && r.id) ctx.navigate(`/kpi/periods/${r.id}`); });
}

// ================================================================== Kỳ đánh giá
async function openPeriodForm() {
  const d = new Date();
  const opts = (n, f) => Array.from({ length: n }, (_, i) => ({ value: i + 1, label: f(i + 1) }));
  return formModal({
    title: 'Mở kỳ đánh giá', size: 'sm',
    intro: html`<div class="small muted">Kỳ THÁNG: hệ thống tạo phiếu cho mọi viên chức, người lao động đang hoạt động (theo nhóm vị trí: Mẫu 1A lãnh đạo/chuyên môn, Mẫu 1B hỗ trợ phục vụ) và thông báo tự đánh giá. Kỳ QUÝ: dùng để tổng hợp bình quân 03 tháng (không tạo phiếu).</div>`,
    values: { kind: 'month', year: d.getFullYear(), month: d.getMonth() + 1, quarter: Math.floor(d.getMonth() / 3) + 1, peer_enabled: false },
    fields: [
      { name: 'kind', label: 'Loại kỳ', type: 'select', required: true, options: [{ value: 'month', label: 'Tháng (đánh giá hằng tháng)' }, { value: 'quarter', label: 'Quý (tổng hợp)' }], full: true },
      { name: 'year', label: 'Năm', type: 'number', required: true, min: 2020, max: 2100 },
      { name: 'month', label: 'Tháng', type: 'select', numeric: true, options: opts(12, (i) => `Tháng ${pad(i)}`) },
      { name: 'quarter', label: 'Quý', type: 'select', numeric: true, options: opts(4, (i) => `Quý ${ROMAN[i]}`), hidden: true },
      { name: 'deadline', label: 'Hạn nộp phiếu tự đánh giá', type: 'date', help: 'Để trống: kỳ tháng = 03 ngày làm việc sau cuối tháng; kỳ quý = ngày 21 tháng cuối quý (trước ngày 22 — Điều 10)' },
      { name: 'peer_enabled', label: 'Lấy ý kiến đồng nghiệp', type: 'checkbox', checkLabel: 'Bật đánh giá đồng nghiệp (Mẫu 2A/2B) — tham khảo, không cộng điểm' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ],
    onChange: (v, form) => { form.show('month', v.kind === 'month'); form.show('quarter', v.kind === 'quarter'); form.show('peer_enabled', v.kind === 'month'); },
    onSubmit: async (v) => {
      const body = { ...v, year: Number(v.year), month: v.kind === 'month' ? Number(v.month) : undefined, quarter: v.kind === 'quarter' ? Number(v.quarter) : undefined, peer_enabled: !!v.peer_enabled };
      const r = await api.post('/kpi/periods', body);
      toast(v.kind === 'month' ? `Đã mở kỳ và tạo ${r.created} phiếu đánh giá` : 'Đã mở kỳ tổng hợp quý', 'success');
      return r;
    },
  });
}

async function periodsPage(el, ctx) {
  ctx.setTitle('Kỳ đánh giá');
  const [m, rows] = await Promise.all([meta(), api.get('/kpi/periods')]);
  const st = (p) => (p.kind === 'quarter' ? (p.approved_at ? badge('Đã phê duyệt', 'green') : p.closed_at ? badge('Đã chốt, chờ duyệt', 'violet') : badge('Đang tổng hợp', 'blue'))
    : p.status === 'locked' ? badge('Đã khóa', 'gray') : badge('Đang mở', 'green'));
  el.innerHTML = String(html`${pageHead({
    title: 'Kỳ đánh giá', sub: 'Đánh giá hằng tháng; tổng hợp quý trước ngày 22 tháng cuối quý, gửi Phòng Văn hóa - Xã hội trước ngày 02 tháng đầu quý sau',
    actions: m.perms.manage ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Mở kỳ đánh giá</button>` : '',
  })}${kpiTabs('periods', m)}
  ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Kỳ</th><th>Loại</th><th>Thời gian</th><th>Hạn nộp</th><th>Trạng thái</th><th class="num">Số phiếu</th><th class="num">Chưa nộp</th><th class="num">Đang xử lý</th><th class="num">Đã duyệt</th><th>Đồng nghiệp</th></tr></thead>
    <tbody>${rows.map((p) => html`<tr class="clickable" data-pid="${p.id}" data-kind="${p.kind}" data-y="${p.year}" data-q="${p.quarter}"><td class="bold">${p.name}</td><td>${p.kind === 'month' ? 'Tháng' : 'Quý (tổng hợp)'}</td>
      <td class="small">${fmtDate(p.from_date)} – ${fmtDate(p.to_date)}</td><td>${fmtDate(p.deadline)}</td><td>${st(p)}</td>
      <td class="num">${p.kind === 'month' ? p.total : '—'}</td><td class="num">${p.kind === 'month' ? p.n_draft : '—'}</td><td class="num">${p.kind === 'month' ? p.n_review : '—'}</td><td class="num">${p.kind === 'month' ? p.n_approved : '—'}</td>
      <td>${p.peer_enabled ? badge('Bật', 'cyan') : html`<span class="muted">—</span>`}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Chưa có kỳ đánh giá nào', 'calendar')}</div>`}`);
  on(el, 'click', '[data-pid]', (e, t) => ctx.navigate(t.dataset.kind === 'quarter' ? `/kpi/quarter?year=${t.dataset.y}&quarter=${t.dataset.q}` : `/kpi/periods/${t.dataset.pid}`));
  on(el, 'click', '[data-act=new]', async () => { const r = await openPeriodForm(); if (r && r.id) ctx.navigate(`/kpi/periods/${r.id}`); });
}

async function periodPage(el, ctx) {
  const [m, d] = await Promise.all([meta(), api.get(`/kpi/periods/${ctx.params.id}`)]);
  if (d.redirect) { ctx.navigate(d.redirect); return; }
  const p = d.period;
  ctx.setTitle(`Kỳ đánh giá ${p.name}`);
  const q = ctx.query;
  let rows = d.rows;
  if (q.department_id) rows = rows.filter((r) => String(r.department_id) === q.department_id);
  if (q.status) rows = rows.filter((r) => r.status === q.status);
  if (q.q) { const s = q.q.toLowerCase(); rows = rows.filter((r) => r.full_name.toLowerCase().includes(s)); }
  const count = (fn) => d.rows.filter(fn).length;
  const approvable = rows.filter((r) => r.can_approve);
  const depts = [...new Map(d.rows.map((r) => [r.department_id, r.department_name])).entries()];
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/kpi">Đánh giá xếp loại</a> › <a href="#/kpi/periods">Kỳ đánh giá</a>`,
    title: `Kỳ đánh giá ${p.name}`,
    sub: html`${fmtDate(p.from_date)} – ${fmtDate(p.to_date)}, Hạn nộp ${fmtDate(p.deadline) || '—'}, ${p.status === 'locked' ? badge('Đã khóa', 'gray') : badge('Đang mở', 'green')}${p.peer_enabled ? html`, ${badge('Lấy ý kiến đồng nghiệp', 'cyan')}` : ''}`,
    actions: html`${approvable.length ? html`<button class="btn success" data-act="bulk">${icon('user-check', 'sm')} Phê duyệt các phiếu đã chọn</button>` : ''}
      ${p.peer_enabled ? html`<a class="btn" href="#/kpi/peer/${p.id}">${icon('users', 'sm')} Đánh giá đồng nghiệp</a>` : ''}
      <button class="btn" data-act="csv">${icon('download', 'sm')} Xuất CSV</button>
      ${d.can.manage ? html`<button class="btn ghost" data-act="more">${icon('more')}</button>` : ''}`,
  })}${kpiTabs('periods', m)}
  <div class="grid c4 mb">
    <div class="card stat"><div class="ic">${icon('list')}</div><div><div class="val">${d.rows.length}</div><div class="lbl">Tổng số phiếu</div></div></div>
    <div class="card stat tone-orange"><div class="ic">${icon('edit')}</div><div><div class="val">${count((r) => r.status === 'draft')}</div><div class="lbl">Chưa nộp</div></div></div>
    <div class="card stat tone-violet"><div class="ic">${icon('clock')}</div><div><div class="val">${count((r) => ['submitted', 'dept_reviewed', 'hr_reviewed'].includes(r.status))}</div><div class="lbl">Đang xử lý (bước 2–4)</div></div></div>
    <div class="card stat tone-green"><div class="ic">${icon('check')}</div><div><div class="val">${count((r) => r.status === 'approved')}</div><div class="lbl">Đã phê duyệt</div></div></div></div>
  <div class="row wrap mb small">${RANK_ORDER.slice().reverse().map((r) => html`${rankBadge(r, true)} <b>${count((x) => x.rank === r && !x.provisional)}</b> &nbsp;`)}<span class="muted">(theo phiếu đã phê duyệt)</span></div>
  <div class="filters">
    <input type="search" placeholder="Tìm theo họ tên…" value="${q.q || ''}" data-f="q">
    <select data-f="department_id"><option value="">Tất cả phòng</option>${depts.map(([id, name]) => html`<option value="${id}" ${String(id) === q.department_id ? raw('selected') : ''}>${name || '—'}</option>`)}</select>
    <select data-f="status"><option value="">Mọi trạng thái</option>${Object.entries(STATUS).map(([k, [l]]) => html`<option value="${k}" ${q.status === k ? raw('selected') : ''}>${l}</option>`)}</select>
    <span class="ml-auto small muted">${rows.length} phiếu</span></div>
  ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr>
    ${approvable.length ? html`<th><input type="checkbox" data-all title="Chọn tất cả phiếu chờ phê duyệt"></th>` : ''}<th>Họ và tên</th><th>Phòng</th><th>Mẫu</th><th>Trạng thái</th>
    <th class="num">Tự chấm</th><th class="num">Điểm chính thức</th><th>Xếp loại</th><th class="num">TNTT</th><th class="num">Ý kiến ĐN</th></tr></thead>
    <tbody>${rows.map((r) => html`<tr class="clickable" data-ev="${r.id}">
      ${approvable.length ? html`<td>${r.can_approve ? html`<input type="checkbox" data-sel="${r.id}">` : ''}</td>` : ''}
      <td>${userCell(r.user_id, r.title || r.position_name)}${r.is_director ? html`<div class="small muted">Thẩm quyền: Chủ tịch UBND phường</div>` : ''}</td>
      <td class="small">${r.department_name || ''}</td><td class="small">${(m.forms[r.form_code] || {}).short || r.form_code}</td>
      <td>${statusBadge(r.status)}${r.late ? html` ${badge('Nộp muộn', 'orange')}` : ''}${r.returned_at && r.status !== 'approved' ? html` ${badge('Bị trả lại', 'red')}` : ''}</td>
      <td class="num">${sc(r.selfOfficial)}</td><td class="num bold">${sc(r.official)}${r.provisional && r.official !== null ? html`<div class="small muted">tạm tính</div>` : ''}</td>
      <td>${rankBadge(r.rank, true)}${r.demoted ? html` ${badge('Hạ bậc', 'red')}` : ''}</td><td class="num">${r.rank && !r.provisional ? `${r.tntt}%` : '—'}</td><td class="num">${r.peer_count || ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Không có phiếu phù hợp')}</div>`}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-ev]', (e, t) => { if (e.target.closest('input')) return; ctx.navigate(`/kpi/evaluations/${t.dataset.ev}`); });
  const all = $('[data-all]', el);
  if (all) all.addEventListener('change', () => $$('[data-sel]', el).forEach((c) => { c.checked = all.checked; }));
  on(el, 'click', '[data-act=csv]', () => download(`/api/kpi/periods/${p.id}/export`));
  on(el, 'click', '[data-act=bulk]', async () => {
    const ids = $$('[data-sel]', el).filter((c) => c.checked).map((c) => Number(c.dataset.sel));
    if (!ids.length) { toast('Chưa chọn phiếu nào', 'warning'); return; }
    if (!(await confirmDialog(`Phê duyệt ${ids.length} phiếu đã chọn theo điểm Phòng HCTH tổng hợp (hoặc điểm thực tế đã nhập)?\nKết quả được công khai; mỗi người được kiến nghị trong 03 ngày làm việc.`, { okText: 'Phê duyệt' }))) return;
    try {
      const r = await api.post('/kpi/bulk-approve', { ids });
      toast(`Đã phê duyệt ${r.approved.length} phiếu`, 'success');
      if (r.skipped.length) modal({ title: 'Phiếu chưa phê duyệt được', body: html`<div class="list">${r.skipped.map((s) => html`<div class="list-item"><div class="grow"><b>${s.full_name || `#${s.id}`}</b><div class="small muted">${s.reason}</div></div></div>`)}</div>`, footer: html`<button class="btn" data-close>Đóng</button>` });
      ctx.setQuery({}, { replace: true });
    } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    { label: 'Sửa hạn nộp, đồng nghiệp, ghi chú', icon: 'edit', onClick: async () => {
      const r = await formModal({ title: `Cập nhật kỳ ${p.name}`, size: 'sm', values: { deadline: p.deadline, peer_enabled: !!p.peer_enabled, note: p.note },
        fields: [{ name: 'deadline', label: 'Hạn nộp phiếu tự đánh giá', type: 'date', full: true }, { name: 'peer_enabled', label: 'Đồng nghiệp', type: 'checkbox', checkLabel: 'Lấy ý kiến đồng nghiệp (Mẫu 2A/2B)' }, { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }],
        onSubmit: (v) => api.put(`/kpi/periods/${p.id}`, { ...v, peer_enabled: !!v.peer_enabled }) });
      if (r) { toast('Đã cập nhật', 'success'); ctx.setQuery({}, { replace: true }); }
    } },
    p.status === 'open' ? { label: 'Bổ sung phiếu cho người mới', icon: 'users', onClick: async () => {
      try { const r = await api.post(`/kpi/periods/${p.id}/sync-users`); toast(`Đã bổ sung ${r.created} phiếu`, 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); }
    } } : null,
    { label: p.status === 'open' ? 'Khóa kỳ (không cho sửa phiếu)' : 'Mở khóa kỳ', icon: p.status === 'open' ? 'lock' : 'unlock', onClick: async () => {
      if (!(await confirmDialog(p.status === 'open' ? 'Khóa kỳ đánh giá? Mọi thao tác chấm điểm, chuyển bước sẽ bị chặn (kiến nghị vẫn được trả lời).' : 'Mở khóa kỳ đánh giá?'))) return;
      try { await api.post(`/kpi/periods/${p.id}/${p.status === 'open' ? 'lock' : 'unlock'}`); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); }
    } },
    { sep: true },
    { label: 'Xóa kỳ (chỉ khi chưa có phiếu nộp)', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog(`Xóa kỳ ${p.name} và toàn bộ phiếu chưa nộp?`, { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/kpi/periods/${p.id}`); toast('Đã xóa kỳ', 'success'); ctx.navigate('/kpi/periods'); } catch (err) { toastError(err); }
    } },
  ]));
}

// ================================================================== Phiếu đánh giá
function stepsHtml(e) {
  const idx = STEPS.indexOf(e.status);
  const names = ['Tự đánh giá', e.is_director ? 'Trưởng phòng (không áp dụng)' : 'Trưởng phòng nhận xét', 'Phòng HCTH tổng hợp', e.is_director ? 'Ghi nhận kết quả (Chủ tịch UBND phường)' : 'Giám đốc phê duyệt', 'Công khai, kiến nghị'];
  return html`<div class="steps">${names.map((n, i) => {
    const cls = i < idx || (i === idx && e.status === 'approved') ? 'done' : i === idx ? (e.returned_at && e.status !== 'approved' ? 'rejected' : 'current') : '';
    return html`<div class="step ${cls}"><span class="n">${i + 1}</span>${n}</div>`;
  })}</div>`;
}

function printForm(d) {
  const { evaluation: e, form, calc, period, user } = d;
  const self = calc.columns.self; const fin = calc.columns.final;
  const isB = form.mau === '1B';
  const v = (col, key) => (col && col.items[key] && col.items[key].effective !== null ? fmtNum(col.items[key].effective, 2) : '');
  const sub = isB ? '(Dành cho người lao động thực hiện công tác hỗ trợ, phục vụ)' : form.code === '1A_LD' ? '(Dành cho viên chức, người lao động giữ chức vụ lãnh đạo, quản lý)' : '(Dành cho viên chức, người lao động theo vị trí việc làm chuyên môn, nghiệp vụ)';
  const rows = [];
  for (const g of ['I', 'II', 'III']) {
    const list = form.criteria.filter((c) => c.group === g);
    rows.push(html`<tr><td style="${PB};font-weight:700">${g}</td><td style="${PB};font-weight:700">${GROUPS[g].toUpperCase()}${g === 'III' && isB ? html`<div style="font-weight:400;font-style:italic">${form.position}</div>` : ''}</td>
      <td style="${PB};text-align:center;font-weight:700">${form.groupMax[g]}</td><td style="${PB};text-align:center;font-weight:700">${self ? fmtNum(self.groups[g], 2) : ''}</td><td style="${PB};text-align:center;font-weight:700">${fin ? fmtNum(fin.groups[g], 2) : ''}</td><td style="${PB}"></td></tr>`);
    for (const c of list) {
      const note = (e.self_notes || {})[c.key] || '';
      if (c.type === 'level') {
        rows.push(html`<tr><td style="${PB};text-align:center">${c.no}</td><td style="${PB}">${c.label} <i>(chỉ điền vào 01 dòng duy nhất)</i></td><td style="${PB};text-align:center">${c.max}</td><td style="${PB}"></td><td style="${PB}"></td><td style="${PB}">${note}</td></tr>`);
        const sv = self ? self.items[c.key].entered : null; const fv = fin ? fin.items[c.key].entered : null;
        for (const l of c.levels) rows.push(html`<tr><td style="${PB}"></td><td style="${PB};padding-left:18px">- ${l.label}</td><td style="${PB};text-align:center">${l.value}</td>
          <td style="${PB};text-align:center">${sv === l.value ? v(self, c.key) : ''}</td><td style="${PB};text-align:center">${fv === l.value ? v(fin, c.key) : ''}</td><td style="${PB}"></td></tr>`);
      } else {
        rows.push(html`<tr><td style="${PB};text-align:center">${c.no}</td><td style="${PB}">${c.label}</td><td style="${PB};text-align:center">${c.max}</td>
          <td style="${PB};text-align:center">${v(self, c.key)}</td><td style="${PB};text-align:center">${v(fin, c.key)}</td><td style="${PB}">${note}</td></tr>`);
      }
    }
  }
  const tot = (lbl, max, a, b, bold) => html`<tr><td style="${PB}"></td><td style="${PB};${bold ? 'font-weight:700' : ''}">${lbl}</td><td style="${PB};text-align:center">${max}</td><td style="${PB};text-align:center;${bold ? 'font-weight:700' : ''}">${a}</td><td style="${PB};text-align:center;${bold ? 'font-weight:700' : ''}">${b}</td><td style="${PB}"></td></tr>`;
  const selfRank = self && self.classification ? self.classification.rank : null;
  const finRank = fin && fin.classification ? fin.classification.rank : (e.final_rank || null);
  return html`<div class="print-only" style="font-family:'Times New Roman',serif;font-size:13px;color:#000">
    <table style="width:100%;border-collapse:collapse;margin-bottom:8px"><tr>
      <td style="width:45%;text-align:center;vertical-align:top">${(store.meta.parentOrg || 'ỦY BAN NHÂN DÂN PHƯỜNG BÌNH QUỚI').toUpperCase()}<br><b>${(store.meta.orgName || 'BAN QUẢN LÝ DỰ ÁN ĐẦU TƯ XÂY DỰNG PHƯỜNG BÌNH QUỚI').toUpperCase()}</b></td>
      <td style="text-align:center;vertical-align:top"><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b><u>Độc lập - Tự do - Hạnh phúc</u></b></td>
      <td style="width:10%;text-align:right;vertical-align:top;font-style:italic">Mẫu ${form.mau}</td></tr></table>
    <div style="text-align:center;font-weight:700;font-size:15px;margin:10px 0 2px">BÁO CÁO ĐÁNH GIÁ KẾT QUẢ CÔNG TÁC CỦA CÁ NHÂN</div>
    <div style="text-align:center;font-style:italic;margin-bottom:10px">${sub}</div>
    <div>Họ và tên: <b>${user.full_name}</b></div>
    ${isB ? '' : html`<div>Chức vụ: ${e.title || e.position_name || user.position_name || ''}</div>`}
    <div>Phòng công tác: ${e.department_name || user.department_name || ''}</div>
    <div style="margin-bottom:6px">Kỳ đánh giá: ${period.name}</div>
    <table style="width:100%;border-collapse:collapse"><thead><tr>
      <th style="${PB};width:6%">STT</th><th style="${PB}">TIÊU CHÍ ĐÁNH GIÁ</th><th style="${PB};width:9%">THANG ĐIỂM TỐI ĐA</th><th style="${PB};width:9%">ĐIỂM TỰ CHẤM</th>
      <th style="${PB};width:11%">ĐIỂM THỰC TẾ ĐẠT ĐƯỢC (do cấp có thẩm quyền đánh giá)</th><th style="${PB};width:14%">GHI CHÚ</th></tr></thead>
      <tbody>${rows}
        ${tot('Tổng số điểm đạt được (I + II + III)', form.total, self ? fmtNum(self.total, 2) : '', fin ? fmtNum(fin.total, 2) : '', true)}
        ${tot('Số điểm bị trừ bổ sung (nếu có)', '', self && self.extra ? fmtNum(self.extra, 2) : '', fin && fin.extra ? fmtNum(fin.extra, 2) : '', false)}
        ${tot('TỔNG SỐ ĐIỂM CHÍNH THỨC (*)', '', self ? fmtNum(self.official, 2) : '', fin ? fmtNum(fin.official, 2) : '', true)}</tbody></table>
    <div style="font-style:italic;margin:4px 0 10px">(*) Tổng số điểm chính thức = Tổng số điểm đạt được − Số điểm bị trừ bổ sung.${form.warning ? ' Ghi chú: nhóm Năng lực và kỹ năng theo Mẫu 1B gồm 7 + 6 + 6 = 19 điểm.' : ''}</div>
    <div style="text-align:center;font-weight:700;margin:6px 0">KẾT QUẢ PHÂN LOẠI</div>
    <table style="width:100%;border-collapse:collapse"><thead>
      <tr><th style="${PB}" rowspan="2">Phân loại mức độ hoàn thành nhiệm vụ</th><th style="${PB}" rowspan="2">Khung điểm</th><th style="${PB}" colspan="2">Tổng số điểm chính thức (*)</th><th style="${PB}" colspan="2">Kết quả phân loại (đánh dấu X)</th></tr>
      <tr><th style="${PB}">Cá nhân tự chấm</th><th style="${PB}">Người có thẩm quyền chấm</th><th style="${PB}">Cá nhân tự xếp loại</th><th style="${PB}">Người có thẩm quyền xếp loại</th></tr></thead>
      <tbody>${['HTXS', 'HTT', 'HT', 'KHT'].map((r, i) => html`<tr><td style="${PB}">${RANK[r][0]}</td><td style="${PB}">${RANK[r][3]}</td>
        ${i === 0 ? html`<td style="${PB};text-align:center;vertical-align:middle" rowspan="4">${self ? fmtNum(self.official, 2) : ''}</td><td style="${PB};text-align:center;vertical-align:middle" rowspan="4">${fin ? fmtNum(fin.official, 2) : ''}</td>` : ''}
        <td style="${PB};text-align:center">${selfRank === r ? 'X' : ''}</td><td style="${PB};text-align:center">${finRank === r ? 'X' : ''}</td></tr>`)}</tbody></table>
    ${fin && fin.classification && fin.classification.reasons.length ? html`<div style="margin-top:4px;font-style:italic">Căn cứ điều chỉnh xếp loại: ${fin.classification.reasons.join('; ')}.</div>` : ''}
    <table style="width:100%;border-collapse:collapse;margin-top:16px"><tr>
      <td style="width:55%;text-align:center;vertical-align:top"><i>Bình Quới, ngày ${e.approved_at ? `${e.approved_at.slice(8, 10)} tháng ${e.approved_at.slice(5, 7)} năm ${e.approved_at.slice(0, 4)}` : '….. tháng ….. năm ……'}</i><br>
        <b>Ý KIẾN NHẬN XÉT CỦA NGƯỜI CÓ THẨM QUYỀN ĐÁNH GIÁ</b><div style="text-align:left;min-height:40px;margin:6px 10px">${e.director_comment || ''}</div>
        <b>${e.is_director ? 'CHỦ TỊCH UBND PHƯỜNG BÌNH QUỚI' : 'GIÁM ĐỐC'}</b><div style="height:70px"></div><b>${e.is_director ? '' : (d.directorName || '')}</b></td>
      <td style="text-align:center;vertical-align:top"><i>Bình Quới, ngày ${e.submitted_at ? `${e.submitted_at.slice(8, 10)} tháng ${e.submitted_at.slice(5, 7)} năm ${e.submitted_at.slice(0, 4)}` : '….. tháng ….. năm ……'}</i><br>
        <b>NGƯỜI TỰ ĐÁNH GIÁ</b><br><i>(Ký tên và ghi rõ họ tên)</i><div style="height:90px"></div><b>${user.full_name}</b></td></tr></table>
    ${e.self_report ? html`<div style="page-break-before:always"></div><div style="text-align:center;font-weight:700;margin:6px 0">BÁO CÁO TỰ ĐÁNH GIÁ KẾT QUẢ CÔNG TÁC — ${period.name.toUpperCase()}</div><div style="white-space:pre-wrap">${e.self_report}</div>` : ''}
  </div>`;
}

async function evaluationPage(el, ctx) {
  const [m, d] = await Promise.all([meta(), api.get(`/kpi/evaluations/${ctx.params.id}`)]);
  const { evaluation: e, period, form, calc, suggestions: sug, actions: a, user } = d;
  ctx.setTitle(`Phiếu đánh giá ${user.full_name} — ${period.name}`);
  const ded = calc.deductions.byCriterion || {};
  const cols = calc.columns;
  const editCol = a.editSelf ? 'self' : a.editDept ? 'dept' : a.editHr ? 'hr' : a.editFinal ? 'final' : null;
  const prev = { self: [], dept: ['self'], hr: ['dept', 'self'], final: ['hr', 'dept', 'self'] };
  const colScores = (k) => (e[`${k}_scores`] || null);
  const editInit = editCol ? { ...(prev[editCol].map(colScores).find(Boolean) || {}), ...(colScores(editCol) || {}) } : {};
  const sugItems = (sug && sug.items) || {};
  const flags = calc.flags || {};
  const latestCol = calc.latest ? cols[calc.latest] : null;
  const showCols = ['self', 'dept', 'hr', 'final'].filter((k) => !(k === 'dept' && e.is_director));
  const cell = (k, c) => {
    if (k === editCol) {
      const val = editInit[c.key];
      const cap = Math.max(0, c.max - (ded[c.key] || 0));
      if (c.type === 'level') {
        return html`<select data-score="${c.key}" style="min-width:150px"><option value="">— Chọn mức —</option>${c.levels.map((l) => html`<option value="${l.value}" ${Number(val) === l.value && val !== null && val !== undefined ? raw('selected') : ''}>${l.value} — ${l.label}</option>`)}</select>
          ${ded[c.key] ? html`<div class="small text-danger">Tối đa sau trừ: ${fmtNum(cap, 2)}</div>` : ''}`;
      }
      return html`<input type="number" data-score="${c.key}" min="0" max="${c.max}" step="0.5" value="${val ?? ''}" style="width:78px">
        ${ded[c.key] ? html`<div class="small text-danger">Tối đa sau trừ: ${fmtNum(cap, 2)}</div>` : ''}`;
    }
    const col = cols[k];
    if (!col || !col.items[c.key] || col.items[c.key].entered === null) return html`<span class="muted">—</span>`;
    const it = col.items[c.key];
    return html`<b>${fmtNum(it.effective, 2)}</b>${it.capped ? html`<div class="small text-danger" title="Điểm nhập ${fmtNum(it.entered, 2)} vượt khung còn lại sau trừ điểm">(nhập ${fmtNum(it.entered, 2)})</div>` : ''}`;
  };
  const sugCell = (c) => {
    const s = sugItems[c.key];
    if (!s) return '';
    return html`<div>${s.value === null || s.value === undefined ? html`<span class="muted">—</span>` : html`<b>${fmtNum(s.value, 2)}</b>`}
      ${editCol && s.value !== null && s.value !== undefined ? html` <button class="btn xs ghost" data-use="${c.key}" title="Dùng giá trị gợi ý">${icon('check', 'sm')}</button>` : ''}</div>
      <div class="small muted" style="max-width:260px">${s.note || ''}</div>`;
  };
  const totalRow = (label, fn, bold) => html`<tr style="background:var(--surface-2)"><td></td><td class="${bold ? 'bold' : ''}">${label}</td><td class="num">${label.startsWith('Tổng số điểm đạt') ? form.total : ''}</td><td></td>
    ${showCols.map((k) => html`<td class="num ${bold ? 'bold' : ''}" data-tot="${k}" data-kind="${fn}">${(() => { const c = cols[k]; if (!c) return '—'; return fn === 'total' ? sc(c.total) : fn === 'extra' ? (c.extra ? `− ${sc(c.extra)}` : '0') : fn === 'official' ? sc(c.complete ? c.official : null) : ''; })()}</td>`)}
    <td colspan="2"></td></tr>`;
  const rankRow = html`<tr style="background:var(--surface-2)"><td></td><td class="bold">Xếp loại${cols.final || editCol === 'final' ? '' : ' (tạm tính)'}</td><td></td><td></td>
    ${showCols.map((k) => html`<td data-rank="${k}">${cols[k] && cols[k].classification ? rankBadge(cols[k].classification.rank, true) : html`<span class="muted">—</span>`}</td>`)}<td colspan="2"></td></tr>`;
  const groupRows = (g) => {
    const list = form.criteria.filter((c) => c.group === g);
    return html`<tr style="background:var(--surface-2)"><td class="bold">${g}</td><td class="bold">${GROUPS[g]}</td><td class="num bold">${form.groupMax[g]}</td><td></td>
      ${showCols.map((k) => html`<td class="num bold">${cols[k] ? sc(cols[k].groups[g]) : ''}</td>`)}<td colspan="2">${g === 'III' && form.position ? html`<span class="small bold">${form.position}</span>` : ''}${g === 'II' && form.warning ? html`<span class="small text-warning">⚠️ Mẫu 1B: 7 + 6 + 6 = 19 điểm</span>` : ''}</td></tr>
      ${list.map((c) => html`<tr><td class="center">${c.no}</td><td><div>${c.label}</div><div class="small muted">${c.ref || ''}</div></td><td class="num">${c.max}</td>
        <td class="num">${ded[c.key] ? html`<span class="text-danger bold">− ${fmtNum(ded[c.key], 2)}</span>` : ''}</td>
        ${showCols.map((k) => html`<td class="num">${cell(k, c)}</td>`)}
        <td>${sugCell(c)}</td>
        <td>${editCol === 'self' ? html`<input data-note="${c.key}" value="${(e.self_notes || {})[c.key] || ''}" placeholder="Minh chứng, giải trình…" style="min-width:150px">` : html`<span class="small">${(e.self_notes || {})[c.key] || ''}</span>`}</td></tr>`)}`;
  };
  const commentBox = (label, text, editable, attr) => (editable
    ? html`<div class="field full mb"><label class="lbl">${label}</label><textarea rows="4" ${raw(attr)}>${text || ''}</textarea></div>`
    : (text ? html`<div class="mb"><div class="small muted bold">${label.toUpperCase()}</div><div class="pre">${textToHtml(text)}</div></div>` : ''));
  const btns = [
    editCol ? html`<button class="btn" data-act="save">${icon('check', 'sm')} Lưu</button>` : '',
    a.submit ? html`<button class="btn primary" data-act="submit">${icon('send', 'sm')} Nộp phiếu</button>` : '',
    a.forward && e.status === 'submitted' ? html`<button class="btn primary" data-act="forward">${icon('send', 'sm')} Chuyển Phòng HCTH</button>` : '',
    a.forward && e.status === 'dept_reviewed' ? html`<button class="btn primary" data-act="forward">${icon('send', 'sm')} ${e.is_director ? 'Chuyển ghi nhận kết quả' : 'Trình Giám đốc'}</button>` : '',
    a.approve ? html`<button class="btn success" data-act="approve">${icon('user-check', 'sm')} ${e.is_director ? 'Ghi nhận kết quả' : 'Phê duyệt'}</button>` : '',
    a.returnTargets.length ? html`<button class="btn warning" data-act="return">${icon('undo', 'sm')} Trả lại</button>` : '',
    a.appeal ? html`<button class="btn" data-act="appeal">${icon('message', 'sm')} Kiến nghị</button>` : '',
    html`<button class="btn" data-act="print">${icon('printer', 'sm')} In phiếu</button>`,
    a.revoke || a.remove ? html`<button class="btn ghost" data-act="more">${icon('more')}</button>` : '',
  ];
  const res = latestCol && latestCol.classification ? latestCol.classification : null;
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/kpi">Đánh giá xếp loại</a> › ${m.perms.viewAll || m.perms.manage || (m.perms.managedDeptIds || []).length ? html`<a href="#/kpi/periods/${period.id}">${period.name}</a>` : period.name}`,
    title: `Phiếu đánh giá — ${user.full_name}`, sub: html`${form.name}, ${period.name}, ${statusBadge(e.status)}`, actions: btns,
  })}
  <div class="card card-body mb">${stepsHtml(e)}</div>
  ${d.authorityNote ? html`<div class="card card-body mb" style="border-left:4px solid #7c3aed">${icon('shield', 'sm')} ${d.authorityNote}</div>` : ''}
  ${e.returned_at && e.status !== 'approved' ? html`<div class="card card-body mb" style="border-left:4px solid #dc2626"><b>Phiếu bị trả lại</b> bởi ${d.people.returned_by} (${fmtDateTime(e.returned_at)}): ${e.return_note}</div>` : ''}
  ${form.warning ? html`<div class="card card-body mb small" style="border-left:4px solid #d97706">${form.warning}</div>` : ''}
  ${flags.demote || flags.criticisms || flags.discipline || calc.deductions.extra ? html`<div class="card card-body mb" style="border-left:4px solid #dc2626">
    <div class="bold mb">${icon('alert', 'sm')} Căn cứ điều chỉnh từ sổ theo dõi vi phạm</div>
    ${calc.deductions.extra ? html`<div>Trừ bổ sung nhóm Ý thức: <b>${fmtNum(calc.deductions.extra, 2)}</b> điểm${calc.deductions.extraCapped ? html` (vượt ${fmtNum(calc.deductions.extraRaw, 2)} — áp dụng tối đa 10 điểm/tháng)` : ''}</div>` : ''}
    ${(flags.demoteReasons || []).map((r) => html`<div>Hạ 01 bậc xếp loại: ${r}</div>`)}
    ${flags.criticisms ? html`<div>Có ${flags.criticisms} văn bản phê bình trong tháng (lũy kế quý: ${flags.criticismsQuarter}) — Quy chế Điều 8 khoản 3</div>` : ''}
    ${flags.discipline ? html`<div class="text-danger bold">Bị kỷ luật/khởi tố/tạm giữ, tạm giam → Không hoàn thành nhiệm vụ</div>` : ''}</div>` : ''}
  <div class="grid side"><div class="stack">
    <div class="card card-body"><div class="detail-grid">
      <div class="k">Họ và tên</div><div>${userCell(user.id)}</div>
      <div class="k">Chức vụ, chức danh</div><div>${e.title || e.position_name || '—'}</div>
      <div class="k">Phòng công tác</div><div>${e.department_name || '—'}</div>
      <div class="k">Kỳ đánh giá</div><div>${period.name} (${fmtDate(period.from_date)} – ${fmtDate(period.to_date)}), hạn nộp ${fmtDate(period.deadline) || '—'}</div>
      <div class="k">Ngày làm việc</div><div>${sug ? html`${sug.workDays} ngày trong tháng, <b>thực tế ${fmtNum(sug.actualDays, 2)} ngày</b>${sug.nonWorkingDays ? ` (trừ ${fmtNum(sug.nonWorkingDays, 2)} ngày nghỉ không tính — Điều 9)` : ''}` : '—'}</div>
      <div class="k">Người nhận xét</div><div>${e.is_director ? 'Không áp dụng' : (d.deptReviewers.map((x) => x.full_name).join(', ') || '—')}</div>
      ${e.submitted_at ? html`<div class="k">Nộp phiếu</div><div>${fmtDateTime(e.submitted_at)}${period.deadline && e.submitted_at.slice(0, 10) > period.deadline ? html` ${badge('Nộp muộn', 'orange')}` : ''}</div>` : ''}
      ${e.approved_at ? html`<div class="k">${e.is_director ? 'Ghi nhận' : 'Phê duyệt'}</div><div>${d.people.approver}, ${fmtDateTime(e.approved_at)}${a.appealDeadline ? html`, kiến nghị đến hết ${fmtDate(a.appealDeadline)}` : ''}</div>` : ''}</div></div>
    <div class="card"><div class="card-head">${icon('clipboard', 'sm')}<h3>Bảng chấm điểm (${form.mau === '1A' ? 'Mẫu 1A' : 'Mẫu 1B'})</h3>
      ${editCol ? html`<div class="actions"><span class="small muted">Đang chấm: <b>${COL_LABEL[editCol]}</b></span><button class="btn sm" data-act="fill">${icon('refresh', 'sm')} Điền gợi ý vào ô trống</button></div>` : ''}</div>
      <div class="table-wrap" style="border:0;border-radius:0"><table class="table"><thead><tr><th>STT</th><th>Tiêu chí đánh giá</th><th class="num">Tối đa</th><th class="num">Trừ theo sổ VP</th>
        ${showCols.map((k) => html`<th class="num">${COL_LABEL[k]}</th>`)}<th>Gợi ý tự động</th><th>Ghi chú</th></tr></thead>
        <tbody>${groupRows('I')}${groupRows('II')}${groupRows('III')}
          ${totalRow('Tổng số điểm đạt được (I + II + III)', 'total', true)}${totalRow('Số điểm bị trừ bổ sung (nếu có)', 'extra', false)}
          ${totalRow('TỔNG SỐ ĐIỂM CHÍNH THỨC', 'official', true)}${rankRow}</tbody></table></div>
      <div class="card-body small muted">Điểm từng tiêu chí không vượt khung còn lại sau khi trừ theo sổ vi phạm; phần trừ vượt khung của nhóm Ý thức chuyển thành trừ bổ sung (tối đa 10 điểm/tháng), nhóm khác không trừ bổ sung (Hướng dẫn Điều 3). Được chấm điểm lẻ đến 0,5.</div></div>
    <div class="card card-body">
      ${commentBox('Báo cáo tự đánh giá kết quả công tác', e.self_report, editCol === 'self', 'data-report placeholder="Tóm tắt kết quả thực hiện nhiệm vụ theo kế hoạch công việc tháng, sản phẩm, khó khăn, đề xuất…"')}
      ${commentBox('Nhận xét, đề xuất của trưởng phòng', e.dept_comment, editCol === 'dept', 'data-comment')}
      ${commentBox('Ý kiến rà soát, tổng hợp của Phòng HCTH', e.hr_comment, editCol === 'hr', 'data-comment')}
      ${commentBox('Ý kiến nhận xét của người có thẩm quyền đánh giá', e.director_comment, editCol === 'final', 'data-comment')}
      ${editCol === 'final' ? html`<div class="form-grid"><div class="field"><label class="lbl">Quyết định xếp loại khác kết quả tính (chỉ được thấp hơn)</label>
        <select data-override><option value="">— Theo kết quả tính —</option>${RANK_ORDER.slice(0, 3).map((r) => html`<option value="${r}" ${e.rank_override === r ? raw('selected') : ''}>${RANK[r][0]}</option>`)}</select></div>
        <div class="field"><label class="lbl">Căn cứ quyết định</label><input data-override-reason value="${e.override_reason || ''}" placeholder="VD: HD Điều 4 khoản 1.c — hạ 01 bậc do…"></div></div>`
    : (e.rank_override ? html`<div class="small"><b>Quyết định xếp loại:</b> ${RANK[e.rank_override][0]} — ${e.override_reason || ''}</div>` : '')}
      ${!e.self_report && !e.dept_comment && !e.hr_comment && !e.director_comment && !editCol ? html`<div class="muted small">Chưa có báo cáo, nhận xét</div>` : ''}</div>
    <div class="card card-body" data-comments></div>
  </div>
  <div class="stack">
    <div class="card card-body"><div class="small muted bold mb">KẾT QUẢ ${e.status === 'approved' ? 'ĐÃ PHÊ DUYỆT' : 'TẠM TÍNH'}</div>
      <div class="row mb"><div style="font-size:30px;font-weight:700" data-big>${latestCol && latestCol.complete ? sc(latestCol.official) : '—'}</div><div class="muted">/ ${form.total} điểm</div></div>
      <div class="mb" data-bigrank>${res ? rankBadge(res.rank) : html`<span class="muted">Chưa đủ điểm để xếp loại</span>`}</div>
      <div class="small">Mức chi TNTT: <b data-tntt>${res ? `${res.tntt}%` : '—'}</b> <span class="muted">(HTXS 100%, HTT tối đa 80% — Điều 11)</span></div>
      ${res && res.reasons.length ? html`<div class="small mt">${res.reasons.map((r) => html`<div>• ${r}</div>`)}</div>` : ''}
      ${calc.latest ? html`<div class="small muted mt">Theo cột: ${COL_LABEL[calc.latest]}</div>` : ''}</div>
    ${sug ? html`<div class="card"><div class="card-head">${icon('activity', 'sm')}<h3>Dữ liệu gợi ý</h3></div><div class="card-body small">
      ${sug.stats ? html`<div class="detail-grid" style="grid-template-columns:1fr auto">
        <div class="k">Công việc có hạn trong tháng</div><div class="bold">${sug.stats.total}</div>
        <div class="k">Hoàn thành</div><div>${sug.stats.completed} (${sug.stats.completionRate ?? '—'}%)</div>
        <div class="k">Bảo đảm tiến độ</div><div>${sug.stats.onTime} (${sug.stats.onTimeRate ?? '—'}%)</div>
        <div class="k">Vượt tiến độ</div><div>${sug.stats.early} (${sug.stats.earlyRate ?? '—'}%)</div>
        <div class="k">Quá hạn chưa xong</div><div class="${sug.stats.overdueOpen ? 'text-danger bold' : ''}">${sug.stats.overdueOpen}</div>
        <div class="k">Chất lượng đạt</div><div>${sug.stats.qualityOk}/${sug.stats.qualityRated || sug.stats.completed} (${sug.stats.qualityRate ?? '—'}%)</div></div>
        ${store.hasModule('tasks') ? html`<a class="btn sm mt" href="#/tasks?scope=all&assignee_id=${user.id}&status=&due_from=${period.from_date}&due_to=${period.to_date}">${icon('check-square', 'sm')} Xem công việc</a>` : ''}` : html`<div class="muted">Không có dữ liệu Công việc</div>`}
      ${sug.ideas && sug.ideas.length ? html`<hr><div class="bold">Sáng kiến được áp dụng</div>${sug.ideas.map((i) => html`<div>• ${i.title}</div>`)}` : ''}
      ${(sug.notes || []).length ? html`<hr>${sug.notes.map((n) => html`<div class="text-warning">• ${n}</div>`)}` : ''}</div></div>` : ''}
    <div class="card"><div class="card-head">${icon('flag', 'sm')}<h3>Vi phạm trong tháng (${calc.violations.length})</h3><div class="actions"><a class="small" href="#/kpi/violations?month=${period.from_date.slice(0, 7)}&user_id=${user.id}">Sổ vi phạm</a></div></div>
      <div class="card-body tight">${calc.violations.length ? html`<div class="list">${calc.violations.map((v) => html`<div class="list-item"><div class="grow">
        <div class="title">${fmtDate(v.date)}, ${v.label}</div>
        <div class="small muted">${v.times > 1 ? `${v.times} lần × ` : ''}${fmtNum(v.points, 2)}đ${v.calc ? ` → trừ trong khung ${fmtNum(v.calc.applied, 2)}${v.calc.extra ? `, trừ bổ sung ${fmtNum(v.calc.extra, 2)}` : ''}` : ''}${v.description ? `, ${v.description}` : ''}</div></div>
        ${v.excused ? badge('Không trừ', 'gray') : ''}${v.criticism ? badge('Phê bình', 'violet') : ''}${v.demote ? badge('Hạ bậc', 'red') : ''}${v.discipline ? badge('Kỷ luật', 'red') : ''}</div>`)}</div>`
    : html`<div class="muted small" style="padding:8px 16px">Không có vi phạm được ghi nhận</div>`}</div></div>
    ${d.peer ? html`<div class="card"><div class="card-head">${icon('users', 'sm')}<h3>Ý kiến đồng nghiệp (Mẫu ${form.peerMau})</h3></div><div class="card-body small">
      ${d.peer.count ? html`<div class="mb">${d.peer.count} người đánh giá, bình quân <b>${sc(d.peer.avgTotal)}</b>/${d.peer.maxTotal} điểm <span class="muted">(tham khảo, không cộng vào điểm)</span></div>
        <div class="detail-grid" style="grid-template-columns:1fr auto">${form.criteria.filter((c) => c.group !== 'III').map((c) => html`<div class="k">${c.no}. ${c.label.slice(0, 48)}${c.label.length > 48 ? '…' : ''}</div><div>${sc(d.peer.byCriterion[c.key])}/${c.max}</div>`)}</div>
        ${d.peer.comments.map((x) => html`<div class="mt"><b>${x.reviewer_name}</b> (${sc(x.total)}đ): ${x.comment}</div>`)}` : html`<div class="muted">Chưa có ý kiến đồng nghiệp</div>`}</div></div>` : ''}
    ${d.appeals.length ? html`<div class="card"><div class="card-head">${icon('message', 'sm')}<h3>Kiến nghị</h3></div><div class="card-body small">${d.appeals.map((x) => html`<div class="mb">
      <div><b>${x.user_name}</b>, ${fmtDateTime(x.created_at)} ${x.status === 'pending' ? badge('Chờ trả lời', 'orange') : badge({ accepted: 'Chấp nhận', partial: 'Chấp nhận một phần', rejected: 'Không chấp nhận' }[x.result] || 'Đã trả lời', x.result === 'rejected' ? 'red' : 'green')}</div>
      <div class="pre">${x.content}</div>
      ${x.response ? html`<div class="mt"><b>Trả lời (${x.responder_name}):</b> ${x.response}</div>` : ''}
      ${x.status === 'pending' && a.respondAppeal ? html`<button class="btn sm mt" data-respond="${x.id}">${icon('message', 'sm')} Trả lời kiến nghị</button>` : ''}</div>`)}</div></div>` : ''}
    <div class="card card-body" data-files></div>
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử xử lý</h3></div><div class="card-body" style="max-height:380px;overflow:auto">${historyTimeline(d.history)}</div></div>
  </div></div></div>
  ${printForm(d)}`);

  mountComments($('[data-comments]', el), { entity: 'kpi_evaluation', entityId: e.id });
  mountAttachments($('[data-files]', el), { entity: 'kpi_evaluation', entityId: e.id, canUpload: a.attach, title: 'Minh chứng, tài liệu kèm theo' });

  // ---- Tạm tính khi nhập điểm
  const collect = () => {
    const scores = {};
    $$('[data-score]', el).forEach((i) => { scores[i.dataset.score] = i.value === '' ? null : Number(i.value); });
    return scores;
  };
  const refresh = () => {
    if (!editCol) return;
    const scores = collect();
    const pv = previewColumn(form, scores, ded, calc.deductions.extra || 0);
    const ov = editCol === 'final' ? ($('[data-override]', el) || {}).value || null : null;
    const rk = pv.complete ? classifyLocal(pv.official, flags, ov) : null;
    const set = (sel, h) => { const n = $(sel, el); if (n) n.innerHTML = String(h); };
    set(`[data-tot="${editCol}"][data-kind="total"]`, sc(pv.total));
    set(`[data-tot="${editCol}"][data-kind="official"]`, pv.complete ? sc(pv.official) : '—');
    set(`[data-rank="${editCol}"]`, rk ? rankBadge(rk, true) : html`<span class="muted">—</span>`);
    set('[data-big]', pv.complete ? sc(pv.official) : '—');
    set('[data-bigrank]', rk ? html`${rankBadge(rk)} <span class="small muted">(tạm tính)</span>` : html`<span class="muted">Chưa đủ điểm để xếp loại</span>`);
    set('[data-tntt]', rk ? `${TNTT[rk]}%` : '—');
  };
  el.addEventListener('input', (ev) => { if (ev.target.matches('[data-score]')) refresh(); });
  el.addEventListener('change', (ev) => { if (ev.target.matches('[data-score], [data-override]')) refresh(); });
  refresh();
  on(el, 'click', '[data-use]', (ev, b) => { const i = $(`[data-score="${b.dataset.use}"]`, el); const s = sugItems[b.dataset.use]; if (i && s) { i.value = s.value; refresh(); } });
  on(el, 'click', '[data-act=fill]', () => {
    let n = 0;
    $$('[data-score]', el).forEach((i) => { const s = sugItems[i.dataset.score]; if (i.value === '' && s && s.value !== null && s.value !== undefined) { i.value = s.value; n++; } });
    refresh(); toast(n ? `Đã điền ${n} ô theo gợi ý — người chấm xem xét, quyết định` : 'Không có ô trống nào có gợi ý', n ? 'success' : 'info');
  });
  const payload = () => {
    const body = { column: editCol, scores: collect() };
    if (editCol === 'self') {
      body.report = ($('[data-report]', el) || {}).value || '';
      body.notes = {}; $$('[data-note]', el).forEach((i) => { if (i.value.trim()) body.notes[i.dataset.note] = i.value.trim(); });
    } else body.comment = ($('[data-comment]', el) || {}).value || '';
    if (editCol === 'final') { body.rank_override = ($('[data-override]', el) || {}).value || null; body.override_reason = ($('[data-override-reason]', el) || {}).value || ''; }
    return body;
  };
  const reload = () => ctx.navigate(`/kpi/evaluations/${e.id}`);
  const run = async (fn, okMsg) => { try { await fn(); if (okMsg) toast(okMsg, 'success'); reload(); } catch (err) { toastError(err); } };
  on(el, 'click', '[data-act=save]', () => run(() => api.put(`/kpi/evaluations/${e.id}/scores`, payload()), 'Đã lưu'));
  on(el, 'click', '[data-act=submit]', async () => {
    const pv = previewColumn(form, collect(), ded, calc.deductions.extra || 0);
    if (!pv.complete) { toast('Còn tiêu chí chưa chấm điểm', 'warning'); return; }
    if (!(await confirmDialog(`Nộp phiếu tự đánh giá ${period.name}?\nTổng điểm chính thức tự chấm: ${sc(pv.official)}.\nSau khi nộp, phiếu chuyển ${e.is_director ? 'Phòng HCTH tổng hợp' : 'trưởng phòng nhận xét'} và không sửa được (trừ khi bị trả lại).`, { okText: 'Nộp phiếu' }))) return;
    run(() => api.post(`/kpi/evaluations/${e.id}/submit`, payload()), 'Đã nộp phiếu');
  });
  on(el, 'click', '[data-act=forward]', async () => {
    const b = payload();
    if (e.status === 'submitted' && !String(b.comment || '').trim()) { toast('Cần ghi nhận xét của trưởng phòng', 'warning'); return; }
    if (!(await confirmDialog(e.status === 'submitted' ? 'Chuyển phiếu sang Phòng HCTH rà soát, tổng hợp?' : 'Trình phiếu cho người có thẩm quyền phê duyệt?', { okText: 'Chuyển' }))) return;
    run(() => api.post(`/kpi/evaluations/${e.id}/forward`, b), 'Đã chuyển bước tiếp theo');
  });
  on(el, 'click', '[data-act=approve]', async () => {
    const b = payload();
    const pv = previewColumn(form, b.scores, ded, calc.deductions.extra || 0);
    const rk = pv.complete ? classifyLocal(pv.official, flags, b.rank_override) : null;
    if (!(await confirmDialog(`${e.is_director ? 'Ghi nhận' : 'Phê duyệt'} kết quả: ${sc(pv.official)} điểm — ${rk ? RANK[rk][0] : 'chưa đủ điểm'}?\nKết quả được công khai; người được đánh giá được kiến nghị trong 03 ngày làm việc.`, { okText: e.is_director ? 'Ghi nhận' : 'Phê duyệt' }))) return;
    run(() => api.post(`/kpi/evaluations/${e.id}/approve`, b), 'Đã phê duyệt');
  });
  on(el, 'click', '[data-act=return]', async () => {
    const r = await formModal({
      title: 'Trả lại phiếu đánh giá', size: 'sm', values: { to: a.returnTargets[0] },
      fields: [{ name: 'to', label: 'Trả về bước', type: 'select', required: true, full: true, options: a.returnTargets.map((t) => ({ value: t, label: RETURN_LABEL[t] })) },
        { name: 'reason', label: 'Lý do, yêu cầu bổ sung', type: 'textarea', rows: 3, required: true }],
      submitText: 'Trả lại', onSubmit: (v) => api.post(`/kpi/evaluations/${e.id}/return`, v),
    });
    if (r) { toast('Đã trả lại phiếu', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=appeal]', async () => {
    const content = await promptDialog({ title: 'Kiến nghị kết quả đánh giá', label: `Nội dung kiến nghị (trong 03 ngày làm việc, đến hết ${fmtDate(a.appealDeadline)} — Quy chế Điều 10 khoản 3)`, multiline: true, required: true, okText: 'Gửi kiến nghị' });
    if (content) run(() => api.post(`/kpi/evaluations/${e.id}/appeals`, { content }), 'Đã gửi kiến nghị');
  });
  on(el, 'click', '[data-respond]', async (ev, b) => respondAppeal(b.dataset.respond, reload));
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=more]', (ev, b) => dropdownMenu(b, [
    a.revoke ? { label: 'Thu hồi phê duyệt để điều chỉnh', icon: 'undo', onClick: async () => {
      const reason = await promptDialog({ title: 'Thu hồi phê duyệt', label: 'Lý do (VD: chấp nhận kiến nghị, điều chỉnh sổ vi phạm)', multiline: true, required: true, okText: 'Thu hồi' });
      if (reason) run(() => api.post(`/kpi/evaluations/${e.id}/revoke`, { reason }), 'Đã thu hồi phê duyệt');
    } } : null,
    a.remove ? { label: 'Loại phiếu khỏi kỳ (không đánh giá)', icon: 'trash', danger: true, onClick: async () => {
      const reason = await promptDialog({ title: 'Loại phiếu khỏi kỳ', label: 'Lý do (VD: nghỉ thai sản cả tháng, chuyển công tác)', multiline: true, required: true, okText: 'Loại khỏi kỳ' });
      if (reason) { try { await api.del(`/kpi/evaluations/${e.id}`, { reason }); toast('Đã loại phiếu', 'success'); ctx.navigate(`/kpi/periods/${period.id}`); } catch (err) { toastError(err); } }
    } } : null,
  ]));
}

async function respondAppeal(id, after) {
  const r = await formModal({
    title: 'Trả lời kiến nghị', size: 'sm', values: { result: 'rejected' },
    intro: html`<div class="small muted">Nếu chấp nhận và cần điều chỉnh điểm: thu hồi phê duyệt phiếu, điều chỉnh rồi phê duyệt lại. Người kiến nghị vẫn không đồng ý thì kiến nghị lên cấp trên trực tiếp (Quy chế Điều 10 khoản 3).</div>`,
    fields: [{ name: 'result', label: 'Kết quả giải quyết', type: 'radio', required: true, full: true, options: [{ value: 'accepted', label: 'Chấp nhận' }, { value: 'partial', label: 'Chấp nhận một phần' }, { value: 'rejected', label: 'Không chấp nhận' }] },
      { name: 'response', label: 'Nội dung trả lời', type: 'textarea', rows: 4, required: true }],
    submitText: 'Gửi trả lời', onSubmit: (v) => api.post(`/kpi/appeals/${id}/respond`, v),
  });
  if (r) { toast('Đã trả lời kiến nghị', 'success'); after(); }
}

// ================================================================== Sổ theo dõi vi phạm
function catalogOptions(m, codes) {
  return m.catalog.filter((c) => !codes || codes.includes(c.code)).map((c) => ({
    value: c.code, label: `${c.section} — ${c.label} [${c.noCriterion ? 'xếp loại KHT' : c.points === 'full' ? 'trừ toàn bộ điểm tiêu chí' : c.code === 'khac' ? 'Giám đốc quyết định' : c.min ? `tối thiểu ${fmtNum(c.points, 1)}đ` : `${fmtNum(c.points, 1)}đ/lần`}${c.p1B !== undefined && c.p1B !== null ? `; Mẫu 1B: ${fmtNum(c.p1B, 1)}đ/lần` : ''}]`,
  }));
}
async function openViolationForm(m, { v = null, defaults = {} } = {}) {
  const canDecide = META.perms.manage || META.perms.approve || store.can('*');
  const me = store.me;
  const managed = new Set(me.managedDeptIds || []);
  const userFilter = (u) => u.id !== me.id && u.username !== 'admin' && (m.perms.manage || store.can('*') || managed.has(u.department_id));
  const values = v ? { ...v, criticism: !!v.criticism, reminder: !!v.reminder, discipline: !!v.discipline, demote: !!v.demote, excused: !!v.excused }
    : { date: todayStr(), times: 1, ...defaults };
  let lastKey = '';
  let formInfo = null;
  const fields = [
    { name: 'user_id', label: 'Người vi phạm', type: 'user', required: true, filter: userFilter, disabled: !!v },
    { name: 'date', label: 'Ngày vi phạm', type: 'date', required: true },
    { name: 'code', label: 'Hành vi vi phạm (Hướng dẫn Điều 4–5; Quy chế Điều 7)', type: 'select', required: true, full: true, options: catalogOptions(m) },
    { name: 'criterion_key', label: 'Tiêu chí bị trừ điểm', type: 'select', options: [], hidden: true, help: 'Chọn tiêu chí đối với hành vi trừ theo từng tiêu chí (Mẫu 1B) hoặc hành vi khác' },
    { name: 'times', label: 'Số lần vi phạm', type: 'number', min: 1, max: 31, required: true },
    { name: 'points', label: 'Mức trừ/lần (điểm)', type: 'number', min: 0, max: 60, step: 0.5, hidden: true, help: 'Chỉ nhập với hành vi có mức tối thiểu hoặc do Giám đốc quyết định' },
    { name: 'description', label: 'Nội dung, căn cứ (văn bản, biên bản, thời gian cụ thể…)', type: 'textarea', rows: 2 },
    { name: 'criticism', label: 'Văn bản phê bình', type: 'checkbox', checkLabel: 'Có văn bản phê bình (không HTXS; ≥ 02 lần/quý không HTT)' },
    { name: 'reminder', label: 'Văn bản nhắc nhở', type: 'checkbox', checkLabel: 'Có văn bản nhắc nhở' },
    canDecide ? { name: 'demote', label: 'Hạ 01 bậc (Giám đốc quyết định)', type: 'checkbox', checkLabel: 'Giám đốc quyết định hạ 01 bậc xếp loại trong tháng' } : null,
    canDecide ? { name: 'discipline', label: 'Kỷ luật', type: 'checkbox', checkLabel: 'Bị kỷ luật/khởi tố/tạm giữ, tạm giam (→ KHT)' } : null,
    canDecide ? { name: 'excused', label: 'Không trừ điểm', type: 'checkbox', checkLabel: 'Khách quan, bất khả kháng hoặc được người có thẩm quyền chấp thuận' } : null,
    canDecide ? { name: 'excuse_note', label: 'Căn cứ không trừ điểm', type: 'text', full: true, hidden: !values.excused } : null,
    !v ? { name: 'file_ids', label: 'Minh chứng (biên bản, văn bản, hình ảnh…)', type: 'files' } : null,
  ].filter(Boolean);
  return formModal({
    title: v ? 'Sửa vi phạm' : 'Ghi nhận vi phạm', size: 'lg', values, fields,
    intro: html`<div class="small muted">Mỗi hành vi chỉ được dùng làm căn cứ trừ điểm 01 lần; hành vi thuộc nhiều tiêu chí → chọn hành vi có mức trừ cao hơn. Trừ hết điểm tiêu chí nhóm Ý thức mà tiếp tục vi phạm → trừ bổ sung (≤ 10 điểm/tháng). Người vi phạm được thông báo.</div>`,
    onChange: async (vals, form) => {
      const item = m.catalog.find((c) => c.code === vals.code);
      form.show('excuse_note', !!vals.excused);
      const key = `${vals.user_id}|${vals.date}`;
      if (vals.user_id && key !== lastKey) {
        lastKey = key;
        try { formInfo = await api.get('/kpi/violations/form-of', { user_id: vals.user_id, date: vals.date }); } catch (err) { formInfo = null; }
        const sel = $('select[name=code]', form.container);
        if (formInfo && sel) {
          const cur = sel.value;
          sel.innerHTML = String(html`<option value="">— Chọn —</option>${catalogOptions(m, formInfo.codes).map((o) => html`<option value="${o.value}" ${o.value === cur ? raw('selected') : ''}>${o.label}</option>`)}`);
        }
      }
      const csel = $('select[name=criterion_key]', form.container);
      const choose = item && (item.choose || item.code === 'khac');
      form.show('criterion_key', !!choose);
      if (choose && csel && formInfo) {
        const crit = formInfo.criteria.filter((c) => item.choose === '*' || item.code === 'khac' || c.group === item.choose);
        const cur = csel.value || (v && v.criterion_key) || '';
        csel.innerHTML = String(html`<option value="">— Chọn tiêu chí —</option>${crit.map((c) => html`<option value="${c.key}" ${c.key === cur ? raw('selected') : ''}>${c.group}.${c.no} ${c.label.slice(0, 90)} (${c.max}đ)</option>`)}`);
      }
      form.show('points', !!(item && (item.min || item.code === 'khac')));
      if (item && !v && form.lastCode !== item.code) {
        form.lastCode = item.code;
        const cb = (n, val) => { const x = $(`input[name=${n}]`, form.container); if (x) x.checked = !!val; };
        cb('criticism', item.criticism); cb('reminder', item.reminder); cb('discipline', item.discipline);
        const pts = $('input[name=points]', form.container); if (pts && item.min && !pts.value) pts.value = item.points;
      }
    },
    onSubmit: async (vals) => {
      const body = { ...vals, times: Number(vals.times) || 1, points: vals.points === null || vals.points === '' ? undefined : Number(vals.points), criterion_key: vals.criterion_key || undefined };
      if (!body.excused) body.excuse_note = null;
      if (v) { delete body.user_id; await api.put(`/kpi/violations/${v.id}`, body); toast('Đã cập nhật', 'success'); return { id: v.id }; }
      const r = await api.post('/kpi/violations', body);
      toast('Đã ghi sổ vi phạm', 'success');
      return r;
    },
  });
}

async function violationDetail(m, id, after) {
  const v = await api.get(`/kpi/violations/${id}`);
  const md = modal({
    title: `Vi phạm — ${v.full_name}`, size: 'lg',
    body: html`<div class="detail-grid mb"><div class="k">Ngày</div><div>${fmtDate(v.date)}</div><div class="k">Hành vi</div><div>${v.label}<div class="small muted">${v.section}, ${v.ref}</div></div>
      <div class="k">Số lần × mức trừ</div><div>${v.times} × ${fmtNum(v.points, 2)} = <b>${fmtNum(v.total_points, 2)}</b> điểm ${v.excused ? badge('Không trừ điểm', 'gray') : ''}</div>
      ${v.excused ? html`<div class="k">Căn cứ không trừ</div><div>${v.excuse_note || ''}</div>` : ''}
      <div class="k">Cờ</div><div>${v.criticism ? badge('Văn bản phê bình', 'violet') : ''} ${v.reminder ? badge('Văn bản nhắc nhở', 'blue') : ''} ${v.demote ? badge('Hạ 01 bậc', 'red') : ''} ${v.discipline ? badge('Kỷ luật', 'red') : ''}</div>
      <div class="k">Nội dung</div><div class="pre">${v.description || '—'}</div><div class="k">Nguồn</div><div>${{ manual: 'Ghi nhận trực tiếp', meetings: 'Đồng bộ từ Lịch họp', tasks: 'Đồng bộ từ Công việc', attendance: 'Đồng bộ từ Chấm công' }[v.source] || v.source}</div></div>
      <div data-vfiles></div><hr><div data-vcomments></div>`,
    footer: html`${v.can_edit ? html`<button class="btn danger left" data-vdel>${icon('trash', 'sm')} Xóa</button><button class="btn" data-vedit>${icon('edit', 'sm')} Sửa</button>` : ''}<button class="btn" data-close>Đóng</button>`,
  });
  mountAttachments($('[data-vfiles]', md.el), { entity: 'kpi_violation', entityId: v.id, canUpload: v.can_edit, title: 'Minh chứng' });
  mountComments($('[data-vcomments]', md.el), { entity: 'kpi_violation', entityId: v.id });
  const ed = $('[data-vedit]', md.el);
  if (ed) ed.addEventListener('click', async () => { md.close(); if (await openViolationForm(m, { v })) after(); });
  const dl = $('[data-vdel]', md.el);
  if (dl) dl.addEventListener('click', async () => {
    const reason = await promptDialog({ title: 'Xóa vi phạm', label: 'Lý do xóa', required: true, okText: 'Xóa' });
    if (!reason) return;
    try { await api.del(`/kpi/violations/${v.id}`, { reason }); toast('Đã xóa', 'success'); md.close(); after(); } catch (err) { toastError(err); }
  });
}

async function openSync(m, month, deptId, after) {
  let data;
  try { data = await api.get('/kpi/violations/sync', { month, department_id: deptId }); } catch (err) { toastError(err); return; }
  const items = data.items;
  const md = modal({
    title: `Đồng bộ vi phạm tháng ${month.slice(5, 7)}/${month.slice(0, 4)}`, size: 'xl',
    body: html`<div class="small muted mb">Đề xuất từ ${data.available.meetings ? 'Lịch họp (đến muộn ≥ 15 phút, vắng họp, vắng Lễ chào cờ chưa có lý do)' : html`<s>Lịch họp</s> (chưa cài đặt)`}, ${data.available.tasks ? 'Công việc (trễ hạn theo số ngày làm việc)' : html`<s>Công việc</s> (chưa cài đặt)`} và ${data.available.attendance ? 'Chấm công (đi muộn/về sớm dưới 30 phút / từ 30 phút trở lên; đã bỏ ngày có đơn nghỉ, công tác hoặc đề xuất chấm công được duyệt)' : html`<s>Chấm công</s> (chưa cài đặt)`}.
      Người có thẩm quyền rà soát, bỏ chọn trường hợp có lý do chính đáng trước khi ghi sổ.</div>
      ${items.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th><input type="checkbox" data-sall checked></th><th>Ngày</th><th>Người vi phạm</th><th>Hành vi</th><th class="num">Trừ</th><th>Nội dung</th></tr></thead>
        <tbody>${items.map((x, i) => html`<tr><td><input type="checkbox" data-si="${i}" checked></td><td class="nowrap">${fmtDate(x.date)}</td><td>${x.full_name}<div class="small muted">${x.department_name || ''}</div></td>
          <td class="small">${x.label}${x.existing_id ? html` ${badge('Cập nhật', 'orange')}` : ''}</td><td class="num">${x.points === null ? '—' : fmtNum(x.points, 2)}</td>
          <td class="small">${x.description}${x.note ? html`<div class="text-warning">${x.note}</div>` : ''}</td></tr>`)}</tbody></table></div>`
    : empty('Không có đề xuất mới', 'check')}`,
    footer: html`<button class="btn" data-close>Đóng</button>${items.length ? html`<button class="btn primary" data-sok>${icon('check', 'sm')} Ghi sổ các dòng đã chọn</button>` : ''}`,
  });
  const all = $('[data-sall]', md.el);
  if (all) all.addEventListener('change', () => $$('[data-si]', md.el).forEach((c) => { c.checked = all.checked; }));
  const ok = $('[data-sok]', md.el);
  if (ok) ok.addEventListener('click', async () => {
    const chosen = $$('[data-si]', md.el).filter((c) => c.checked).map((c) => items[Number(c.dataset.si)]);
    if (!chosen.length) { toast('Chưa chọn dòng nào', 'warning'); return; }
    ok.disabled = true;
    try {
      const r = await api.post('/kpi/violations/confirm', { items: chosen });
      toast(`Đã ghi sổ ${r.created.length} dòng${r.updated.length ? `, cập nhật ${r.updated.length}` : ''}${r.skipped.length ? `, bỏ qua ${r.skipped.length}` : ''}`, 'success');
      if (r.skipped.length) console.warn('Dòng bỏ qua:', r.skipped);
      md.close(); after();
    } catch (err) { toastError(err); ok.disabled = false; }
  });
}

async function violationsPage(el, ctx) {
  ctx.setTitle('Sổ theo dõi vi phạm');
  const q = ctx.query;
  const month = /^\d{4}-\d{2}$/.test(q.month || '') ? q.month : todayStr().slice(0, 7);
  const [m, d] = await Promise.all([meta(), api.get('/kpi/violations', { month, user_id: q.user_id, department_id: q.department_id, code: q.code })]);
  const canExport = d.can.seeAll || (store.me.managedDeptIds || []).length > 0;
  const flagsCell = (v) => html`${v.excused ? badge('Không trừ', 'gray') : ''}${v.criticism ? badge('Phê bình', 'violet') : ''}${v.reminder ? badge('Nhắc nhở', 'blue') : ''}${v.demote ? badge('Hạ bậc', 'red') : ''}${v.discipline ? badge('Kỷ luật', 'red') : ''}`;
  el.innerHTML = String(html`${pageHead({
    title: 'Sổ theo dõi vi phạm', sub: 'Hướng dẫn chấm điểm Điều 3–5: trừ theo tiêu chí, trừ bổ sung nhóm Ý thức (≤ 10 điểm/tháng), căn cứ hạ 01 bậc xếp loại',
    actions: html`${d.can.record ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Ghi nhận vi phạm</button><button class="btn" data-act="sync">${icon('refresh', 'sm')} Đồng bộ vi phạm</button>` : ''}
      ${canExport ? html`<button class="btn" data-act="pl2">${icon('download', 'sm')} Xuất Phụ lục II</button>` : ''}`,
  })}${kpiTabs('violations', m)}
  <div class="filters">
    <label>Tháng <input type="month" value="${month}" data-f="month"></label>
    ${d.can.seeAll || (store.me.managedDeptIds || []).length ? html`<select data-f="department_id"><option value="">Tất cả phòng</option>${store.depts.filter((x) => d.can.seeAll || (store.me.managedDeptIds || []).includes(x.id)).map((x) => html`<option value="${x.id}" ${String(x.id) === q.department_id ? raw('selected') : ''}>${x.name}</option>`)}</select>
      <select data-f="user_id"><option value="">Mọi người</option>${store.users.filter((u) => u.status !== 'disabled' && u.username !== 'admin' && (d.can.seeAll || (store.me.managedDeptIds || []).includes(u.department_id) || u.id === store.me.id)).map((u) => html`<option value="${u.id}" ${String(u.id) === q.user_id ? raw('selected') : ''}>${u.full_name}</option>`)}</select>` : ''}
    <select data-f="code"><option value="">Mọi hành vi</option>${m.catalog.map((c) => html`<option value="${c.code}" ${q.code === c.code ? raw('selected') : ''}>${c.label.slice(0, 80)}</option>`)}</select>
    <span class="ml-auto small muted">${d.rows.length} dòng</span></div>
  ${d.alerts.length ? html`<div class="card mb"><div class="card-head">${icon('alert', 'sm')}<h3>Cảnh báo, đề xuất trong tháng</h3></div><div class="card-body tight"><div class="list">
    ${d.alerts.map((x) => html`<div class="list-item"><div class="grow"><div class="title">${x.full_name} <span class="small muted">· ${x.department_name || ''}</span></div>
      <div class="small">${(x.demoteReasons || []).map((r) => html`<div class="text-danger">Đề xuất hạ 01 bậc: ${r}</div>`)}
        ${x.extra ? html`<div>Trừ bổ sung: <b>${fmtNum(x.extra, 2)}</b> điểm${x.extraRaw > x.extra ? ` (phát sinh ${fmtNum(x.extraRaw, 2)} — tối đa 10)` : ''}</div>` : ''}
        ${x.criticisms ? html`<div>Văn bản phê bình: ${x.criticisms} → không xếp loại HTXS</div>` : ''}${x.discipline ? html`<div class="text-danger">Kỷ luật → KHT</div>` : ''}</div></div>
      ${x.demote ? badge('Hạ bậc', 'red') : ''}${x.extra ? badge(`−${fmtNum(x.extra, 1)} bổ sung`, 'orange') : ''}</div>`)}</div></div></div>` : ''}
  ${d.rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Ngày</th><th>Người vi phạm</th><th>Hành vi vi phạm</th><th>Tiêu chí</th><th class="num">Số lần</th><th class="num">Trừ/lần</th>
    <th class="num">Trừ trong khung</th><th class="num">Trừ bổ sung</th><th>Cờ</th><th>Nguồn</th><th class="num">MC</th></tr></thead>
    <tbody>${d.rows.map((v) => html`<tr class="clickable" data-vid="${v.id}"><td class="nowrap">${fmtDate(v.date)}</td><td>${userCell(v.user_id)}</td>
      <td><div>${v.label}</div><div class="small muted">${v.section}${v.description ? `, ${v.description}` : ''}</div></td>
      <td class="small">${v.calc ? `${v.calc.criterion_no}. ${(v.calc.criterion_label || '').slice(0, 40)}…` : (v.criterion_key || '—')}</td>
      <td class="num">${v.times}</td><td class="num">${fmtNum(v.points, 2)}</td><td class="num">${v.calc ? fmtNum(v.calc.applied, 2) : '—'}</td>
      <td class="num ${v.calc && v.calc.extra ? 'text-danger bold' : ''}">${v.calc && v.calc.extra ? fmtNum(v.calc.extra, 2) : ''}</td>
      <td>${flagsCell(v)}</td><td class="small">${{ manual: 'Trực tiếp', meetings: 'Lịch họp', tasks: 'Công việc', attendance: 'Chấm công' }[v.source] || v.source}</td><td class="num">${v.file_count || ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Không có vi phạm được ghi nhận', 'flag')}</div>`}
  <p class="small muted mt">“Trừ trong khung” không vượt điểm tối đa của tiêu chí; “Trừ bổ sung” chỉ áp dụng nhóm Ý thức tổ chức kỷ luật, tính theo thứ tự thời gian, tối đa 10 điểm/tháng/người (Phụ lục II).
    Căn cứ hạ 01 bậc: đi muộn/về sớm ≥ 30 phút từ 05 lần/tháng; nghỉ không phép từ 05 ngày/tháng; vắng chào cờ từ 03 lần/tháng — nhiều căn cứ trong tháng chỉ hạ 01 lần.</p>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  const reload = () => ctx.setQuery({}, { replace: true });
  on(el, 'click', '[data-vid]', (e, t) => violationDetail(m, t.dataset.vid, reload));
  on(el, 'click', '[data-act=new]', async () => { if (await openViolationForm(m, { defaults: { date: month === todayStr().slice(0, 7) ? todayStr() : `${month}-01`, user_id: q.user_id ? Number(q.user_id) : null } })) reload(); });
  on(el, 'click', '[data-act=sync]', () => openSync(m, month, q.department_id, reload));
  on(el, 'click', '[data-act=pl2]', () => download(`/api/kpi/violations/export-pl2${qs({ month })}`));
}

// ================================================================== Tổng hợp quý
async function quarterPage(el, ctx) {
  const t = new Date();
  const year = Number(ctx.query.year) || t.getFullYear();
  const quarter = Number(ctx.query.quarter) || Math.floor(t.getMonth() / 3) + 1;
  const [m, d] = await Promise.all([meta(), api.get('/kpi/quarter', { year, quarter })]);
  ctx.setTitle(`Tổng hợp ${d.name}`);
  const qp = d.quarterPeriod;
  const me = store.me.id;
  const approving = d.can.approve;
  const byDept = [];
  for (const r of d.rows) {
    let g = byDept.find((x) => x.id === r.department_id);
    if (!g) { g = { id: r.department_id, name: r.department_name || 'Chưa phân phòng', rows: [] }; byDept.push(g); }
    g.rows.push(r);
  }
  const mScore = (r, mm) => { const it = (r.months || []).find((k) => k.month === mm); if (!it) return html`<span class="muted">—</span>`; if (it.score === null || it.score === undefined) return html`<span class="muted small">${it.status ? (STATUS[it.status] || [it.status])[0] : '—'}</span>`; return html`<a href="#/kpi/evaluations/${it.evaluation_id}">${sc(it.score)}</a>${it.demoted ? html` ${badge('↓', 'red')}` : ''}`; };
  const statusLine = qp ? (qp.approved_at ? html`${badge('Đã phê duyệt, công khai', 'green')} ${fmtDateTime(qp.approved_at)}${d.appealDeadline ? `, kiến nghị đến hết ${fmtDate(d.appealDeadline)}` : ''}`
    : qp.closed_at ? html`${badge('Phòng HCTH đã chốt, chờ Giám đốc phê duyệt', 'violet')} ${fmtDateTime(qp.closed_at)}` : badge('Đang tổng hợp (số liệu trực tiếp)', 'blue')) : badge('Đang tổng hợp (số liệu trực tiếp)', 'blue');
  const cnt = (rk) => d.rows.filter((r) => r.rank === rk).length;
  let stt = 0;
  el.innerHTML = String(html`${pageHead({
    title: `Tổng hợp kết quả đánh giá, xếp loại ${d.name}`,
    sub: 'Hướng dẫn Điều 7: điểm bình quân 03 tháng (làm tròn 02 chữ số); tháng bị hạ bậc → quý hạ 01 bậc; phê bình, kỷ luật theo Quy chế Điều 8',
    actions: html`${d.can.close ? html`<button class="btn primary" data-act="close">${icon('check', 'sm')} ${qp && qp.closed_at ? 'Tổng hợp lại' : 'Chốt tổng hợp, trình Giám đốc'}</button>` : ''}
      ${approving ? html`<button class="btn success" data-act="approve">${icon('user-check', 'sm')} Phê duyệt kết quả quý</button>` : ''}
      ${d.can.export ? html`<button class="btn" data-act="csv">${icon('download', 'sm')} Xuất Phụ lục I (CSV)</button>` : ''}
      <button class="btn" data-act="print">${icon('printer', 'sm')} In</button>
      ${d.can.reopen || d.can.revoke ? html`<button class="btn ghost" data-act="more">${icon('more')}</button>` : ''}`,
  })}${kpiTabs('quarter', m)}
  <div class="filters no-print">
    <select data-f="quarter">${[1, 2, 3, 4].map((x) => html`<option value="${x}" ${x === quarter ? raw('selected') : ''}>Quý ${ROMAN[x]}</option>`)}</select>
    <input type="number" min="2020" max="2100" value="${year}" data-f="year" style="width:100px">
    <span class="small">${statusLine}</span></div>
  <div class="card card-body mb no-print small"><b>Các kỳ tháng trong quý:</b> ${d.months.map((mm) => { const p = d.monthPeriods.find((x) => x.month === mm); return p ? html`<a class="btn xs" href="#/kpi/periods/${p.id}">Tháng ${pad(mm)} ${p.status === 'locked' ? '(đã khóa)' : ''}</a> ` : html`<span class="muted">Tháng ${pad(mm)}: chưa mở kỳ</span> `; })}
    <div class="muted mt">Hạn hoàn thành quy trình: trước ngày 22/${pad(quarter * 3)}/${year}; gửi hồ sơ Giám đốc Ban và báo cáo kết quả về Phòng Văn hóa - Xã hội trước ngày 02 tháng đầu quý sau (Quy chế Điều 10).</div></div>
  <div class="grid c4 mb no-print">${['HTXS', 'HTT', 'HT', 'KHT'].map((rk) => html`<div class="card stat tone-${{ HTXS: 'green', HTT: 'cyan', HT: 'orange', KHT: 'red' }[rk]}"><div class="ic">${icon('award')}</div><div><div class="val">${cnt(rk)}</div><div class="lbl">${RANK[rk][0]}, TNTT ${TNTT[rk]}%</div></div></div>`)}</div>
  <div class="print-only" style="text-align:center;font-weight:700;margin-bottom:8px">DANH SÁCH TỔNG HỢP KẾT QUẢ ĐÁNH GIÁ, XẾP LOẠI CHẤT LƯỢNG VIÊN CHỨC, NGƯỜI LAO ĐỘNG ${d.name.toUpperCase()}<div style="font-weight:400">${store.meta.orgName || ''}</div></div>
  ${d.rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>STT</th><th>Họ và tên</th><th>Chức vụ, chức danh</th>${d.months.map((mm) => html`<th class="num">Tháng ${mm}</th>`)}
    <th class="num">Bình quân</th><th>Theo điểm</th><th>Căn cứ điều chỉnh, ghi chú</th><th>Xếp loại quý</th><th class="num">TNTT</th>${approving ? html`<th class="no-print">Quyết định của Giám đốc</th>` : ''}</tr></thead>
    <tbody>${byDept.map((g) => html`<tr style="background:var(--surface-2)"><td colspan="${8 + d.months.length + (approving ? 1 : 0)}" class="bold">${g.name} (${g.rows.length})</td></tr>
      ${g.rows.map((r) => html`<tr><td>${++stt}</td><td>${userCell(r.user_id)}</td><td class="small">${r.title || r.position_name || ''}</td>${d.months.map((mm) => html`<td class="num">${mScore(r, mm)}</td>`)}
        <td class="num bold">${sc(r.average)}</td><td>${rankBadge(r.baseRank, true)}</td>
        <td class="small">${(r.reasons || []).map((x) => html`<div>• ${x}</div>`)}${(r.notes || []).map((x) => html`<div class="muted">• ${x}</div>`)}${r.user_id === d.directorId ? html`<div class="muted">• Thẩm quyền đánh giá: Chủ tịch UBND phường</div>` : ''}</td>
        <td>${rankBadge(r.rank)}</td><td class="num">${r.rank ? `${r.tntt}%` : '—'}</td>
        ${approving ? html`<td class="no-print">${r.user_id !== me && r.user_id !== d.directorId && r.computedRank && r.computedRank !== 'KHT' ? html`<select data-ov="${r.user_id}"><option value="">—</option>${RANK_ORDER.slice(0, RANK_ORDER.indexOf(r.computedRank)).map((x) => html`<option value="${x}">${RANK[x][2]}</option>`)}</select>
          <input data-ovr="${r.user_id}" placeholder="Căn cứ" style="width:130px">` : ''}</td>` : ''}</tr>`)}`)}</tbody></table></div>`
    : html`<div class="card">${empty('Chưa có kết quả đánh giá tháng trong quý', 'bar-chart')}</div>`}
  ${d.rows.some((r) => r.user_id === me && r.id) && d.can.appeal ? html`<div class="card card-body mt no-print">Kết quả quý đã công khai. Nếu không đồng ý, bạn được kiến nghị đến hết ngày ${fmtDate(d.appealDeadline)}.
    <button class="btn sm ml-auto" data-act="qappeal">${icon('message', 'sm')} Kiến nghị kết quả quý</button></div>` : ''}
  ${d.appeals.length ? html`<div class="card mt no-print"><div class="card-head">${icon('message', 'sm')}<h3>Kiến nghị kết quả quý</h3></div><div class="card-body small">${d.appeals.map((x) => html`<div class="mb">
    <b>${x.user_name}</b>, ${fmtDateTime(x.created_at)} ${x.status === 'pending' ? badge('Chờ trả lời', 'orange') : badge('Đã trả lời', 'green')}<div class="pre">${x.content}</div>
    ${x.response ? html`<div><b>Trả lời (${x.responder_name}):</b> ${x.response}</div>` : ''}${x.status === 'pending' && d.can.respond && x.user_id !== me ? html`<button class="btn sm mt" data-respond="${x.id}">Trả lời</button>` : ''}</div>`)}</div></div>` : ''}
  <p class="small muted mt">Điểm tháng lấy từ phiếu đã được Giám đốc phê duyệt (↓: tháng bị hạ 01 bậc). Quyết định của Giám đốc chỉ được bằng hoặc thấp hơn kết quả tính. Kết quả quý là căn cứ chi thu nhập tăng thêm, xét thi đua, khen thưởng và đánh giá năm (Hướng dẫn Điều 8).</p>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  const reload = () => ctx.setQuery({}, { replace: true });
  on(el, 'click', '[data-act=csv]', () => download(`/api/kpi/quarter/export${qs({ year, quarter })}`));
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=close]', async () => {
    const missing = d.rows.filter((r) => (r.notes || []).length).length;
    if (!(await confirmDialog(`Chốt tổng hợp ${d.name} (${d.rows.length} người) và trình Giám đốc phê duyệt?${missing ? `\nLưu ý: ${missing} người có ghi chú (thiếu tháng/phiếu chưa duyệt).` : ''}`, { okText: 'Chốt tổng hợp' }))) return;
    try { const r = await api.post('/kpi/quarter/close', { year, quarter }); toast(`Đã chốt tổng hợp ${r.count} người`, 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=approve]', async () => {
    const overrides = $$('[data-ov]', el).filter((s) => s.value).map((s) => ({ user_id: Number(s.dataset.ov), rank: s.value, reason: ($(`[data-ovr="${s.dataset.ov}"]`, el) || {}).value || '' }));
    if (overrides.some((o) => !o.reason.trim())) { toast('Cần nêu căn cứ cho từng quyết định xếp loại khác kết quả tính', 'warning'); return; }
    if (!(await confirmDialog(`Phê duyệt kết quả xếp loại ${d.name} cho ${d.rows.length} người${overrides.length ? ` (${overrides.length} quyết định điều chỉnh)` : ''}?\nKết quả được công khai; người lao động được kiến nghị trong 03 ngày làm việc.`, { okText: 'Phê duyệt' }))) return;
    try { await api.post('/kpi/quarter/approve', { year, quarter, overrides }); toast('Đã phê duyệt kết quả quý', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=qappeal]', async () => {
    const mine = d.rows.find((r) => r.user_id === me && r.id);
    const content = await promptDialog({ title: `Kiến nghị kết quả ${d.name}`, label: 'Nội dung kiến nghị', multiline: true, required: true, okText: 'Gửi kiến nghị' });
    if (content) { try { await api.post(`/kpi/quarter/results/${mine.id}/appeals`, { content }); toast('Đã gửi kiến nghị', 'success'); reload(); } catch (err) { toastError(err); } }
  });
  on(el, 'click', '[data-respond]', (e, b) => respondAppeal(b.dataset.respond, reload));
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    d.can.reopen ? { label: 'Mở lại tổng hợp (hủy chốt)', icon: 'undo', onClick: async () => {
      const reason = await promptDialog({ title: 'Mở lại tổng hợp quý', label: 'Lý do', required: true, multiline: true });
      if (reason) { try { await api.post('/kpi/quarter/reopen', { year, quarter, reason }); reload(); } catch (err) { toastError(err); } }
    } } : null,
    d.can.revoke ? { label: 'Thu hồi phê duyệt kết quả quý', icon: 'undo', danger: true, onClick: async () => {
      const reason = await promptDialog({ title: 'Thu hồi phê duyệt kết quả quý', label: 'Lý do', required: true, multiline: true, okText: 'Thu hồi' });
      if (reason) { try { await api.post('/kpi/quarter/reopen', { year, quarter, reason }); reload(); } catch (err) { toastError(err); } }
    } } : null,
  ]));
}

// ================================================================== Đánh giá đồng nghiệp (Mẫu 2A/2B)
async function peerPage(el, ctx) {
  const [m, d] = await Promise.all([meta(), api.get(`/kpi/peer/${ctx.params.periodId}`)]);
  ctx.setTitle(`Đánh giá đồng nghiệp ${d.period.name}`);
  const done = d.targets.filter((x) => x.review && x.review.submitted_at).length;
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/kpi">Đánh giá xếp loại</a>`, title: `Đánh giá và đóng góp ý kiến đối với đồng nghiệp — ${d.period.name}`,
    sub: 'Mẫu 2A (lãnh đạo, quản lý, chuyên môn) / 2B (hỗ trợ, phục vụ): chấm nhóm I và II, kèm ý kiến đóng góp. Kết quả chỉ để tham khảo, không cộng vào điểm (Quy chế Điều 10, bước 2).',
  })}${kpiTabs('', m)}
  ${!d.enabled ? html`<div class="card card-body mb" style="border-left:4px solid #d97706">Kỳ này chưa bật lấy ý kiến đồng nghiệp.</div>` : ''}
  ${!d.open ? html`<div class="card card-body mb" style="border-left:4px solid #64748b">Kỳ đánh giá đã khóa.</div>` : ''}
  <div class="card"><div class="card-head">${icon('users', 'sm')}<h3>Đồng nghiệp có mối liên hệ trực tiếp làm việc chung (${done}/${d.targets.length} đã đánh giá)</h3></div>
    ${d.targets.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Đồng nghiệp</th><th>Phòng</th><th>Mẫu</th><th class="num">Điểm đã chấm</th><th>Ý kiến</th><th></th></tr></thead>
      <tbody>${d.targets.map((x) => html`<tr><td>${userCell(x.user_id, x.title)}</td><td class="small">${x.department_name || ''}</td><td>Mẫu ${x.peerMau}</td>
        <td class="num">${x.review ? html`<b>${sc(x.review.total)}</b>/${x.maxTotal}` : html`<span class="muted">—</span>`}</td><td class="small">${x.review && x.review.comment ? x.review.comment.slice(0, 100) : ''}</td>
        <td>${d.enabled && d.open ? html`<button class="btn sm ${x.review ? '' : 'primary'}" data-peer="${x.user_id}">${icon(x.review ? 'edit' : 'star', 'sm')} ${x.review ? 'Sửa' : 'Đánh giá'}</button>` : ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card-body">${empty('Không có đồng nghiệp cùng phòng trong kỳ này', 'users')}</div>`}</div>`);
  on(el, 'click', '[data-peer]', async (e, b) => {
    const x = d.targets.find((t) => String(t.user_id) === b.dataset.peer);
    const vals = { ...(x.review ? x.review.scores : {}), comment: x.review ? x.review.comment : '' };
    const fields = [];
    for (const g of ['I', 'II']) {
      fields.push({ type: 'section', label: `${g}. ${GROUPS[g]}`, name: `sec${g}` });
      for (const c of x.criteria.filter((k) => k.group === g)) fields.push({ name: c.key, label: `${c.no}. ${c.label} (tối đa ${c.max})`, type: 'number', min: 0, max: c.max, step: 0.5, required: true, full: true });
    }
    fields.push({ name: 'comment', label: 'Ý kiến đóng góp cụ thể của đồng nghiệp', type: 'textarea', rows: 3 });
    const r = await formModal({
      title: `Đánh giá đồng nghiệp: ${x.full_name} (Mẫu ${x.peerMau})`, size: 'lg', values: vals, fields,
      intro: x.warning ? html`<div class="small text-warning">${x.warning}</div>` : '',
      onSubmit: async (v) => {
        const scores = {}; for (const c of x.criteria) scores[c.key] = v[c.key];
        return api.put(`/kpi/peer/${d.period.id}/${x.user_id}`, { scores, comment: v.comment });
      },
    });
    if (r) { toast(`Đã lưu đánh giá: ${sc(r.total)}/${x.maxTotal} điểm`, 'success'); ctx.setQuery({}, { replace: true }); }
  });
}

// ================================================================== ĐỢT 3: so sánh kỳ, đánh giá năm, ma trận 9 ô, sản phẩm công việc chuẩn
let XMETA = null;
async function xmeta(force = false) { if (!XMETA || force) XMETA = await api.get('/kpi/ext/meta'); return XMETA; }
const yearOpts = (cur, from = 2024) => { const y = new Date().getFullYear(); const out = []; for (let i = y + 1; i >= from; i--) out.push(i); if (!out.includes(cur)) out.push(cur); return out; };
const num1 = (n) => (n === null || n === undefined || n === '' ? '—' : fmtNum(n, 2));
const ANNUAL_COLOR = { draft: 'orange', self_submitted: 'blue', reviewed: 'violet', approved: 'green' };
function orgHead() {
  return html`<div class="kx-orghead"><div>${String(store.meta.parentOrg || 'Ủy ban nhân dân phường Bình Quới').toUpperCase()}<br><b>${String(store.meta.orgName || 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới').toUpperCase()}</b><div class="kx-rule"></div></div>
    <div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b>Độc lập - Tự do - Hạnh phúc</b><div class="kx-rule wide"></div></div></div>`;
}

/** Biểu đồ cột/đường SVG (màu theo biến CSS trong m-kpi.css). */
function chartSvg(periods, series, { type = 'bar', max = 100, thresholds = [90, 75, 50] } = {}) {
  const n = periods.length;
  if (!n) return html`<div class="muted small">Chưa có kỳ nào có dữ liệu</div>`;
  const W = Math.max(640, n * 58 + 90); const H = 290; const L = 44; const R = 18; const TP = 18; const B = 46;
  const iw = W - L - R; const ih = H - TP - B;
  const x = (i) => L + ((i + 0.5) * iw) / n;
  const y = (v) => TP + ih - (Math.max(0, Math.min(max, v)) / max) * ih;
  const parts = [];
  for (const g of [0, 25, 50, 75, 100]) parts.push(`<line class="grid" x1="${L}" x2="${W - R}" y1="${y(g)}" y2="${y(g)}"/><text class="ax" x="${L - 6}" y="${y(g) + 4}" text-anchor="end">${g}</text>`);
  for (const t of thresholds) parts.push(`<line class="thr" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text class="thr-l" x="${W - R - 2}" y="${y(t) - 3}" text-anchor="end">${t}</text>`);
  const main = series[0];
  if (main) {
    if (type === 'bar') {
      const bw = Math.min(34, (iw / n) * 0.55);
      main.points.forEach((p, i) => {
        if (p.value === null) return;
        parts.push(`<rect class="bar" x="${x(i) - bw / 2}" y="${y(p.value)}" width="${bw}" height="${Math.max(0, y(0) - y(p.value))}"><title>${esc(`${p.label}: ${fmtNum(p.value, 2)}`)}</title></rect>`);
        parts.push(`<text class="val" x="${x(i)}" y="${y(p.value) - 4}" text-anchor="middle">${esc(fmtNum(p.value, 1))}</text>`);
      });
    } else {
      const pts = main.points.map((p, i) => (p.value === null ? null : `${x(i)},${y(p.value)}`)).filter(Boolean);
      if (pts.length > 1) parts.push(`<polyline class="ln s0" points="${pts.join(' ')}"/>`);
      main.points.forEach((p, i) => { if (p.value !== null) parts.push(`<circle class="dot s0" cx="${x(i)}" cy="${y(p.value)}" r="4"><title>${esc(`${p.label}: ${fmtNum(p.value, 2)}`)}</title></circle><text class="val" x="${x(i)}" y="${y(p.value) - 8}" text-anchor="middle">${esc(fmtNum(p.value, 1))}</text>`); });
    }
  }
  series.slice(1).forEach((s, k) => {
    const pts = s.points.map((p, i) => (p.value === null ? null : `${x(i)},${y(p.value)}`)).filter(Boolean);
    if (pts.length > 1) parts.push(`<polyline class="ln s${k + 1} dash" points="${pts.join(' ')}"/>`);
    s.points.forEach((p, i) => { if (p.value !== null) parts.push(`<circle class="dot s${k + 1}" cx="${x(i)}" cy="${y(p.value)}" r="3"><title>${esc(`${s.label}, ${p.label}: ${fmtNum(p.value, 2)}`)}</title></circle>`); });
  });
  periods.forEach((p, i) => parts.push(`<text class="ax" x="${x(i)}" y="${H - B + 16}" text-anchor="middle">${esc(p.label)}</text>`));
  return html`<div class="kx-chart-wrap"><svg class="kx-chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Biểu đồ điểm đánh giá theo kỳ">${raw(parts.join(''))}</svg></div>
    <div class="kx-legend">${series.map((s, k) => html`<span><i class="sw s${k}"></i>${s.label}</span>`)}<span><i class="sw thr"></i>Ngưỡng xếp loại</span></div>`;
}

// ------------------------------------------------------------------ /kpi/compare
/** Máy chủ không trả bình quân phòng/toàn Ban (value null, suppressed) cho người ngoài nhóm khi nhóm có dưới 5 người có điểm trong kỳ. */
const SMALL_GROUP_NOTE = 'Nhóm dưới 5 người: không hiện bình quân';
async function comparePage(el, ctx) {
  loadCss('/css/m-kpi.css');
  ctx.setTitle('So sánh kết quả giữa các kỳ');
  const [m, xm] = await Promise.all([meta(), xmeta()]);
  const q = ctx.query;
  const p = xm.perms;
  const canOrg = p.viewAll; const canDept = p.viewAll || (p.managedDeptIds || []).length > 0;
  const y = new Date().getFullYear();
  const params = { scope: q.scope || 'user', kind: q.kind || 'month', from_year: q.from_year || y, to_year: q.to_year || y, user_id: q.user_id || '', dept_id: q.dept_id || '' };
  if (params.scope === 'org' && !canOrg) params.scope = 'user';
  if (params.scope === 'dept' && !canDept) params.scope = 'user';
  if (params.scope === 'dept' && !params.dept_id) params.dept_id = String((p.managedDeptIds || [])[0] || store.me.department_id || '');
  let d = null; let err = null;
  try { d = await api.get('/kpi/compare', params); } catch (e) { err = e.message; }
  const type = q.chart === 'line' ? 'line' : 'bar';
  const depts = store.depts.filter((x) => p.viewAll || (p.managedDeptIds || []).includes(x.id));
  el.innerHTML = String(html`${pageHead({
    title: 'So sánh kết quả đánh giá giữa các kỳ', sub: 'Điểm chính thức các tháng đã phê duyệt; điểm quý là bình quân 03 tháng (Hướng dẫn Điều 7). Xu hướng tính theo đường hồi quy qua các kỳ.',
    actions: d ? html`<button class="btn" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button>` : '',
  })}${kpiTabs('compare', m)}
  <div class="filters">
    <div class="btn-group">${[['user', 'Cá nhân', true], ['dept', 'Phòng', canDept], ['org', 'Toàn Ban', canOrg]].filter((x) => x[2]).map(([k, l]) => html`<button class="btn sm ${params.scope === k ? 'active' : ''}" data-scope="${k}">${l}</button>`)}</div>
    ${params.scope === 'user' && canDept ? html`<div data-userpick style="min-width:240px"></div>` : ''}
    ${params.scope === 'dept' ? html`<select data-f="dept_id" aria-label="Phòng">${depts.map((x) => html`<option value="${x.id}" ${String(x.id) === String(params.dept_id) ? raw('selected') : ''}>${x.name}</option>`)}</select>` : ''}
    <select data-f="kind" aria-label="Loại kỳ"><option value="month" ${params.kind === 'month' ? raw('selected') : ''}>Theo tháng</option><option value="quarter" ${params.kind === 'quarter' ? raw('selected') : ''}>Theo quý</option></select>
    <label class="small muted">Từ năm <select data-f="from_year">${yearOpts(Number(params.from_year)).map((v) => html`<option ${String(v) === String(params.from_year) ? raw('selected') : ''}>${v}</option>`)}</select></label>
    <label class="small muted">đến năm <select data-f="to_year">${yearOpts(Number(params.to_year)).map((v) => html`<option ${String(v) === String(params.to_year) ? raw('selected') : ''}>${v}</option>`)}</select></label>
    <div class="btn-group ml-auto"><button class="btn sm ${type === 'bar' ? 'active' : ''}" data-chart="bar">${icon('bar-chart', 'sm')} Cột</button><button class="btn sm ${type === 'line' ? 'active' : ''}" data-chart="line">${icon('activity', 'sm')} Đường</button></div>
  </div>
  ${err ? html`<div class="card card-body text-danger">${err}</div>` : html`
  <div class="card mb"><div class="card-head">${icon('bar-chart', 'sm')}<h3>${d.subject.label}: ${d.kind === 'month' ? 'điểm theo tháng' : 'điểm bình quân theo quý'}</h3>
    <div class="actions small">${d.trend.direction !== 'none' ? badge(d.trend.direction === 'up' ? 'Xu hướng tăng' : d.trend.direction === 'down' ? 'Xu hướng giảm' : 'Ổn định', d.trend.direction === 'up' ? 'green' : d.trend.direction === 'down' ? 'red' : 'blue') : ''}</div></div>
    <div class="card-body">${chartSvg(d.periods, d.series, { type })}<div class="small muted mt">${d.trend.label}</div>
      ${d.series.some((s) => s.points.some((pt) => pt.suppressed)) ? html`<div class="small muted">${SMALL_GROUP_NOTE}</div>` : ''}</div></div>
  <div class="card mb"><div class="card-head">${icon('list', 'sm')}<h3>Số liệu theo kỳ</h3></div>
    ${d.periods.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Kỳ</th><th class="num">${d.series[0].label}</th><th class="num">Thay đổi</th>
      ${d.scope === 'user' ? html`<th>Xếp loại</th>` : html`<th class="num">Số người</th>${RANK_ORDER.slice().reverse().map((rk) => html`<th class="num">${RANK[rk][2]}</th>`)}`}
      ${d.series.slice(1).map((s) => html`<th class="num">${s.label}</th>`)}</tr></thead>
      <tbody>${d.series[0].points.map((pt, i) => html`<tr><td class="bold">${d.periods[i].long}</td><td class="num bold">${num1(pt.value)}</td>
        <td class="num ${pt.delta > 0 ? 'text-success' : pt.delta < 0 ? 'text-danger' : ''}">${pt.delta === null ? '—' : `${pt.delta > 0 ? '+' : ''}${fmtNum(pt.delta, 2)}`}</td>
        ${d.scope === 'user' ? html`<td>${rankBadge(pt.rank, true)}</td>` : html`<td class="num">${pt.n}</td>${RANK_ORDER.slice().reverse().map((rk) => html`<td class="num">${pt.ranks[rk] || ''}</td>`)}`}
        ${d.series.slice(1).map((s) => html`<td class="num">${s.points[i].suppressed ? html`<span class="muted" title="${SMALL_GROUP_NOTE}">—</span>` : num1(s.points[i].value)}</td>`)}</tr>`)}</tbody></table></div>`
    : html`<div class="card-body">${empty('Chưa có kết quả đã phê duyệt trong khoảng thời gian này', 'bar-chart')}</div>`}</div>
  ${d.members ? html`<div class="card"><div class="card-head">${icon('users', 'sm')}<h3>Theo từng người (${d.members.length})</h3><div class="actions"><input type="search" data-msearch placeholder="Tìm họ tên…" style="min-width:200px"></div></div>
    ${d.members.length ? html`<div class="table-wrap" style="border:0;max-height:520px"><table class="table"><thead><tr><th>Họ và tên</th>${d.periods.map((pp) => html`<th class="num">${pp.label}</th>`)}<th class="num">Bình quân</th><th>Xu hướng</th></tr></thead>
      <tbody>${d.members.map((mm) => html`<tr data-mrow="${unaccent(mm.full_name)}"><td><a href="#/kpi/compare${qs({ scope: 'user', user_id: mm.user_id, kind: d.kind, from_year: d.from_year, to_year: d.to_year })}">${mm.full_name}</a></td>
        ${mm.values.map((v, i) => html`<td class="num">${v === null ? html`<span class="muted">—</span>` : html`<span title="${RANK[mm.ranks[i]] ? RANK[mm.ranks[i]][0] : ''}">${fmtNum(v, 2)}</span>`}</td>`)}
        <td class="num bold">${num1(mm.average)}</td><td>${mm.trend === 'up' ? badge('Tăng', 'green') : mm.trend === 'down' ? badge('Giảm', 'red') : mm.trend === 'flat' ? badge('Ổn định', 'blue') : html`<span class="muted small">—</span>`}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card-body">${empty('Chưa có dữ liệu')}</div>`}</div>` : ''}`}`);
  const set = (patch) => ctx.setQuery(patch, { replace: true });
  on(el, 'click', '[data-scope]', (e, b) => set({ scope: b.dataset.scope }));
  on(el, 'click', '[data-chart]', (e, b) => set({ chart: b.dataset.chart }));
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => set({ [i.dataset.f]: i.value })));
  const up = $('[data-userpick]', el);
  if (up) {
    const pk = userPicker(up, { value: params.user_id || store.me.id, placeholder: 'Chọn người…', filter: (u) => p.viewAll || u.id === store.me.id || (p.managedDeptIds || []).includes(u.department_id) });
    up.addEventListener('change', () => { const v = pk.getValue(); if (v) set({ user_id: v }); });
  }
  const ms = $('[data-msearch]', el);
  if (ms) ms.addEventListener('input', debounce(() => { const s = unaccent(ms.value.trim()); $$('[data-mrow]', el).forEach((tr) => { tr.hidden = !!s && !tr.dataset.mrow.includes(s); }); }, 200));
  on(el, 'click', '[data-act=xlsx]', () => download(`/api/kpi/compare${qs({ ...params, format: 'xlsx' })}`));
}

// ------------------------------------------------------------------ Cấu hình (Phòng HCTH)
async function openExtConfig() {
  const xm = await xmeta(true);
  const c = xm.config;
  const r = await formModal({
    title: 'Cấu hình đánh giá năm, ma trận 9 ô, quy đổi sản phẩm công việc', size: 'lg',
    intro: html`<div class="small muted">Giá trị mặc định theo căn cứ ghi bên dưới; quy định pháp luật có thể thay đổi, Phòng HCTH rà soát trước khi áp dụng.</div>`,
    values: {
      a_htxs: c.annual.thresholds.HTXS, a_htt: c.annual.thresholds.HTT, a_ht: c.annual.thresholds.HT, a_basis: c.annual.basis, a_kht: !!c.annual.noHtxsIfQuarterKht, a_disc: !!c.annual.disciplineKht,
      a_cap: c.annual.htxsCapPercent, a_capbase: c.annual.capBase, m_high: c.matrix.perfHigh, m_mid: c.matrix.perfMid,
      p_wp: c.product.weights.progress, p_wr: c.product.weights.result, p_kpi: c.product.kpiMax, p_gen: c.product.generalMax, p_bi: c.product.bonusPerItemPct, p_bc: c.product.bonusCapPct, p_bp: c.product.bonusCapPoints,
      p_htxs: c.product.thresholds.HTXS, p_htt: c.product.thresholds.HTT, p_ht: c.product.thresholds.HT, p_ex: c.product.exceedMinPct, p_late: c.product.lateMaxPctForHT, p_std: c.product.defaultStdPoints, p_diff: c.product.defaultDifficulty,
      p_lv: c.product.progressByLate.map((x) => `${x.max === null ? '' : x.max}:${x.pct}`).join('; '),
    },
    fields: [
      { type: 'section', label: 'Xếp loại chất lượng năm' },
      { name: 'a_htxs', label: 'Hoàn thành xuất sắc từ (điểm)', type: 'number', min: 0, max: 100, step: 0.5, required: true },
      { name: 'a_htt', label: 'Hoàn thành tốt từ (điểm)', type: 'number', min: 0, max: 100, step: 0.5, required: true },
      { name: 'a_ht', label: 'Hoàn thành nhiệm vụ từ (điểm)', type: 'number', min: 0, max: 100, step: 0.5, required: true },
      { name: 'a_basis', label: 'Điểm năm tính theo', type: 'select', required: true, options: [{ value: 'quarters', label: 'Bình quân điểm các quý' }, { value: 'months', label: 'Bình quân điểm các tháng' }] },
      { name: 'a_kht', label: 'Quý không hoàn thành', type: 'checkbox', checkLabel: 'Có quý KHTNV thì không xếp loại HTXSNV cả năm' },
      { name: 'a_disc', label: 'Kỷ luật', type: 'checkbox', checkLabel: 'Bị kỷ luật trong năm thì xếp loại KHTNV' },
      { name: 'a_cap', label: 'Tỷ lệ tối đa HTXSNV (%)', type: 'number', min: 0, max: 100, required: true },
      { name: 'a_capbase', label: 'Tỷ lệ tính trên', type: 'select', required: true, options: [{ value: 'HTT_UP', label: 'Số xếp loại HTTNV trở lên' }, { value: 'HTT', label: 'Số xếp loại HTTNV' }] },
      { type: 'html', html: html`<div class="small muted">${xm.notes['annual.thresholds']} ${xm.notes['annual.htxsCapPercent']}</div>` },
      { type: 'section', label: 'Ma trận 9 ô: trục hiệu suất' },
      { name: 'm_high', label: 'Hiệu suất cao từ (điểm)', type: 'number', min: 0, max: 100, step: 0.5, required: true },
      { name: 'm_mid', label: 'Hiệu suất trung bình từ (điểm)', type: 'number', min: 0, max: 100, step: 0.5, required: true },
      { type: 'section', label: 'Quy đổi sản phẩm công việc (Phụ lục 4 HD 06-HD/BTCTU)' },
      { name: 'p_wp', label: 'Tỷ trọng tiến độ (%)', type: 'number', min: 0, max: 100, required: true }, { name: 'p_wr', label: 'Tỷ trọng kết quả (%)', type: 'number', min: 0, max: 100, required: true },
      { name: 'p_lv', label: 'Bảng tiến độ theo số ngày làm việc chậm (số ngày tối đa:tỷ lệ %; mức cuối để trống số ngày)', full: true, required: true, help: 'Mặc định 0:100; 3:80; 5:60; :0 (đúng hạn 100%, chậm 1 đến 3 ngày 80%, 4 đến 5 ngày 60%, trên 5 ngày 0%)' },
      { name: 'p_kpi', label: 'Điểm KPI tối đa', type: 'number', min: 1, max: 100, required: true }, { name: 'p_gen', label: 'Điểm tiêu chuẩn chung tối đa', type: 'number', min: 0, max: 100, required: true },
      { name: 'p_bi', label: 'Điểm thưởng mỗi việc nổi trội (% điểm KPI của việc)', type: 'number', min: 0, max: 100, required: true },
      { name: 'p_bc', label: 'Trần điểm thưởng (% điểm KPI tối đa)', type: 'number', min: 0, max: 100, required: true }, { name: 'p_bp', label: 'Trần điểm thưởng (điểm)', type: 'number', min: 0, max: 100, required: true },
      { name: 'p_htxs', label: 'HTXSNV từ (điểm)', type: 'number', min: 0, max: 100, required: true }, { name: 'p_htt', label: 'HTTNV từ (điểm)', type: 'number', min: 0, max: 100, required: true },
      { name: 'p_ht', label: 'HTNV từ (điểm)', type: 'number', min: 0, max: 100, required: true }, { name: 'p_ex', label: 'Tỷ lệ việc vượt mức tối thiểu để HTXSNV (%)', type: 'number', min: 0, max: 100, required: true },
      { name: 'p_late', label: 'Tỷ lệ việc chậm tiến độ tối đa để HTNV (%)', type: 'number', min: 0, max: 100, required: true },
      { name: 'p_std', label: 'Điểm chuẩn mặc định khi lấy từ công việc', type: 'number', min: 0, max: 1000, required: true }, { name: 'p_diff', label: 'Hệ số độ khó mặc định (%)', type: 'number', min: 1, max: 1000, required: true },
      { type: 'html', html: html`<div class="small muted">${xm.notes.product}</div>` },
    ],
    onSubmit: async (v) => {
      const lv = String(v.p_lv).split(/[;\n]+/).map((s) => s.trim()).filter(Boolean).map((s) => { const [a, b] = s.split(':'); return { max: a === undefined || a.trim() === '' ? null : Number(a), pct: Number(b) }; });
      return api.put('/kpi/ext/config', {
        annual: { thresholds: { HTXS: v.a_htxs, HTT: v.a_htt, HT: v.a_ht }, basis: v.a_basis, noHtxsIfQuarterKht: v.a_kht, disciplineKht: v.a_disc, htxsCapPercent: v.a_cap, capBase: v.a_capbase },
        matrix: { perfHigh: v.m_high, perfMid: v.m_mid },
        product: { weights: { progress: v.p_wp, result: v.p_wr }, progressByLate: lv, kpiMax: v.p_kpi, generalMax: v.p_gen, bonusPerItemPct: v.p_bi, bonusCapPct: v.p_bc, bonusCapPoints: v.p_bp,
          thresholds: { HTXS: v.p_htxs, HTT: v.p_htt, HT: v.p_ht }, exceedMinPct: v.p_ex, lateMaxPctForHT: v.p_late, defaultStdPoints: v.p_std, defaultDifficulty: v.p_diff },
      });
    },
  });
  if (r) { XMETA = null; toast('Đã lưu cấu hình', 'success'); }
  return r;
}


// ------------------------------------------------------------------ /kpi/annual
async function annualPage(el, ctx) {
  loadCss('/css/m-kpi.css');
  const [m, xm] = await Promise.all([meta(), xmeta()]);
  const q = ctx.query;
  const year = Number(q.year) || new Date().getFullYear();
  ctx.setTitle(`Đánh giá, xếp loại năm ${year}`);
  const d = await api.get('/kpi/annual', { year, dept_id: q.dept_id, status: q.status });
  if (q.mine === '1' && d.mine) { ctx.navigate(`/kpi/annual/${d.mine.id}`); return; }
  const text = unaccent(q.q || '').trim();
  const rows = d.rows.filter((r) => !text || unaccent(`${r.full_name} ${r.department_name || ''}`).includes(text));
  const size = 50; const page = Math.max(1, Number(q.page) || 1);
  const pageRows = rows.slice((page - 1) * size, page * size);
  const qScore = (r, n) => { const it = (r.quarters || []).find((k) => k.quarter === n); return it && it.score !== null ? fmtNum(it.score, 2) : '—'; };
  const depts = [...new Map(d.rows.map((r) => [r.department_id, r.department_name])).entries()];
  const reviewedCount = d.rows.filter((r) => r.status === 'reviewed' && r.actions.approve).length;
  el.innerHTML = String(html`${pageHead({
    title: `Đánh giá, xếp loại chất lượng năm ${year}`,
    sub: 'Tổng hợp từ kết quả các quý (Hướng dẫn Điều 8 QĐ 09); phiếu đánh giá năm: cá nhân tự đánh giá, lãnh đạo trực tiếp nhận xét, Giám đốc phê duyệt (Nghị định 90/2020/NĐ-CP, sửa đổi bởi Nghị định 48/2023/NĐ-CP)',
    actions: html`${d.mine ? html`<a class="btn primary" href="#/kpi/annual/${d.mine.id}">${icon('edit', 'sm')} Phiếu của tôi</a>` : ''}
      ${d.can.generate ? html`<button class="btn" data-act="gen">${icon('plus', 'sm')} ${d.generated ? 'Bổ sung phiếu, tính lại' : 'Lập phiếu đánh giá năm'}</button>` : ''}
      ${d.can.bulkApprove && reviewedCount ? html`<button class="btn success" data-act="bulk">${icon('user-check', 'sm')} Phê duyệt theo đề xuất (${reviewedCount})</button>` : ''}
      ${d.can.export ? html`<button class="btn" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button>` : ''}
      <button class="btn" data-act="print">${icon('printer', 'sm')} In danh sách</button>
      ${xm.perms.manage ? html`<button class="btn ghost" data-act="cfg" title="Cấu hình ngưỡng, tỷ lệ">${icon('settings', 'sm')}</button>` : ''}`,
  })}${kpiTabs('annual', m)}
  <div class="filters no-print">
    <select data-f="year" aria-label="Năm">${yearOpts(year).map((v) => html`<option ${v === year ? raw('selected') : ''}>${v}</option>`)}</select>
    <input type="search" data-f="q" placeholder="Tìm họ tên, phòng…" value="${q.q || ''}">
    <select data-f="dept_id"><option value="">Tất cả phòng</option>${depts.map(([id, name]) => html`<option value="${id}" ${String(id) === String(q.dept_id || '') ? raw('selected') : ''}>${name || 'Chưa phân phòng'}</option>`)}</select>
    <select data-f="status"><option value="">Mọi trạng thái</option>${Object.entries(d.statuses).map(([k, l]) => html`<option value="${k}" ${q.status === k ? raw('selected') : ''}>${l}</option>`)}</select>
    <span class="ml-auto small muted">${rows.length} phiếu</span></div>
  ${!d.generated ? html`<div class="card card-body mb no-print">${icon('alert', 'sm')} Chưa lập phiếu đánh giá năm ${year}. ${d.can.generate ? 'Bấm “Lập phiếu đánh giá năm” để tạo phiếu cho toàn bộ viên chức, người lao động và tính điểm từ kết quả các quý.' : 'Phòng HCTH sẽ lập phiếu khi đến kỳ đánh giá năm.'}</div>` : ''}
  <div class="grid c4 mb no-print">${['HTXS', 'HTT', 'HT', 'KHT'].map((r) => html`<div class="card stat tone-${{ HTXS: 'green', HTT: 'blue', HT: 'orange', KHT: 'red' }[r]}"><div><div class="val">${d.counts[r] || 0}</div><div class="lbl">${RANK[r][0]}</div></div></div>`)}</div>
  ${d.cap ? html`<div class="card card-body mb small no-print ${d.cap.exceeded ? 'kx-warn' : ''}">${icon(d.cap.exceeded ? 'alert' : 'check', 'sm')} Tỷ lệ Hoàn thành xuất sắc nhiệm vụ (không tính Giám đốc): <b>${d.cap.htxs}</b> người; tối đa ${d.cap.percent}% của ${d.cap.base} người ${d.cap.basis === 'HTT' ? 'xếp loại HTTNV' : 'từ HTTNV trở lên'} là <b>${d.cap.cap}</b> người.
    ${d.cap.exceeded ? html`<b class="text-danger">Vượt tỷ lệ</b>, đề nghị Giám đốc xem xét trước khi phê duyệt.` : 'Trong giới hạn.'} <span class="muted">(Theo mức đề xuất mới nhất; cấu hình được.)</span></div>` : ''}
  <div class="print-only">${orgHead()}<h3 class="kx-doc-title">DANH SÁCH XẾP LOẠI CHẤT LƯỢNG VIÊN CHỨC, NGƯỜI LAO ĐỘNG NĂM ${year}</h3></div>
  ${rows.length ? html`<div class="table-wrap"><table class="table kx-print-table"><thead><tr><th>STT</th><th>Họ và tên</th><th>Phòng</th>${[1, 2, 3, 4].map((n) => html`<th class="num">Quý ${ROMAN[n]}</th>`)}
    <th class="num">Điểm năm</th><th>Theo tính toán</th><th>Tự xếp loại</th><th>Lãnh đạo đề xuất</th><th>Xếp loại năm</th><th class="no-print">Trạng thái</th></tr></thead>
    <tbody>${pageRows.map((r, i) => html`<tr class="clickable" data-an="${r.id}"><td>${(page - 1) * size + i + 1}</td><td>${userCell(r.user_id, r.title || r.position_name)}</td><td class="small">${r.department_name || ''}</td>
      ${[1, 2, 3, 4].map((n) => html`<td class="num">${qScore(r, n)}</td>`)}<td class="num bold">${num1(r.score)}</td>
      <td>${rankBadge(r.computed_rank, true)}${(r.reasons || []).length ? html`<div class="small muted" title="${(r.reasons || []).join('; ')}">có điều chỉnh</div>` : ''}</td>
      <td>${rankBadge(r.self_rank, true)}</td><td>${rankBadge(r.leader_rank, true)}</td><td>${r.final_rank ? rankBadge(r.final_rank) : html`<span class="muted small">Chưa phê duyệt</span>`}</td>
      <td class="no-print">${badge(d.statuses[r.status] || r.status, ANNUAL_COLOR[r.status] || 'gray')}</td></tr>`)}</tbody></table></div>
    ${rows.length > size ? html`<div class="no-print">${pager({ page, size, total: rows.length })}</div>` : ''}`
    : html`<div class="card">${empty(d.generated ? 'Không có phiếu phù hợp' : 'Chưa có phiếu đánh giá năm', 'award')}</div>`}
  <div class="print-only kx-sign"><div></div><div><i>Bình Quới, ngày …… tháng …… năm ……</i><br><b>GIÁM ĐỐC</b><div class="kx-sign-space"></div></div></div>
  <p class="small muted mt no-print">Điểm năm bằng bình quân điểm các quý có kết quả; điều chỉnh theo kỷ luật và quý không hoàn thành nhiệm vụ (cấu hình được). Giám đốc phê duyệt kết quả cuối cùng; xếp loại Giám đốc do Chủ tịch UBND phường quyết định.</p>`);
  const set = (patch) => ctx.setQuery({ page: '', ...patch }, { replace: true });
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => set({ [i.dataset.f]: i.value })));
  on(el, 'click', '[data-page]', (e, b) => set({ page: b.dataset.page }));
  on(el, 'click', '[data-an]', (e, t) => ctx.navigate(`/kpi/annual/${t.dataset.an}`));
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=xlsx]', () => download(`/api/kpi/annual/export${qs({ year, dept_id: q.dept_id, status: q.status, format: 'xlsx' })}`));
  on(el, 'click', '[data-act=cfg]', async () => { if (await openExtConfig()) set({}); });
  on(el, 'click', '[data-act=gen]', async () => {
    if (!(await confirmDialog(`Lập phiếu đánh giá năm ${year} cho viên chức, người lao động chưa có phiếu và tính lại điểm từ kết quả các quý (các phiếu chưa phê duyệt)?`, { okText: 'Lập phiếu' }))) return;
    try { const r = await api.post('/kpi/annual/generate', { year }); toast(`Đã tạo ${r.created} phiếu, tính lại ${r.updated} phiếu`, 'success'); set({}); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=bulk]', async () => {
    if (!(await confirmDialog(`Phê duyệt ${reviewedCount} phiếu đã có nhận xét theo mức lãnh đạo trực tiếp đề xuất?`, { okText: 'Phê duyệt' }))) return;
    try { const r = await api.post('/kpi/annual/bulk-approve', { year }); toast(`Đã phê duyệt ${r.approved} phiếu${r.skipped ? `, bỏ qua ${r.skipped}` : ''}`, 'success'); set({}); } catch (err) { toastError(err); }
  });
}

// ------------------------------------------------------------------ /kpi/annual/:id
async function annualDetailPage(el, ctx) {
  loadCss('/css/m-kpi.css');
  const [m, xm, d] = await Promise.all([meta(), xmeta(), api.get(`/kpi/annual/${ctx.params.id}`)]);
  const a = d.annual; const ac = d.actions; const u = d.user || {};
  ctx.setTitle(`Phiếu đánh giá năm ${a.year}: ${a.full_name}`);
  const reload = () => ctx.navigate(`/kpi/annual/${a.id}`);
  const rankSel = (name, cur) => html`<select name="${name}"><option value="">Chọn mức xếp loại</option>${RANK_ORDER.slice().reverse().map((r) => html`<option value="${r}" ${cur === r ? raw('selected') : ''}>${RANK[r][0]}</option>`)}</select>`;
  const stepNames = ['Cá nhân tự đánh giá', a.is_director ? 'Phòng HCTH tổng hợp' : 'Lãnh đạo trực tiếp nhận xét', a.is_director ? 'Ghi nhận kết quả (Chủ tịch UBND phường)' : 'Giám đốc phê duyệt'];
  const stepIdx = { draft: 0, self_submitted: 1, reviewed: 2, approved: 3 }[a.status];
  const qRow = (n) => (a.quarters || []).find((k) => k.quarter === n);
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/kpi">Đánh giá xếp loại</a> › <a href="#/kpi/annual?year=${a.year}">Đánh giá năm ${a.year}</a>`,
    title: `Phiếu đánh giá, xếp loại chất lượng năm ${a.year}`, sub: html`${a.full_name}${a.department_name ? `, ${a.department_name}` : ''} ${badge(d.statuses[a.status], ANNUAL_COLOR[a.status])}`,
    actions: html`<button class="btn" data-act="print">${icon('printer', 'sm')} In phiếu</button>${ac.revoke ? html`<button class="btn ghost" data-act="revoke">${icon('undo', 'sm')} Thu hồi phê duyệt</button>` : ''}`,
  })}${kpiTabs('annual', m)}
  <div class="steps mb">${stepNames.map((n, i) => html`<div class="step ${i < stepIdx ? 'done' : i === stepIdx ? (a.return_note ? 'rejected' : 'current') : ''}"><span class="n">${i + 1}</span>${n}</div>`)}</div>
  ${a.return_note && a.status !== 'approved' ? html`<div class="card card-body mb kx-warn">${icon('alert', 'sm')} <b>Phiếu bị trả lại</b> (${d.people.returned_by}): ${a.return_note}</div>` : ''}
  ${d.authorityNote ? html`<div class="card card-body mb small">${d.authorityNote}</div>` : ''}
  <div class="grid side"><div class="stack">
    <div class="card"><div class="card-head">${icon('bar-chart', 'sm')}<h3>Kết quả các quý, tháng trong năm</h3>${a.status !== 'approved' && (ac.role.owner || xm.perms.manage) ? html`<div class="actions"><button class="btn sm ghost" data-act="recompute">${icon('refresh', 'sm')} Tính lại</button></div>` : ''}</div>
      <div class="card-body"><div class="table-wrap"><table class="table"><thead><tr><th>Kỳ</th><th class="num">Điểm</th><th>Xếp loại</th><th>Tình trạng</th></tr></thead><tbody>
        ${[1, 2, 3, 4].map((n) => { const it = qRow(n); return html`<tr><td class="bold">Quý ${ROMAN[n]}</td><td class="num">${it ? num1(it.score) : '—'}</td><td>${it ? rankBadge(it.rank, true) : html`<span class="muted">—</span>`}</td>
          <td class="small">${!it ? 'Chưa có kết quả' : it.status === 'approved' ? 'Giám đốc đã phê duyệt' : it.status === 'closed' ? 'Đã chốt, chờ phê duyệt' : 'Tạm tính từ các tháng'}${it && it.discipline ? ', có kỷ luật' : ''}</td></tr>`; })}
      </tbody></table></div>
      <div class="small muted mt">Tháng đã phê duyệt: ${(a.months || []).length ? (a.months || []).slice().sort((x1, x2) => x1.month - x2.month).map((x1) => `T${pad(x1.month)}: ${fmtNum(x1.score, 2)}`).join(', ') : 'chưa có'}</div>
      <div class="detail-grid mt"><div class="k">Điểm bình quân năm</div><div><b class="kx-big">${num1(a.score)}</b> <span class="small muted">${a.basis === 'months' ? '(bình quân các tháng)' : a.basis === 'quarters' ? '(bình quân các quý)' : ''}</span></div>
        <div class="k">Xếp loại theo điểm</div><div>${rankBadge(a.base_rank)}</div>
        <div class="k">Xếp loại theo tính toán</div><div>${rankBadge(a.computed_rank)}${(a.reasons || []).map((x1) => html`<div class="small">${x1}</div>`)}</div>
        ${(a.notes || []).length ? html`<div class="k">Ghi chú</div><div class="small muted">${(a.notes || []).map((x1) => html`<div>${x1}</div>`)}</div>` : ''}</div></div></div>
    <div class="card"><div class="card-head">${icon('user', 'sm')}<h3>I. Cá nhân tự đánh giá</h3></div><div class="card-body">
      ${ac.self ? html`<form data-self><label class="lbl">Báo cáo tự đánh giá kết quả công tác năm (chính trị tư tưởng, đạo đức, lối sống, ý thức tổ chức kỷ luật; kết quả thực hiện nhiệm vụ; ưu điểm, hạn chế)</label>
        <textarea name="self_report" rows="10">${a.self_report || ''}</textarea>
        <div class="row wrap mt"><label class="lbl" style="margin:0">Tự xếp loại</label>${rankSel('self_rank', a.self_rank || a.computed_rank)}
          <button type="button" class="btn" data-act="self-save">${icon('check', 'sm')} Lưu nháp</button><button type="button" class="btn primary" data-act="self-submit">${icon('send', 'sm')} Nộp phiếu</button></div></form>`
    : html`${a.self_report ? html`<div class="pre">${a.self_report}</div>` : html`<div class="muted small">Chưa có báo cáo tự đánh giá</div>`}
        <div class="mt">Tự xếp loại: ${rankBadge(a.self_rank)} ${a.self_submitted_at ? html`<span class="small muted">nộp ${fmtDateTime(a.self_submitted_at)}</span>` : ''}</div>`}</div></div>
    ${!a.is_director ? html`<div class="card"><div class="card-head">${icon('user-check', 'sm')}<h3>II. Ý kiến nhận xét của lãnh đạo trực tiếp</h3></div><div class="card-body">
      ${ac.review ? html`<form data-review><textarea name="leader_comment" rows="6" placeholder="Nhận xét ưu điểm, hạn chế, đề xuất mức xếp loại">${a.leader_comment || ''}</textarea>
        <div class="row wrap mt"><label class="lbl" style="margin:0">Đề xuất xếp loại</label>${rankSel('leader_rank', a.leader_rank || a.self_rank || a.computed_rank)}
          <button type="button" class="btn primary" data-act="review">${icon('send', 'sm')} Gửi nhận xét, trình Giám đốc</button>${ac.return ? html`<button type="button" class="btn warning" data-act="return">${icon('undo', 'sm')} Trả lại</button>` : ''}</div></form>`
    : html`${a.leader_comment ? html`<div class="pre">${a.leader_comment}</div><div class="mt">Đề xuất: ${rankBadge(a.leader_rank)} <span class="small muted">${d.people.leader}${a.leader_reviewed_at ? `, ${fmtDateTime(a.leader_reviewed_at)}` : ''}</span></div>` : html`<div class="muted small">Chưa có nhận xét${d.leaders.length ? ` (lãnh đạo trực tiếp: ${d.leaders.map((x1) => x1.full_name).join(', ')})` : ''}</div>`}`}</div></div>` : ''}
    <div class="card"><div class="card-head">${icon('award', 'sm')}<h3>III. Kết quả đánh giá, xếp loại của cấp có thẩm quyền</h3></div><div class="card-body">
      ${ac.approve ? html`<form data-approve><div class="row wrap"><label class="lbl" style="margin:0">Xếp loại chất lượng năm</label>${rankSel('final_rank', a.leader_rank || a.computed_rank)}</div>
        <textarea name="note" rows="3" class="mt" placeholder="Căn cứ (bắt buộc khi khác mức đề xuất)"></textarea>
        <div class="row wrap mt"><button type="button" class="btn success" data-act="approve">${icon('check', 'sm')} ${a.is_director ? 'Ghi nhận kết quả' : 'Phê duyệt'}</button>${ac.return && !ac.review ? html`<button type="button" class="btn warning" data-act="return">${icon('undo', 'sm')} Trả lại</button>` : ''}</div></form>`
    : a.final_rank ? html`<div class="row wrap">${rankBadge(a.final_rank)} <span class="small muted">${d.people.approver}, ${fmtDateTime(a.approved_at)}</span></div>${a.approve_note ? html`<div class="small mt">${a.approve_note}</div>` : ''}` : html`<div class="muted small">Chưa phê duyệt</div>`}</div></div>
  </div><div class="stack">
    <div class="card card-body"><div class="detail-grid"><div class="k">Họ và tên</div><div>${userCell(a.user_id)}</div><div class="k">Chức vụ</div><div>${a.title || a.position_name || ''}</div>
      <div class="k">Phòng</div><div>${a.department_name || ''}</div></div></div>
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử</h3></div><div class="card-body">${historyTimeline(d.history)}</div></div>
  </div></div></div>
  <div class="print-only kx-sheet">${orgHead()}
    <h3 class="kx-doc-title">PHIẾU ĐÁNH GIÁ VÀ PHÂN LOẠI VIÊN CHỨC, NGƯỜI LAO ĐỘNG<br>Năm ${a.year}</h3>
    <p>Họ và tên: <b>${a.full_name}</b></p><p>Chức danh, chức vụ: ${a.title || a.position_name || u.position_name || ''}</p><p>Đơn vị công tác: ${a.department_name || ''}</p>
    <p><b>I. KẾT QUẢ TỰ ĐÁNH GIÁ</b></p><div class="pre">${a.self_report || '……………………………………………………………………'}</div>
    <p>Tự xếp loại: <b>${a.self_rank ? RANK[a.self_rank][0] : '……………………'}</b></p>
    <p>Kết quả đánh giá các quý: ${[1, 2, 3, 4].map((n) => { const it = qRow(n); return `Quý ${ROMAN[n]}: ${it && it.score !== null ? fmtNum(it.score, 2) : '……'}`; }).join('; ')}. Điểm bình quân năm: <b>${num1(a.score)}</b>.</p>
    <div class="kx-sign"><div></div><div><i>Bình Quới, ngày …… tháng …… năm ……</i><br><b>NGƯỜI TỰ ĐÁNH GIÁ</b><div class="kx-sign-space"></div><b>${a.full_name}</b></div></div>
    ${!a.is_director ? html`<p><b>II. Ý KIẾN NHẬN XÉT, ĐÁNH GIÁ CỦA LÃNH ĐẠO TRỰC TIẾP</b></p><div class="pre">${a.leader_comment || '……………………………………………………………………'}</div>
    <p>Đề xuất mức xếp loại: <b>${a.leader_rank ? RANK[a.leader_rank][0] : '……………………'}</b></p>
    <div class="kx-sign"><div></div><div><i>Bình Quới, ngày …… tháng …… năm ……</i><br><b>LÃNH ĐẠO TRỰC TIẾP</b><div class="kx-sign-space"></div><b>${d.people.leader || ''}</b></div></div>` : ''}
    <p><b>III. KẾT QUẢ ĐÁNH GIÁ, XẾP LOẠI CỦA CẤP CÓ THẨM QUYỀN</b></p><p>Xếp loại chất lượng: <b>${a.final_rank ? RANK[a.final_rank][0] : '……………………'}</b></p>
    ${a.approve_note ? html`<p>${a.approve_note}</p>` : ''}
    <div class="kx-sign"><div></div><div><i>Bình Quới, ngày …… tháng …… năm ……</i><br><b>${a.is_director ? 'CHỦ TỊCH UBND PHƯỜNG BÌNH QUỚI' : 'GIÁM ĐỐC'}</b><div class="kx-sign-space"></div><b>${a.is_director ? '' : d.directorName}</b></div></div>
  </div>`);
  const fv = (sel, name) => { const f = $(sel, el); return f && f.elements[name] ? f.elements[name].value : null; };
  const act = async (fn, msg) => { try { await fn(); toast(msg, 'success'); reload(); } catch (err) { toastError(err); } };
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=self-save]', () => act(() => api.put(`/kpi/annual/${a.id}/self`, { self_report: fv('[data-self]', 'self_report'), self_rank: fv('[data-self]', 'self_rank') || null }), 'Đã lưu nháp'));
  on(el, 'click', '[data-act=self-submit]', async () => {
    if (!(await confirmDialog('Nộp phiếu tự đánh giá năm? Sau khi nộp, phiếu chuyển lãnh đạo trực tiếp nhận xét.', { okText: 'Nộp phiếu' }))) return;
    act(() => api.put(`/kpi/annual/${a.id}/self`, { self_report: fv('[data-self]', 'self_report'), self_rank: fv('[data-self]', 'self_rank') || null, submit: true }), 'Đã nộp phiếu');
  });
  on(el, 'click', '[data-act=review]', () => act(() => api.put(`/kpi/annual/${a.id}/review`, { leader_comment: fv('[data-review]', 'leader_comment'), leader_rank: fv('[data-review]', 'leader_rank') || null }), 'Đã gửi nhận xét'));
  on(el, 'click', '[data-act=approve]', async () => {
    const rk = fv('[data-approve]', 'final_rank');
    if (!rk) { toast('Chọn mức xếp loại', 'warning'); return; }
    if (!(await confirmDialog(`${a.is_director ? 'Ghi nhận' : 'Phê duyệt'} xếp loại năm ${a.year} của ${a.full_name}: ${RANK[rk][0]}?`, { okText: a.is_director ? 'Ghi nhận' : 'Phê duyệt' }))) return;
    act(() => api.post(`/kpi/annual/${a.id}/approve`, { final_rank: rk, note: fv('[data-approve]', 'note') }), 'Đã phê duyệt');
  });
  on(el, 'click', '[data-act=return]', async () => {
    const r = await formModal({ title: 'Trả lại phiếu đánh giá năm', size: 'sm', values: { to: 'draft' },
      fields: [a.status === 'reviewed' ? { name: 'to', label: 'Trả lại cho', type: 'radio', options: [{ value: 'draft', label: 'Cá nhân (tự đánh giá lại)' }, { value: 'self_submitted', label: 'Lãnh đạo trực tiếp (nhận xét lại)' }] } : null,
        { name: 'note', label: 'Lý do trả lại', type: 'textarea', rows: 3, required: true }].filter(Boolean),
      onSubmit: (v) => api.post(`/kpi/annual/${a.id}/return`, v) });
    if (r) { toast('Đã trả lại', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=revoke]', async () => {
    const note = await promptDialog({ title: 'Thu hồi phê duyệt xếp loại năm', label: 'Lý do', required: true, multiline: true, okText: 'Thu hồi' });
    if (note) act(() => api.post(`/kpi/annual/${a.id}/revoke`, { note }), 'Đã thu hồi phê duyệt');
  });
  on(el, 'click', '[data-act=recompute]', () => act(() => api.post(`/kpi/annual/${a.id}/recompute`), 'Đã tính lại điểm năm'));
}

// ------------------------------------------------------------------ /kpi/matrix
async function matrixPage(el, ctx) {
  loadCss('/css/m-kpi.css');
  ctx.setTitle('Ma trận 9 ô');
  const m = await meta();
  const q = ctx.query;
  let d;
  try { d = await api.get('/kpi/matrix', { period: q.period, dept_id: q.dept_id }); } catch (e) {
    el.innerHTML = String(html`${pageHead({ title: 'Ma trận 9 ô (hiệu suất, tiềm năng)' })}${kpiTabs('matrix', m)}<div class="card card-body">${e.message}</div>`); return;
  }
  const byId = new Map(d.people.map((p) => [p.user_id, p]));
  const missing = d.people.filter((p) => !p.box);
  const chip = (p) => html`<button class="kx-chip" data-hist="${p.user_id}" title="${p.full_name}, ${p.department_name || ''}: điểm ${p.score === null ? 'chưa có' : fmtNum(p.score, 2)}${p.potential_note ? `; ${p.potential_note}` : ''}">${p.full_name}<span>${p.score === null ? '' : fmtNum(p.score, 1)}</span></button>`;
  const cell = (c) => html`<div class="kx-cell kx-p${c.potential}-${c.perf}"><div class="kx-cell-h"><b>${c.label}</b><span class="badge gray">${c.users.length}</span></div>
    <div class="small muted">${c.hint}</div><div class="kx-chips">${c.users.map((id) => chip(byId.get(id)))}</div></div>`;
  const canRate = d.people.some((p) => p.can_rate);
  el.innerHTML = String(html`${pageHead({
    title: 'Ma trận 9 ô (hiệu suất, tiềm năng)', sub: `Hiệu suất theo điểm KPI ${d.period_label || ''} (Cao từ ${d.config.perfHigh}, Trung bình từ ${d.config.perfMid}); tiềm năng do lãnh đạo đánh giá 3 mức theo năm ${d.year}`,
    actions: canRate ? html`<button class="btn primary" data-act="rate">${icon('star', 'sm')} Đánh giá tiềm năng năm ${d.year}</button>` : '',
  })}${kpiTabs('matrix', m)}
  <div class="filters"><select data-f="period" aria-label="Kỳ">${d.periods.map((p) => html`<option value="${p.value}" ${p.value === d.period ? raw('selected') : ''}>${p.label}</option>`)}</select>
    <select data-f="dept_id" aria-label="Phòng"><option value="">Tất cả phòng được xem</option>${d.depts.map((x1) => html`<option value="${x1.id}" ${x1.id === d.dept_id ? raw('selected') : ''}>${x1.name}</option>`)}</select>
    <span class="ml-auto small muted">${d.people.length - missing.length}/${d.people.length} người đã đủ dữ liệu</span></div>
  ${d.periods.length ? '' : html`<div class="card card-body mb">${empty('Chưa có kỳ đánh giá nào có kết quả', 'grid')}</div>`}
  <div class="kx-matrix">
    <div class="kx-yaxis"><span>Cao</span><span>Tiềm năng</span><span>Thấp</span></div>
    <div class="kx-grid">${d.cells.map(cell)}</div>
    <div></div><div class="kx-xaxis"><span>Thấp</span><span>Hiệu suất</span><span>Cao</span></div>
  </div>
  ${missing.length ? html`<div class="card mt"><div class="card-head">${icon('alert', 'sm')}<h3>Chưa đủ dữ liệu (${missing.length})</h3></div><div class="card-body"><div class="kx-chips">${missing.map((p) => html`<button class="kx-chip muted" data-hist="${p.user_id}">${p.full_name}<span>${p.score === null ? 'chưa có điểm' : 'chưa đánh giá tiềm năng'}</span></button>`)}</div></div></div>` : ''}
  <p class="small muted mt">Ma trận 9 ô là công cụ quản trị nhân sự nội bộ (bồi dưỡng, quy hoạch, bố trí công việc), không thay thế kết quả xếp loại chất lượng. Bấm vào tên để xem lịch sử qua các kỳ.</p>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-hist]', async (e, b) => {
    try {
      const h = await api.get('/kpi/matrix/history', { user_id: b.dataset.hist });
      modal({ title: `Lịch sử ma trận 9 ô: ${h.full_name}`, size: 'lg', footer: html`<button class="btn" data-close>Đóng</button>`,
        body: h.items.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Kỳ</th><th class="num">Điểm</th><th>Hiệu suất</th><th>Tiềm năng</th><th>Ô</th></tr></thead><tbody>
          ${h.items.map((it) => html`<tr><td>${it.label}</td><td class="num">${num1(it.score)}</td><td>${it.perf ? d.perf[it.perf] : '—'}</td><td>${it.potential ? d.potential[it.potential] : html`<span class="muted">Chưa đánh giá</span>`}</td><td>${it.box_label ? badge(it.box_label, 'blue') : html`<span class="muted">—</span>`}</td></tr>`)}</tbody></table></div>`
          : empty('Chưa có kỳ đánh giá') });
    } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=rate]', () => {
    const list = d.people.filter((p) => p.can_rate);
    const md = modal({ title: `Đánh giá tiềm năng năm ${d.year}`, size: 'xl',
      body: html`<div class="small muted mb">Ba mức: Cao (có khả năng đảm nhận nhiệm vụ, vị trí cao hơn), Trung bình (phát triển tốt ở vị trí hiện tại), Thấp (cần bồi dưỡng thêm). Không tự đánh giá chính mình.</div>
        <div class="table-wrap" style="max-height:60vh"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng</th><th class="num">Điểm</th><th>Tiềm năng</th><th>Ghi chú</th></tr></thead><tbody>
        ${list.map((p) => html`<tr data-uid="${p.user_id}"><td>${p.full_name}</td><td class="small">${p.department_name || ''}</td><td class="num">${num1(p.score)}</td>
          <td><select data-lv><option value="">Chưa đánh giá</option>${[3, 2, 1].map((lv) => html`<option value="${lv}" ${p.potential === lv ? raw('selected') : ''}>${d.potential[lv]}</option>`)}</select></td>
          <td><input data-note value="${p.potential_note || ''}" placeholder="Nhận xét ngắn"></td></tr>`)}</tbody></table></div>`,
      footer: html`<button class="btn" data-close>Hủy</button><button class="btn primary" data-save>Lưu đánh giá</button>` });
    on(md.el, 'click', '[data-save]', async (e, btn) => {
      const items = $$('tr[data-uid]', md.el).map((tr) => ({ user_id: Number(tr.dataset.uid), level: $('[data-lv]', tr).value ? Number($('[data-lv]', tr).value) : null, note: $('[data-note]', tr).value.trim() }))
        .filter((it) => { const p = byId.get(it.user_id); return (p.potential || null) !== it.level || (p.potential_note || '') !== it.note; });
      if (!items.length) { md.close(); return; }
      btn.disabled = true;
      try { const r = await api.put('/kpi/matrix/potential', { year: d.year, items }); md.close(); toast(`Đã lưu ${r.saved} đánh giá`, 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); btn.disabled = false; }
    });
  });
}


// ------------------------------------------------------------------ /kpi/products (Phụ lục 4 HD 06-HD/BTCTU)
const SHEET_COLOR = { draft: 'orange', submitted: 'blue', confirmed: 'green' };
async function productsPage(el, ctx) {
  loadCss('/css/m-kpi.css');
  ctx.setTitle('Sản phẩm công việc chuẩn');
  const m = await meta();
  const q = ctx.query;
  const t = new Date();
  const year = Number(q.year) || t.getFullYear(); const quarter = Number(q.quarter) || Math.floor(t.getMonth() / 3) + 1;
  const d = await api.get('/kpi/products/sheets', { year, quarter, dept_id: q.dept_id });
  const text = unaccent(q.q || '').trim();
  const rows = d.rows.filter((r) => !text || unaccent(`${r.full_name} ${r.department_name || ''}`).includes(text));
  el.innerHTML = String(html`${pageHead({
    title: 'Danh mục sản phẩm công việc chuẩn và quy đổi KPI', sub: 'Phụ lục 4 HD 06-HD/BTCTU: Điểm thực hiện = Điểm chuẩn × (30% Tiến độ + 70% Kết quả); KPI = B / A × 70. Dùng cho báo cáo trên phần mềm đánh giá của Thành phố, không thay thế phiếu Mẫu 1A, 1B.',
    actions: html`${d.mine ? html`<a class="btn primary" href="#/kpi/products/${d.mine}">${icon('edit', 'sm')} Bảng của tôi</a>` : html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Lập bảng của tôi Quý ${ROMAN[quarter]}/${year}</button>`}
      <a class="btn" href="#/kpi/products/catalog">${icon('book', 'sm')} Danh mục chuẩn</a>
      ${rows.length ? html`<button class="btn" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button>` : ''}`,
  })}${kpiTabs('products', m)}
  <div class="filters"><select data-f="quarter">${[1, 2, 3, 4].map((x1) => html`<option value="${x1}" ${x1 === quarter ? raw('selected') : ''}>Quý ${ROMAN[x1]}</option>`)}</select>
    <select data-f="year">${yearOpts(year).map((v) => html`<option ${v === year ? raw('selected') : ''}>${v}</option>`)}</select>
    <input type="search" data-f="q" placeholder="Tìm họ tên, phòng…" value="${q.q || ''}">
    ${d.can.manager || d.can.viewAll ? html`<button class="btn sm" data-act="newfor">${icon('users', 'sm')} Lập bảng cho nhân sự</button>` : ''}
    <span class="ml-auto small muted">${rows.length} bảng</span></div>
  ${simpleTable([
    { label: 'Họ và tên', render: (r) => userCell(r.user_id, r.department_name) }, { label: 'Số nhiệm vụ', cls: 'num', key: 'n' },
    { label: 'A (tối đa)', cls: 'num', render: (r) => num1(r.A) }, { label: 'B (thực tế)', cls: 'num', render: (r) => num1(r.B) },
    { label: 'KPI', cls: 'num', render: (r) => html`<b>${num1(r.kpi)}</b>` }, { label: 'Thưởng', cls: 'num', render: (r) => num1(r.bonus) },
    { label: 'Tổng điểm', cls: 'num', render: (r) => num1(r.total) }, { label: 'Vượt yêu cầu', cls: 'num', key: 'exceedCount' },
    { label: 'Mức tham khảo', render: (r) => rankBadge(r.rank, true) }, { label: 'Trạng thái', render: (r) => badge(d.statuses[r.status], SHEET_COLOR[r.status]) },
  ], rows, { onRowAttr: (r) => `class="clickable" data-sheet="${r.id}"`, emptyText: `Chưa có bảng sản phẩm công việc Quý ${ROMAN[quarter]}/${year}` })}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-sheet]', (e, tr) => ctx.navigate(`/kpi/products/${tr.dataset.sheet}`));
  on(el, 'click', '[data-act=xlsx]', () => download(`/api/kpi/products/sheets${qs({ year, quarter, dept_id: q.dept_id, format: 'xlsx' })}`));
  const create = async (userId) => { try { const r = await api.post('/kpi/products/sheets', { year, quarter, user_id: userId }); ctx.navigate(`/kpi/products/${r.id}`); } catch (err) { toastError(err); } };
  on(el, 'click', '[data-act=new]', () => create(store.me.id));
  on(el, 'click', '[data-act=newfor]', async () => {
    const r = await formModal({ title: `Lập bảng sản phẩm công việc Quý ${ROMAN[quarter]}/${year}`, size: 'sm', fields: [{ name: 'user_id', label: 'Nhân sự', type: 'user', required: true }], submitText: 'Lập bảng' });
    if (r) create(r.user_id);
  });
}

async function productSheetPage(el, ctx) {
  loadCss('/css/m-kpi.css');
  const m = await meta();
  const d = await api.get(`/kpi/products/sheets/${ctx.params.id}`);
  const s = d.sheet; const c = d.calc; const can = d.can; const cfg = c.config;
  ctx.setTitle(`Bảng sản phẩm công việc Quý ${ROMAN[s.quarter]}/${s.year}: ${s.full_name}`);
  const reload = () => ctx.navigate(`/kpi/products/${s.id}`);
  let catalog = null;
  const getCatalog = async () => { if (!catalog) catalog = (await api.get('/kpi/products/catalog', { active: '1', dept_id: s.department_id || '' })).rows; return catalog; };
  const itemForm = async (it = null) => {
    const cat = await getCatalog();
    const v = it ? { ...it, outstanding: !!it.outstanding } : { std_points: cfg.defaultStdPoints, difficulty: cfg.defaultDifficulty, work_type: 'regular', result_pct: 100 };
    const r = await formModal({
      title: it ? 'Sửa công việc' : 'Thêm công việc vào bảng', size: 'lg', values: v,
      fields: [
        { name: 'catalog_id', label: 'Chọn từ danh mục chuẩn', type: 'select', numeric: true, full: true, options: cat.map((x1) => ({ value: x1.id, label: `${x1.code ? `${x1.code}: ` : ''}${x1.name} (${fmtNum(x1.std_points, 2)} điểm, hệ số ${fmtNum(x1.difficulty, 0)}%)` })), placeholder: 'Công việc ngoài danh mục' },
        { name: 'name', label: 'Tên công việc', full: true, help: 'Để trống khi chọn từ danh mục' },
        { name: 'output', label: 'Kết quả đầu ra', full: true },
        { name: 'work_type', label: 'Loại công việc', type: 'select', required: true, options: Object.entries(d.work_types).map(([value, label]) => ({ value, label })) },
        { name: 'std_points', label: 'Điểm chuẩn', type: 'number', min: 0, step: 'any' }, { name: 'difficulty', label: 'Hệ số độ khó (%)', type: 'number', min: 1, step: 'any' },
        { name: 'due_date', label: 'Thời hạn hoàn thành', type: 'date' }, { name: 'done_date', label: 'Ngày hoàn thành', type: 'date', help: 'Có thời hạn và ngày hoàn thành thì tiến độ tự tính theo số ngày làm việc chậm' },
        { name: 'progress_pct', label: 'Tiến độ % (khi không có ngày)', type: 'select', numeric: true, options: cfg.progressByLate.map((x1) => ({ value: x1.pct, label: `${x1.pct}%` })) },
        { name: 'result_pct', label: 'Kết quả % (chất lượng sản phẩm)', type: 'select', numeric: true, options: cfg.resultLevels.map((x1) => ({ value: x1, label: `${x1}%, ${d.result_labels[x1] || ''}` })), placeholder: 'Chưa đánh giá' },
        { name: 'outstanding', label: 'Điểm thưởng', type: 'checkbox', checkLabel: 'Đề xuất điểm thưởng (công việc nổi trội, sáng kiến được áp dụng)' },
        { name: 'evidence', label: 'Minh chứng, số liệu kết quả', type: 'textarea', rows: 2, help: 'Không đưa nội dung văn bản MẬT vào minh chứng' },
      ],
      onSubmit: async (val) => {
        const body = { ...val, outstanding: !!val.outstanding };
        for (const k of ['due_date', 'done_date', 'catalog_id', 'progress_pct', 'result_pct']) if (body[k] === '' || body[k] === undefined) body[k] = null;
        if (!body.name) delete body.name;
        return it ? api.put(`/kpi/products/sheets/${s.id}/items/${it.id}`, body) : api.post(`/kpi/products/sheets/${s.id}/items`, body);
      },
    });
    if (r) reload();
  };
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/kpi/products?year=${s.year}&quarter=${s.quarter}">Sản phẩm công việc</a>`,
    title: `Bảng thống kê sản phẩm công việc Quý ${ROMAN[s.quarter]}/${s.year}`, sub: html`${s.full_name}${s.department_name ? `, ${s.department_name}` : ''} ${badge(d.statuses[s.status], SHEET_COLOR[s.status])}`,
    actions: html`${can.edit ? html`<button class="btn primary" data-act="add">${icon('plus', 'sm')} Thêm công việc</button>` : ''}
      ${can.import_tasks ? html`<button class="btn" data-act="tasks">${icon('check-square', 'sm')} Lấy từ Công việc</button>` : ''}
      ${can.submit ? html`<button class="btn success" data-act="submit">${icon('send', 'sm')} Gửi lãnh đạo xác nhận</button>` : ''}
      ${can.confirm ? html`<button class="btn success" data-act="confirm">${icon('check', 'sm')} Xác nhận</button>` : ''}
      ${can.reopen ? html`<button class="btn warning" data-act="reopen">${icon('undo', 'sm')} ${s.user_id === store.me.id && s.status === 'submitted' ? 'Rút lại' : 'Trả lại'}</button>` : ''}
      <button class="btn" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button><button class="btn" data-act="print">${icon('printer', 'sm')} In</button>
      ${can.remove ? html`<button class="btn ghost" data-act="del" title="Xóa bảng">${icon('trash', 'sm')}</button>` : ''}`,
  })}${kpiTabs('products', m)}</div>
  ${s.return_note && s.status === 'draft' ? html`<div class="card card-body mb kx-warn no-print">${icon('alert', 'sm')} Bảng được trả lại: ${s.return_note}</div>` : ''}
  <div class="grid c4 mb no-print">
    <div class="card stat"><div><div class="val">${num1(c.kpi)}</div><div class="lbl">KPI (tối đa ${cfg.kpiMax}) = B/A × ${cfg.kpiMax}</div></div></div>
    <div class="card stat"><div><div class="val">${num1(c.bonus)}</div><div class="lbl">Điểm thưởng (tối đa ${fmtNum(c.bonusCap, 2)})</div></div></div>
    <div class="card stat"><div><div class="val">${num1(c.total)}</div><div class="lbl">Tổng điểm (tiêu chuẩn chung ${c.general === null ? 'chưa nhập' : fmtNum(c.general, 2)})</div></div></div>
    <div class="card stat"><div><div class="val">${c.rank ? RANK[c.rank][2] : '—'}</div><div class="lbl">Mức xếp loại tham khảo (HD 06)</div></div></div></div>
  ${c.reasons.length ? html`<div class="card card-body mb small no-print">${c.reasons.map((x1) => html`<div>${icon('alert', 'sm')} ${x1}</div>`)}</div>` : ''}
  <div class="card mb no-print"><div class="card-body row wrap small">
    <span>A = <b>${num1(c.A)}</b></span><span>B = <b>${num1(c.B)}</b></span><span>${c.n} nhiệm vụ</span><span>${c.exceedCount} vượt yêu cầu (${fmtNum(c.exceedRate, 1)}%)</span>
    <span>${c.lateCount} chậm tiến độ</span><span>${c.notDone} chưa hoàn thành hoặc không đạt</span>
    ${can.edit ? html`<label class="ml-auto row">Điểm tiêu chuẩn chung (tối đa ${cfg.generalMax}) <input type="number" data-general min="0" max="${cfg.generalMax}" step="0.5" value="${s.general_score ?? ''}" style="width:90px"><button class="btn xs" data-act="general">Lưu</button></label>` : ''}
  </div></div>
  <div class="print-only">${orgHead()}<h3 class="kx-doc-title">BẢNG THỐNG KÊ DANH MỤC THỰC HIỆN NHIỆM VỤ CHUẨN<br>Quý ${ROMAN[s.quarter]} năm ${s.year}</h3><p>Họ và tên: <b>${s.full_name}</b>; đơn vị: ${s.department_name || ''}</p></div>
  ${c.items.length ? html`<div class="table-wrap"><table class="table kx-print-table"><thead><tr><th>(1) Stt</th><th>(2) Tên công việc</th><th class="num">(3) Điểm chuẩn</th><th class="num">(4) Hệ số độ khó</th><th class="num">(5) Điểm quy đổi tối đa</th>
    <th class="num">(6) Tiến độ %</th><th class="num">(7) Kết quả %</th><th class="num">(8) Điểm thực hiện</th><th class="num">(9) Điểm quy đổi thực tế</th><th class="center">(10) Vượt yêu cầu</th>${can.edit ? html`<th class="no-print"></th>` : ''}</tr></thead>
    <tbody>${c.items.map((it, i) => html`<tr><td>${i + 1}</td><td><div>${it.name}</div><div class="small muted">${[it.output, it.due_date ? `hạn ${fmtDate(it.due_date)}` : '', it.done_date ? `xong ${fmtDate(it.done_date)}` : '', it.calc.late ? `chậm ${it.calc.late} ngày làm việc` : '', it.outstanding ? `đề xuất thưởng ${fmtNum(it.calc.bonus, 2)}` : '', it.task_id ? `công việc #${it.task_id}` : ''].filter(Boolean).join(', ')}</div></td>
      <td class="num">${fmtNum(it.std_points, 2)}</td><td class="num">${fmtNum(it.difficulty, 0)}%</td><td class="num">${fmtNum(it.calc.maxPts, 2)}</td>
      <td class="num">${it.calc.progress === null || it.calc.progress === undefined ? '—' : `${fmtNum(it.calc.progress, 0)}%`}</td><td class="num">${it.result_pct === null ? html`<span class="text-warning">Chưa đánh giá</span>` : `${fmtNum(it.result_pct, 0)}%`}</td>
      <td class="num">${fmtNum(it.calc.exec, 2)}</td><td class="num bold">${fmtNum(it.calc.actual, 2)}</td><td class="center">${it.calc.exceed ? 'X' : ''}</td>
      ${can.edit ? html`<td class="nowrap no-print"><button class="btn xs ghost" data-edit="${it.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-del="${it.id}" title="Xóa">${icon('trash', 'sm')}</button></td>` : ''}</tr>`)}
      <tr class="bold"><td></td><td>Tổng cộng</td><td></td><td></td><td class="num">A = ${fmtNum(c.A, 2)}</td><td></td><td></td><td></td><td class="num">B = ${fmtNum(c.B, 2)}</td><td class="center">${c.exceedCount}</td>${can.edit ? html`<td class="no-print"></td>` : ''}</tr></tbody></table></div>`
    : html`<div class="card">${empty('Chưa có công việc. Thêm từ danh mục chuẩn hoặc lấy từ module Công việc.', 'list')}</div>`}
  <div class="print-only"><p>KPI = B/A × ${cfg.kpiMax} = <b>${num1(c.kpi)}</b>; điểm thưởng: ${num1(c.bonus)}; tiêu chuẩn chung: ${c.general === null ? '……' : fmtNum(c.general, 2)}; tổng điểm: <b>${num1(c.total)}</b>.</p>
    <div class="kx-sign"><div><b>XÁC NHẬN CỦA LÃNH ĐẠO, ĐƠN VỊ</b><div class="kx-sign-space"></div><b>${d.confirmed_by_name || ''}</b></div><div><b>CÁ NHÂN LẬP DANH MỤC SẢN PHẨM CÔNG VIỆC</b><div class="kx-sign-space"></div><b>${s.full_name}</b></div></div></div>
  <p class="small muted mt no-print">Tiến độ theo số ngày làm việc chậm: ${cfg.progressByLate.map((x1, i) => (i === 0 ? `đúng hoặc trước hạn ${x1.pct}%` : x1.max === null ? `chậm trên ${cfg.progressByLate[i - 1].max} ngày ${x1.pct}%` : `chậm đến ${x1.max} ngày ${x1.pct}%`)).join(', ')}. Cột 10 tự tổng hợp: hoàn thành sớm hơn thời hạn và kết quả 100%. ${s.confirmed_at ? `Lãnh đạo xác nhận: ${d.confirmed_by_name}, ${fmtDateTime(s.confirmed_at)}.` : ''}</p>`);
  const act = async (fn, msg) => { try { const r = await fn(); toast(typeof msg === 'function' ? msg(r) : msg, 'success'); reload(); } catch (err) { toastError(err); } };
  on(el, 'click', '[data-act=add]', () => itemForm().catch(toastError));
  on(el, 'click', '[data-edit]', (e, b) => itemForm(c.items.find((x1) => String(x1.id) === b.dataset.edit)).catch(toastError));
  on(el, 'click', '[data-del]', async (e, b) => { if (await confirmDialog('Xóa công việc này khỏi bảng?', { danger: true, okText: 'Xóa' })) act(() => api.del(`/kpi/products/sheets/${s.id}/items/${b.dataset.del}`), 'Đã xóa'); });
  on(el, 'click', '[data-act=tasks]', () => act(() => api.post(`/kpi/products/sheets/${s.id}/import-tasks`), (r) => `Đã thêm ${r.added}/${r.total} công việc có hạn trong quý`));
  on(el, 'click', '[data-act=general]', () => { const v = $('[data-general]', el).value; act(() => api.put(`/kpi/products/sheets/${s.id}`, { general_score: v === '' ? null : Number(v) }), 'Đã lưu điểm tiêu chuẩn chung'); });
  on(el, 'click', '[data-act=submit]', async () => { if (await confirmDialog('Gửi bảng cho lãnh đạo xác nhận? Sau khi gửi không sửa được trừ khi rút lại.', { okText: 'Gửi' })) act(() => api.post(`/kpi/products/sheets/${s.id}/submit`), 'Đã gửi'); });
  on(el, 'click', '[data-act=confirm]', async () => { const note = await promptDialog({ title: 'Xác nhận bảng sản phẩm công việc', label: 'Ý kiến (không bắt buộc)', multiline: true, okText: 'Xác nhận' }); if (note !== null) act(() => api.post(`/kpi/products/sheets/${s.id}/confirm`, { note }), 'Đã xác nhận'); });
  on(el, 'click', '[data-act=reopen]', async () => {
    const own = s.user_id === store.me.id && s.status === 'submitted';
    if (own) { if (await confirmDialog('Rút lại bảng để sửa?')) act(() => api.post(`/kpi/products/sheets/${s.id}/reopen`, {}), 'Đã chuyển về đang lập'); return; }
    const note = await promptDialog({ title: 'Trả lại bảng để bổ sung', label: 'Lý do', required: true, multiline: true, okText: 'Trả lại' });
    if (note) act(() => api.post(`/kpi/products/sheets/${s.id}/reopen`, { note }), 'Đã trả lại');
  });
  on(el, 'click', '[data-act=del]', async () => {
    if (!(await confirmDialog('Xóa bảng sản phẩm công việc đang lập?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/kpi/products/sheets/${s.id}`); toast('Đã xóa', 'success'); ctx.navigate('/kpi/products'); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=xlsx]', () => download(`/api/kpi/products/sheets/${s.id}?format=xlsx`));
  on(el, 'click', '[data-act=print]', () => window.print());
}

async function productCatalogPage(el, ctx) {
  loadCss('/css/m-kpi.css');
  ctx.setTitle('Danh mục sản phẩm công việc chuẩn');
  const m = await meta();
  const q = ctx.query;
  const d = await api.get('/kpi/products/catalog', { q: q.q, dept_id: q.dept_id });
  const can = d.can_manage;
  const size = 50; const page = Math.max(1, Number(q.page) || 1);
  const rows = d.rows.slice((page - 1) * size, page * size);
  const form = async (c = null) => {
    const r = await formModal({ title: c ? 'Sửa sản phẩm công việc chuẩn' : 'Thêm sản phẩm công việc chuẩn', size: 'lg',
      values: c ? { ...c, active: !!c.active } : { work_type: 'regular', std_points: 10, difficulty: 100, active: true },
      fields: [
        { name: 'code', label: 'Mã' }, { name: 'work_type', label: 'Loại công việc', type: 'select', required: true, options: Object.entries(d.work_types).map(([value, label]) => ({ value, label })) },
        { name: 'name', label: 'Tên công việc', required: true, full: true }, { name: 'output', label: 'Kết quả đầu ra', full: true },
        { name: 'deadline_text', label: 'Thời hạn hoàn thành' }, { name: 'deadline_days', label: 'Thời hạn (ngày làm việc)', type: 'number', min: 0 },
        { name: 'std_points', label: 'Điểm chuẩn', type: 'number', min: 0, step: 'any', required: true }, { name: 'difficulty', label: 'Hệ số độ khó (%)', type: 'number', min: 1, step: 'any', required: true, help: 'Ví dụ 100, 110, 120' },
        { name: 'department_id', label: 'Phòng áp dụng', type: 'department', placeholder: 'Toàn Ban' }, { name: 'position_text', label: 'Vị trí việc làm áp dụng' },
        { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }, { name: 'active', label: 'Tình trạng', type: 'checkbox', checkLabel: 'Đang áp dụng' },
      ],
      onSubmit: (v) => { const b = { ...v, active: v.active ? 1 : 0 }; return c ? api.put(`/kpi/products/catalog/${c.id}`, b) : api.post('/kpi/products/catalog', b); } });
    if (r) { toast('Đã lưu', 'success'); ctx.setQuery({}, { replace: true }); }
  };
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/kpi/products">Sản phẩm công việc</a>`, title: 'Danh mục sản phẩm công việc chuẩn', sub: 'Phụ lục 4 HD 06-HD/BTCTU: tên công việc, kết quả đầu ra, thời hạn, loại, điểm chuẩn, hệ số độ khó; điểm quy đổi tối đa = điểm chuẩn × hệ số độ khó',
    actions: html`${can ? html`<button class="btn primary" data-act="add">${icon('plus', 'sm')} Thêm</button><button class="btn" data-act="import">${icon('upload', 'sm')} Nhập Excel</button>` : ''}
      <button class="btn" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button>`,
  })}${kpiTabs('products', m)}
  <div class="filters"><input type="search" data-f="q" placeholder="Tìm tên, mã, kết quả đầu ra…" value="${q.q || ''}">
    <select data-f="dept_id"><option value="">Mọi phòng</option>${store.depts.map((x1) => html`<option value="${x1.id}" ${String(x1.id) === String(q.dept_id || '') ? raw('selected') : ''}>${x1.name}</option>`)}</select>
    <span class="ml-auto small muted">${d.rows.length} sản phẩm</span></div>
  ${simpleTable([
    { label: 'Mã', key: 'code' }, { label: 'Tên công việc', render: (c) => html`<div class="bold">${c.name}</div>${c.output ? html`<div class="small muted">${c.output}</div>` : ''}${!c.active ? badge('Ngừng áp dụng', 'gray') : ''}` },
    { label: 'Thời hạn', render: (c) => [c.deadline_text, c.deadline_days ? `${c.deadline_days} ngày làm việc` : ''].filter(Boolean).join(', ') },
    { label: 'Loại', render: (c) => d.work_types[c.work_type] || '' }, { label: 'Điểm chuẩn', cls: 'num', render: (c) => fmtNum(c.std_points, 2) },
    { label: 'Hệ số độ khó', cls: 'num', render: (c) => `${fmtNum(c.difficulty, 0)}%` }, { label: 'Quy đổi tối đa', cls: 'num', render: (c) => html`<b>${fmtNum(c.max_points, 2)}</b>` },
    { label: 'Phòng', render: (c) => c.department_name || 'Toàn Ban' },
    can ? { label: '', cls: 'nowrap', render: (c) => html`<button class="btn xs ghost" data-edit="${c.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-del="${c.id}" title="Xóa">${icon('trash', 'sm')}</button>` } : null,
  ].filter(Boolean), rows, { emptyText: can ? 'Chưa có sản phẩm công việc chuẩn. Thêm từng dòng hoặc nhập từ Excel theo mẫu.' : 'Phòng HCTH chưa ban hành danh mục sản phẩm công việc chuẩn' })}
  ${d.rows.length > size ? pager({ page, size, total: d.rows.length }) : ''}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value, page: '' }, { replace: true })));
  on(el, 'click', '[data-page]', (e, b) => ctx.setQuery({ page: b.dataset.page }, { replace: true }));
  on(el, 'click', '[data-act=add]', () => form());
  on(el, 'click', '[data-edit]', (e, b) => form(d.rows.find((x1) => String(x1.id) === b.dataset.edit)));
  on(el, 'click', '[data-del]', async (e, b) => {
    if (!(await confirmDialog('Xóa sản phẩm công việc chuẩn này khỏi danh mục? Bảng đã lập vẫn giữ nguyên.', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/kpi/products/catalog/${b.dataset.del}`); toast('Đã xóa', 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=xlsx]', () => download('/api/kpi/products/catalog?format=xlsx'));
  on(el, 'click', '[data-act=import]', () => {
    let fileId = null;
    const md = modal({ title: 'Nhập danh mục sản phẩm công việc chuẩn từ Excel', size: 'lg',
      body: html`<div class="small mb">Tải <a href="#" data-tpl>tệp mẫu</a>, điền mỗi dòng một sản phẩm rồi chọn tệp .xlsx. Hệ thống kiểm tra trước khi ghi.</div>
        <input type="file" accept=".xlsx" data-file><div data-out class="mt small"></div>`,
      footer: html`<button class="btn" data-close>Hủy</button><button class="btn primary" data-go disabled>Nhập</button>` });
    on(md.el, 'click', '[data-tpl]', (e) => { e.preventDefault(); download('/api/kpi/products/catalog/template'); });
    $('[data-file]', md.el).addEventListener('change', async (e) => {
      const out = $('[data-out]', md.el); const f = e.target.files[0]; if (!f) return;
      try {
        out.textContent = 'Đang kiểm tra…';
        fileId = (await api.upload([f]))[0].id;
        const r = await api.post('/kpi/products/catalog/import', { file_id: fileId, dry_run: true });
        out.innerHTML = String(r.errors.length ? html`<div class="text-danger">${r.errors.map((x1) => html`<div>${x1}</div>`)}</div>`
          : html`<div class="text-success">${icon('check', 'sm')} Hợp lệ: ${r.count} sản phẩm</div><div class="muted">${r.preview.slice(0, 8).map((x1) => x1.name).join('; ')}${r.count > 8 ? '…' : ''}</div>`);
        $('[data-go]', md.el).disabled = !!r.errors.length || !r.count;
      } catch (err) { out.textContent = err.message; }
    });
    on(md.el, 'click', '[data-go]', async (e, btn) => {
      btn.disabled = true;
      try { const r = await api.post('/kpi/products/catalog/import', { file_id: fileId }); md.close(); toast(`Đã nhập ${r.count} sản phẩm`, 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); btn.disabled = false; }
    });
  });
}


export default {
  routes: [
    { path: '/kpi', render: homePage },
    { path: '/kpi/periods', render: periodsPage },
    { path: '/kpi/periods/:id', render: periodPage },
    { path: '/kpi/evaluations/:id', render: evaluationPage },
    { path: '/kpi/violations', render: violationsPage },
    { path: '/kpi/quarter', render: quarterPage },
    { path: '/kpi/peer/:periodId', render: peerPage },
    { path: '/kpi/compare', render: comparePage },
    { path: '/kpi/annual', render: annualPage },
    { path: '/kpi/annual/:id', render: annualDetailPage },
    { path: '/kpi/matrix', render: matrixPage },
    { path: '/kpi/products', render: productsPage },
    { path: '/kpi/products/catalog', render: productCatalogPage },
    { path: '/kpi/products/:id', render: productSheetPage },
  ],
};
