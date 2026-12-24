'use strict';
/**
 * Cổng nhân viên — đọc DỰ PHÒNG (chỉ đọc) dữ liệu của module chưa khai báo móc nối portal(ctx, user).
 * Mỗi mục: { key, module, title, icon, requires: [bảng cần có], when?(ctx, user), build(ctx, user) → Block | null }.
 * Mọi truy vấn chỉ lọc theo user.id của người đăng nhập; kiểm tra bảng tồn tại trước khi đọc; lỗi được bắt theo từng khối.
 */
const { today, now } = require('../../core/http');

const IDENT = /^[a-z_][a-z0-9_]*$/i;
const tableExists = (ctx, name) => IDENT.test(name) && !!ctx.db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`, name);
function columns(ctx, table) {
  if (!IDENT.test(table)) return new Set();
  return new Set(ctx.db.all(`PRAGMA table_info(${table})`).map((c) => c.name));
}
const modOf = (ctx, id) => ctx.modules.find((m) => m.id === id) || null;
const hasModule = (ctx, id) => !!modOf(ctx, id);
/** Liên kết chỉ khi module giao diện tương ứng có mặt. */
const link = (ctx, id, path) => (hasModule(ctx, id) ? path : null);

const pad = (n) => String(n).padStart(2, '0');
const fmtD = (s) => (s ? `${String(s).slice(8, 10)}/${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '');
const fmtDT = (s) => (s ? `${String(s).slice(11, 16)} ${fmtD(s)}` : '');
const fmtN = (n, d = 1) => (n === null || n === undefined || n === '' ? '' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: d }));
const parseD = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const daysTo = (s) => Math.round((parseD(s) - parseD(today())) / 86400000);
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return ymd(d); };

// ====================================================================== Thông tin cá nhân
function seniority(ctx, user) {
  const u = ctx.db.get('SELECT joined_at FROM users WHERE id = ?', user.id) || {};
  let since = u.joined_at ? String(u.joined_at).slice(0, 10) : null;
  let basis = 'Ngày vào làm';
  if (!since && tableExists(ctx, 'hrm_profiles')) {
    const p = ctx.db.get('SELECT recruited_at FROM hrm_profiles WHERE user_id = ?', user.id);
    if (p && p.recruited_at) { since = String(p.recruited_at).slice(0, 10); basis = 'Ngày tuyển dụng'; }
  }
  if (!since || !/^\d{4}-\d{2}-\d{2}$/.test(since)) return { since: null, text: null };
  const a = parseD(since); const b = parseD(today());
  if (a > b) return { since, years: 0, months: 0, text: `Bắt đầu từ ${fmtD(since)}`, basis };
  let months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (b.getDate() < a.getDate()) months--;
  const years = Math.floor(months / 12); const rest = months % 12;
  const text = years ? `${years} năm${rest ? ` ${rest} tháng` : ''}` : (rest ? `${rest} tháng` : 'Dưới 1 tháng');
  return { since, years, months: rest, total_months: months, text, basis };
}

/** Thẻ người theo danh sách trường; cờ ẩn bật thì giá trị null kèm phone_hidden / email_hidden (trừ chính mình hoặc người xem tất cả). */
function personCard(r, viewerId, seeAll) {
  const open = seeAll || r.id === viewerId;
  const o = { id: r.id, full_name: r.full_name, title: r.title, phone: r.phone, email: r.email, avatar_color: r.avatar_color, position_name: r.position_name };
  if (r.hide_phone && !open) { o.phone = null; o.phone_hidden = true; }
  if (r.hide_email && !open) { o.email = null; o.email_hidden = true; }
  return o;
}

