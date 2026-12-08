// Giao diện module ĐÁNH GIÁ, XẾP LOẠI CHẤT LƯỢNG THEO HIỆU QUẢ CÔNG VIỆC (KPI) — QĐ 09/QĐ-BQLDA-HCTH ngày 28/5/2026.
// Trang: phiếu của tôi, phiếu đánh giá (Mẫu 1A/1B + bản in), kỳ đánh giá, sổ theo dõi vi phạm, tổng hợp quý (Phụ lục I), đánh giá đồng nghiệp (Mẫu 2A/2B).
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, userCell, badge, fmtDate, fmtDateTime, fmtNum, pageHead, tabs, empty, modal, formModal, confirmDialog,
  promptDialog, toast, toastError, textToHtml, download, qs, todayStr, dropdownMenu,
} from '../core/ui.js';
import { mountAttachments, mountComments, historyTimeline } from '../core/components.js';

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

export default {
  routes: [
    { path: '/kpi', render: homePage },
    { path: '/kpi/periods', render: periodsPage },
    { path: '/kpi/periods/:id', render: periodPage },
    { path: '/kpi/evaluations/:id', render: evaluationPage },
    { path: '/kpi/violations', render: violationsPage },
    { path: '/kpi/quarter', render: quarterPage },
    { path: '/kpi/peer/:periodId', render: peerPage },
  ],
};
