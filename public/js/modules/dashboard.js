// Giao diện module BẢNG ĐIỀU HÀNH: số liệu tổng hợp cho lãnh đạo Ban (toàn Ban) và trưởng phòng (phòng mình phụ trách).
// Biểu đồ cột, đường tự vẽ bằng SVG; phân biệt chuỗi số liệu bằng kiểu tô (đặc, viền, gạch chéo), kiểu nét và dấu điểm,
// có nhãn số và chú giải; bấm vào số liệu để mở danh sách tương ứng.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { html, raw, $, on, icon, badge, fmtDate, fmtDateTime, fmtNum, pageHead, empty, qs, todayStr, ymd, WEEKDAYS } from '../core/ui.js';

const PRESETS = { month: 'Tháng này', last_month: 'Tháng trước', quarter: 'Quý này', year: 'Năm nay', d30: '30 ngày qua', d90: '90 ngày qua', custom: 'Tùy chọn' };
const PART = { full: 'Cả ngày', morning: 'Buổi sáng', afternoon: 'Buổi chiều' };
const p2 = (n) => String(n).padStart(2, '0');
const dm = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
const WD_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const dow = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getDay(); };

function presetRange(k) {
  const t = new Date(); const y = t.getFullYear(); const m = t.getMonth();
  switch (k) {
    case 'last_month': return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) };
    case 'quarter': return { from: ymd(new Date(y, Math.floor(m / 3) * 3, 1)), to: todayStr() };
    case 'year': return { from: `${y}-01-01`, to: todayStr() };
    case 'd30': return { from: ymd(new Date(y, m, t.getDate() - 29)), to: todayStr() };
    case 'd90': return { from: ymd(new Date(y, m, t.getDate() - 89)), to: todayStr() };
    default: return { from: `${y}-${p2(m + 1)}-01`, to: todayStr() };
  }
}
const num = (v) => (v === null || v === undefined ? '—' : fmtNum(v));
const pctTxt = (v) => (v === null || v === undefined ? '—' : `${fmtNum(v, 1)}%`);
/** Số liệu có liên kết tới danh sách (không có liên kết → chỉ hiện số). */
const numLink = (v, link, label) => (link ? html`<a href="#${link}" title="${label || 'Mở danh sách'}">${num(v)}</a>` : html`${num(v)}`);

// ------------------------------------------------------------------ Biểu đồ SVG
let seq = 0;
/** Đỉnh trục tung = 4 bước nguyên (1, 2, 5 × 10ⁿ) để các vạch chia là số nguyên. */
function niceMax(v) {
  const raw = Math.max(1, v) / 4;
  const p = 10 ** Math.floor(Math.log10(raw)); const n = raw / p;
  const step = Math.max(1, (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p);
  return step * 4;
}
const truncate = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));
/** Kiểu tô của chuỗi số liệu: solid (đặc) | outline (nền nhạt, viền đậm) | hatch (gạch chéo). */
function fillStyle(s, uid, i) {
  if (s.style === 'outline') return `fill:${s.light};stroke:${s.color};stroke-width:1.5`;
  if (s.style === 'hatch') return `fill:url(#${uid}-h${i});stroke:${s.color};stroke-width:1.2`;
  return `fill:${s.color}`;
}
function patternDefs(series, uid) {
  return html`<defs>${series.map((s, i) => (s.style === 'hatch' ? html`<pattern id="${uid}-h${i}" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
    <rect width="6" height="6" style="fill:${s.light}"></rect><line x1="0" y1="0" x2="0" y2="6" style="stroke:${s.color};stroke-width:2.4"></line></pattern>` : ''))}</defs>`;
}
function svgLegend(series, uid, x0, y, kind) {
  let x = x0;
  return series.map((s, i) => {
    const w = 26 + s.name.length * 6.6;
    const sw = kind === 'line'
      ? html`<line x1="${x}" y1="${y}" x2="${x + 18}" y2="${y}" style="stroke:${s.color};stroke-width:2.5;stroke-dasharray:${s.dash || 'none'}"></line>${marker(s, x + 9, y, i)}`
      : html`<rect x="${x}" y="${y - 6}" width="14" height="12" rx="2" style="${fillStyle(s, uid, i)}"></rect>`;
    const out = html`${sw}<text x="${x + 22}" y="${y + 4}" style="font-size:12px;fill:var(--ink-2)">${s.name}</text>`;
    x += w + 14;
    return out;
  });
}
function marker(s, x, y, i) {
  return i % 2 === 0
    ? html`<circle cx="${x}" cy="${y}" r="4" style="fill:${s.color};stroke:var(--surface);stroke-width:1.5"></circle>`
    : html`<rect x="${x - 4}" y="${y - 4}" width="8" height="8" style="fill:var(--surface);stroke:${s.color};stroke-width:2"></rect>`;
}
/**
 * Biểu đồ cột nhóm. categories: [{label, full, values:[...], links:[...]}], series: [{name, color, light, style}].
 */
