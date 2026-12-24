'use strict';
/**
 * Nghiệp vụ dùng chung của module Văn bản: quyền xem, người liên quan, cấp số, ký hiệu, lịch sử.
 */
const C = require('./constants');
const { now, today, unaccent, badRequest } = require('../../core/http');

const P = C.PERM;
const pad2 = (n) => String(n).padStart(2, '0');
const uniq = (a) => [...new Set((a || []).map(Number).filter((x) => Number.isInteger(x) && x > 0))];

function makeService(ctx) {
  const { db, rbac, settings } = ctx;
  const hasTasks = () => !!ctx.tasksService;
  let self = null;
  /** Chuỗi tìm kiếm bổ sung (trường tùy chỉnh, nhãn) — có sau khi service-ext gắn vào. */
  const extra = (kind, d) => { try { return self && self.extraSearch ? self.extraSearch(kind, d) : ''; } catch (_) { return ''; } };
  const reserved = (year, symbol) => { try { return !!(self && self.symbolReserved && self.symbolReserved(year, symbol)); } catch (_) { return false; } };

  const cfg = () => ({
    orgCode: String(settings.get('docs.org_code', 'BQLDA') || 'BQLDA'),
    tlDeptCode: String(settings.get('docs.tl_dept_code', 'HCTH') || 'HCTH'),
    separateSeries: settings.get('docs.separate_series', []) || [],
    secretSeries: settings.get('docs.secret_series', true) !== false,
    dueDays: Number(settings.get('docs.due_days', 7)) || 7,
  });

  const getIn = (id) => (id ? db.get('SELECT * FROM doc_incoming WHERE id = ? AND deleted_at IS NULL', id) : null);
  const getOut = (id) => (id ? db.get('SELECT * FROM doc_outgoing WHERE id = ? AND deleted_at IS NULL', id) : null);
  const nameOf = (uid) => (uid ? (db.get('SELECT full_name FROM users WHERE id = ?', uid) || {}).full_name || '' : '');
  const dept = (id) => (id ? db.get('SELECT * FROM departments WHERE id = ? AND deleted_at IS NULL', id) : null);
  const deptCode = (id) => { const d = dept(id); return d && d.code ? d.code : ''; };
  const deptHead = (id) => { const d = dept(id); return d ? (d.head_user_id || d.deputy_user_id || null) : null; };
  const deptMembers = (id) => db.all(`SELECT id FROM users WHERE department_id = ? AND status = 'active' AND deleted_at IS NULL`, id).map((r) => r.id);

  /** Người dùng có quyền cụ thể (không tính quyền '*' của quản trị) — dùng để gửi thông báo nghiệp vụ. */
  function usersWithExactPerm(perm) {
    return db.all(`SELECT DISTINCT ur.user_id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id
                   JOIN users u ON u.id = ur.user_id WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL`, perm)
      .map((r) => r.user_id);
  }
  const clerks = () => { const a = usersWithExactPerm(P.inManage); return a.length ? a : rbac.usersWithPerm(P.inManage); };
  const issuers = () => { const a = usersWithExactPerm(P.outIssue); return a.length ? a : rbac.usersWithPerm(P.outIssue); };
  const leaders = () => usersWithExactPerm(P.direct);
  /** Người được ký thừa lệnh: trưởng / phó phòng HCTH (mã phòng cấu hình được). */
  function tlSigners() {
    const d = db.get('SELECT * FROM departments WHERE code = ? AND deleted_at IS NULL', cfg().tlDeptCode);
    return d ? [d.head_user_id, d.deputy_user_id].filter(Boolean) : [];
  }

  function hist(kind, docId, userId, action, text) {
    db.run('INSERT INTO doc_history (doc_kind, doc_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      kind, docId, userId || null, action, String(text || '').slice(0, 2000), now());
  }
  const history = (kind, docId) => db.all(`SELECT h.*, u.full_name AS user_name FROM doc_history h LEFT JOIN users u ON u.id = h.user_id
                                            WHERE h.doc_kind = ? AND h.doc_id = ? ORDER BY h.id DESC`, kind, docId);

  // ------------------------------------------------------------------ Tìm kiếm không dấu
  function refreshSearchIn(id) {
    const d = db.get('SELECT * FROM doc_incoming WHERE id = ?', id);
    if (!d) return;
    const t = C.TYPE[d.type_code];
    db.run('UPDATE doc_incoming SET search_text = ? WHERE id = ?',
      unaccent([d.number, `${d.number}/${d.year}`, d.symbol, d.issuer, d.summary, t ? t.name : '', d.note, extra('in', d)].filter(Boolean).join(' | ')), id);
  }
  function refreshSearchOut(id) {
    const d = db.get('SELECT * FROM doc_outgoing WHERE id = ?', id);
    if (!d) return;
    const t = C.TYPE[d.type_code];
    db.run('UPDATE doc_outgoing SET search_text = ? WHERE id = ?',
      unaccent([d.symbol, d.number, d.summary, t ? t.name : '', d.recipients, d.note, extra('out', d)].filter(Boolean).join(' | ')), id);
  }

  // ------------------------------------------------------------------ Quyền xem văn bản đến
  /**
   * Điều kiện SQL các văn bản đến người dùng được xem:
   *  văn thư / docs.view_all (trừ văn bản mật), người vào sổ, lãnh đạo được trình, người chỉ đạo, người được chỉ định xem,
   *  người/phòng được phân công hoặc chuyển để biết, trưởng phòng của họ, người tham gia công việc liên kết.
   *  Văn bản mật: chỉ người vào sổ, lãnh đạo được trình/chỉ đạo, người được chỉ định và người được phân công trực tiếp.
   */
  function inVisibleWhere(user, a = 'i') {
    const uid = user.id;
    const conds = []; const params = [];
    if (rbac.can(user, P.viewAll) || rbac.can(user, P.inManage)) conds.push(`${a}.secrecy = 'normal'`);
    conds.push(`${a}.created_by = ?`, `${a}.leader_id = ?`, `${a}.directed_by = ?`); params.push(uid, uid, uid);
    conds.push(`EXISTS (SELECT 1 FROM doc_incoming_viewers v WHERE v.doc_id = ${a}.id AND v.user_id = ?)`); params.push(uid);
    conds.push(`EXISTS (SELECT 1 FROM doc_incoming_assignees x WHERE x.doc_id = ${a}.id AND x.user_id = ?)`); params.push(uid);
    const sub = [];
    if (user.department_id) {
      sub.push(`EXISTS (SELECT 1 FROM doc_incoming_assignees x WHERE x.doc_id = ${a}.id AND x.role = 'info' AND x.user_id IS NULL AND x.dept_id = ?)`);
      params.push(user.department_id);
    }
    const md = user.managedDeptIds || [];
    if (md.length) {
      const ph = md.map(() => '?').join(',');
      sub.push(`EXISTS (SELECT 1 FROM doc_incoming_assignees x LEFT JOIN users xu ON xu.id = x.user_id
                WHERE x.doc_id = ${a}.id AND (x.dept_id IN (${ph}) OR xu.department_id IN (${ph})))`);
      params.push(...md, ...md);
    }
    if (hasTasks()) {
      sub.push(`EXISTS (SELECT 1 FROM tasks t WHERE t.source_type = 'doc_incoming' AND t.source_id = ${a}.id AND t.deleted_at IS NULL
                AND (t.assignee_id = ? OR t.assigner_id = ? OR EXISTS (SELECT 1 FROM task_participants p WHERE p.task_id = t.id AND p.user_id = ?)))`);
      params.push(uid, uid, uid);
    }
    if (sub.length) conds.push(`(${a}.secrecy = 'normal' AND (${sub.join(' OR ')}))`);
    return { where: `(${conds.join(' OR ')})`, params };
  }
  function canViewIn(user, d) {
    if (!d || !user) return false;
    const { where, params } = inVisibleWhere(user, 'i');
    return !!db.get(`SELECT 1 FROM doc_incoming i WHERE i.id = ? AND i.deleted_at IS NULL AND ${where}`, d.id, ...params);
  }
  const canManageIn = (user) => rbac.can(user, P.inManage);
  /** Lãnh đạo chỉ đạo: có quyền docs.direct và là người được trình (Giám đốc chỉ đạo được mọi văn bản). */
  function canDirect(user, d) {
    if (!d || !rbac.can(user, P.direct)) return false;
    return !d.leader_id || d.leader_id === user.id || user.id === rbac.directorId() || rbac.isAdmin(user);
  }
  const assigneeRows = (docId) => db.all(`SELECT x.*, u.full_name AS user_name, dd.name AS dept_name FROM doc_incoming_assignees x
      LEFT JOIN users u ON u.id = x.user_id LEFT JOIN departments dd ON dd.id = x.dept_id WHERE x.doc_id = ?
      ORDER BY CASE x.role WHEN 'main' THEN 0 WHEN 'collab' THEN 1 WHEN 'handler' THEN 2 ELSE 3 END, x.id`, docId);
  const isAssignee = (docId, uid, roles = ['main', 'collab', 'handler']) => !!db.get(
    `SELECT 1 FROM doc_incoming_assignees WHERE doc_id = ? AND user_id = ? AND role IN (${roles.map(() => '?').join(',')})`, docId, uid, ...roles);
  /** Người chủ trì hoặc trưởng phòng chủ trì. */
  const isMainOrHead = (user, d) => d.main_user_id === user.id || (!!d.main_dept_id && (user.managedDeptIds || []).includes(d.main_dept_id));
  function addAssignee(docId, { userId = null, deptId = null, role, note = null, by }) {
    const ex = db.get(`SELECT id FROM doc_incoming_assignees WHERE doc_id = ? AND role = ? AND COALESCE(user_id, 0) = ? AND COALESCE(dept_id, 0) = ?`,
      docId, role, userId || 0, deptId || 0);
    if (ex) return ex.id;
    return db.insert('doc_incoming_assignees', { doc_id: docId, user_id: userId, dept_id: deptId, role, note, assigned_by: by, assigned_at: now() });
  }
  function setViewers(docId, ids) {
    db.run('DELETE FROM doc_incoming_viewers WHERE doc_id = ?', docId);
    for (const uid of uniq(ids)) db.run('INSERT OR IGNORE INTO doc_incoming_viewers (doc_id, user_id) VALUES (?, ?)', docId, uid);
  }
  /** Người cần nhận thông báo khi có trao đổi trên văn bản đến. */
  function inWatchers(id) {
    const d = getIn(id);
    if (!d) return [];
    const ids = [d.created_by, d.leader_id, d.directed_by, d.main_user_id];
    for (const x of db.all(`SELECT user_id FROM doc_incoming_assignees WHERE doc_id = ? AND user_id IS NOT NULL AND role <> 'info'`, id)) ids.push(x.user_id);
    return uniq(ids);
  }
  function nextInNumber(year) {
    return (db.value('SELECT MAX(number) FROM doc_incoming WHERE year = ?', year) || 0) + 1;
  }
  const inLabel = (d) => `Văn bản đến số ${d.number}/${d.year}`;
  const isSecret = (d) => d && d.secrecy && d.secrecy !== 'normal';
  const inTitle = (d) => (isSecret(d) ? `${inLabel(d)} (văn bản mật)` : `${inLabel(d)}: ${d.summary}`);
  /** Dòng thay cho nội dung văn bản đến MẬT ở nơi nằm ngoài Văn thư (mô tả công việc, thông báo): chỉ số đến. */
  const secretNote = (d) => `${inLabel(d)}: văn bản mật — xem trong Văn thư.`;

  // ------------------------------------------------------------------ Quyền xem văn bản đi
  function outVisibleWhere(user, a = 'o') {
    const uid = user.id;
    const conds = []; const params = [];
    if (rbac.can(user, P.viewAll) || rbac.can(user, P.outIssue)) conds.push(`${a}.secrecy = 'normal'`);
    if (rbac.can(user, P.outIssue)) conds.push(`${a}.status IN ('signed','issued')`);
    conds.push(`${a}.created_by = ?`, `${a}.drafter_id = ?`, `${a}.reviewer_id = ?`, `${a}.signer_id = ?`, `${a}.issued_by = ?`);
    params.push(uid, uid, uid, uid, uid);
    conds.push(`(${a}.status = 'issued' AND EXISTS (SELECT 1 FROM doc_outgoing_recipients rr WHERE rr.doc_id = ${a}.id AND (rr.user_id = ?${user.department_id ? ' OR rr.dept_id = ?' : ''})))`);
    params.push(uid); if (user.department_id) params.push(user.department_id);
    const md = uniq([user.department_id, ...(user.managedDeptIds || [])]);
    if (md.length) {
      conds.push(`(${a}.secrecy = 'normal' AND ${a}.dept_id IN (${md.map(() => '?').join(',')}))`);
      params.push(...md);
    }
    return { where: `(${conds.join(' OR ')})`, params };
  }
  function canViewOut(user, d) {
    if (!d || !user) return false;
    const { where, params } = outVisibleWhere(user, 'o');
    return !!db.get(`SELECT 1 FROM doc_outgoing o WHERE o.id = ? AND o.deleted_at IS NULL AND ${where}`, d.id, ...params);
  }
  const isDrafter = (user, d) => !!d && (d.drafter_id === user.id || d.created_by === user.id);
  function outWatchers(id) {
    const d = getOut(id);
    return d ? uniq([d.drafter_id, d.created_by, d.reviewer_id, d.signer_id, d.issued_by]) : [];
  }
  const outLabel = (d) => (d.symbol ? `Văn bản đi số ${d.symbol}` : `Dự thảo ${(C.TYPE[d.type_code] || {}).name || ''} #${d.id}`);
  const outTitle = (d) => (isSecret(d) ? `${outLabel(d)} (văn bản mật)` : `${outLabel(d)}: ${d.summary}`);

  /** Kiểm tra thẩm quyền ký (Điều 13 NĐ 30; điểm o khoản 2 Điều 7 QĐ 08/QĐ-BQLDA-HCTH). */
  function checkSigner(typeCode, mode, signerId) {
    const t = C.TYPE[typeCode];
    if (!t) throw badRequest('Loại văn bản không hợp lệ');
    if (!signerId) throw badRequest('Cần chọn người ký');
    if (mode === 'tl') {
      if (!t.tl) throw badRequest(`“${t.name}” không thuộc 05 loại văn bản Trưởng phòng HCTH được ký thừa lệnh (TL.) Giám đốc`);
      if (!tlSigners().includes(signerId)) throw badRequest('Ký thừa lệnh (TL.) phải do Trưởng phòng (hoặc Phó Trưởng phòng) Hành chính - Tổng hợp ký');
    } else if (mode === 'kt') {
      const pgd = rbac.usersWithRole('director').filter((x) => x !== rbac.directorId());
      if (!pgd.includes(signerId)) throw badRequest('Ký thay (KT.) Giám đốc phải là Phó Giám đốc');
    } else if (signerId !== rbac.directorId()) {
      throw badRequest('Văn bản do Giám đốc ký: người ký phải là Giám đốc');
    }
  }

  // ------------------------------------------------------------------ Cấp số văn bản đi
  function seriesFor(d) {
    const c = cfg();
    if (isSecret(d) && c.secretSeries) return 'MAT';
    if (Array.isArray(c.separateSeries) && c.separateSeries.includes(d.type_code)) return d.type_code;
    return 'CHUNG';
  }
  function makeSymbol(d, number) {
    const t = C.TYPE[d.type_code] || {};
    const parts = [t.abbr || null, cfg().orgCode, deptCode(d.dept_id) || null].filter(Boolean);
    return `${pad2(number)}/${parts.join('-')}`;
  }
  /** Cấp số kế tiếp — PHẢI gọi trong db.tx (BEGIN IMMEDIATE) để không trùng số. */
  function allocateOutNumber(d, year) {
    const series = seriesFor(d);
    const seq = db.get('SELECT last_number FROM doc_number_seq WHERE year = ? AND series = ?', year, series);
    const used = db.value('SELECT MAX(number) FROM doc_outgoing WHERE year = ? AND series = ?', year, series) || 0;
    let number = Math.max(seq ? seq.last_number : 0, used) + 1;
    let symbol = makeSymbol(d, number);
    // Số và ký hiệu phải DUY NHẤT trong năm (khoản 1 Điều 15 NĐ 30): khi dùng dãy số riêng (văn bản mật / theo loại)
    // mà ký hiệu trùng với văn bản thuộc dãy khác thì bỏ qua số đó.
    // Ký hiệu cũng không được trùng văn bản nội bộ (khi sổ nội bộ cấu hình không có hậu tố riêng).
    while (db.get('SELECT 1 FROM doc_outgoing WHERE year = ? AND symbol = ? AND id <> ?', year, symbol, d.id || 0) || symbolUsedInternal(year, symbol) || reserved(year, symbol)) {
      number += 1; symbol = makeSymbol(d, number);
    }
    db.run(`INSERT INTO doc_number_seq (year, series, last_number, updated_at) VALUES (?, ?, ?, ?)
            ON CONFLICT(year, series) DO UPDATE SET last_number = excluded.last_number, updated_at = excluded.updated_at`, year, series, number, now());
    return { series, number, symbol };
  }

  // ================================================================== VĂN BẢN NỘI BỘ
  const hasTable = (t) => !!db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`, t);
  function symbolUsedInternal(year, symbol, exceptId = 0) {
    if (!hasTable('doc_internal')) return false;
    return !!db.get('SELECT 1 FROM doc_internal WHERE year = ? AND symbol = ? AND id <> ?', year, symbol, exceptId);
  }
  const getInt = (id) => (id ? db.get('SELECT * FROM doc_internal WHERE id = ? AND deleted_at IS NULL', id) : null);
  const getBook = (id) => (id ? db.get('SELECT * FROM doc_internal_books WHERE id = ? AND deleted_at IS NULL', id) : null);
  const bookTypes = (b) => { try { const a = JSON.parse(b.type_codes || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
  const books = () => db.all('SELECT * FROM doc_internal_books WHERE deleted_at IS NULL ORDER BY sort_order, id').map((b) => ({ ...b, type_codes: bookTypes(b) }));
  const canIssueInt = (user) => rbac.can(user, P.intIssue);
  /**
   * Văn bản nội bộ người dùng xem được: người tạo/soạn/ký; người nhận (sau ban hành); văn thư (từ khi trình);
   * docs.view_all (đã ban hành); lãnh đạo phòng soạn thảo (từ khi trình).
   */
  function intVisibleWhere(user, a = 'n') {
    const uid = user.id;
    const conds = [`${a}.created_by = ?`, `${a}.drafter_id = ?`, `${a}.signer_id = ?`]; const params = [uid, uid, uid];
    conds.push(`(${a}.status = 'issued' AND EXISTS (SELECT 1 FROM doc_internal_reads rr WHERE rr.doc_id = ${a}.id AND rr.user_id = ?))`); params.push(uid);
    if (canIssueInt(user)) conds.push(`${a}.status <> 'draft'`);
    if (rbac.can(user, P.viewAll)) conds.push(`${a}.status = 'issued'`);
    const md = user.managedDeptIds || [];
    if (md.length) { conds.push(`(${a}.status <> 'draft' AND ${a}.dept_id IN (${md.map(() => '?').join(',')}))`); params.push(...md); }
    return { where: `(${conds.join(' OR ')})`, params };
  }
  function canViewInt(user, d) {
    if (!d || !user) return false;
    const { where, params } = intVisibleWhere(user, 'n');
    return !!db.get(`SELECT 1 FROM doc_internal n WHERE n.id = ? AND n.deleted_at IS NULL AND ${where}`, d.id, ...params);
  }
  const isIntDrafter = (user, d) => !!d && (d.drafter_id === user.id || d.created_by === user.id);
  /** Theo dõi tình hình đọc, nhắc đọc: người soạn, người ký, văn thư, docs.view_all, lãnh đạo phòng soạn. */
  const canTrackInt = (user, d) => !!d && (isIntDrafter(user, d) || d.signer_id === user.id || canIssueInt(user) || rbac.can(user, P.viewAll)
    || (user.managedDeptIds || []).includes(d.dept_id));
  const intLabel = (d) => (d.symbol ? `Văn bản nội bộ số ${d.symbol}` : `Dự thảo văn bản nội bộ #${d.id}`);
  const intTitle = (d) => `${intLabel(d)}: ${d.summary}`;
  function refreshSearchInt(id) {
    const d = db.get('SELECT * FROM doc_internal WHERE id = ?', id);
    if (!d) return;
    const t = C.TYPE[d.type_code];
    const b = getBook(d.book_id);
    db.run('UPDATE doc_internal SET search_text = ? WHERE id = ?',
      unaccent([d.symbol, d.number, d.summary, t ? t.name : '', b ? b.name : '', d.content ? String(d.content).slice(0, 2000) : '', d.note, extra('internal', d)].filter(Boolean).join(' | ')), id);
  }
  /** Ký hiệu văn bản nội bộ: <số>/<viết tắt sổ hoặc loại>-<cơ quan>[-<mã phòng>][-<hậu tố sổ>]. */
  function makeIntSymbol(book, d, number) {
    const t = C.TYPE[d.type_code] || {};
    const parts = [book.abbr || t.abbr || null, cfg().orgCode, book.dept_in_symbol ? deptCode(d.dept_id) || null : null, book.suffix || null].filter(Boolean);
    return `${pad2(number)}/${parts.join('-')}`;
  }
  /** Cấp số theo sổ — PHẢI gọi trong db.tx (BEGIN IMMEDIATE); chỉ mục duy nhất (book, year, number) chặn trùng. */
  function allocateIntNumber(d, year) {
    const book = getBook(d.book_id);
    if (!book) throw badRequest('Sổ văn bản nội bộ không tồn tại');
    const seq = db.get('SELECT last_number FROM doc_internal_seq WHERE book_id = ? AND year = ?', book.id, year);
    const used = db.value('SELECT MAX(number) FROM doc_internal WHERE book_id = ? AND year = ?', book.id, year) || 0;
    let number = Math.max(seq ? seq.last_number : 0, used) + 1;
    let symbol = makeIntSymbol(book, d, number);
    while (symbolUsedInternal(year, symbol, d.id || 0) || db.get('SELECT 1 FROM doc_outgoing WHERE year = ? AND symbol = ?', year, symbol) || reserved(year, symbol)) {
      number += 1; symbol = makeIntSymbol(book, d, number);
    }
    db.run(`INSERT INTO doc_internal_seq (book_id, year, last_number, updated_at) VALUES (?, ?, ?, ?)
            ON CONFLICT(book_id, year) DO UPDATE SET last_number = excluded.last_number, updated_at = excluded.updated_at`, book.id, year, number, now());
    return { number, symbol, book };
  }
  /** Người nhận thực tế: cá nhân + nhân sự đang làm việc của phòng (gồm tổ trực thuộc). */
  function resolveIntRecipients(docId) {
    const rec = db.all('SELECT user_id, dept_id FROM doc_internal_recipients WHERE doc_id = ?', docId);
    const ids = new Set(rec.filter((x) => x.user_id).map((x) => x.user_id));
    const deptIds = rec.filter((x) => x.dept_id).map((x) => x.dept_id);
    if (deptIds.length) {
      const all = [...rbac.withDescendants(deptIds)];
      for (const u of db.all(`SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND username <> 'admin'
                              AND department_id IN (${all.map(() => '?').join(',')})`, ...all)) ids.add(u.id);
    }
    const active = ids.size ? db.all(`SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND id IN (${[...ids].map(() => '?').join(',')})`, ...ids).map((u) => u.id) : [];
    return active;
  }
  function intWatchers(id) {
    const d = getInt(id);
    return d ? uniq([d.drafter_id, d.created_by, d.signer_id, d.issued_by]) : [];
  }

  // ================================================================== LỊCH SỬ SỬA ĐỔI SAU BAN HÀNH
  function saveVersion(kind, docId, version, snapshot, changes, reason, userId) {
    db.insert('doc_versions', {
      doc_kind: kind, doc_id: docId, version, snapshot: JSON.stringify(snapshot), changes: JSON.stringify(changes || []),
      reason: String(reason).slice(0, 2000), created_by: userId, created_at: now(),
    });
  }
  const versions = (kind, docId) => db.all(`SELECT v.id, v.version, v.reason, v.changes, v.created_at, v.created_by, u.full_name AS user_name
                                            FROM doc_versions v LEFT JOIN users u ON u.id = v.created_by
                                            WHERE v.doc_kind = ? AND v.doc_id = ? ORDER BY v.version DESC, v.id DESC`, kind, docId)
    .map((v) => { let ch = []; try { ch = JSON.parse(v.changes || '[]'); } catch { ch = []; } return { ...v, changes: ch }; });
  const nextVersion = (kind, docId) => (db.value('SELECT MAX(version) FROM doc_versions WHERE doc_kind = ? AND doc_id = ?', kind, docId) || 0) + 1;

  // ================================================================== KHO LƯU TRỮ HỒ SƠ
  const canArchive = (user) => rbac.can(user, P.archive);
  const getFile = (id) => (id ? db.get('SELECT * FROM doc_archive_files WHERE id = ? AND deleted_at IS NULL', id) : null);
  function fileVisibleWhere(user, a = 'f') {
    if (canArchive(user) || rbac.can(user, P.viewAll)) return { where: '1 = 1', params: [] };
    const uid = user.id;
    const conds = [`${a}.owner_id = ?`, `${a}.created_by = ?`]; const params = [uid, uid];
    conds.push(`EXISTS (SELECT 1 FROM doc_archive_loans l WHERE l.file_id = ${a}.id AND l.borrower_id = ? AND l.deleted_at IS NULL)`); params.push(uid);
    const depts = uniq([user.department_id, ...(user.managedDeptIds || [])]);
    if (depts.length) { conds.push(`${a}.dept_id IN (${depts.map(() => '?').join(',')})`); params.push(...depts); }
    return { where: `(${conds.join(' OR ')})`, params };
  }
  function canViewFile(user, f) {
    if (!f || !user) return false;
    const { where, params } = fileVisibleWhere(user, 'f');
    return !!db.get(`SELECT 1 FROM doc_archive_files f WHERE f.id = ? AND f.deleted_at IS NULL AND ${where}`, f.id, ...params);
  }
  /** Sửa hồ sơ, thêm/bớt văn bản: người lưu trữ (trừ hồ sơ đã nộp lưu); người lập khi hồ sơ đang lập. */
  const canEditFile = (user, f) => !!f && ((canArchive(user) && f.status !== 'submitted') || (f.status === 'open' && (f.owner_id === user.id || f.created_by === user.id)));
  const fileOfDoc = (kind, docId) => db.get(`SELECT f.id, f.code, f.title, f.year, f.status FROM doc_archive_items i JOIN doc_archive_files f ON f.id = i.file_id AND f.deleted_at IS NULL
                                             WHERE i.doc_kind = ? AND i.doc_id = ? AND i.deleted_at IS NULL`, kind, docId) || null;
  const archivists = () => { const a = usersWithExactPerm(P.archive); return a.length ? a : rbac.usersWithPerm(P.archive); };
  const intIssuers = () => { const a = usersWithExactPerm(P.intIssue); return a.length ? a : rbac.usersWithPerm(P.intIssue); };
  function refreshSearchFile(id) {
    const f = db.get('SELECT * FROM doc_archive_files WHERE id = ?', id);
    if (!f) return;
    const dp = dept(f.dept_id);
    db.run('UPDATE doc_archive_files SET search_text = ? WHERE id = ?',
      unaccent([f.code, f.title, f.year, dp ? dp.name : '', f.storage, f.shelf, f.box, f.note].filter(Boolean).join(' | ')), id);
  }

  // ================================================================== KHÓA TRÌNH KÝ (hồ sơ ký điện tử đang chờ ký)
  /** Loại nguồn mà module Ký điện tử ghi vào esign_docs.source_type cho từng loại văn bản. */
  const SIGN_SOURCE = { in: ['doc_incoming'], out: ['doc_outgoing', 'doc_outgoing_signed'] };
  const hasEsign = () => hasTable('esign_docs');
  /** Văn bản đang là NGUỒN của một hồ sơ ký điện tử chờ ký → không xóa được (tránh hồ sơ ký mồ côi). */
  function signingPending(kind, id) {
    const types = SIGN_SOURCE[kind];
    if (!types || !id || !hasEsign()) return false;
    return !!db.get(`SELECT 1 FROM esign_docs WHERE source_type IN (${types.map(() => '?').join(',')}) AND source_id = ?
                     AND status = 'pending' AND deleted_at IS NULL`, ...types, id);
  }
  /** Tệp đang là tệp nguồn của một hồ sơ ký chờ ký → khóa xóa với MỌI người, kể cả quản trị (core/files.js: isFileLocked). */
  const fileSigningLocked = (f) => !!f && hasEsign()
    && !!db.get(`SELECT 1 FROM esign_docs WHERE source_file_id = ? AND status = 'pending' AND deleted_at IS NULL`, f.id);

  /** Có ĐÚNG chuỗi quyền (quyền `*` của quản trị KHÔNG thỏa) — dùng cho dữ liệu mật. */
  const hasExactPerm = (user, perm) => !!(user && user.perms && typeof user.perms.has === 'function' && user.perms.has(perm));

  /** Công việc liên kết với văn bản đến (kể cả việc con do trưởng phòng giao). */
  function linkedTasks(docId) {
    if (!hasTasks()) return [];
    return db.all(`SELECT t.id, t.title, t.status, t.progress, t.due_date, t.assignee_id, t.assigner_id, t.parent_id, t.completed_at, t.submitted_at, t.result,
                     u.full_name AS assignee_name FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
                   WHERE t.source_type = 'doc_incoming' AND t.source_id = ? AND t.deleted_at IS NULL ORDER BY COALESCE(t.parent_id, 0), t.id`, docId);
  }
  function defaultDue(from = today()) {
    try { return ctx.calendar.addWorkingDays(from, cfg().dueDays); } catch { return from; }
  }

  self = {
    cfg, hasTasks, getIn, getOut, nameOf, dept, deptCode, deptHead, deptMembers, usersWithExactPerm, clerks, issuers, leaders, tlSigners,
    hist, history, refreshSearchIn, refreshSearchOut, inVisibleWhere, canViewIn, canManageIn, canDirect, assigneeRows, isAssignee,
    isMainOrHead, addAssignee, setViewers, inWatchers, nextInNumber, inLabel, inTitle, secretNote, isSecret, outVisibleWhere, canViewOut, isDrafter,
    outWatchers, outLabel, outTitle, checkSigner, seriesFor, makeSymbol, allocateOutNumber, linkedTasks, defaultDue, uniq,
    // Văn bản nội bộ
    getInt, getBook, books, bookTypes, canIssueInt, intVisibleWhere, canViewInt, isIntDrafter, canTrackInt, intLabel, intTitle,
    refreshSearchInt, makeIntSymbol, allocateIntNumber, resolveIntRecipients, intWatchers, intIssuers, symbolUsedInternal,
    // Lịch sử sửa đổi
    saveVersion, versions, nextVersion,
    // Kho lưu trữ
    canArchive, getFile, fileVisibleWhere, canViewFile, canEditFile, fileOfDoc, archivists, refreshSearchFile,
    // Khóa trình ký, quyền đúng chuỗi
    signingPending, fileSigningLocked, hasExactPerm,
  };
  return self;
}

module.exports = { makeService, pad2, uniq };
