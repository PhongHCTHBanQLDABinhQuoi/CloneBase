// Giao diện module LIÊN KẾT TỰ ĐỘNG: danh sách luật (bật/tắt, nhân bản, chạy thử, xóa), trình soạn luật
// "Khi <sự kiện> và <điều kiện> thì <hành động>", nhật ký thực thi (lọc, chi tiết, chạy lại khi lỗi), mẫu luật dựng sẵn.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, badge, fmtDateTime, fmtNum, pageHead, tabs, empty, modal, confirmDialog, toast, toastError,
  debounce, loadCss, pager, relTime, dropdownMenu, copyText,
} from '../core/ui.js';

const css = () => loadCss('/css/m-automation.css');
const RUN_STATUS = { success: ['Thành công', 'green'], partial: ['Lỗi một phần', 'orange'], failed: ['Lỗi', 'red'], skipped: ['Bỏ qua', 'gray'], running: ['Đang chạy', 'blue'] };
const TRIGGER = { event: 'Sự kiện', manual: 'Chạy thủ công', retry: 'Chạy lại' };
const RK = {
  user: 'Người cụ thể', dept: 'Phòng', role: 'Vai trò', var: 'Người trong dữ liệu sự kiện',
  var_head: 'Trưởng phòng của người trong dữ liệu', var_leader: 'Lãnh đạo phụ trách của người trong dữ liệu', var_dept: 'Trưởng phòng theo mã phòng trong dữ liệu',
};
const PRIORITY = { low: 'Thấp', normal: 'Bình thường', high: 'Cao', urgent: 'Khẩn' };
const WF_OPS = { advance: 'Chuyển sang bước kế tiếp', rollback: 'Trả về bước trước', complete: 'Hoàn thành phiếu (đang ở bước cuối)', fail: 'Đánh dấu thất bại' };

let metaCache = null;
async function meta(force = false) { if (!metaCache || force) metaCache = await api.get('/automation/meta'); return metaCache; }
const evLabel = (m, name) => (m.events.find((e) => e.name === name) || {}).label || name;

// =====================================================================================================
// MÔ TẢ LUẬT BẰNG CHỮ
// =====================================================================================================
function recText(m, r) {
  if (!r || !r.kind) return '(chưa chọn)';
  switch (r.kind) {
    case 'user': return (store.user(r.id) || {}).full_name || `#${r.id}`;
    case 'dept': return `${r.scope === 'head' ? 'Người đứng đầu' : 'Toàn bộ nhân sự'} ${(store.dept(r.id) || {}).name || `phòng #${r.id}`}`;
    case 'role': return `Vai trò ${(m.roles.find((x) => x.code === r.code) || {}).name || r.code}`;
    default: return `${RK[r.kind]} (${r.field})`;
  }
}
function condText(m, c) {
  const groups = (c && c.groups) || [];
  if (!groups.length || groups.every((g) => !g.items.length)) return 'Mọi trường hợp';
  return groups.filter((g) => g.items.length).map((g) => `(${g.items.map((it) => `${it.source === 'object' ? 'đối tượng.' : ''}${it.field} ${m.ops[it.op]}${['empty', 'not_empty'].includes(it.op) ? '' : ` “${it.value}”`}`).join(g.match === 'any' ? ' hoặc ' : ' và ')})`).join(c.match === 'any' ? ' HOẶC ' : ' VÀ ');
}
function actionText(m, a) {
  const c = a.config || {};
  switch (a.type) {
    case 'create_task': return `Tạo công việc “${c.title}” giao ${recText(m, c.assignee)}`;
    case 'notify': return `Thông báo “${c.title}” tới ${(c.recipients || []).map((r) => recText(m, r)).join(', ')}`;
    case 'workflow': return `${WF_OPS[c.op] || c.op} phiếu ${c.job || '{{id}}'}`;
    case 'create_record': return `Tạo bản ghi trong bảng ${(m.tables.find((t) => t.id === c.table_id) || {}).name || `#${c.table_id}`}`;
    case 'chat': return `Nhắn vào kênh ${(m.conversations.find((x) => x.id === c.conversation_id) || {}).name || `#${c.conversation_id}`}`;
    case 'webhook': return `Gọi webhook ${c.url}`;
    default: return m.actions[a.type] || a.type;
  }
}