function columnChart({ title, categories, series, width = 640 }) {
  const uid = `dbc${++seq}`;
  const W = width; const H = 300; const L = 42; const R = 10; const T = 40; const B = 46;
  const plotW = W - L - R; const plotH = H - T - B;
  const max = niceMax(Math.max(1, ...categories.flatMap((c) => c.values)));
  const n = Math.max(1, categories.length);
  const gw = plotW / n;
  const bw = Math.max(5, Math.min(24, (gw - 10) / series.length));
  const y = (v) => T + plotH - (v / max) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => max * f);
  const rot = n > 7;
  return html`<svg viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${uid}-t" style="width:100%;height:auto;display:block;font-family:var(--font)">
    <title id="${uid}-t">${title}</title>${patternDefs(series, uid)}
    ${svgLegend(series, uid, L, 14, 'bar')}
    ${ticks.map((v) => html`<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" style="stroke:var(--line);stroke-width:1"></line>
      <text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" style="font-size:11px;fill:var(--muted)">${fmtNum(v, 1)}</text>`)}
    ${categories.map((c, ci) => {
      const x0 = L + ci * gw + (gw - bw * series.length) / 2;
      const lx = L + ci * gw + gw / 2; const ly = H - B + 16;
      return html`<g>${series.map((s, si) => {
        const v = c.values[si] || 0; const x = x0 + si * bw; const yy = y(v); const h = Math.max(0, T + plotH - yy);
        const bar = html`<rect x="${x + 1}" y="${v ? yy : T + plotH - 1}" width="${bw - 2}" height="${v ? h : 1}" style="${fillStyle(s, uid, si)}"><title>${c.full}, ${s.name}: ${v}</title></rect>
          <text x="${x + bw / 2}" y="${yy - 4}" text-anchor="middle" style="font-size:11px;fill:var(--ink);font-variant-numeric:tabular-nums">${v}</text>`;
        return c.links && c.links[si] ? html`<a href="#${c.links[si]}" aria-label="${c.full}, ${s.name}: ${v}">${bar}</a>` : bar;
      })}
        <text x="${lx}" y="${ly}" text-anchor="${rot ? 'end' : 'middle'}" ${rot ? raw(`transform="rotate(-28 ${lx} ${ly})"`) : ''} style="font-size:11.5px;fill:var(--ink-2)"><title>${c.full}</title>${truncate(c.label, rot ? 12 : 14)}</text></g>`;
    })}
    <line x1="${L}" x2="${W - R}" y1="${T + plotH}" y2="${T + plotH}" style="stroke:var(--line-strong);stroke-width:1"></line>
  </svg>`;
}
/** Biểu đồ đường. points: [{label, full, values:[...], links:[...]}], series: [{name, color, dash}]. */
function lineChart({ title, points, series, width = 640 }) {
  const uid = `dbl${++seq}`;
  const W = width; const H = 280; const L = 42; const R = 18; const T = 40; const B = 36;
  const plotW = W - L - R; const plotH = H - T - B;
  const max = niceMax(Math.max(1, ...points.flatMap((p) => p.values)));
  const n = points.length;
  const x = (i) => L + (n <= 1 ? plotW / 2 : (i * plotW) / (n - 1));
  const y = (v) => T + plotH - (v / max) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => max * f);
  return html`<svg viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${uid}-t" style="width:100%;height:auto;display:block;font-family:var(--font)">
    <title id="${uid}-t">${title}</title>
    ${svgLegend(series, uid, L, 14, 'line')}
    ${ticks.map((v) => html`<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" style="stroke:var(--line);stroke-width:1"></line>
      <text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" style="font-size:11px;fill:var(--muted)">${fmtNum(v, 1)}</text>`)}
    ${points.map((p, i) => (n > 1 && plotW / (n - 1) < 40 && i % 2 && i !== n - 1 ? '' : html`<text x="${x(i)}" y="${H - B + 18}" text-anchor="middle" style="font-size:11px;fill:var(--ink-2)"><title>${p.full}</title>${p.label}</text>`))}
    ${series.map((s, si) => html`<polyline points="${points.map((p, i) => `${x(i)},${y(p.values[si] || 0)}`).join(' ')}" style="fill:none;stroke:${s.color};stroke-width:2.5;stroke-dasharray:${s.dash || 'none'};stroke-linejoin:round"></polyline>`)}
    ${series.map((s, si) => points.map((p, i) => {
      const v = p.values[si] || 0; const cx = x(i); const cy = y(v);
      const dot = html`${marker(s, cx, cy, si)}<title>${p.full}, ${s.name}: ${v}</title>`;
      // Nhãn chuỗi thứ hai chỉ hiện khi khác chuỗi thứ nhất (tránh chồng chữ)
      const label = si > 0 && v === (p.values[0] || 0) ? '' : html`<text x="${cx}" y="${si === 0 ? cy - 9 : cy + 17}" text-anchor="middle" style="font-size:11px;fill:${si === 0 ? 'var(--ink)' : 'var(--muted)'};font-variant-numeric:tabular-nums">${v}</text>`;
      return p.links && p.links[si] ? html`<a href="#${p.links[si]}" aria-label="${p.full}, ${s.name}: ${v}">${dot}${label}</a>` : html`${dot}${label}`;
    }))}
  </svg>`;
}

// ------------------------------------------------------------------ Thành phần trang
function tile({ value, label, sub, link, tone = '' }) {
  const inner = html`<div class="val">${value}</div><div class="lbl">${label}</div>${sub ? html`<div class="small muted">${sub}</div>` : ''}`;
  return link ? html`<a class="card stat ${tone ? `tone-${tone}` : ''}" href="#${link}">${inner}</a>` : html`<div class="card stat ${tone ? `tone-${tone}` : ''}">${inner}</div>`;
}
const missing = (title, ic) => html`<section class="card"><div class="card-head">${icon(ic, 'sm')}<h3>${title}</h3></div>${empty('Phân hệ chưa được cài đặt hoặc chưa có dữ liệu', ic)}</section>`;
const failed = (title, ic, msg) => html`<section class="card"><div class="card-head">${icon(ic, 'sm')}<h3>${title}</h3></div><div class="card-body small text-danger">${msg}</div></section>`;
const block = (data, title, ic, fn) => (!data ? missing(title, ic) : data.error ? failed(title, ic, data.error) : fn(data));

/** Bề rộng thực của biểu đồ trong cột lưới (để chữ trong SVG hiển thị đúng cỡ). */
function chartWidth() {
  const vw = (document.getElementById('view') || {}).clientWidth || 1200;
  const inner = Math.min(vw - (vw <= 760 ? 32 : 64), 1480);
  const col = vw <= 760 ? inner : (inner - 18) / 2;
  return Math.max(300, Math.round(col - 38));
}
function tasksCard(t) {
  const rows = t.rows.filter((r) => r.open || r.done || r.overdue);
  const series = [
    { name: 'Đang thực hiện', color: 'var(--brand)', light: 'var(--brand-50)', style: 'solid' },
    { name: 'Hoàn thành trong kỳ', color: 'var(--success)', light: 'var(--success-50)', style: 'outline' },
    { name: 'Quá hạn', color: 'var(--danger)', light: 'var(--danger-50)', style: 'hatch' },
  ];
  const chart = rows.length ? columnChart({
    title: 'Công việc theo phòng: đang thực hiện, hoàn thành trong kỳ, quá hạn',
    categories: rows.map((r) => ({ label: r.code || r.name, full: r.name, values: [r.open, r.done, r.overdue], links: [r.links.open, r.links.done, r.links.overdue] })),
    series, width: chartWidth(),
  }) : empty('Chưa có công việc trong phạm vi xem', 'check-square');
  return html`<section class="card"><div class="card-head">${icon('check-square', 'sm')}<h3>Công việc theo phòng</h3></div>
    <div class="card-body"><div class="grid c2" style="align-items:start"><div>${chart}</div><div>
      <div class="table-wrap" style="max-height:420px"><table class="table"><thead><tr><th style="min-width:200px">Phòng</th><th class="num" style="white-space:normal">Đang thực hiện</th><th class="num" style="white-space:normal">Hoàn thành trong kỳ</th><th class="num" style="white-space:normal">Đúng hạn</th><th class="num" style="white-space:normal">Tỷ lệ đúng hạn</th><th class="num" style="white-space:normal">Quá hạn</th></tr></thead>
        <tbody>${t.rows.map((r) => html`<tr><td style="min-width:200px">${r.parent_id && t.rows.some((x) => x.id === r.parent_id) ? html`<span class="muted">— </span>` : ''}${r.name}</td><td class="num">${numLink(r.open, r.links.open, `Việc đang thực hiện của ${r.name}`)}</td>
          <td class="num">${numLink(r.done, r.links.done, `Việc hoàn thành trong kỳ của ${r.name}`)}</td><td class="num">${num(r.on_time)}</td><td class="num">${pctTxt(r.on_time_rate)}</td>
          <td class="num ${r.overdue ? 'text-danger bold' : ''}">${numLink(r.overdue, r.links.overdue, `Việc quá hạn của ${r.name}`)}</td></tr>`)}
          <tr><td class="bold">Cộng</td><td class="num bold">${numLink(t.totals.open, t.links.open)}</td><td class="num bold">${numLink(t.totals.done, t.links.done)}</td>
          <td class="num bold">${num(t.totals.on_time)}</td><td class="num bold">${pctTxt(t.totals.on_time_rate)}</td><td class="num bold">${numLink(t.totals.overdue, t.links.overdue)}</td></tr></tbody></table></div>
      <p class="small muted mt">Đang thực hiện, quá hạn: số liệu tại thời điểm xem (quá hạn = chưa thực hiện hoặc đang thực hiện, đã qua hạn). Hoàn thành, đúng hạn: tính theo ngày hoàn thành trong kỳ; tỷ lệ đúng hạn trên số việc có hạn. Chỉ tính công việc chính (không tính việc con), theo phòng của người chủ trì.</p>
    </div></div></div></section>`;
}
function trendCard(t) {
  const series = [{ name: 'Hoàn thành', color: 'var(--brand)' }, { name: 'Đúng hạn', color: 'var(--success)', dash: '6 4' }];
  const total = t.trend.reduce((a, w) => a + w.done, 0);
  return html`<section class="card"><div class="card-head">${icon('activity', 'sm')}<h3>Xu hướng hoàn thành 12 tuần</h3><span class="small muted">${total} việc hoàn thành</span></div>
    <div class="card-body">${lineChart({
      title: 'Số công việc hoàn thành và hoàn thành đúng hạn theo tuần, 12 tuần gần nhất',
      points: t.trend.map((w) => ({ label: dm(w.from), full: `Tuần ${fmtDate(w.from)} – ${fmtDate(w.to)}`, values: [w.done, w.on_time], links: [w.link, w.link] })),
      series, width: chartWidth(),
    })}
    <details class="mt"><summary class="small" style="cursor:pointer">Xem bảng số liệu</summary>
      <div class="table-wrap mt"><table class="table"><thead><tr><th>Tuần</th><th class="num">Hoàn thành</th><th class="num">Đúng hạn</th></tr></thead>
      <tbody>${t.trend.map((w) => html`<tr><td>${fmtDate(w.from)} – ${fmtDate(w.to)}</td><td class="num">${numLink(w.done, w.link)}</td><td class="num">${num(w.on_time)}</td></tr>`)}</tbody></table></div></details>
    <p class="small muted mt">Tuần tính từ thứ Hai đến Chủ nhật, tuần cuối là tuần chứa ngày kết thúc của kỳ lọc. Bấm vào điểm để xem danh sách việc hoàn thành trong tuần.</p></div></section>`;
}
function requestsCard(r) {
  const maxT = Math.max(1, ...r.by_type.map((x) => x.n));
  return html`<section class="card"><div class="card-head">${icon('send', 'sm')}<h3>Đề xuất – phê duyệt</h3></div>
    <div class="card-body">
      <div class="grid c2 mb" style="gap:10px">
        ${tile({ value: num(r.totals.pending), label: 'Chờ duyệt', link: r.links.pending })}
        ${tile({ value: num(r.totals.overdue), label: 'Quá hạn xử lý (SLA)', link: r.links.overdue, tone: r.totals.overdue ? 'red' : 'green' })}
        ${tile({ value: num(r.totals.returned), label: 'Trả lại bổ sung', link: r.links.returned, tone: 'orange' })}
        ${tile({ value: num(r.totals.approved), label: 'Đã duyệt (gửi trong kỳ)', link: r.links.approved, tone: 'green', sub: `${num(r.totals.submitted)} gửi, ${num(r.totals.rejected)} từ chối` })}
      </div>
      ${r.by_type.length ? html`<div class="small bold mb">Chờ duyệt theo loại đề xuất</div>${r.by_type.map((x) => html`<div class="bar-row"><a class="ellipsis" href="#${x.link}" title="${x.name}">${x.name}</a>
        <div class="progress" style="height:10px"><span style="width:${Math.round((x.n / maxT) * 100)}%"></span></div><span class="num bold" style="text-align:right">${x.n}</span></div>`)}` : ''}
      ${r.oldest.length ? html`<div class="small bold mt mb">Chờ duyệt lâu nhất</div><div class="list">${r.oldest.map((x) => html`<a class="list-item" href="#${x.link}" style="padding:8px 0">
        <div class="grow"><div class="title">${x.code || ''} ${x.title}</div><div class="small muted ellipsis">${x.requester_name || ''}, ${x.type_name || ''}, bước: ${x.step_name}, từ ${fmtDateTime(x.activated_at)}</div></div>
        ${x.overdue ? badge('Quá hạn', 'red') : x.urgent ? badge('Khẩn', 'red') : ''}</a>`)}</div>` : html`<div class="small muted">Không có đề xuất chờ duyệt.</div>`}
    </div></section>`;
}
function workflowCard(w) {
  const max = Math.max(1, ...w.templates.flatMap((t) => t.steps.map((s) => s.n)));
  return html`<section class="card"><div class="card-head">${icon('workflow', 'sm')}<h3>Phiếu quy trình theo bước</h3></div>
    <div class="card-body">
      <div class="grid c2 mb" style="gap:10px">
        ${tile({ value: num(w.totals.active), label: 'Đang xử lý', link: w.links.active })}
        ${tile({ value: num(w.totals.overdue), label: 'Quá hạn bước', link: w.links.overdue, tone: w.totals.overdue ? 'red' : 'green' })}
        ${tile({ value: num(w.totals.done), label: 'Hoàn thành trong kỳ', link: w.links.done, tone: 'green' })}
        ${tile({ value: num(w.totals.failed), label: 'Thất bại trong kỳ', tone: w.totals.failed ? 'orange' : '' })}
      </div>
      ${w.templates.length ? w.templates.map((t) => html`<div class="mb"><div class="row"><a class="bold" href="#${t.link}">${t.name}</a><span class="small muted">${t.active} phiếu</span>${t.overdue ? badge(`${t.overdue} quá hạn`, 'red') : ''}</div>
        ${t.steps.map((s) => html`<div class="bar-row"><span class="ellipsis small" title="${s.name}">${s.step_no ? `${s.step_no}. ` : ''}${s.name}</span>
          <div class="progress ${s.overdue ? 'red' : ''}" style="height:10px" title="${s.n} phiếu${s.overdue ? `, ${s.overdue} quá hạn` : ''}"><span style="width:${Math.round((s.n / max) * 100)}%"></span></div>
          <span class="small" style="text-align:right"><b>${s.n}</b>${s.overdue ? html` <span class="text-danger">(${s.overdue} trễ)</span>` : ''}</span></div>`)}</div>`)
        : html`<div class="small muted">Không có phiếu đang xử lý.</div>`}
      <p class="small muted">Thanh màu đỏ: bước có phiếu quá hạn (số trong ngoặc).</p>
    </div></section>`;
}
function docsCard(d) {
  return html`<section class="card"><div class="card-head">${icon('inbox', 'sm')}<h3>Văn bản đến quá hạn xử lý</h3></div>
    <div class="card-body">
      <div class="grid c3 mb" style="gap:10px">
        ${tile({ value: num(d.totals.overdue), label: 'Quá hạn xử lý', link: d.links.overdue, tone: d.totals.overdue ? 'red' : 'green' })}
        ${tile({ value: num(d.totals.due_soon), label: 'Đến hạn trong 3 ngày', tone: d.totals.due_soon ? 'orange' : '' })}
        ${tile({ value: num(d.totals.open), label: 'Đang xử lý', link: d.links.open, sub: `${num(d.totals.received)} văn bản đến trong kỳ` })}
      </div>
      ${d.overdue_list.length ? html`<div class="list">${d.overdue_list.map((x) => html`<a class="list-item" href="#${x.link}" style="padding:8px 0">
        <div class="grow"><div class="title">${x.number}/${x.year}, ${x.summary}</div><div class="small muted ellipsis">${x.symbol || ''} ${x.issuer}${x.main_dept_name ? `, ${x.main_dept_name}` : ''}${x.main_user_name ? `, ${x.main_user_name}` : ''}</div></div>
        ${badge(`Quá ${x.days_late} ngày`, 'red')}</a>`)}</div>` : html`<div class="small muted">Không có văn bản quá hạn xử lý.</div>`}
    </div></section>`;
}
function meetingsCard(m) {
  const byDay = m.days.map((d) => ({ ...d, items: m.items.filter((x) => x.start_at.slice(0, 10) === d.date) })).filter((d) => d.items.length);
  const td = todayStr();
  return html`<section class="card"><div class="card-head">${icon('calendar', 'sm')}<h3>Lịch họp tuần này</h3><span class="small muted">${fmtDate(m.from)} – ${fmtDate(m.to)}</span>
      <div class="actions"><a class="small" href="#${m.link}">Lịch tuần</a></div></div>
    <div class="card-body">
      <div class="row wrap mb" style="gap:6px">${m.days.map((d) => html`<span class="badge ${d.date === td ? 'blue' : 'gray'}" title="${WEEKDAYS[dow(d.date)]} ${fmtDate(d.date)}: ${d.n} cuộc họp">${WD_SHORT[dow(d.date)]} ${dm(d.date)}: ${d.n}</span>`)}</div>
      ${byDay.length ? byDay.map((d) => html`<div class="small bold" style="margin:8px 0 4px">${WEEKDAYS[dow(d.date)]}, ${fmtDate(d.date)}${d.date === td ? ' (hôm nay)' : ''}</div>
        ${d.items.map((x) => html`<a class="event ${d.date < td ? 'gray' : 'blue'}" href="#${x.link}" style="display:block;color:var(--ink);text-decoration:none;margin-bottom:4px">
          <b>${x.start_at.slice(11, 16)}–${x.end_at.slice(11, 16)}</b> ${x.title}<div class="small muted">${[x.place, x.chair ? `chủ trì: ${x.chair}` : ''].filter(Boolean).join(', ')}</div></a>`)}`)
        : html`<div class="small muted">Không có cuộc họp trong tuần.</div>`}
    </div></section>`;
}
function timeoffCard(t) {
  return html`<section class="card"><div class="card-head">${icon('umbrella', 'sm')}<h3>Nghỉ phép, công tác hôm nay</h3><span class="small muted">${fmtDate(t.date)}</span>
      <div class="actions"><a class="small" href="#${t.link}">Lịch nghỉ</a></div></div>
    <div class="card-body">
      <div class="row mb" style="gap:18px"><div><span style="font-family:var(--font-head);font-size:28px;color:var(--brand)">${t.total}</span><span class="small muted">/${t.headcount} người vắng mặt</span></div>
        ${t.pending ? html`<a class="small" href="#/timeoff">${t.pending} đơn chờ duyệt</a>` : ''}</div>
      ${t.items.length ? html`<div class="list">${t.items.map((x) => html`<div class="list-item" style="padding:7px 0"><div class="grow"><div class="title">${x.full_name}</div>
        <div class="small muted">${x.department_name || ''}${x.department_name ? ', ' : ''}${x.type_name}, ${fmtDate(x.from_date)}${x.to_date !== x.from_date ? ` – ${fmtDate(x.to_date)}` : ''}</div></div>${badge(PART[x.part] || x.part, x.part === 'full' ? 'blue' : 'cyan')}</div>`)}</div>`
        : html`<div class="small muted">Hôm nay không có ai nghỉ phép, công tác.</div>`}
    </div></section>`;
}

// ------------------------------------------------------------------ Trang
async function page(el, ctx) {
  ctx.setTitle('Bảng điều hành');
  const q = ctx.query;
  const preset = PRESETS[q.preset] ? q.preset : (q.from || q.to ? 'custom' : 'month');
  const rg = preset === 'custom' ? { from: q.from || presetRange('month').from, to: q.to || todayStr() } : presetRange(preset);
  const d = await api.get('/dashboard', { from: rg.from, to: rg.to, department_id: q.dept });
  const t = d.tasks && !d.tasks.error ? d.tasks : null;
  const rq = d.requests && !d.requests.error ? d.requests : null;
  const wf = d.workflow && !d.workflow.error ? d.workflow : null;
  const dc = d.docs && !d.docs.error ? d.docs : null;
  const mt = d.meetings && !d.meetings.error ? d.meetings : null;
  const to = d.timeoff && !d.timeoff.error ? d.timeoff : null;
  const depts = d.scope.departments;
  const deptOpt = (x) => html`<option value="${x.id}" ${String(x.id) === String(q.dept || '') ? raw('selected') : ''}>${x.parent_id && depts.some((y) => y.id === x.parent_id) ? '— ' : ''}${x.name}</option>`;

  el.innerHTML = String(html`${pageHead({
    title: 'Bảng điều hành',
    sub: html`${d.scope.label}; số liệu trong kỳ từ ${fmtDate(d.range.from)} đến ${fmtDate(d.range.to)}; cập nhật ${fmtDateTime(d.generated_at)}`,
    actions: html`<button class="btn" data-act="reload">${icon('refresh', 'sm')} Làm mới</button><button class="btn" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}
  <div class="filters no-print">
    <label class="row small" style="gap:6px">Kỳ <select data-f="preset">${Object.entries(PRESETS).map(([k, l]) => html`<option value="${k}" ${k === preset ? raw('selected') : ''}>${l}</option>`)}</select></label>
    <label class="row small" style="gap:6px">Từ <input type="date" data-f="from" value="${rg.from}"></label>
    <label class="row small" style="gap:6px">Đến <input type="date" data-f="to" value="${rg.to}"></label>
    <label class="row small" style="gap:6px">Phòng <select data-f="dept">${d.scope.all ? html`<option value="">Toàn Ban</option>` : html`<option value="">Các phòng tôi phụ trách</option>`}${depts.map(deptOpt)}</select></label>
  </div>

  <div class="grid c4 mb">
    ${t ? tile({ value: num(t.totals.open), label: 'Công việc đang thực hiện', link: t.links.open, sub: `${num(t.totals.review)} chờ duyệt kết quả` }) : ''}
    ${t ? tile({ value: num(t.totals.done), label: 'Hoàn thành trong kỳ', link: t.links.done, tone: 'green', sub: `Đúng hạn ${pctTxt(t.totals.on_time_rate)} (${num(t.totals.on_time)} việc)` }) : ''}
    ${t ? tile({ value: num(t.totals.overdue), label: 'Công việc quá hạn', link: t.links.overdue, tone: t.totals.overdue ? 'red' : 'green' }) : ''}
    ${rq ? tile({ value: num(rq.totals.pending), label: 'Đề xuất chờ duyệt', link: rq.links.pending, sub: `${num(rq.totals.overdue)} quá hạn xử lý` }) : ''}
    ${wf ? tile({ value: num(wf.totals.active), label: 'Phiếu quy trình đang xử lý', link: wf.links.active, sub: `${num(wf.totals.overdue)} quá hạn bước` }) : ''}
    ${dc ? tile({ value: num(dc.totals.overdue), label: 'Văn bản đến quá hạn xử lý', link: dc.links.overdue, tone: dc.totals.overdue ? 'red' : 'green', sub: `${num(dc.totals.open)} đang xử lý` }) : ''}
    ${mt ? tile({ value: num(mt.total), label: 'Cuộc họp tuần này', link: mt.link, sub: `${num(mt.today)} cuộc họp hôm nay` }) : ''}
    ${to ? tile({ value: num(to.total), label: 'Nghỉ phép, công tác hôm nay', link: to.link, sub: `Trên ${num(to.headcount)} người` }) : ''}
  </div>

  <div class="mb">${block(d.tasks, 'Công việc theo phòng', 'check-square', tasksCard)}</div>
  <div class="grid c2 mb">${t ? trendCard(t) : ''}${block(d.requests, 'Đề xuất – phê duyệt', 'send', requestsCard)}</div>
  <div class="grid c2 mb">${block(d.workflow, 'Phiếu quy trình theo bước', 'workflow', workflowCard)}${block(d.docs, 'Văn bản đến quá hạn xử lý', 'inbox', docsCard)}</div>
  <div class="grid c2 mb">${block(d.meetings, 'Lịch họp tuần này', 'calendar', meetingsCard)}${block(d.timeoff, 'Nghỉ phép, công tác hôm nay', 'umbrella', timeoffCard)}</div>
  <p class="small muted">Số liệu chỉ đọc, tổng hợp trực tiếp từ các phân hệ. ${d.scope.all ? 'Bạn xem được số liệu toàn Ban.' : 'Bạn chỉ xem được số liệu các phòng mình phụ trách.'} Bấm vào con số để mở danh sách tương ứng.</p>`);

  const get = (k) => $(`[data-f="${k}"]`, el);
  get('preset').addEventListener('change', () => {
    const v = get('preset').value;
    ctx.setQuery(v === 'custom' ? { preset: 'custom', from: get('from').value, to: get('to').value } : { preset: v, from: '', to: '' }, { replace: true });
  });
  for (const k of ['from', 'to']) get(k).addEventListener('change', () => ctx.setQuery({ preset: 'custom', from: get('from').value, to: get('to').value }, { replace: true }));
  get('dept').addEventListener('change', () => ctx.setQuery({ dept: get('dept').value }, { replace: true }));
  on(el, 'click', '[data-act=reload]', () => ctx.setQuery({}, { replace: true }));
  on(el, 'click', '[data-act=print]', () => window.print());
  void store;
}

export default { routes: [{ path: '/dashboard', render: page }] };