function profile(ctx, user) {
  const { db, rbac } = ctx;
  const u = db.get(`SELECT u.id, u.username, u.full_name, u.email, u.phone, u.employee_code, u.gender, u.birth_date, u.joined_at, u.title,
                      u.department_id, u.job_group, u.avatar_color, u.manager_id, d.name AS department_name, d.kind AS department_kind, d.parent_id AS department_parent_id,
                      p.name AS position_name
                    FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id WHERE u.id = ?`, user.id);
  // Thẻ người (quản lý trực tiếp / phụ trách phòng / lãnh đạo): dựng theo DANH SÁCH TRƯỜNG, không trả cờ thô.
  // Điện thoại, thư điện tử tôn trọng lựa chọn ẩn của từng người — cùng quy tắc với danh bạ /api/directory/users.
  const seeAll = rbac.can(user, 'admin.users.view') && !user.is_guest;
  const person = (id) => {
    if (!id) return null;
    const r = db.get(`SELECT u.id, u.full_name, u.title, u.phone, u.email, u.avatar_color, u.hide_phone, u.hide_email, p.name AS position_name
                      FROM users u LEFT JOIN positions p ON p.id = u.position_id WHERE u.id = ? AND u.deleted_at IS NULL`, id);
    return r ? personCard(r, user.id, seeAll) : null;
  };
  const managerId = rbac.directManagerOf(user.id);
  const headId = rbac.deptHeadOf(user.id);
  const leaderId = rbac.deptLeaderOf(user.id);
  const parent = u.department_parent_id ? db.get('SELECT id, name, kind FROM departments WHERE id = ?', u.department_parent_id) : null;
  const colleagues = u.department_id ? db.value(`SELECT COUNT(*) FROM users WHERE department_id = ? AND status = 'active' AND deleted_at IS NULL AND id <> ?`, u.department_id, user.id) : 0;
  return {
    ...u,
    parent_department_name: parent && parent.kind !== 'board' ? parent.name : null,
    roles: user.roleNames || [],
    manager: person(managerId),
    manager_is_declared: !!(u.manager_id && managerId === u.manager_id),
    dept_head: headId && headId !== managerId ? person(headId) : null,
    leader: leaderId && leaderId !== user.id && leaderId !== managerId && leaderId !== headId ? person(leaderId) : null,
    direct_reports: (user.directReportIds || []).length,
    colleagues,
    seniority: seniority(ctx, user),
    links: { profile: '/profile', hrm: link(ctx, 'hrm', `/hrm/${user.id}`), directory: '/directory' },
  };
}

// ====================================================================== Khối dự phòng
const FALLBACKS = [];
const add = (def) => FALLBACKS.push(def);

// ---------------------------------------------------------------------- Việc cần làm (Công việc)
add({
  key: 'tasks', module: 'tasks', title: 'Việc cần làm', icon: 'check-square', requires: ['tasks'],
  build(ctx, user) {
    const { db } = ctx;
    const n = now(); const week = `${addDays(today(), 7)} 23:59:59`;
    const base = `FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status IN ('todo','doing')`;
    const open = db.value(`SELECT COUNT(*) ${base}`, user.id);
    const overdue = db.value(`SELECT COUNT(*) ${base} AND due_date < ?`, user.id, n);
    const soon = db.value(`SELECT COUNT(*) ${base} AND due_date >= ? AND due_date <= ?`, user.id, n, week);
    const review = db.value(`SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assigner_id = ? AND assignee_id <> ? AND status = 'review'`, user.id, user.id);
    const rows = db.all(`SELECT id, title, due_date, status ${base} ORDER BY CASE WHEN due_date IS NULL THEN 1 ELSE 0 END, due_date LIMIT 6`, user.id);
    const L = (p) => link(ctx, 'tasks', p);
    return {
      title: 'Việc cần làm', icon: 'check-square', link: L('/tasks?scope=mine'), order: 5,
      items: [
        { label: 'Việc tôi chủ trì đang thực hiện', value: open, link: L('/tasks?scope=mine') },
        { label: 'Quá hạn', value: overdue, link: L('/tasks?scope=mine&overdue=1'), tone: overdue ? 'red' : 'green' },
        { label: 'Đến hạn trong 7 ngày tới', value: soon, tone: soon ? 'orange' : null },
        ...(review ? [{ label: 'Kết quả chờ tôi duyệt', value: review, link: L('/tasks?scope=assigned&status=review'), tone: 'orange' }] : []),
      ],
      list: rows.map((t) => ({
        title: t.title, link: L(`/tasks/${t.id}`), subtitle: t.due_date ? `Hạn ${fmtDT(t.due_date)}` : 'Không thời hạn',
        badge: t.due_date && t.due_date < n ? 'Quá hạn' : (t.status === 'doing' ? 'Đang thực hiện' : 'Chưa thực hiện'),
        badgeColor: t.due_date && t.due_date < n ? 'red' : (t.status === 'doing' ? 'blue' : 'gray'),
      })),
      empty: 'Không có việc đang mở',
    };
  },
});