// =====================================================================================================
// TRANG CHÍNH
// =====================================================================================================
async function renderMain(host, ctx) {
  css();
  ctx.setTitle('Liên kết tự động');
  const m = await meta(true);
  const tab = ctx.query.tab || 'rules';
  const counts = await api.get('/automation/runs', { size: 1 });
  host.innerHTML = String(html`${pageHead({
    title: 'Liên kết tự động',
    sub: 'Khi một sự kiện xảy ra (đề xuất được duyệt, phiếu quy trình thất bại, bản ghi mới…) và thỏa điều kiện thì hệ thống tự thực hiện hành động. Luật chạy dưới danh nghĩa người lưu luật, không vượt quyền của người đó.',
    actions: html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Tạo luật</button>`,
  })}
  ${tabs([
    { key: 'rules', label: 'Luật', href: '#/automation', icon: 'git-merge' },
    { key: 'runs', label: 'Nhật ký thực thi', href: '#/automation?tab=runs', icon: 'activity', count: (counts.counts.failed || 0) + (counts.counts.partial || 0) || null },
    { key: 'templates', label: 'Mẫu luật dựng sẵn', href: '#/automation?tab=templates', icon: 'layers' },
  ], tab)}<div data-body></div>`);
  const body = $('[data-body]', host);
  on(host, 'click', '[data-act=new]', async () => { const id = await openEditor(null); if (id) ctx.navigate(`/automation/rules/${id}`); });
  if (tab === 'runs') return renderRuns(body, ctx, m, {});
  if (tab === 'templates') return renderTemplates(body, ctx, m);
  return renderRules(body, ctx, m);
}

async function renderRules(body, ctx, m) {
  let q = ctx.query.q || ''; let ev = ctx.query.event || ''; let en = ctx.query.enabled ?? '';
  body.innerHTML = String(html`<div class="filters"><input type="search" placeholder="Tìm theo tên luật" value="${q}" data-q aria-label="Tìm luật">
    <select data-ev aria-label="Lọc theo sự kiện"><option value="">Mọi sự kiện</option>${m.events.map((e) => html`<option value="${e.name}" ${e.name === ev ? raw('selected') : ''}>${e.label}</option>`)}</select>
    <select data-en aria-label="Lọc theo trạng thái"><option value="">Mọi trạng thái</option><option value="1" ${en === '1' ? raw('selected') : ''}>Đang bật</option><option value="0" ${en === '0' ? raw('selected') : ''}>Đang tắt</option></select></div><div data-list></div>`);
  const list = $('[data-list]', body);
  async function load() {
    const rows = await api.get('/automation/rules', { q, event: ev, enabled: en });
    if (!rows.length) { list.innerHTML = String(html`<div class="card">${empty(q || ev || en ? 'Không có luật phù hợp' : 'Chưa có luật nào. Bấm "Tạo luật" hoặc dùng một mẫu luật dựng sẵn.', 'git-merge')}</div>`); return; }
    list.innerHTML = String(html`<div class="table-wrap"><table class="table"><thead><tr><th>Luật</th><th>Khi</th><th>Thì</th><th>Trạng thái</th><th class="num">Số lần chạy</th><th>Lần gần nhất</th><th>Chạy dưới danh nghĩa</th><th></th></tr></thead><tbody>
      ${rows.map((x) => html`<tr class="clickable" data-open="${x.id}"><td><a href="#/automation/rules/${x.id}" class="bold">${x.name}</a>${x.description ? html`<div class="small muted">${x.description}</div>` : ''}</td>
        <td>${x.event_label}</td><td class="small">${x.actions.map((a) => html`<div>${m.actions[a.type]}</div>`)}</td>
        <td>${x.enabled ? badge('Đang bật', 'green') : badge('Đang tắt', 'gray')}</td>
        <td class="num">${fmtNum(x.run_count)}${x.fail_count ? html`<div class="small text-danger">${fmtNum(x.fail_count)} lỗi</div>` : ''}</td>
        <td class="nowrap">${x.last_run_at ? html`${relTime(x.last_run_at)} ${x.last_status ? badge(RUN_STATUS[x.last_status][0], RUN_STATUS[x.last_status][1]) : ''}` : html`<span class="muted">Chưa chạy</span>`}</td>
        <td>${x.run_as_name || ''}</td>
        <td class="nowrap"><button class="btn xs" data-toggle="${x.id}" data-en="${x.enabled ? 1 : 0}">${x.enabled ? 'Tắt' : 'Bật'}</button><button class="btn xs ghost" data-more="${x.id}" aria-label="Thao tác khác">${icon('more', 'sm')}</button></td></tr>`)}
      </tbody></table></div>`);
    list._rows = rows;
  }
  on(body, 'input', '[data-q]', debounce((e) => { q = e.target.value.trim(); load(); }, 350));
  on(body, 'change', '[data-ev]', (e, t) => { ev = t.value; load(); });
  on(body, 'change', 'select[data-en]', (e, t) => { en = t.value; load(); });
  on(list, 'click', 'tr[data-open]', (e, t) => { if (!e.target.closest('a,button')) ctx.navigate(`/automation/rules/${t.dataset.open}`); });
  on(list, 'click', '[data-toggle]', async (e, t) => { try { await api.post(`/automation/rules/${t.dataset.toggle}/toggle`, { enabled: t.dataset.en !== '1' }); load(); } catch (err) { toastError(err); } });
  on(list, 'click', '[data-more]', (e, t) => {
    const r = list._rows.find((x) => String(x.id) === t.dataset.more);
    dropdownMenu(t, ruleMenu(r, ctx, load));
  });
  await load();
}
function ruleMenu(r, ctx, reload) {
  return [
    { label: 'Sửa luật', icon: 'edit', onClick: async () => { if (await openEditor(r.id)) reload(); } },
    { label: 'Chạy thử', icon: 'activity', onClick: () => openTest(r) },
    { label: 'Nhân bản', icon: 'copy', onClick: async () => { try { const x = await api.post(`/automation/rules/${r.id}/duplicate`); toast('Đã nhân bản (bản sao đang tắt để xem lại)', 'success'); ctx.navigate(`/automation/rules/${x.id}`); } catch (e) { toastError(e); } } },
    { label: 'Nhật ký thực thi', icon: 'activity', onClick: () => ctx.navigate(`/automation/rules/${r.id}`) },
    { sep: true },
    { label: 'Xóa luật', icon: 'trash', danger: true, onClick: async () => { if (await confirmDialog(`Xóa luật “${r.name}”? Nhật ký thực thi vẫn được giữ.`, { danger: true, okText: 'Xóa luật' })) { try { await api.del(`/automation/rules/${r.id}`); toast('Đã xóa luật', 'success'); if (ctx.path.startsWith('/automation/rules/')) ctx.navigate('/automation'); else reload(); } catch (e) { toastError(e); } } } },
  ];
}

async function renderTemplates(body, ctx, m) {
  const list = await api.get('/automation/templates');
  body.innerHTML = String(html`<div class="notice mb">Chọn một mẫu để mở trình soạn luật đã điền sẵn; xem lại người nhận, điều kiện rồi lưu. Luật chạy dưới danh nghĩa người lưu.</div>
    <div class="grid c2">${list.map((t, i) => html`<div class="card"><div class="card-body"><h3>${t.title}</h3><p class="muted">${t.description}</p>
      <div class="small mb"><b>Khi:</b> ${evLabel(m, t.rule.event)}. <b>Điều kiện:</b> ${condText(m, t.rule.conditions)}</div>
      <div class="small mb"><b>Thì:</b> ${t.rule.actions.map((a) => m.actions[a.type]).join(', ')}</div>
      <button class="btn primary sm" data-use="${i}">${icon('plus', 'sm')} Dùng mẫu này</button></div></div>`)}</div>`);
  on(body, 'click', '[data-use]', async (e, t) => {
    const tpl = list[Number(t.dataset.use)];
    const id = await openEditor(null, { ...JSON.parse(JSON.stringify(tpl.rule)), template_key: tpl.key, description: tpl.description });
    if (id) ctx.navigate(`/automation/rules/${id}`);
  });
}

// =====================================================================================================
// NHẬT KÝ THỰC THI
// =====================================================================================================
async function renderRuns(body, ctx, m, { ruleId = null } = {}) {
  const st = { status: ctx.query.status || '', rule_id: ruleId || ctx.query.rule_id || '', page: 1 };
  const rules = ruleId ? [] : await api.get('/automation/rules');
  body.innerHTML = String(html`<div class="filters">
    <select data-st aria-label="Lọc trạng thái"><option value="">Mọi trạng thái</option>${Object.entries(RUN_STATUS).map(([k, [l]]) => html`<option value="${k}" ${k === st.status ? raw('selected') : ''}>${l}</option>`)}</select>
    ${ruleId ? '' : html`<select data-rule aria-label="Lọc theo luật"><option value="">Mọi luật</option>${rules.map((r) => html`<option value="${r.id}" ${String(r.id) === String(st.rule_id) ? raw('selected') : ''}>${r.name}</option>`)}</select>`}
    <button class="btn sm" data-reload>${icon('refresh', 'sm')} Tải lại</button></div><div data-list></div>`);
  const list = $('[data-list]', body);
  async function load() {
    const r = await api.get('/automation/runs', { status: st.status, rule_id: st.rule_id, page: st.page, size: 30 });
    const c = r.counts || {};
    list.innerHTML = String(html`<div class="row wrap mb small">${Object.entries(RUN_STATUS).filter(([k]) => c[k]).map(([k, [l, col]]) => html`${badge(`${l}: ${fmtNum(c[k])}`, col)} `)}</div>
      ${r.rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Thời điểm</th>${ruleId ? '' : html`<th>Luật</th>`}<th>Sự kiện</th><th>Kết quả</th><th>Lý do, lỗi</th><th>Kích hoạt</th><th class="num">Thời gian</th></tr></thead><tbody>
      ${r.rows.map((x) => html`<tr class="clickable" data-run="${x.id}"><td class="nowrap"><a href="#/automation/runs/${x.id}">${fmtDateTime(x.started_at)}</a></td>${ruleId ? '' : html`<td>${x.rule_name}</td>`}
        <td>${x.event_label}${x.depth ? html`<div class="small muted">Chuỗi cấp ${x.depth}</div>` : ''}</td><td>${badge(...RUN_STATUS[x.status] || [x.status, 'gray'])}${x.retried_at ? html`<div class="small muted">Đã chạy lại</div>` : ''}</td>
        <td class="small au-reason">${x.reason || ''}</td><td class="small">${TRIGGER[x.trigger] || x.trigger}<div class="muted">${x.run_as_name || ''}</div></td><td class="num small">${x.duration_ms !== null && x.duration_ms !== undefined ? `${fmtNum(x.duration_ms)} ms` : ''}</td></tr>`)}</tbody></table></div>
      ${pager({ page: r.page, size: r.size, total: r.total })}` : html`<div class="card">${empty('Chưa có lần chạy nào', 'activity')}</div>`}`);
  }
  on(body, 'change', '[data-st]', (e, t) => { st.status = t.value; st.page = 1; load(); });
  on(body, 'change', '[data-rule]', (e, t) => { st.rule_id = t.value; st.page = 1; load(); });
  on(body, 'click', '[data-reload]', () => load());
  on(list, 'click', '[data-page]', (e, t) => { st.page = Number(t.dataset.page); load(); });
  on(list, 'click', 'tr[data-run]', (e, t) => { if (!e.target.closest('a')) ctx.navigate(`/automation/runs/${t.dataset.run}`); });
  await load();
}