// ---------------------------------------------------------------------- Thông báo, chính sách cần đọc (Bảng tin)
add({
  key: 'news', module: 'news', title: 'Thông báo, chính sách cần đọc', icon: 'rss', requires: ['news_posts', 'news_reads'],
  build(ctx, user) {
    const { db } = ctx;
    const n = now();
    const svc = ctx.newsService;
    const v = svc && typeof svc.visibleWhere === 'function' ? svc.visibleWhere(user, n)
      : { where: `(p.status = 'published' AND p.publish_at <= ? AND p.audience = 'all')`, params: [n] };
    const rows = db.all(`SELECT p.id, p.title, p.publish_at, p.important, r.read_at, r.confirmed_at FROM news_posts p
                         LEFT JOIN news_reads r ON r.post_id = p.id AND r.user_id = ?
                         WHERE p.deleted_at IS NULL AND ${v.where} AND p.author_id <> ? AND p.type IN ('announcement','post')
                           AND ((p.important = 1 AND r.confirmed_at IS NULL) OR r.read_at IS NULL)
                         ORDER BY p.important DESC, p.publish_at DESC LIMIT 40`, user.id, ...v.params, user.id);
    const important = rows.filter((p) => p.important && !p.confirmed_at);
    const unread = rows.filter((p) => !p.read_at);
    const L = (p) => link(ctx, 'news', p);
    return {
      title: 'Thông báo, chính sách cần đọc', icon: 'rss', link: L('/news'), order: 8,
      items: [
        { label: 'Thông báo quan trọng chưa xác nhận đã đọc', value: important.length, link: L('/news?tab=feed&unconfirmed=1'), tone: important.length ? 'red' : 'green' },
        { label: 'Bài viết chưa đọc', value: unread.length >= 40 ? '40+' : unread.length, link: L('/news') },
      ],
      list: [...important, ...unread.filter((p) => !important.includes(p))].slice(0, 6).map((p) => ({
        title: p.title, link: L(`/news/${p.id}`), subtitle: fmtDT(p.publish_at),
        badge: p.important && !p.confirmed_at ? 'Cần xác nhận' : 'Chưa đọc', badgeColor: p.important && !p.confirmed_at ? 'red' : 'blue',
      })),
      empty: 'Đã đọc hết thông báo',
    };
  },
});

// ---------------------------------------------------------------------- Văn bản đến cần đọc, xử lý
add({
  key: 'docs', module: 'docs', title: 'Văn bản cần đọc, xử lý', icon: 'file-text', requires: ['doc_incoming', 'doc_incoming_assignees'],
  build(ctx, user) {
    const { db } = ctx;
    const ROLE = { main: 'Chủ trì', collab: 'Phối hợp', handler: 'Giải quyết', info: 'Để biết' };
    const rows = db.all(`SELECT d.id, d.symbol, d.summary, d.issuer, d.due_date, d.status, a.role, a.read_at FROM doc_incoming_assignees a
                         JOIN doc_incoming d ON d.id = a.doc_id
                         WHERE a.user_id = ? AND d.deleted_at IS NULL AND (a.read_at IS NULL OR (a.role IN ('main','handler') AND d.status IN ('pending_direction','processing')))
                         GROUP BY d.id ORDER BY CASE WHEN a.read_at IS NULL THEN 0 ELSE 1 END, COALESCE(d.due_date, '9999'), d.id DESC LIMIT 30`, user.id);
    const unread = rows.filter((r) => !r.read_at).length;
    const handling = rows.filter((r) => ['main', 'handler'].includes(r.role) && ['pending_direction', 'processing'].includes(r.status)).length;
    if (!rows.length) return { title: 'Văn bản cần đọc, xử lý', icon: 'file-text', link: link(ctx, 'docs', '/docs'), order: 9, items: [], empty: 'Không có văn bản đến chờ bạn đọc hoặc xử lý' };
    const L = (p) => link(ctx, 'docs', p);
    return {
      title: 'Văn bản cần đọc, xử lý', icon: 'file-text', link: L('/docs'), order: 9,
      items: [
        { label: 'Văn bản đến chưa đọc', value: unread, tone: unread ? 'orange' : null },
        { label: 'Văn bản tôi chủ trì, giải quyết đang xử lý', value: handling },
      ],
      list: rows.slice(0, 6).map((d) => ({
        title: d.summary, link: L(`/docs/incoming/${d.id}`), subtitle: `${d.symbol || ''}${d.symbol ? ', ' : ''}${d.issuer || ''}${d.due_date ? `, hạn ${fmtD(d.due_date)}` : ''}`,
        badge: d.read_at ? ROLE[d.role] || d.role : 'Chưa đọc', badgeColor: d.read_at ? 'blue' : 'orange',
      })),
    };
  },
});

// ---------------------------------------------------------------------- Hợp đồng, hồ sơ (Hồ sơ nhân sự)
add({
  key: 'hrm', module: 'hrm', title: 'Hợp đồng, hồ sơ nhân sự', icon: 'user-check', requires: ['hrm_contracts'],
  build(ctx, user) {
    const { db } = ctx;
    const svc = ctx.hrmService;
    const c = svc && typeof svc.currentContract === 'function' ? svc.currentContract(user.id)
      : db.get('SELECT * FROM hrm_contracts WHERE user_id = ? AND deleted_at IS NULL ORDER BY start_date DESC, id DESC LIMIT 1', user.id);
    const items = [];
    if (c) {
      items.push({ label: 'Hợp đồng hiện tại', value: [c.contract_type, c.contract_no ? `số ${c.contract_no}` : ''].filter(Boolean).join(' ') || 'Có' });
      items.push({ label: 'Hiệu lực', value: c.end_date ? `${fmtD(c.start_date) || '…'} đến ${fmtD(c.end_date)}` : `Từ ${fmtD(c.start_date) || '…'}, không xác định thời hạn` });
      if (c.end_date) {
        const left = daysTo(c.end_date);
        items.push({ label: left >= 0 ? 'Thời hạn còn lại' : 'Đã hết hạn', value: left >= 0 ? `${left} ngày` : `${-left} ngày trước`, tone: left < 0 ? 'red' : (left <= 30 ? 'orange' : null) });
      }
    } else items.push({ label: 'Hợp đồng hiện tại', value: 'Chưa cập nhật' });
    if (tableExists(ctx, 'hrm_profiles')) {
      const p = db.get('SELECT staff_type, rank_title, job_position, step_date, grade_group, raise_cycle_months, raise_delay_months, salary_step FROM hrm_profiles WHERE user_id = ?', user.id);
      const STAFF = { vien_chuc: 'Viên chức', hdld: 'Hợp đồng lao động', hd111: 'Hợp đồng theo NĐ 111/2022/NĐ-CP' };
      if (p) {
        if (p.staff_type) items.push({ label: 'Loại nhân sự', value: STAFF[p.staff_type] || p.staff_type });
        if (p.rank_title) items.push({ label: 'Chức danh nghề nghiệp, ngạch', value: p.rank_title });
        if (p.job_position) items.push({ label: 'Vị trí việc làm', value: p.job_position });
        if (svc && typeof svc.nextRaise === 'function' && p.step_date) {
          const u = db.get('SELECT u.job_group, ps.name AS position_name FROM users u LEFT JOIN positions ps ON ps.id = u.position_id WHERE u.id = ?', user.id);
          const nr = svc.nextRaise(p, u);
          if (nr && nr.date) items.push({ label: 'Kỳ nâng bậc lương dự kiến', value: fmtD(nr.date), tone: daysTo(nr.date) <= 60 ? 'blue' : null });
        }
      }
    }
    return { title: 'Hợp đồng, hồ sơ nhân sự', icon: 'user-check', link: link(ctx, 'hrm', `/hrm/${user.id}`), order: 10, items };
  },
});

// ---------------------------------------------------------------------- Nghỉ phép
add({
  key: 'timeoff', module: 'timeoff', title: 'Nghỉ phép', icon: 'umbrella', requires: ['to_requests'],
  build(ctx, user) {
    const { db } = ctx;
    const td = today(); const year = Number(td.slice(0, 4));
    const svc = ctx.timeoffService;
    const items = [];
    if (svc && typeof svc.balance === 'function') {
      const b = svc.balance(user.id, year);
      items.push({ label: `Phép năm ${year} còn lại`, value: `${fmtN(b.remaining)} ngày`, link: link(ctx, 'timeoff', '/timeoff/balances'), tone: b.remaining <= 0 ? 'orange' : 'green' });
      items.push({ label: 'Được hưởng, đã nghỉ', value: `${fmtN(b.total)} ngày, đã nghỉ ${fmtN(b.used)} ngày${b.pending ? `, chờ duyệt ${fmtN(b.pending)} ngày` : ''}` });
    } else if (tableExists(ctx, 'to_request_days')) {
      const used = db.value(`SELECT COALESCE(SUM(d.portion), 0) FROM to_request_days d JOIN to_requests r ON r.id = d.request_id
                             WHERE r.user_id = ? AND r.deduct_annual = 1 AND r.deleted_at IS NULL AND r.status = 'approved' AND substr(d.date, 1, 4) = ?`, user.id, String(year));
      items.push({ label: `Phép năm ${year} đã nghỉ`, value: `${fmtN(used)} ngày` });
    }
    const pending = db.value(`SELECT COUNT(*) FROM to_requests WHERE deleted_at IS NULL AND user_id = ? AND status = 'pending'`, user.id);
    if (pending) items.push({ label: 'Đơn của tôi đang chờ duyệt', value: pending, link: link(ctx, 'timeoff', '/timeoff'), tone: 'orange' });
    const toApprove = db.value(`SELECT COUNT(*) FROM to_requests WHERE deleted_at IS NULL AND status = 'pending' AND approver_id = ?`, user.id);
    if (toApprove) items.push({ label: 'Đơn chờ tôi duyệt', value: toApprove, link: link(ctx, 'timeoff', '/timeoff?scope=approve'), tone: 'orange' });
    const upcoming = db.all(`SELECT id, type_name, from_date, to_date, days, status FROM to_requests WHERE deleted_at IS NULL AND user_id = ?
                             AND status IN ('approved','pending') AND to_date >= ? ORDER BY from_date LIMIT 4`, user.id, td);
    return {
      title: 'Nghỉ phép, công tác', icon: 'umbrella', link: link(ctx, 'timeoff', '/timeoff'), order: 20, items,
      list: upcoming.map((r) => ({
        title: r.type_name, link: link(ctx, 'timeoff', `/timeoff/${r.id}`),
        subtitle: r.from_date === r.to_date ? `Ngày ${fmtD(r.from_date)}, ${fmtN(r.days)} ngày` : `${fmtD(r.from_date)} đến ${fmtD(r.to_date)}, ${fmtN(r.days)} ngày`,
        badge: r.status === 'approved' ? 'Đã duyệt' : 'Chờ duyệt', badgeColor: r.status === 'approved' ? 'green' : 'orange',
      })),
    };
  },
});