async function renderRun(host, ctx) {
  css();
  const m = await meta();
  const x = await api.get(`/automation/runs/${ctx.params.id}`);
  ctx.setTitle(`Lần chạy #${x.id}`);
  host.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/automation?tab=runs">Nhật ký thực thi</a>`, title: `Lần chạy #${x.id}: ${x.rule_name}`,
    sub: html`${badge(...RUN_STATUS[x.status] || [x.status, 'gray'])} ${x.event_label}, ${fmtDateTime(x.started_at)}`,
    actions: html`${x.rule_exists ? html`<a class="btn" href="#/automation/rules/${x.rule_id}">${icon('git-merge', 'sm')} Xem luật</a>` : ''}
      ${['failed', 'partial'].includes(x.status) && !x.retried_at && x.rule_exists ? html`<button class="btn primary" data-retry>${icon('refresh', 'sm')} Chạy lại hành động lỗi</button>` : ''}`,
  })}
  <div class="grid side"><div class="stack">
    <div class="card"><div class="card-head"><h3>Kết quả từng hành động</h3></div><div class="card-body">
      ${x.results.length ? html`<div class="list">${x.results.map((r) => html`<div class="list-item"><span class="${r.ok ? 'text-success' : 'text-danger'}">${icon(r.ok ? 'check' : 'x', 'sm')}</span>
        <div class="grow"><div class="bold">${m.actions[r.type] || r.type}</div><div class="small ${r.ok ? 'muted' : 'text-danger'}">${r.message || ''}</div></div>
        ${r.ref && r.ref.link ? html`<a class="btn xs" href="#${r.ref.link}">Mở</a>` : ''}</div>`)}</div>` : html`<div class="muted">${x.reason || 'Không có hành động nào được chạy'}</div>`}
    </div></div>
    <div class="card"><div class="card-head"><h3>Dữ liệu sự kiện (đã rút gọn, bỏ trường nhạy cảm)</h3><div class="actions"><button class="btn xs" data-copy>${icon('copy', 'sm')} Sao chép</button></div></div><div class="card-body"><pre class="au-pre">${JSON.stringify(x.payload, null, 2)}</pre></div></div>
  </div>
  <div class="card"><div class="card-body"><div class="detail-grid au-dg">
    <div class="k">Luật</div><div>${x.rule_name}</div>
    <div class="k">Sự kiện</div><div>${x.event_label}<div class="small muted">${x.event}</div></div>
    <div class="k">Kích hoạt</div><div>${TRIGGER[x.trigger] || x.trigger}${x.triggered_by_name ? `, bởi ${x.triggered_by_name}` : ''}</div>
    <div class="k">Chạy dưới danh nghĩa</div><div>${x.run_as_name || ''}</div>
    <div class="k">Cấp trong chuỗi</div><div>${x.depth}${x.chain_names.length ? html`<div class="small muted">Sau luật: ${x.chain_names.join(', ')}</div>` : ''}</div>
    <div class="k">Bắt đầu</div><div>${fmtDateTime(x.started_at)}</div>
    <div class="k">Kết thúc</div><div>${fmtDateTime(x.finished_at)}${x.duration_ms !== null ? `, ${fmtNum(x.duration_ms)} ms` : ''}</div>
    ${x.reason ? html`<div class="k">Lý do</div><div class="text-danger">${x.reason}</div>` : ''}
    ${x.retry_of ? html`<div class="k">Chạy lại của</div><div><a href="#/automation/runs/${x.retry_of}">Lần chạy #${x.retry_of}</a></div>` : ''}
    ${x.retries.length ? html`<div class="k">Đã chạy lại</div><div>${x.retries.map((r) => html`<div><a href="#/automation/runs/${r.id}">#${r.id}</a> ${badge(...RUN_STATUS[r.status] || [r.status, 'gray'])}</div>`)}</div>` : ''}
  </div></div></div></div>`);
  on(host, 'click', '[data-copy]', () => copyText(JSON.stringify(x.payload, null, 2)));
  on(host, 'click', '[data-retry]', async (e, t) => {
    t.disabled = true;
    try { const r = await api.post(`/automation/runs/${x.id}/retry`); toast(r.status === 'success' ? 'Chạy lại thành công' : 'Chạy lại vẫn lỗi', r.status === 'success' ? 'success' : 'error'); ctx.navigate(`/automation/runs/${r.runId}`); } catch (err) { toastError(err); t.disabled = false; }
  });
}

// =====================================================================================================
// CHI TIẾT LUẬT
// =====================================================================================================
async function renderRule(host, ctx) {
  css();
  const m = await meta(true);
  const r = await api.get(`/automation/rules/${ctx.params.id}`);
  ctx.setTitle(r.name);
  host.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/automation">Liên kết tự động</a>`, title: r.name,
    sub: html`${r.enabled ? badge('Đang bật', 'green') : badge('Đang tắt', 'gray')} ${r.description || ''}`,
    actions: html`<button class="btn" data-act="test">${icon('activity', 'sm')} Chạy thử</button><button class="btn" data-act="toggle">${r.enabled ? 'Tắt luật' : 'Bật luật'}</button>
      <button class="btn" data-act="more">${icon('more', 'sm')} Khác</button><button class="btn primary" data-act="edit">${icon('edit', 'sm')} Sửa luật</button>`,
  })}
  ${!r.run_as_ok ? html`<div class="notice mb au-warn">${icon('alert', 'sm')} ${r.run_as_error}. Mở “Sửa luật” và lưu lại để luật chạy dưới danh nghĩa của bạn.</div>` : ''}
  <div class="grid c2 mb">
    <div class="card"><div class="card-head"><h3>Nội dung luật</h3></div><div class="card-body"><div class="au-rule">
      <div class="au-step"><span class="au-k">Khi</span><div>${r.event_label}</div></div>
      <div class="au-step"><span class="au-k">Và</span><div>${condText(m, r.conditions)}</div></div>
      <div class="au-step"><span class="au-k">Thì</span><div>${r.actions.map((a, i) => html`<div>${i + 1}. ${actionText(m, a)}</div>`)}</div></div></div></div></div>
    <div class="card"><div class="card-head"><h3>Thông tin</h3></div><div class="card-body"><div class="detail-grid au-dg">
      <div class="k">Chạy dưới danh nghĩa</div><div>${r.run_as_name || ''}<div class="small muted">Người lưu luật gần nhất; hành động được kiểm quyền theo người này</div></div>
      <div class="k">Số lần chạy</div><div>${fmtNum(r.run_count)} (thành công ${fmtNum(r.success_count)}, lỗi ${fmtNum(r.fail_count)})</div>
      <div class="k">Sự kiện không khớp điều kiện</div><div>${fmtNum(r.nomatch_count)}</div>
      <div class="k">Bỏ qua do không có quyền xem</div><div>${fmtNum(r.denied_count)}</div>
      <div class="k">Bỏ qua chống vòng lặp</div><div>${fmtNum(r.loop_skip_count)}</div>
      <div class="k">Sự kiện gần nhất</div><div>${r.last_event_at ? fmtDateTime(r.last_event_at) : 'Chưa có'}</div>
      <div class="k">Tạo</div><div>${r.created_by_name || ''}, ${fmtDateTime(r.created_at)}</div>
      <div class="k">Sửa lần cuối</div><div>${r.updated_by_name || ''}, ${fmtDateTime(r.updated_at)}</div>
    </div></div></div></div>
  <h2>Nhật ký thực thi</h2><div data-runs></div>`);
  on(host, 'click', '[data-act]', async (e, t) => {
    const a = t.dataset.act;
    try {
      if (a === 'edit') { if (await openEditor(r.id)) renderRule(host, ctx); }
      if (a === 'test') openTest(r);
      if (a === 'toggle') { await api.post(`/automation/rules/${r.id}/toggle`, { enabled: !r.enabled }); renderRule(host, ctx); }
      if (a === 'more') dropdownMenu(t, ruleMenu(r, ctx, () => renderRule(host, ctx)).filter((x) => !x.label || !/Sửa luật|Chạy thử|Nhật ký/.test(x.label)));
    } catch (err) { toastError(err); }
  });
  await renderRuns($('[data-runs]', host), ctx, m, { ruleId: r.id });
}

// =====================================================================================================
// CHẠY THỬ
// =====================================================================================================
async function openTest(rule, unsaved = null) {
  const ev = unsaved ? unsaved.event : rule.event;
  let sample = {};
  try { sample = await api.get('/automation/sample', { event: ev }); } catch (_) { sample = { id: 1, title: 'Dữ liệu mẫu', actor_id: store.me.id }; }
  const m = modal({
    title: unsaved ? 'Chạy thử luật đang soạn' : `Chạy thử: ${rule.name}`, size: 'lg',
    body: html`<div class="small muted mb">Sửa dữ liệu sự kiện mẫu (JSON) rồi bấm "Đánh giá" để xem điều kiện có khớp và nội dung hành động sau khi thay biến. "Đánh giá" không thực hiện hành động.</div>
      <textarea rows="8" class="au-json" data-payload spellcheck="false">${JSON.stringify(sample, null, 2)}</textarea><div data-out class="mt"></div>`,
    footer: html`<button class="btn" data-close>Đóng</button>${unsaved ? '' : html`<button class="btn warning" data-exec>Chạy thật với dữ liệu này</button>`}<button class="btn primary" data-eval>Đánh giá</button>`,
  });
  const meta0 = await meta();
  const out = $('[data-out]', m.el);
  const getPayload = () => { try { return JSON.parse($('[data-payload]', m.el).value || '{}'); } catch { toast('Dữ liệu JSON không hợp lệ', 'error'); return null; } };
  const show = (r) => {
    out.innerHTML = String(html`<div class="mb">${r.matched ? badge('Điều kiện KHỚP: luật sẽ chạy', 'green') : badge('Điều kiện KHÔNG khớp: luật không chạy', 'orange')} <span class="small muted">Chạy dưới danh nghĩa ${r.run_as}</span></div>
      <div class="small mb">Đối tượng đọc lại: ${({ ok: 'đọc được', none: 'sự kiện không có đối tượng đọc lại', missing: 'không tìm thấy', denied: 'người chạy luật không có quyền xem (luật sẽ bị bỏ qua)' })[r.object.status] || r.object.status}${r.object.label ? ` (${r.object.label})` : ''}</div>
      ${r.conditions.length ? html`<table class="table small mb"><thead><tr><th>Điều kiện</th><th>Giá trị thực tế</th><th>Kết quả</th></tr></thead><tbody>${r.conditions.map((c) => html`<tr><td>Nhóm ${c.group + 1}: ${c.source === 'object' ? 'đối tượng.' : ''}${c.field} ${meta0.ops[c.op]} ${c.value}</td><td>${c.actual}</td><td>${c.ok ? badge('Đúng', 'green') : badge('Sai', 'gray')}</td></tr>`)}</tbody></table>` : ''}
      <div class="bold mb">Xem trước hành động</div>${r.preview.map((p) => html`<div class="card card-body mb small"><b>${p.label}</b>${p.title ? html`<div>Tiêu đề: ${p.title}</div>` : ''}${p.assignee ? html`<div>Người chủ trì: ${p.assignee}</div>` : ''}
        ${p.recipients ? html`<div>Người nhận: ${p.recipients.join(', ') || '(không xác định)'}</div>` : ''}${p.body ? html`<div>Nội dung: ${p.body}</div>` : ''}${p.values ? html`<div>Giá trị: ${p.values.join(' | ')}</div>` : ''}${p.url ? html`<div>Địa chỉ: ${p.url}</div>` : ''}${p.data ? html`<div>Dữ liệu: ${JSON.stringify(p.data)}</div>` : ''}${p.error ? html`<div class="text-danger">${p.error}</div>` : ''}</div>`)}
      ${r.run ? html`<div class="mt">${badge(...RUN_STATUS[r.run.status])} <a href="#/automation/runs/${r.run.runId}">Xem lần chạy #${r.run.runId}</a>${r.run.reason ? html`<div class="small text-danger">${r.run.reason}</div>` : ''}</div>` : ''}`);
  };
  $('[data-eval]', m.el).addEventListener('click', async () => {
    const p = getPayload(); if (!p) return;
    try { show(unsaved ? await api.post('/automation/test', { rule: unsaved, payload: p }) : await api.post(`/automation/rules/${rule.id}/test`, { payload: p })); } catch (e) { toastError(e); }
  });
  const ex = $('[data-exec]', m.el);
  if (ex) ex.addEventListener('click', async () => {
    const p = getPayload(); if (!p) return;
    if (!(await confirmDialog('Chạy thật luật với dữ liệu này? Các hành động (giao việc, gửi thông báo, webhook…) sẽ được thực hiện và ghi nhật ký.', { okText: 'Chạy thật' }))) return;
    try { show(await api.post(`/automation/rules/${rule.id}/test`, { payload: p, execute: true })); } catch (e) { toastError(e); }
  });
}

// =====================================================================================================
// TRÌNH SOẠN LUẬT
// =====================================================================================================
const blankAction = (type) => ({
  type,
  config: {
    create_task: { title: 'Xử lý: {{title}}', description: '', assignee: { kind: 'user', id: null }, due: { kind: 'days', days: 3 }, priority: 'normal', followers: [], require_approval: true },
    notify: { recipients: [{ kind: 'user', id: null }], title: '{{event_label}}: {{title}}', body: '', link: '' },
    workflow: { op: 'advance', job: '{{id}}', note: '', reason: '' },
    create_record: { table_id: null, values: [] },
    chat: { conversation_id: null, body: '{{event_label}}: {{title}}' },
    webhook: { url: 'https://', secret: '', fields: [] },
  }[type],
});
const getAt = (o, path) => path.split('.').reduce((a, p) => (a === undefined || a === null ? a : a[p]), o);
function setAt(o, path, v) { const ps = path.split('.'); const last = ps.pop(); const t = ps.reduce((a, p) => a[p], o); t[last] = v; }

async function openEditor(ruleId, preset = null) {
  const m0 = await meta(true);
  let rule;
  if (ruleId) rule = await api.get(`/automation/rules/${ruleId}`);
  const st = JSON.parse(JSON.stringify(rule || preset || { name: '', description: '', event: 'request.approved', enabled: true, conditions: { match: 'all', groups: [] }, actions: [blankAction('notify')] }));
  st.conditions = st.conditions || { match: 'all', groups: [] };
  if (st.enabled === undefined) st.enabled = true;
  const tableCols = new Map();
  const loadCols = async (tid) => { if (!tid || tableCols.has(tid)) return; try { tableCols.set(tid, (await api.get(`/tables/${tid}`)).columns.filter((c) => !['formula', 'file'].includes(c.type))); } catch (_) { tableCols.set(tid, []); } };
  for (const a of st.actions) if (a.type === 'create_record' && a.config.table_id) await loadCols(a.config.table_id);
  return new Promise((resolve) => {
    let saved = null;
    const m = modal({
      title: rule ? `Sửa luật: ${rule.name}` : 'Tạo luật liên kết tự động', size: 'xl',
      body: html`<div data-ed></div>`,
      footer: html`<button class="btn left" data-test>${icon('activity', 'sm')} Chạy thử</button><button class="btn" data-close>Hủy</button><button class="btn primary" data-save>Lưu luật</button>`,
      onClose: () => resolve(saved),
    });
    const ed = $('[data-ed]', m.el);
    const fieldsOf = () => {
      const e = m0.events.find((x) => x.name === st.event) || { fields: [] };
      return { payload: e.fields, object: e.object ? e.object.fields : [] , objLabel: e.object ? e.object.label : null };
    };
    const userOpts = (sel) => html`<option value="">— Chọn người —</option>${store.users.filter((u) => u.status !== 'disabled').map((u) => html`<option value="${u.id}" ${String(u.id) === String(sel) ? raw('selected') : ''}>${u.full_name}${u.department_name ? `, ${u.department_name}` : ''}</option>`)}`;
    const recEditor = (path, r, { removable = false } = {}) => html`<div class="row wrap au-rec">
      <select data-p="${path}.kind" data-re>${Object.entries(RK).map(([k, l]) => html`<option value="${k}" ${k === r.kind ? raw('selected') : ''}>${l}</option>`)}</select>
      ${r.kind === 'user' ? html`<select data-p="${path}.id" data-num>${userOpts(r.id)}</select>` : ''}
      ${r.kind === 'dept' ? html`<select data-p="${path}.id" data-num><option value="">— Chọn phòng —</option>${store.depts.map((d) => html`<option value="${d.id}" ${String(d.id) === String(r.id) ? raw('selected') : ''}>${d.name}</option>`)}</select>
        <select data-p="${path}.scope"><option value="head" ${r.scope === 'head' ? raw('selected') : ''}>Trưởng phòng (hoặc phó)</option><option value="all" ${r.scope !== 'head' ? raw('selected') : ''}>Toàn bộ nhân sự phòng</option></select>` : ''}
      ${r.kind === 'role' ? html`<select data-p="${path}.code"><option value="">— Chọn vai trò —</option>${m0.roles.map((x) => html`<option value="${x.code}" ${x.code === r.code ? raw('selected') : ''}>${x.name}</option>`)}</select>` : ''}
      ${r.kind && r.kind.startsWith('var') ? html`<input type="text" list="au-fields" data-p="${path}.field" value="${r.field || ''}" placeholder="VD: actor_id, requester_id, obj.created_by">` : ''}
      ${removable ? html`<button type="button" class="btn xs ghost" data-rm="${path}" title="Bỏ">${icon('x', 'sm')}</button>` : ''}</div>`;
    const recList = (path, list, label) => html`<div class="field"><label class="lbl">${label}</label>${(list || []).map((r, i) => recEditor(`${path}.${i}`, r, { removable: true }))}
      <button type="button" class="btn xs" data-addrec="${path}">${icon('plus', 'sm')} Thêm</button></div>`;
    const inp = (path, label, { ph = '', area = false, rows = 2, help = '' } = {}) => html`<div class="field"><label class="lbl">${label}</label>${area ? html`<textarea rows="${rows}" data-p="${path}" placeholder="${ph}">${getAt(st, path) || ''}</textarea>` : html`<input type="text" data-p="${path}" value="${getAt(st, path) ?? ''}" placeholder="${ph}">`}${help ? html`<div class="help">${help}</div>` : ''}</div>`;
    const actionHtml = (a, i) => {
      const p = `actions.${i}.config`; const c = a.config;
      let inner = '';
      switch (a.type) {
        case 'create_task':
          inner = html`${!m0.has.can_task ? html`<div class="text-danger small">Bạn không có quyền giao việc nên không lưu được hành động này.</div>` : ''}
            ${inp(`${p}.title`, 'Tiêu đề công việc *', { ph: 'Có thể dùng biến, VD: Thực hiện mua sắm theo đề xuất {{code}}' })}
            ${inp(`${p}.description`, 'Mô tả', { area: true })}
            <div class="field"><label class="lbl">Người chủ trì *</label>${recEditor(`${p}.assignee`, c.assignee || { kind: 'user' })}</div>
            <div class="row wrap"><div class="field"><label class="lbl">Hạn hoàn thành</label><select data-p="${p}.due.kind" data-re><option value="none" ${c.due.kind === 'none' ? raw('selected') : ''}>Không đặt hạn</option><option value="days" ${c.due.kind === 'days' ? raw('selected') : ''}>Sau số ngày làm việc</option><option value="var" ${c.due.kind === 'var' ? raw('selected') : ''}>Theo trường ngày trong dữ liệu</option></select></div>
              ${c.due.kind === 'days' ? html`<div class="field"><label class="lbl">Số ngày làm việc</label><input type="number" min="0" max="365" data-p="${p}.due.days" data-num value="${c.due.days ?? 3}"></div>` : ''}
              ${c.due.kind === 'var' ? html`<div class="field"><label class="lbl">Trường ngày</label><input type="text" list="au-fields" data-p="${p}.due.field" value="${c.due.field || ''}" placeholder="VD: obj.due_date"></div>` : ''}
              <div class="field"><label class="lbl">Độ ưu tiên</label><select data-p="${p}.priority">${Object.entries(PRIORITY).map(([k, l]) => html`<option value="${k}" ${k === c.priority ? raw('selected') : ''}>${l}</option>`)}</select></div></div>
            ${recList(`${p}.followers`, c.followers, 'Người theo dõi')}`;
          break;
        case 'notify':
          inner = html`${recList(`${p}.recipients`, c.recipients, 'Người nhận *')}${inp(`${p}.title`, 'Tiêu đề thông báo *')}${inp(`${p}.body`, 'Nội dung', { area: true })}
            ${inp(`${p}.link`, 'Đường dẫn khi bấm thông báo', { ph: 'Để trống: mở đối tượng của sự kiện. VD: /requests/{{id}}', help: 'Đường dẫn trong hệ thống, bắt đầu bằng "/"' })}`;
          break;
        case 'workflow':
          inner = html`${!m0.has.workflow ? html`<div class="text-danger small">Module Quy trình chưa cài đặt.</div>` : ''}
            <div class="row wrap"><div class="field"><label class="lbl">Thao tác</label><select data-p="${p}.op" data-re>${Object.entries(WF_OPS).map(([k, l]) => html`<option value="${k}" ${k === c.op ? raw('selected') : ''}>${l}</option>`)}</select></div>
            <div class="field"><label class="lbl">Mã số phiếu (id)</label><input type="text" data-p="${p}.job" value="${c.job || '{{id}}'}" placeholder="{{id}}"></div></div>
            ${c.op === 'fail' ? inp(`${p}.reason`, 'Lý do thất bại *', { help: 'Nếu lý do không có trong danh sách lý do của quy trình, hệ thống ghi lý do "Khác" kèm nội dung này' }) : ''}
            ${inp(`${p}.note`, 'Ghi chú', { area: true })}<div class="small muted">Người lưu luật phải là người đang xử lý hoặc quản lý quy trình của phiếu; nếu không, hành động bị từ chối và ghi lỗi.</div>`;
          break;
        case 'create_record': {
          const cols = tableCols.get(c.table_id) || [];
          inner = html`<div class="field"><label class="lbl">Bảng dữ liệu (bạn có quyền Biên tập)</label><select data-p="${p}.table_id" data-num data-tbl="${i}"><option value="">— Chọn bảng —</option>${m0.tables.map((t) => html`<option value="${t.id}" ${t.id === c.table_id ? raw('selected') : ''}>${t.name}</option>`)}</select></div>
            ${c.table_id ? html`<div class="au-vals">${cols.map((col) => { const vi = (c.values || []).find((v) => v.col_id === col.id); return html`<div class="field"><label class="lbl">${col.name}${col.is_primary || col.required ? ' *' : ''}</label><input type="text" data-rv="${i}" data-col="${col.id}" value="${vi ? vi.value : ''}" placeholder="Giá trị hoặc biến, VD: {{title}}"></div>`; })}</div>` : ''}`;
          break;
        }
        case 'chat':
          inner = html`<div class="field"><label class="lbl">Kênh tin nhắn (bạn là thành viên)</label><select data-p="${p}.conversation_id" data-num><option value="">— Chọn kênh —</option>${m0.conversations.map((x) => html`<option value="${x.id}" ${x.id === c.conversation_id ? raw('selected') : ''}>${x.name}</option>`)}</select></div>
            ${inp(`${p}.body`, 'Nội dung tin nhắn *', { area: true, rows: 3 })}`;
          break;
        case 'webhook':
          inner = html`${inp(`${p}.url`, 'Địa chỉ webhook (https:// hoặc http:// nội bộ) *')}
            <div class="field"><label class="lbl">Khóa ký HMAC-SHA256</label><div class="row"><input type="text" data-p="${p}.secret" value="${c.secret || ''}" placeholder="${c.secret_set ? 'Đã có khóa: để trống để giữ nguyên' : 'Để trống: hệ thống tự tạo khóa ngẫu nhiên'}" autocomplete="off">
              ${c.secret_set && ruleId ? html`<button type="button" class="btn sm" data-secret="${a.id}">Xem khóa</button>` : ''}</div>
              <div class="help">Máy nhận kiểm tra tiêu đề X-QTDH-Signature = "sha256=" + HMAC-SHA256(khóa, X-QTDH-Timestamp + "." + nội dung). Dữ liệu gửi đi đã bỏ trường nhạy cảm.</div></div>
            <div class="field"><label class="lbl">Trường dữ liệu bổ sung</label>${(c.fields || []).map((f, j) => html`<div class="row mb"><input type="text" data-p="${p}.fields.${j}.key" value="${f.key}" placeholder="ten_truong" class="au-key"><input type="text" data-p="${p}.fields.${j}.value" value="${f.value}" placeholder="Giá trị hoặc biến"><button type="button" class="btn xs ghost" data-rmf="${p}.fields.${j}">${icon('x', 'sm')}</button></div>`)}
              <button type="button" class="btn xs" data-addf="${p}.fields">${icon('plus', 'sm')} Thêm trường</button></div>`;
          break;
        default: inner = '';
      }
      return html`<div class="card au-action"><div class="card-head"><b>${i + 1}.</b><select data-atype="${i}" aria-label="Loại hành động">${Object.entries(m0.actions).map(([k, l]) => html`<option value="${k}" ${k === a.type ? raw('selected') : ''}>${l}</option>`)}</select>
        <div class="actions"><button type="button" class="btn xs ghost" data-amv="${i}:-1" ${i === 0 ? raw('disabled') : ''} title="Lên">${icon('arrow-up', 'sm')}</button><button type="button" class="btn xs ghost" data-amv="${i}:1" ${i === st.actions.length - 1 ? raw('disabled') : ''} title="Xuống">${icon('arrow-down', 'sm')}</button><button type="button" class="btn xs ghost" data-arm="${i}" title="Bỏ hành động">${icon('trash', 'sm')}</button></div></div>
        <div class="card-body au-form">${inner}</div></div>`;
    };
    const render = () => {
      const fs = fieldsOf();
      const groups = st.conditions.groups;
      ed.innerHTML = String(html`<datalist id="au-fields">${fs.payload.map((f) => html`<option value="${f}">`)}${fs.object.map((f) => html`<option value="obj.${f}">`)}</datalist>
        <datalist id="au-objfields">${fs.object.map((f) => html`<option value="${f}">`)}</datalist>
        <div class="grid c2"><div class="field"><label class="lbl">Tên luật *</label><input type="text" data-p="name" value="${st.name}" maxlength="200" placeholder="VD: Giao việc mua sắm sau khi đề xuất được duyệt"></div>
          <div class="field"><label class="lbl">Trạng thái</label><label class="check"><input type="checkbox" data-p="enabled" data-bool ${st.enabled ? raw('checked') : ''}> Bật luật sau khi lưu</label></div></div>
        <div class="field mt"><label class="lbl">Mô tả</label><input type="text" data-p="description" value="${st.description || ''}" maxlength="1000"></div>
        <div class="au-section"><span class="au-k">Khi</span><select data-p="event" data-re aria-label="Sự kiện">${[...new Set(m0.events.map((e) => e.group))].map((g) => html`<optgroup label="${g}">${m0.events.filter((e) => e.group === g).map((e) => html`<option value="${e.name}" ${e.name === st.event ? raw('selected') : ''}>${e.label}</option>`)}</optgroup>`)}</select>
          <span class="small muted">${fs.objLabel ? `Đối tượng đọc lại: ${fs.objLabel}` : 'Sự kiện này chỉ có dữ liệu đi kèm (không đọc lại đối tượng)'}</span></div>
        <div class="au-section au-cond"><div class="row wrap"><span class="au-k">Và</span>
          ${groups.length ? html`<select data-p="conditions.match"><option value="all" ${st.conditions.match !== 'any' ? raw('selected') : ''}>tất cả nhóm điều kiện đúng (VÀ)</option><option value="any" ${st.conditions.match === 'any' ? raw('selected') : ''}>một nhóm bất kỳ đúng (HOẶC)</option></select>` : html`<span class="muted">Không có điều kiện: chạy với mọi sự kiện</span>`}</div>
          ${groups.map((g, gi) => html`<div class="au-group"><div class="row between mb"><div class="row">Nhóm ${gi + 1}: <select data-p="conditions.groups.${gi}.match"><option value="all" ${g.match !== 'any' ? raw('selected') : ''}>tất cả điều kiện đúng (VÀ)</option><option value="any" ${g.match === 'any' ? raw('selected') : ''}>một điều kiện bất kỳ đúng (HOẶC)</option></select></div><button type="button" class="btn xs ghost" data-grm="${gi}">${icon('trash', 'sm')} Bỏ nhóm</button></div>
            ${g.items.map((it, ii) => { const ip = `conditions.groups.${gi}.items.${ii}`; return html`<div class="row wrap au-item">
              <select data-p="${ip}.source" data-re><option value="payload" ${it.source !== 'object' ? raw('selected') : ''}>Dữ liệu sự kiện</option><option value="object" ${it.source === 'object' ? raw('selected') : ''} ${fs.objLabel ? '' : raw('disabled')}>Đối tượng đọc lại</option></select>
              <input type="text" data-p="${ip}.field" value="${it.field}" list="${it.source === 'object' ? 'au-objfields' : 'au-fields'}" placeholder="Tên trường" class="au-field">
              <select data-p="${ip}.op" data-re>${Object.entries(m0.ops).map(([k, l]) => html`<option value="${k}" ${k === it.op ? raw('selected') : ''}>${l}</option>`)}</select>
              ${['empty', 'not_empty'].includes(it.op) ? '' : html`<input type="text" data-p="${ip}.value" value="${it.value}" placeholder="Giá trị">`}
              <button type="button" class="btn xs ghost" data-irm="${gi}:${ii}" title="Bỏ điều kiện">${icon('x', 'sm')}</button></div>`; })}
            <button type="button" class="btn xs" data-iadd="${gi}">${icon('plus', 'sm')} Thêm điều kiện</button></div>`)}
          <button type="button" class="btn sm" data-gadd>${icon('plus', 'sm')} Thêm nhóm điều kiện</button>
          <div class="small muted mt">So sánh không phân biệt hoa thường, có dấu hay không dấu. Trường "Đối tượng đọc lại" chỉ đọc được khi người lưu luật có quyền xem đối tượng.</div></div>
        <div class="au-section"><span class="au-k">Thì</span><span class="small muted">Các hành động chạy lần lượt; hành động lỗi được ghi nhật ký và có thể chạy lại.</span></div>
        ${st.actions.map(actionHtml)}
        <button type="button" class="btn sm" data-aadd>${icon('plus', 'sm')} Thêm hành động</button>
        <details class="mt au-vars"><summary>Biến dùng trong tiêu đề, nội dung</summary><div class="small">
          <div><code>{{id}}</code>, <code>{{title}}</code>, <code>{{actor_id}}</code>, <code>{{actor_name}}</code> và các trường của dữ liệu sự kiện: ${fs.payload.map((f) => html`<code>{{${f}}}</code> `)}</div>
          ${fs.object.length ? html`<div>Trường của đối tượng đọc lại: ${fs.object.map((f) => html`<code>{{obj.${f}}}</code> `)}</div>` : ''}
          <div>Chung: <code>{{event_label}}</code>, <code>{{rule_name}}</code>, <code>{{link}}</code> (đường dẫn đối tượng), <code>{{today}}</code>, <code>{{now}}</code>.</div>
          <div>Bộ lọc: <code>{{requester_id|name}}</code> đổi mã người thành họ tên; <code>{{obj.due_date|date}}</code> định dạng ngày/tháng/năm.</div></div></details>`);
    };
    const reRender = () => { const y = m.body.scrollTop; render(); m.body.scrollTop = y; };
    const conv = (t) => (t.hasAttribute('data-bool') ? t.checked : (t.hasAttribute('data-num') ? (t.value === '' ? null : Number(t.value)) : t.value));
    on(ed, 'input', '[data-p]', (e, t) => { if (t.tagName !== 'SELECT') setAt(st, t.dataset.p, conv(t)); });
    on(ed, 'change', '[data-p]', async (e, t) => {
      setAt(st, t.dataset.p, conv(t));
      if (t.dataset.tbl !== undefined) { const a = st.actions[Number(t.dataset.tbl)]; a.config.values = []; await loadCols(a.config.table_id); reRender(); return; }
      if (t.hasAttribute('data-re')) {
        const p = t.dataset.p;
        if (p.endsWith('.kind') && !p.endsWith('due.kind')) { const r = getAt(st, p.slice(0, -5)); Object.keys(r).forEach((x) => { if (x !== 'kind') delete r[x]; }); if (r.kind === 'dept') r.scope = 'head'; }
        if (/\.source$/.test(p)) { const it = getAt(st, p.slice(0, -7)); it.field = it.field.replace(/^obj\./, ''); }
        reRender();
      }
    });
    on(ed, 'input', '[data-rv]', (e, t) => {
      const a = st.actions[Number(t.dataset.rv)];
      a.config.values = (a.config.values || []).filter((v) => v.col_id !== Number(t.dataset.col));
      if (t.value.trim()) a.config.values.push({ col_id: Number(t.dataset.col), value: t.value });
    });
    on(ed, 'change', '[data-atype]', (e, t) => { st.actions[Number(t.dataset.atype)] = blankAction(t.value); reRender(); });
    on(ed, 'click', '[data-aadd]', () => { st.actions.push(blankAction('notify')); reRender(); });
    on(ed, 'click', '[data-arm]', (e, t) => { st.actions.splice(Number(t.dataset.arm), 1); reRender(); });
    on(ed, 'click', '[data-amv]', (e, t) => { const [i, d] = t.dataset.amv.split(':').map(Number); [st.actions[i], st.actions[i + d]] = [st.actions[i + d], st.actions[i]]; reRender(); });
    on(ed, 'click', '[data-gadd]', () => { st.conditions.groups.push({ match: 'all', items: [{ source: 'payload', field: 'title', op: 'contains', value: '' }] }); reRender(); });
    on(ed, 'click', '[data-grm]', (e, t) => { st.conditions.groups.splice(Number(t.dataset.grm), 1); reRender(); });
    on(ed, 'click', '[data-iadd]', (e, t) => { st.conditions.groups[Number(t.dataset.iadd)].items.push({ source: 'payload', field: '', op: 'eq', value: '' }); reRender(); });
    on(ed, 'click', '[data-irm]', (e, t) => { const [g, i] = t.dataset.irm.split(':').map(Number); st.conditions.groups[g].items.splice(i, 1); reRender(); });
    on(ed, 'click', '[data-addrec]', (e, t) => { const p = t.dataset.addrec; const list = getAt(st, p) || []; list.push({ kind: 'user', id: null }); setAt(st, p, list); reRender(); });
    on(ed, 'click', '[data-rm]', (e, t) => { const ps = t.dataset.rm.split('.'); const i = Number(ps.pop()); getAt(st, ps.join('.')).splice(i, 1); reRender(); });
    on(ed, 'click', '[data-addf]', (e, t) => { const list = getAt(st, t.dataset.addf) || []; list.push({ key: '', value: '' }); setAt(st, t.dataset.addf, list); reRender(); });
    on(ed, 'click', '[data-rmf]', (e, t) => { const ps = t.dataset.rmf.split('.'); const i = Number(ps.pop()); getAt(st, ps.join('.')).splice(i, 1); reRender(); });
    on(ed, 'click', '[data-secret]', async (e, t) => { try { const r = await api.get(`/automation/rules/${ruleId}/secret`, { action: t.dataset.secret }); copyText(r.secret); toast(`Khóa ký: ${r.secret} (đã sao chép)`, 'info', 10000); } catch (err) { toastError(err); } });
    const payloadRule = () => ({
      name: st.name, description: st.description || '', event: st.event, enabled: !!st.enabled, template_key: st.template_key || undefined,
      conditions: st.conditions, actions: st.actions.map((a) => ({ id: a.id, type: a.type, config: a.config })),
    });
    $('[data-test]', m.el).addEventListener('click', () => {
      const r = payloadRule();
      if (!r.name) r.name = 'Luật đang soạn';
      openTest(rule || { id: 0, name: r.name, event: r.event }, r);
    });
    $('[data-save]', m.el).addEventListener('click', async (e) => {
      const r = payloadRule();
      if (!r.name.trim()) { toast('Vui lòng nhập tên luật', 'error'); return; }
      e.target.disabled = true;
      try {
        if (ruleId) { await api.put(`/automation/rules/${ruleId}`, r); saved = ruleId; } else { saved = (await api.post('/automation/rules', r)).id; }
        toast('Đã lưu luật', 'success'); m.close();
      } catch (err) { toastError(err); e.target.disabled = false; }
    });
    render();
  });
}

export default {
  routes: [
    { path: '/automation', render: renderMain },
    { path: '/automation/rules/:id', render: renderRule },
    { path: '/automation/runs/:id', render: renderRun },
  ],
};