// ---------------------------------------------------------------------- Đề xuất – phê duyệt
add({
  key: 'requests', module: 'requests', title: 'Đề xuất – phê duyệt', icon: 'send', requires: ['req_requests', 'req_approvers', 'req_steps'],
  build(ctx, user) {
    const { db } = ctx;
    const todo = db.value(`SELECT COUNT(DISTINCT r.id) FROM req_requests r JOIN req_approvers a ON a.step_id = r.current_step_id AND a.user_id = ? AND a.status = 'pending'
                           JOIN req_steps s ON s.id = r.current_step_id AND s.status = 'pending' WHERE r.deleted_at IS NULL AND r.status = 'pending'`, user.id);
    const mine = db.all(`SELECT id, title, type_name, status, submitted_at FROM req_requests WHERE deleted_at IS NULL AND requester_id = ? AND status IN ('pending','returned','draft')
                         ORDER BY CASE status WHEN 'returned' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, id DESC LIMIT 20`, user.id);
    const pending = mine.filter((r) => r.status === 'pending').length;
    const returned = mine.filter((r) => r.status === 'returned').length;
    const drafts = mine.filter((r) => r.status === 'draft').length;
    const L = (p) => link(ctx, 'requests', p);
    const ST = { pending: ['Chờ duyệt', 'blue'], returned: ['Trả lại bổ sung', 'orange'], draft: ['Nháp', 'gray'] };
    return {
      title: 'Đề xuất – phê duyệt', icon: 'send', link: L('/requests'), order: 25,
      items: [
        { label: 'Đề xuất chờ tôi duyệt', value: todo, link: L('/requests?scope=todo'), tone: todo ? 'orange' : null },
        { label: 'Đề xuất của tôi đang chờ duyệt', value: pending, link: L('/requests?scope=mine&status=open') },
        ...(returned ? [{ label: 'Bị trả lại, cần bổ sung', value: returned, link: L('/requests?scope=mine&status=open'), tone: 'red' }] : []),
        ...(drafts ? [{ label: 'Đề xuất nháp chưa gửi', value: drafts, link: L('/requests?scope=mine') }] : []),
      ],
      list: mine.filter((r) => r.status !== 'draft').slice(0, 4).map((r) => ({ title: r.title, subtitle: r.type_name, link: L(`/requests/${r.id}`), badge: ST[r.status][0], badgeColor: ST[r.status][1] })),
    };
  },
});

// ---------------------------------------------------------------------- Chấm công tháng này
add({
  key: 'attendance', module: 'attendance', title: 'Chấm công tháng này', icon: 'clock', requires: ['att_punches'],
  build(ctx, user) {
    const { db } = ctx;
    const month = today().slice(0, 7);
    const L = link(ctx, 'attendance', '/attendance');
    const svc = ctx.attendanceService;
    const items = [];
    if (svc && typeof svc.monthFor === 'function') {
      const { summary: s } = svc.monthFor(user.id, month);
      items.push({ label: 'Công thực tế, công chuẩn', value: `${fmtN(s.units_actual, 2)} / ${fmtN(s.units_standard, 2)}`, link: L });
      const viol = (s.viol_under30 || 0) + (s.viol_over30 || 0);
      items.push({ label: 'Đi muộn, về sớm', value: viol ? `${viol} lần${s.viol_over30 ? `, ${s.viol_over30} lần từ 30 phút` : ''}` : 'Không có', tone: s.viol_over30 ? 'red' : (viol ? 'orange' : 'green') });
      if (s.units_leave) items.push({ label: 'Nghỉ phép, chế độ', value: `${fmtN(s.units_leave, 2)} công` });
      if (s.units_business) items.push({ label: 'Công tác', value: `${fmtN(s.units_business, 2)} công` });
      if (s.absent_days) items.push({ label: 'Vắng không lý do', value: `${s.absent_days} ngày`, tone: 'red' });
      if (s.incomplete) items.push({ label: 'Thiếu lượt chấm', value: `${s.incomplete} ngày`, tone: 'orange' });
      if (s.ot_hours || s.ot_hours_pending) items.push({ label: 'Làm thêm giờ', value: `${fmtN(s.ot_hours)} giờ${s.ot_hours_pending ? `, chờ duyệt ${fmtN(s.ot_hours_pending)} giờ` : ''}` });
    } else {
      const days = db.value(`SELECT COUNT(DISTINCT substr(ts, 1, 10)) FROM att_punches WHERE user_id = ? AND deleted_at IS NULL AND substr(ts, 1, 7) = ?`, user.id, month);
      items.push({ label: 'Số ngày có chấm công', value: days, link: L });
    }
    const td = db.get(`SELECT MIN(ts) AS first, MAX(ts) AS last, COUNT(*) AS n FROM att_punches WHERE user_id = ? AND deleted_at IS NULL AND substr(ts, 1, 10) = ?`, user.id, today());
    items.unshift({ label: 'Hôm nay', value: td && td.n ? `Vào ${String(td.first).slice(11, 16)}${td.n > 1 ? `, ra ${String(td.last).slice(11, 16)}` : ''}` : 'Chưa chấm công', link: L });
    return { title: `Chấm công tháng ${month.slice(5, 7)}/${month.slice(0, 4)}`, icon: 'clock', link: L, order: 30, items };
  },
});

// ---------------------------------------------------------------------- Lịch họp của tôi
add({
  key: 'meetings', module: 'meetings', title: 'Lịch họp của tôi', icon: 'calendar', requires: ['mt_meetings', 'mt_members'],
  build(ctx, user) {
    const { db } = ctx;
    const n = now(); const td = today(); const lim = `${addDays(td, 7)} 23:59:59`;
    const rows = db.all(`SELECT m.id, m.title, m.start_at, m.end_at, m.location, x.response, r.name AS room_name FROM mt_meetings m
                         JOIN mt_members x ON x.meeting_id = m.id AND x.user_id = ?
                         LEFT JOIN mt_rooms r ON r.id = m.room_id
                         WHERE m.deleted_at IS NULL AND m.status = 'scheduled' AND x.response <> 'decline' AND m.end_at >= ? AND m.start_at <= ?
                         ORDER BY m.start_at LIMIT 30`, user.id, n, lim);
    const todayN = rows.filter((m) => m.start_at.slice(0, 10) <= td && m.end_at.slice(0, 10) >= td).length;
    const invites = rows.filter((m) => m.response === 'pending').length;
    const L = (p) => link(ctx, 'meetings', p);
    return {
      title: 'Lịch họp của tôi', icon: 'calendar', link: L('/meetings?tab=mine'), order: 35,
      items: [
        { label: 'Cuộc họp hôm nay', value: todayN },
        { label: 'Trong 7 ngày tới', value: rows.length },
        ...(invites ? [{ label: 'Lời mời chờ phản hồi', value: invites, link: L('/meetings?tab=mine'), tone: 'orange' }] : []),
      ],
      list: rows.slice(0, 4).map((m) => ({
        title: m.title, link: L(`/meetings/${m.id}`), subtitle: `${fmtDT(m.start_at)}${m.room_name || m.location ? `, ${m.room_name || m.location}` : ''}`,
        badge: m.response === 'pending' ? 'Chưa phản hồi' : (m.start_at.slice(0, 10) === td ? 'Hôm nay' : null), badgeColor: m.response === 'pending' ? 'orange' : 'blue',
      })),
      empty: 'Không có lịch họp trong 7 ngày tới',
    };
  },
});

// ---------------------------------------------------------------------- Tài sản đang giữ
add({
  key: 'assets', module: 'assets', title: 'Tài sản đang giữ', icon: 'archive', requires: ['ast_assets'],
  build(ctx, user) {
    const { db } = ctx;
    const cols = columns(ctx, 'ast_assets');
    if (!cols.has('holder_id')) return null;
    const ST = { in_use: 'Đang sử dụng', unused: 'Chưa sử dụng', broken: 'Hỏng', repairing: 'Đang sửa chữa', pending_disposal: 'Chờ thanh lý' };
    const statusCond = cols.has('status') ? `AND status IN ('in_use','unused','broken','repairing','pending_disposal')` : '';
    const rows = db.all(`SELECT id, ${cols.has('code') ? 'code' : "'' AS code"}, name, ${cols.has('status') ? 'status' : "'' AS status"} FROM ast_assets
                         WHERE holder_id = ? ${cols.has('deleted_at') ? 'AND deleted_at IS NULL' : ''} ${statusCond} ORDER BY id LIMIT 200`, user.id);
    const broken = rows.filter((a) => ['broken', 'repairing'].includes(a.status)).length;
    const L = (p) => link(ctx, 'assets', p);
    return {
      title: 'Tài sản đang giữ', icon: 'archive', link: L('/assets/mine'), order: 40,
      items: [
        { label: 'Số tài sản, công cụ đang giữ', value: rows.length, link: L('/assets/mine') },
        ...(broken ? [{ label: 'Hỏng, đang sửa chữa', value: broken, tone: 'orange' }] : []),
      ],
      list: rows.slice(0, 6).map((a) => ({ title: `${a.code ? `${a.code} – ` : ''}${a.name}`, link: L(`/assets/${a.id}`), badge: ST[a.status] || null, badgeColor: ['broken', 'repairing'].includes(a.status) ? 'orange' : 'gray' })),
      empty: 'Bạn chưa được bàn giao tài sản nào',
    };
  },
});

// ---------------------------------------------------------------------- Phiếu lương (chỉ liên kết, không đọc số liệu lương)
add({
  key: 'payroll', module: 'payroll', title: 'Phiếu lương', icon: 'file-text', requires: [],
  when: (ctx) => hasModule(ctx, 'payroll'),
  build(ctx) {
    const m = modOf(ctx, 'payroll');
    const path = (m.nav && m.nav[0] && m.nav[0].path) || '/payroll';
    return {
      title: 'Phiếu lương', icon: (m.nav && m.nav[0] && m.nav[0].icon) || 'file-text', link: path, order: 45,
      items: [{ label: 'Phiếu lương của tôi', value: 'Xem phiếu lương', link: path }],
      note: 'Số liệu lương chỉ hiển thị trong module Tiền lương.',
    };
  },
});

// ---------------------------------------------------------------------- Đánh giá xếp loại (KPI)
add({
  key: 'kpi', module: 'kpi', title: 'Đánh giá xếp loại', icon: 'award', requires: ['kpi_evaluations', 'kpi_periods'],
  build(ctx, user) {
    const { db } = ctx;
    const kpi = modOf(ctx, 'kpi');
    const RANKS = (kpi && kpi.criteria && kpi.criteria.RANKS) || {
      HTXS: { label: 'Hoàn thành xuất sắc nhiệm vụ', color: 'green' }, HTT: { label: 'Hoàn thành tốt nhiệm vụ', color: 'blue' },
      HT: { label: 'Hoàn thành nhiệm vụ', color: 'orange' }, KHT: { label: 'Không hoàn thành nhiệm vụ', color: 'red' },
    };
    const STATUS = (kpi && kpi.STATUS) || {};
    const rankTone = (r) => ({ HTXS: 'green', HTT: 'blue', HT: 'orange', KHT: 'red' }[r] || null);
    const L = (p) => link(ctx, 'kpi', p);
    const items = [];
    const last = db.get(`SELECT e.id, e.final_rank, e.official_score, p.name AS period_name FROM kpi_evaluations e JOIN kpi_periods p ON p.id = e.period_id
                         WHERE e.user_id = ? AND e.deleted_at IS NULL AND p.deleted_at IS NULL AND e.status = 'approved'
                         ORDER BY p.year DESC, COALESCE(p.month, 0) DESC, p.id DESC LIMIT 1`, user.id);
    if (last) {
      items.push({ label: `Kết quả ${last.period_name}`, value: last.final_rank && RANKS[last.final_rank] ? RANKS[last.final_rank].label : (last.final_rank || 'Đã phê duyệt'), link: L(`/kpi/evaluations/${last.id}`), tone: rankTone(last.final_rank) });
      if (last.official_score !== null && last.official_score !== undefined) items.push({ label: 'Điểm chính thức', value: fmtN(last.official_score, 2) });
    } else items.push({ label: 'Kết quả gần nhất', value: 'Chưa có kỳ được phê duyệt' });
    if (tableExists(ctx, 'kpi_quarter_results')) {
      const q = db.get(`SELECT q.final_rank, q.average, p.name AS period_name FROM kpi_quarter_results q JOIN kpi_periods p ON p.id = q.period_id
                        WHERE q.user_id = ? AND p.deleted_at IS NULL AND p.approved_at IS NOT NULL ORDER BY p.year DESC, p.quarter DESC LIMIT 1`, user.id);
      if (q) items.push({ label: `Xếp loại ${q.period_name}`, value: q.final_rank && RANKS[q.final_rank] ? RANKS[q.final_rank].label : (q.final_rank || ''), tone: rankTone(q.final_rank) });
    }
    const cur = db.get(`SELECT e.id, e.status, p.name AS period_name, p.deadline FROM kpi_evaluations e JOIN kpi_periods p ON p.id = e.period_id
                        WHERE e.user_id = ? AND e.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status = 'open' AND e.status <> 'approved'
                        ORDER BY p.year DESC, COALESCE(p.month, 0) DESC LIMIT 1`, user.id);
    if (cur) items.push({ label: `Phiếu ${cur.period_name}`, value: cur.status === 'draft' ? `Chưa nộp${cur.deadline ? `, hạn ${fmtD(cur.deadline)}` : ''}` : (STATUS[cur.status] || cur.status), link: L(`/kpi/evaluations/${cur.id}`), tone: cur.status === 'draft' ? 'orange' : null });
    return { title: 'Đánh giá xếp loại', icon: 'award', link: L('/kpi'), order: 50, items };
  },
});

// ---------------------------------------------------------------------- Mục tiêu đang theo đuổi (dò bảng khi module chưa có móc nối)
function detectGoalsTable(ctx) {
  const names = ctx.db.all(`SELECT name FROM sqlite_master WHERE type = 'table' AND (name LIKE 'goal%' OR name LIKE 'gl\\_%' ESCAPE '\\' OR name LIKE 'okr%')`).map((r) => r.name)
    .filter((n) => !/(history|hist|log|links?|members?|comments?|checkins?|followers?|watchers?|reads?|key_?results?|periods?|cycles?|templates?)$/i.test(n));
  for (const n of names.sort((a, b) => (/objective|goal/i.test(b) ? 1 : 0) - (/objective|goal/i.test(a) ? 1 : 0))) {
    const cols = columns(ctx, n);
    const owner = ['owner_id', 'user_id', 'assignee_id'].find((c) => cols.has(c));
    const title = ['title', 'name'].find((c) => cols.has(c));
    if (owner && title) return { table: n, cols, owner, title };
  }
  return null;
}
add({
  key: 'goals', module: 'goals', title: 'Mục tiêu đang theo đuổi', icon: 'target', requires: [],
  when: (ctx) => !!detectGoalsTable(ctx),
  build(ctx, user) {
    const g = detectGoalsTable(ctx);
    if (!g) return null;
    const { cols } = g;
    const where = [`${g.owner} = ?`];
    if (cols.has('deleted_at')) where.push('deleted_at IS NULL');
    if (cols.has('status')) where.push(`COALESCE(status, '') NOT IN ('done','completed','cancelled','canceled','closed','archived','achieved','failed')`);
    const sel = [`id`, `${g.title} AS title`, cols.has('progress') ? 'progress' : 'NULL AS progress',
      cols.has('due_date') ? 'due_date' : (cols.has('end_date') ? 'end_date AS due_date' : 'NULL AS due_date')];
    const rows = ctx.db.all(`SELECT ${sel.join(', ')} FROM ${g.table} WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT 20`, user.id);
    const L = link(ctx, 'goals', '/goals');
    const itemLink = (id) => (L && /goals$/i.test(g.table) ? `/goals/${id}` : L);
    return {
      title: 'Mục tiêu đang theo đuổi', icon: 'target', link: L, order: 55,
      items: [{ label: 'Mục tiêu đang thực hiện', value: rows.length, link: L }],
      list: rows.slice(0, 5).map((x) => ({ title: x.title, subtitle: x.due_date ? `Hạn ${fmtD(x.due_date)}` : null, link: itemLink(x.id), badge: x.progress !== null && x.progress !== undefined ? `${Math.round(Number(x.progress))}%` : null, badgeColor: 'blue' })),
      empty: 'Chưa có mục tiêu đang thực hiện',
    };
  },
});

module.exports = { FALLBACKS, profile, seniority, tableExists, columns, detectGoalsTable };
