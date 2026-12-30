'use strict';
/**
 * Mở rộng module LỊCH HỌP (đợt 3) — căn cứ Quy chế làm việc Điều 12 (chuẩn bị kỹ nội dung, tài liệu họp; xác định đúng thành phần),
 * thể thức văn bản theo Nghị định 30/2020/NĐ-CP (giấy mời GM, biên bản BB, thông báo TB):
 *  - Chương trình họp: mục, người trình bày, thời lượng; yêu cầu chuẩn bị trước giao từng người, có xác nhận đã chuẩn bị (kèm tài liệu);
 *  - Ghi chú cá nhân (chỉ mình xem) và ghi chú chung;
 *  - Biểu quyết: câu hỏi, lựa chọn, công khai hoặc kín, chỉ người tham dự bỏ phiếu, kết quả, xuất Excel;
 *  - Kết luận: người tổng hợp, chủ trì phê duyệt, gửi thông báo cho người tham dự và người liên quan, quyền xem kết luận;
 *  - Thống kê họp: số cuộc, tổng giờ, tỷ lệ tham dự theo người, phòng; việc sau họp hoàn thành, quá hạn; xuất Excel;
 *  - Mẫu in giấy mời, biên bản, thông báo kết luận (HTML theo thể thức; mẫu .docx tùy chọn — renderDocx);
 *  - Mời khách ngoài qua email (gửi khi đã cấu hình SMTP).
 */
const fs = require('node:fs');
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today } = require('../../core/http');
const diaDanh = require('../../lib/dia-danh');
const { buildXlsx } = require('../../lib/xlsx');
const { renderDocx, listPlaceholders } = require('../../lib/docx-template');
const { KINDS, ATTENDANCE, PERM, uniq, maskConclHistory } = require('./service');

const PERM_X = { templates: 'meetings.templates', stats: 'meetings.stats' };
const CONCL_STATUS = { draft: 'Đang tổng hợp', submitted: 'Chờ chủ trì phê duyệt', approved: 'Chủ trì đã phê duyệt' };
const CONCL_VIS = { viewers: 'Mọi người xem được cuộc họp', members: 'Thành phần dự họp và người liên quan', restricted: 'Chủ trì, thư ký, người tổng hợp và người liên quan' };
const DOC_TYPES = { invite: 'Giấy mời', minutes: 'Biên bản cuộc họp', notice: 'Thông báo kết luận' };
const DOC_CODES = { invite: 'GM', minutes: 'BB', notice: 'TB' };
const pad = (n) => String(n).padStart(2, '0');
const fmtD = (s) => (s ? `${String(s).slice(8, 10)}/${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '');
const hm = (s) => (s ? String(s).slice(11, 16) : '');
const WD = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const EMAIL_RE = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]+$/;
const hours = (a, b) => Math.max(0, (new Date(String(b).replace(' ', 'T')) - new Date(String(a).replace(' ', 'T'))) / 3600000);
const round1 = (x) => Math.round(x * 10) / 10;

const MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS mt_agenda_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id INTEGER NOT NULL, sort_order INTEGER DEFAULT 0, title TEXT NOT NULL,
  presenter_id INTEGER, presenter_text TEXT, duration_min INTEGER, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_agenda ON mt_agenda_items(meeting_id);
CREATE TABLE IF NOT EXISTS mt_prep_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id INTEGER NOT NULL, agenda_item_id INTEGER, user_id INTEGER NOT NULL,
  content TEXT NOT NULL, due_at TEXT, status TEXT NOT NULL DEFAULT 'pending', done_at TEXT, done_note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_prep ON mt_prep_items(meeting_id);
CREATE INDEX IF NOT EXISTS idx_mt_prep_user ON mt_prep_items(user_id, status);
CREATE TABLE IF NOT EXISTS mt_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id INTEGER NOT NULL, user_id INTEGER NOT NULL, scope TEXT NOT NULL DEFAULT 'private',
  body TEXT NOT NULL, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_notes ON mt_notes(meeting_id, scope, user_id);
CREATE TABLE IF NOT EXISTS mt_polls (
  id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id INTEGER NOT NULL, question TEXT NOT NULL, options_json TEXT NOT NULL,
  multi INTEGER NOT NULL DEFAULT 0, secret INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'open', closed_at TEXT, closed_by INTEGER,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_polls ON mt_polls(meeting_id);
CREATE TABLE IF NOT EXISTS mt_poll_voters (poll_id INTEGER NOT NULL, user_id INTEGER NOT NULL, voted_at TEXT, PRIMARY KEY (poll_id, user_id));
CREATE TABLE IF NOT EXISTS mt_poll_votes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, poll_id INTEGER NOT NULL, user_id INTEGER, option_idx INTEGER NOT NULL, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_poll_votes ON mt_poll_votes(poll_id);
CREATE TABLE IF NOT EXISTS mt_guests (
  id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id INTEGER NOT NULL, name TEXT NOT NULL, email TEXT, org TEXT, title TEXT,
  status TEXT NOT NULL DEFAULT 'pending', sent_at TEXT, sent_by INTEGER, last_error TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_guests ON mt_guests(meeting_id);
CREATE TABLE IF NOT EXISTS mt_doc_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_type TEXT NOT NULL, meeting_kind TEXT, name TEXT NOT NULL, file_id INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
ALTER TABLE mt_meetings ADD COLUMN concl_status TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE mt_meetings ADD COLUMN concl_drafter_id INTEGER;
ALTER TABLE mt_meetings ADD COLUMN concl_submitted_at TEXT;
ALTER TABLE mt_meetings ADD COLUMN concl_approved_by INTEGER;
ALTER TABLE mt_meetings ADD COLUMN concl_approved_at TEXT;
ALTER TABLE mt_meetings ADD COLUMN concl_return_note TEXT;
ALTER TABLE mt_meetings ADD COLUMN concl_visibility TEXT NOT NULL DEFAULT 'viewers';
ALTER TABLE mt_meetings ADD COLUMN concl_recipients TEXT;
ALTER TABLE mt_meetings ADD COLUMN concl_sent_at TEXT;
ALTER TABLE mt_meetings ADD COLUMN concl_sent_by INTEGER;
ALTER TABLE mt_meetings ADD COLUMN notice_no TEXT;
ALTER TABLE mt_meetings ADD COLUMN notice_date TEXT;
ALTER TABLE mt_meetings ADD COLUMN signer_mode TEXT;
ALTER TABLE mt_meetings ADD COLUMN signer_name TEXT;
ALTER TABLE mt_meetings ADD COLUMN invite_no TEXT;
ALTER TABLE mt_meetings ADD COLUMN minutes_no TEXT;
`;

function sendXlsx(res, filename, sheets) {
  const buf = buildXlsx(sheets);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.send(buf);
}

function makeExt(ctx, svc) {
  const { db, rbac, settings } = ctx;
  const J = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
  const isChair = (u, m) => !!m && (m.chair_id ? m.chair_id === u.id : m.created_by === u.id);
  const drafterOf = (m) => m.concl_drafter_id || m.secretary_id || m.created_by;
  const recipientsOf = (m) => uniq(J(m.concl_recipients, []));
  const canManage = (u, m) => svc.canManage(u, m);
  function canViewConclusion(u, m) {
    if (!m) return false;
    if (canManage(u, m) || drafterOf(m) === u.id || recipientsOf(m).includes(u.id)) return true;
    const vis = m.concl_visibility || 'viewers';
    if (vis === 'restricted') return false;
    if (vis === 'members') return svc.isMember(m.id, u.id) || rbac.can(u, PERM.viewAll);
    return svc.canView(u, m);
  }
  /** Nội dung thông báo kết luận: bản tổng hợp chưa phê duyệt chỉ người tổ chức, người tổng hợp, chủ trì xem. */
  function canViewNotice(u, m) {
    if (!canViewConclusion(u, m)) return false;
    return m.concl_status === 'approved' || canManage(u, m) || drafterOf(m) === u.id || isChair(u, m);
  }
  /** Hàng danh sách/lịch tuần (đủ cột mt_meetings): nội dung kết luận theo CÙNG điều kiện với trang chi tiết; không được xem thì null. */
  function guardListRow(row, u) {
    if (row.conclusion_notice != null && !canViewNotice(u, row)) row.conclusion_notice = null;
    if (row.concl_return_note != null && !canViewConclusion(u, row)) row.concl_return_note = null;
    return row;
  }
  /** Người được bỏ phiếu: thành viên không báo vắng; nếu đã điểm danh thì phải có mặt hoặc đến muộn. */
  function canVote(u, m) {
    const x = db.get('SELECT response, attendance FROM mt_members WHERE meeting_id = ? AND user_id = ?', m.id, u.id);
    if (!x) return false;
    if (x.attendance) return x.attendance === 'present' || x.attendance === 'late';
    return x.response !== 'decline';
  }
  function pollView(p, u, m) {
    const opts = J(p.options_json, []);
    const voted = !!db.get('SELECT 1 FROM mt_poll_voters WHERE poll_id = ? AND user_id = ?', p.id, u.id);
    const manage = canManage(u, m);
    const showResults = manage || voted || p.status === 'closed';
    const counts = opts.map(() => 0);
    for (const r of db.all('SELECT option_idx, COUNT(*) AS n FROM mt_poll_votes WHERE poll_id = ? GROUP BY option_idx', p.id)) if (counts[r.option_idx] !== undefined) counts[r.option_idx] = r.n;
    const voters = db.value('SELECT COUNT(*) FROM mt_poll_voters WHERE poll_id = ?', p.id);
    const eligible = db.all('SELECT user_id, response, attendance FROM mt_members WHERE meeting_id = ?', m.id)
      .filter((x) => (x.attendance ? ['present', 'late'].includes(x.attendance) : x.response !== 'decline')).length;
    const mine = !p.secret ? db.all('SELECT option_idx FROM mt_poll_votes WHERE poll_id = ? AND user_id = ?', p.id, u.id).map((r) => r.option_idx) : [];
    let byOption = null;
    if (!p.secret && showResults) {
      byOption = opts.map((_, i) => db.all(`SELECT v.user_id, us.full_name FROM mt_poll_votes v JOIN users us ON us.id = v.user_id WHERE v.poll_id = ? AND v.option_idx = ? ORDER BY us.full_name`, p.id, i));
    }
    return {
      id: p.id, question: p.question, options: opts, multi: !!p.multi, secret: !!p.secret, status: p.status, created_at: p.created_at, closed_at: p.closed_at,
      voted, my_choices: mine, can_vote: p.status === 'open' && canVote(u, m) && (!voted || !p.secret), voters_count: voters, eligible,
      results: showResults ? counts : null, by_option: byOption, can_manage: manage, can_delete: manage && voters === 0,
    };
  }
  /** Dữ liệu bổ sung cho trang chi tiết cuộc họp. */
  function decorateDetail(full, u, m) {
    const manage = canManage(u, m);
    full.agenda = db.all(`SELECT a.*, us.full_name AS presenter_name FROM mt_agenda_items a LEFT JOIN users us ON us.id = a.presenter_id
                          WHERE a.meeting_id = ? AND a.deleted_at IS NULL ORDER BY a.sort_order, a.id`, m.id);
    // `agenda` bi gan de bang mang muc chuong trinh (tren), nen chuoi "noi dung du kien" cua cot
    // mt_meetings.agenda mat o tuyen chi tiet. Tra lai duoi ten `agenda_text` — dung ten ma
    // `print-data` da dung — va GIU `agenda` la mang de khong pha GATE hien co.
    full.agenda_text = m.agenda || '';
    full.agenda_minutes = full.agenda.reduce((a, x) => a + (Number(x.duration_min) || 0), 0);
    full.prep = db.all(`SELECT p.*, us.full_name AS user_name, a.title AS agenda_title FROM mt_prep_items p JOIN users us ON us.id = p.user_id
                        LEFT JOIN mt_agenda_items a ON a.id = p.agenda_item_id WHERE p.meeting_id = ? AND p.deleted_at IS NULL ORDER BY p.status = 'done', p.due_at IS NULL, p.due_at, p.id`, m.id)
      .map((p) => ({ ...p, can_done: p.user_id === u.id && p.status !== 'done' && m.status === 'scheduled', can_undo: p.status === 'done' && (p.user_id === u.id || manage), overdue: p.status !== 'done' && p.due_at && p.due_at < now() }));
    const mine = db.get(`SELECT * FROM mt_notes WHERE meeting_id = ? AND user_id = ? AND scope = 'private' AND deleted_at IS NULL`, m.id, u.id);
    full.my_note = mine ? { body: mine.body, updated_at: mine.updated_at } : null;
    const member = svc.isMember(m.id, u.id);
    full.shared_notes = manage || member || rbac.can(u, PERM.viewAll)
      ? db.all(`SELECT n.id, n.user_id, n.body, n.created_at, n.updated_at, us.full_name AS user_name FROM mt_notes n JOIN users us ON us.id = n.user_id
                WHERE n.meeting_id = ? AND n.scope = 'shared' AND n.deleted_at IS NULL ORDER BY n.id`, m.id).map((n) => ({ ...n, can_edit: n.user_id === u.id || manage }))
      : [];
    full.polls = db.all('SELECT * FROM mt_polls WHERE meeting_id = ? AND deleted_at IS NULL ORDER BY id', m.id).map((p) => pollView(p, u, m));
    const seeConcl = canViewConclusion(u, m);
    full.conclusion_visible = seeConcl;
    if (!seeConcl) {
      // Không được xem kết luận: ẩn cả nội dung kết luận nằm trong lịch sử và ý kiến trả lại của chủ trì
      full.conclusions = []; full.conclusion_notice = null; full.concl_return_note = null;
      full.history = maskConclHistory(full.history);
    } else if (!canViewNotice(u, m)) full.conclusion_notice = null; // bản tổng hợp chưa phê duyệt chỉ người tổ chức xem
    full.conclusion = {
      status: m.concl_status || 'draft', status_label: CONCL_STATUS[m.concl_status || 'draft'], drafter_id: drafterOf(m), drafter_name: svc.nameOf(drafterOf(m)),
      submitted_at: m.concl_submitted_at, approved_at: m.concl_approved_at, approved_by_name: svc.nameOf(m.concl_approved_by), return_note: seeConcl ? m.concl_return_note : null,
      visibility: m.concl_visibility || 'viewers', recipients: recipientsOf(m), sent_at: m.concl_sent_at, sent_by_name: svc.nameOf(m.concl_sent_by),
      notice_no: m.notice_no, notice_date: m.notice_date, signer_mode: m.signer_mode || 'tl', signer_name: m.signer_name, invite_no: m.invite_no, minutes_no: m.minutes_no,
      can: {
        settings: manage,
        submit: (manage || drafterOf(m) === u.id) && (m.concl_status || 'draft') === 'draft',
        approve: (isChair(u, m) || rbac.isAdmin(u)) && m.concl_status === 'submitted',
        return: (isChair(u, m) || rbac.isAdmin(u)) && m.concl_status === 'submitted',
        reopen: (isChair(u, m) || manage) && m.concl_status === 'approved',
        send: manage && m.concl_status === 'approved',
      },
    };
    full.guests_list = manage ? db.all('SELECT * FROM mt_guests WHERE meeting_id = ? AND deleted_at IS NULL ORDER BY id', m.id) : [];
    full.mail_configured = !!(ctx.mail && ctx.mail.isConfigured && ctx.mail.isConfigured());
    full.templates = db.all(`SELECT id, doc_type, meeting_kind, name FROM mt_doc_templates WHERE deleted_at IS NULL AND active = 1 AND (meeting_kind IS NULL OR meeting_kind = ?) ORDER BY doc_type, meeting_kind IS NULL, name`, m.kind);
    full.perm = { ...full.perm, agenda: manage && m.status === 'scheduled', prep: manage, polls: manage, notes_shared: manage || member, guests: manage };
    return full;
  }
  /** Nội dung kết luận thay đổi sau khi đã phê duyệt → quay về bước tổng hợp. */
  function conclusionChanged(m, actorId) {
    if (m && m.concl_status && m.concl_status !== 'draft') {
      db.update('mt_meetings', m.id, { concl_status: 'draft', concl_approved_at: null, concl_approved_by: null, updated_at: now() });
      svc.hist(m.id, actorId, 'conclusion', 'nội dung kết luận thay đổi, cần trình chủ trì phê duyệt lại');
    }
  }

  // ---------------------------------------------------------------- Dữ liệu in / mẫu Word
  function orgInfo() {
    // settings `meetings.config`: khoá để trống = như mặc định.
    const cfg = settings.get('meetings.config', {}) || {};
    const chu = (k) => (typeof cfg[k] === 'string' ? cfg[k].trim() : '');
    const office = chu('office_dept_code');
    const hcth = db.get(`SELECT d.head_user_id, d.name FROM departments d WHERE d.deleted_at IS NULL AND (d.code = ? OR (? = '' AND (d.name LIKE '%Hành chính%' OR d.code = 'HCTH'))) ORDER BY d.id LIMIT 1`, office, office);
    return {
      parent: settings.get('org.parent', 'Ủy ban nhân dân phường Bình Quới'), name: settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới'),
      short: settings.get('org.short_name', ''), address: settings.get('org.address', ''), phone: settings.get('org.phone', ''), email: settings.get('org.email', ''),
      code: String(settings.get('docs.org_code', 'BQLDA') || 'BQLDA'), place: diaDanh(settings, chu('place')),
      director_name: svc.nameOf(rbac.directorId()), hcth_head_name: hcth ? svc.nameOf(hcth.head_user_id) : '', hcth_name: hcth ? hcth.name : 'Phòng Hành chính - Tổng hợp',
    };
  }
  /** Mã phòng hành chính trên số ký hiệu, nơi nhận; chức danh người đứng đầu trên chữ ký. */
  function signing() {
    const cfg = settings.get('meetings.config', {}) || {};
    const chu = (k, d) => (typeof cfg[k] === 'string' && cfg[k].trim()) || d;
    return { office: chu('office_dept_code', 'HCTH'), director: chu('director_title', 'GIÁM ĐỐC').toUpperCase() };
  }
  function longDate(d) {
    if (!d) return 'ngày …… tháng …… năm ……';
    return `ngày ${String(d).slice(8, 10)} tháng ${String(d).slice(5, 7)} năm ${String(d).slice(0, 4)}`;
  }
  function printData(u, m, doc) {
    const org = orgInfo();
    const { office, director } = signing();
    const members = db.all(`SELECT x.user_id, x.role, x.response, x.attendance, x.late_minutes, x.excused, us.full_name, us.title, p.name AS position_name, d.name AS department_name
                            FROM mt_members x JOIN users us ON us.id = x.user_id LEFT JOIN positions p ON p.id = us.position_id LEFT JOIN departments d ON d.id = us.department_id
                            WHERE x.meeting_id = ? ORDER BY CASE x.role WHEN 'chair' THEN 0 WHEN 'secretary' THEN 1 ELSE 2 END, d.sort_order, us.sort_order, us.full_name`, m.id);
    const room = m.room_id ? svc.getRoom(m.room_id) : null;
    const place = room ? `${room.name}${room.location ? `, ${room.location}` : ''}` : (m.location || '');
    const agenda = db.all(`SELECT a.*, us.full_name AS presenter_name FROM mt_agenda_items a LEFT JOIN users us ON us.id = a.presenter_id WHERE a.meeting_id = ? AND a.deleted_at IS NULL ORDER BY a.sort_order, a.id`, m.id);
    const seeConcl = canViewConclusion(u, m);
    const conclusions = seeConcl ? db.all(`SELECT c.*, us.full_name AS assignee_name FROM mt_conclusions c LEFT JOIN users us ON us.id = c.assignee_id WHERE c.meeting_id = ? AND c.deleted_at IS NULL ORDER BY c.sort_order, c.id`, m.id) : [];
    const guests = db.all('SELECT name, org, title FROM mt_guests WHERE meeting_id = ? AND deleted_at IS NULL ORDER BY id', m.id);
    const chairName = m.chair_id ? svc.nameOf(m.chair_id) : (m.chair_text || '');
    const chairInfo = m.chair_id ? members.find((x) => x.user_id === m.chair_id) : null;
    const chairTitle = chairInfo ? (chairInfo.title || chairInfo.position_name || '') : '';
    const signerTL = (m.signer_mode || 'tl') === 'tl';
    const code = DOC_CODES[doc] || 'TB';
    const no = doc === 'invite' ? m.invite_no : doc === 'minutes' ? m.minutes_no : m.notice_no;
    const kindName = KINDS[m.kind] || 'Cuộc họp';
    const titles = {
      invite: 'GIẤY MỜI',
      minutes: m.kind === 'weekly_briefing' ? 'BIÊN BẢN HỌP GIAO BAN' : ['external', 'citizen', 'business_trip'].includes(m.kind) ? 'BIÊN BẢN LÀM VIỆC' : 'BIÊN BẢN CUỘC HỌP',
      notice: 'THÔNG BÁO',
    };
    const subtitle = doc === 'notice'
      ? (m.kind === 'weekly_briefing' ? `Kết luận chỉ đạo của Ban Giám đốc tại cuộc họp giao ban ${longDate(m.start_at)}` : `Kết luận của ${chairTitle ? `${chairTitle} ` : ''}${chairName} tại ${kindName.toLowerCase()} “${m.title}”`)
      : doc === 'minutes' ? `Về việc: ${m.title}` : '';
    return {
      doc, doc_label: DOC_TYPES[doc], org, title: titles[doc], subtitle,
      number: `Số: ${no || '……'}/${code}-${org.code}${doc === 'minutes' ? '' : `-${office}`}`, number_raw: no || '',
      date_line: `${org.place}, ${longDate(doc === 'notice' ? (m.notice_date || m.concl_approved_at || null) : doc === 'minutes' ? m.start_at : null)}`,
      meeting: {
        id: m.id, title: m.title, kind: m.kind, kind_name: kindName, start_at: m.start_at, end_at: m.end_at, weekday: WD[new Date(m.start_at.slice(0, 10)).getDay()],
        date: fmtD(m.start_at), time: `${hm(m.start_at)} đến ${hm(m.end_at)}`, place, chair: chairName, chair_title: chairTitle, secretary: svc.nameOf(m.secretary_id),
        participants: svc.participantsLabel(m, members.map((x) => ({ ...x, user_name: x.full_name }))), guests_text: m.guests || '', agenda_text: m.agenda || '',
        minutes: m.minutes || '', notice_text: seeConcl && (m.concl_status === 'approved' || canManage(u, m)) ? (m.conclusion_notice || '') : '',
      },
      members: members.map((x) => ({ name: x.full_name, title: x.title || x.position_name || '', department: x.department_name || '', role: x.role, attendance: x.attendance ? ATTENDANCE[x.attendance] : '' })),
      present: members.filter((x) => ['present', 'late'].includes(x.attendance)).length, absent: members.filter((x) => x.attendance === 'absent').map((x) => x.full_name),
      agenda: agenda.map((a, i) => ({ stt: i + 1, title: a.title, presenter: a.presenter_name || a.presenter_text || '', duration: a.duration_min || '' })),
      conclusions: conclusions.map((c, i) => ({ stt: i + 1, content: c.content, assignee: c.assignee_name || '', due: fmtD(c.due_date) })),
      guests,
      signer: doc === 'minutes'
        ? { left: { title: 'THƯ KÝ', name: svc.nameOf(m.secretary_id) }, right: { title: 'CHỦ TRÌ', name: chairName } }
        : signerTL ? { tl: `TL. ${director}`, title: `TRƯỞNG ${String(org.hcth_name || 'PHÒNG HÀNH CHÍNH - TỔNG HỢP').toUpperCase()}`, name: m.signer_name || org.hcth_head_name }
          : { tl: '', title: director, name: m.signer_name || org.director_name },
      recipients: doc === 'invite' ? ['Như thành phần mời;', `Lưu: VT, ${office}.`] : doc === 'notice'
        ? (m.kind === 'weekly_briefing' ? ['Ban Giám đốc (để b/c);', 'Các phòng chuyên môn (để th/h);', `Lưu: VT, ${office}.`] : ['Thành phần dự họp;', 'Các phòng, cá nhân liên quan (để th/h);', `Lưu: VT, ${office}.`]) : [],
      conclusion_visible: seeConcl, approved: m.concl_status === 'approved',
    };
  }
  /** Dữ liệu điền mẫu Word (.docx): khóa tiếng Việt không dấu. */
  function docxData(pd) {
    const mt = pd.meeting;
    return {
      co_quan_chu_quan: String(pd.org.parent || '').toUpperCase(), ten_co_quan: String(pd.org.name || '').toUpperCase(), dia_chi: pd.org.address, dien_thoai: pd.org.phone,
      so_ky_hieu: pd.number, dia_danh_ngay: pd.date_line, ten_loai: pd.title, trich_yeu: pd.subtitle,
      tieu_de: mt.title, loai_cuoc_hop: mt.kind_name, thu: mt.weekday, ngay: mt.date, thoi_gian: mt.time, gio_bat_dau: hm(mt.start_at), gio_ket_thuc: hm(mt.end_at),
      dia_diem: mt.place, chu_tri: mt.chair, chuc_vu_chu_tri: mt.chair_title, thu_ky: mt.secretary, thanh_phan: mt.participants, khach_moi: mt.guests_text,
      noi_dung: mt.agenda_text, bien_ban: mt.minutes, thong_bao: mt.notice_text, so_co_mat: pd.present, vang_mat: pd.absent.join(', '),
      chuong_trinh: pd.agenda.map((a) => ({ stt: a.stt, noi_dung: a.title, nguoi_trinh_bay: a.presenter, thoi_luong: a.duration ? `${a.duration} phút` : '' })),
      ket_luan: pd.conclusions.map((c) => ({ stt: c.stt, noi_dung: c.content, nguoi_thuc_hien: c.assignee, thoi_han: c.due })),
      thanh_vien: pd.members.map((x, i) => ({ stt: i + 1, ho_ten: x.name, chuc_vu: x.title, phong: x.department, diem_danh: x.attendance })),
      khach: pd.guests.map((g, i) => ({ stt: i + 1, ho_ten: g.name, don_vi: g.org || '', chuc_vu: g.title || '' })),
      tl: pd.signer.tl || '', chuc_vu_ky: pd.signer.title || (pd.signer.right ? pd.signer.right.title : ''), nguoi_ky: pd.signer.name || (pd.signer.right ? pd.signer.right.name : ''),
      noi_nhan: (pd.recipients || []).map((x) => `- ${x}`).join('\n'),
    };
  }

  // ---------------------------------------------------------------- Thống kê
  function stats(u, q) {
    const all = rbac.can(u, PERM.viewAll) || rbac.can(u, PERM_X.stats);
    const managed = u.managedDeptIds || [];
    if (!all && !managed.length) throw forbidden('Thống kê họp dành cho lãnh đạo Ban, Phòng HCTH và trưởng phòng');
    const t = today();
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(q.from || '')) ? q.from : `${t.slice(0, 4)}-01-01`;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(q.to || '')) ? q.to : t;
    if (to < from) throw badRequest('Khoảng thời gian không hợp lệ');
    let deptIds = all ? null : managed;
    const deptId = toInt(q.dept_id);
    if (deptId) { if (deptIds && !deptIds.includes(deptId)) throw forbidden('Bạn chỉ xem được thống kê của phòng mình phụ trách'); deptIds = [deptId]; }
    const w = [`m.deleted_at IS NULL`, `m.status <> 'cancelled'`, `substr(m.start_at, 1, 10) BETWEEN ? AND ?`];
    const p = [from, to];
    if (q.kind && KINDS[q.kind]) { w.push('m.kind = ?'); p.push(q.kind); }
    if (deptIds) {
      const ph = deptIds.map(() => '?').join(',');
      w.push(`(m.department_id IN (${ph}) OR EXISTS (SELECT 1 FROM mt_members x JOIN users xu ON xu.id = x.user_id WHERE x.meeting_id = m.id AND xu.department_id IN (${ph})))`);
      p.push(...deptIds, ...deptIds);
    }
    const meetings = db.all(`SELECT m.id, m.title, m.kind, m.start_at, m.end_at, m.department_id FROM mt_meetings m WHERE ${w.join(' AND ')} ORDER BY m.start_at`, ...p);
    const ids = meetings.map((m) => m.id);
    const totalHours = round1(meetings.reduce((a, m) => a + hours(m.start_at, m.end_at), 0));
    const byKind = Object.keys(KINDS).map((k) => { const l = meetings.filter((m) => m.kind === k); return { kind: k, label: KINDS[k], count: l.length, hours: round1(l.reduce((a, m) => a + hours(m.start_at, m.end_at), 0)) }; }).filter((x) => x.count);
    const byMonth = {};
    for (const m of meetings) { const k = m.start_at.slice(0, 7); byMonth[k] = byMonth[k] || { month: k, count: 0, hours: 0 }; byMonth[k].count++; byMonth[k].hours = round1(byMonth[k].hours + hours(m.start_at, m.end_at)); }
    // Tham dự theo người (chỉ cuộc họp đã điểm danh)
    let members = [];
    if (ids.length) {
      const ph = ids.map(() => '?').join(',');
      members = db.all(`SELECT x.user_id, x.meeting_id, x.response, x.attendance, x.late_minutes, x.excused, us.full_name, us.department_id, d.name AS department_name
                        FROM mt_members x JOIN users us ON us.id = x.user_id LEFT JOIN departments d ON d.id = us.department_id WHERE x.meeting_id IN (${ph})`, ...ids);
    }
    if (deptIds) members = members.filter((x) => deptIds.includes(x.department_id));
    const checkedMeetings = new Set(members.filter((x) => x.attendance).map((x) => x.meeting_id));
    const per = new Map();
    for (const x of members) {
      if (!per.has(x.user_id)) per.set(x.user_id, { user_id: x.user_id, full_name: x.full_name, department_id: x.department_id, department_name: x.department_name, invited: 0, checked: 0, present: 0, late: 0, absent_excused: 0, absent_unexcused: 0, declined: 0 });
      const r = per.get(x.user_id);
      r.invited++;
      if (x.response === 'decline') r.declined++;
      if (!checkedMeetings.has(x.meeting_id) || !x.attendance) continue;
      r.checked++;
      if (x.attendance === 'present') r.present++;
      else if (x.attendance === 'late') r.late++;
      else if (x.attendance === 'absent') { if (x.excused) r.absent_excused++; else r.absent_unexcused++; }
    }
    const rate = (r) => (r.checked ? round1(((r.present + r.late) / r.checked) * 100) : null);
    const people = [...per.values()].map((r) => ({ ...r, rate: rate(r) })).sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101) || String(a.full_name).localeCompare(String(b.full_name), 'vi'));
    const depMap = new Map();
    for (const r of people) {
      const k = r.department_id || 0;
      if (!depMap.has(k)) depMap.set(k, { department_id: r.department_id, department_name: r.department_name || 'Chưa phân phòng', people: 0, invited: 0, checked: 0, present: 0, late: 0, absent_excused: 0, absent_unexcused: 0 });
      const d = depMap.get(k); d.people++;
      for (const f of ['invited', 'checked', 'present', 'late', 'absent_excused', 'absent_unexcused']) d[f] += r[f];
    }
    const depts = [...depMap.values()].map((d) => ({ ...d, rate: rate(d) })).sort((a, b) => String(a.department_name).localeCompare(String(b.department_name), 'vi'));
    // Việc sau họp (công việc tạo từ kết luận)
    let tasks = { total: 0, done: 0, done_on_time: 0, open: 0, overdue: 0, cancelled: 0, items: [] };
    const hasTasks = !!db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'tasks'`);
    if (hasTasks && ids.length) {
      const ph = ids.map(() => '?').join(',');
      const n = now();
      let rows = db.all(`SELECT t.id, t.title, t.status, t.due_date, t.completed_at, t.assignee_id, us.full_name AS assignee_name, us.department_id, t.source_id AS meeting_id, m.title AS meeting_title
                         FROM tasks t LEFT JOIN users us ON us.id = t.assignee_id JOIN mt_meetings m ON m.id = t.source_id
                         WHERE t.deleted_at IS NULL AND t.source_type = 'meeting' AND t.source_id IN (${ph})`, ...ids);
      if (deptIds) rows = rows.filter((x) => deptIds.includes(x.department_id));
      const due = (x) => (x.due_date ? (String(x.due_date).length <= 10 ? `${x.due_date} 23:59:59` : x.due_date) : null);
      for (const x of rows) {
        x.overdue = !['done', 'cancelled'].includes(x.status) && due(x) && due(x) < n;
        x.on_time = x.status === 'done' && (!due(x) || (x.completed_at && x.completed_at <= due(x)));
      }
      const canSeeTask = (x) => !ctx.tasksService || !ctx.tasksService.canView || ctx.tasksService.canView(u, ctx.tasksService.get ? ctx.tasksService.get(x.id) : x);
      tasks = {
        total: rows.filter((x) => x.status !== 'cancelled').length, done: rows.filter((x) => x.status === 'done').length, done_on_time: rows.filter((x) => x.on_time).length,
        open: rows.filter((x) => !['done', 'cancelled'].includes(x.status)).length, overdue: rows.filter((x) => x.overdue).length, cancelled: rows.filter((x) => x.status === 'cancelled').length,
        items: rows.filter((x) => x.overdue).sort((a, b) => String(a.due_date).localeCompare(String(b.due_date))).slice(0, 50)
          .map((x) => (canSeeTask(x) ? x : { ...x, title: 'Công việc (không có quyền xem)' }))
          // Tên cuộc họp chỉ hiện với người được xem cuộc họp đó (thống kê theo phòng/quyền meetings.stats không mặc nhiên xem họp kín)
          .map((x) => (svc.canView(u, svc.get(x.meeting_id)) ? x : { ...x, meeting_title: 'Cuộc họp (không có quyền xem)' })),
      };
    }
    return {
      from, to, scope: deptIds ? 'dept' : 'all', dept_id: deptId || null, meetings: meetings.length, hours: totalHours, avg_hours: meetings.length ? round1(totalHours / meetings.length) : 0,
      checked_meetings: checkedMeetings.size, by_kind: byKind, by_month: Object.values(byMonth), people, depts, tasks, has_tasks: hasTasks,
      overall_rate: rate(people.reduce((a, r) => { for (const f of ['checked', 'present', 'late']) a[f] += r[f]; return a; }, { checked: 0, present: 0, late: 0 })),
    };
  }

  return { canViewConclusion, canViewNotice, guardListRow, canVote, pollView, decorateDetail, conclusionChanged, printData, docxData, stats, isChair, drafterOf, recipientsOf, orgInfo, J };
}

// ==================================================================== ROUTES
function buildExtRoutes(r, ctx, svc) {
  const { db, audit, notify, files, rbac, auth } = ctx;
  const x = makeExt(ctx, svc);
  ctx.meetingsExt = x;
  const T = () => now();
  for (const n of ['aid', 'pid', 'nid', 'gid', 'tid', 'pollId']) r.param(n, (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  const load = (req, key = 'id') => {
    const m = svc.get(toInt(req.params[key]));
    if (!m) throw notFound('Không tìm thấy cuộc họp');
    if (!svc.canView(req.user, m)) throw forbidden('Bạn không có quyền xem cuộc họp này');
    return m;
  };
  const requireManage = (req, m, msg) => { if (!svc.canManage(req.user, m)) throw forbidden(msg || 'Chỉ người tạo, chủ trì hoặc thư ký được thực hiện'); };
  const notifyM = (m, ids, title, body, actorId) => notify.send(ids, { type: 'meeting', title: `${title}: ${m.title}`.slice(0, 300), body, link: `/meetings/${m.id}`, entity: 'meeting', entityId: m.id, actorId });

  // ---------------------------------------------------------------- Thống kê họp
  r.get('/stats', (req, res) => {
    const d = x.stats(req.user, req.query);
    if (req.query.format === 'xlsx') {
      audit.log(req, 'meeting.stats.export', 'meeting', null, `Xuất thống kê họp ${d.from} đến ${d.to}`);
      return sendXlsx(res, `thong-ke-hop-${d.from}-${d.to}.xlsx`, [
        { name: 'Tổng hợp', columns: [{ label: 'Chỉ tiêu', key: 'k' }, { label: 'Giá trị', key: 'v' }], rows: [
          { k: 'Từ ngày', v: fmtD(d.from) }, { k: 'Đến ngày', v: fmtD(d.to) }, { k: 'Số cuộc họp', v: d.meetings }, { k: 'Tổng số giờ họp', v: d.hours },
          { k: 'Thời lượng bình quân (giờ)', v: d.avg_hours }, { k: 'Số cuộc họp đã điểm danh', v: d.checked_meetings }, { k: 'Tỷ lệ tham dự chung (%)', v: d.overall_rate ?? '' },
          { k: 'Việc sau họp', v: d.tasks.total }, { k: 'Đã hoàn thành', v: d.tasks.done }, { k: 'Hoàn thành đúng hạn', v: d.tasks.done_on_time }, { k: 'Đang thực hiện', v: d.tasks.open }, { k: 'Quá hạn', v: d.tasks.overdue },
          ...d.by_kind.map((k) => ({ k: `${k.label} (số cuộc, giờ)`, v: `${k.count} cuộc, ${k.hours} giờ` })),
        ] },
        { name: 'Theo người', columns: [{ label: 'Họ và tên', key: 'full_name' }, { label: 'Phòng', key: 'department_name' }, { label: 'Số lần được mời', key: 'invited' }, { label: 'Số cuộc đã điểm danh', key: 'checked' },
          { label: 'Có mặt', key: 'present' }, { label: 'Đến muộn', key: 'late' }, { label: 'Vắng có lý do', key: 'absent_excused' }, { label: 'Vắng không lý do', key: 'absent_unexcused' },
          { label: 'Báo không tham dự', key: 'declined' }, { label: 'Tỷ lệ tham dự (%)', key: 'rate' }], rows: d.people },
        { name: 'Theo phòng', columns: [{ label: 'Phòng', key: 'department_name' }, { label: 'Số người', key: 'people' }, { label: 'Lượt được mời', key: 'invited' }, { label: 'Lượt đã điểm danh', key: 'checked' },
          { label: 'Có mặt', key: 'present' }, { label: 'Đến muộn', key: 'late' }, { label: 'Vắng có lý do', key: 'absent_excused' }, { label: 'Vắng không lý do', key: 'absent_unexcused' }, { label: 'Tỷ lệ tham dự (%)', key: 'rate' }], rows: d.depts },
        { name: 'Việc sau họp quá hạn', columns: [{ label: 'Mã việc', key: 'id' }, { label: 'Công việc', key: 'title' }, { label: 'Người thực hiện', key: 'assignee_name' }, { label: 'Hạn', value: (t) => fmtD(t.due_date) }, { label: 'Cuộc họp', key: 'meeting_title' }], rows: d.tasks.items },
      ]);
    }
    res.json(d);
  });

  // ---------------------------------------------------------------- Mẫu văn bản .docx
  r.get('/templates', (req, res) => {
    const rows = db.all(`SELECT t.*, f.original_name, u.full_name AS created_by_name FROM mt_doc_templates t LEFT JOIN files f ON f.id = t.file_id LEFT JOIN users u ON u.id = t.created_by
                         WHERE t.deleted_at IS NULL ORDER BY t.doc_type, t.meeting_kind IS NULL, t.name`);
    res.json({ rows, doc_types: DOC_TYPES, kinds: KINDS, can_manage: rbac.can(req.user, PERM_X.templates),
      placeholders: ['co_quan_chu_quan', 'ten_co_quan', 'so_ky_hieu', 'dia_danh_ngay', 'ten_loai', 'trich_yeu', 'tieu_de', 'loai_cuoc_hop', 'thu', 'ngay', 'thoi_gian', 'gio_bat_dau', 'gio_ket_thuc',
        'dia_diem', 'chu_tri', 'chuc_vu_chu_tri', 'thu_ky', 'thanh_phan', 'khach_moi', 'noi_dung', 'bien_ban', 'thong_bao', 'so_co_mat', 'vang_mat', 'tl', 'chuc_vu_ky', 'nguoi_ky', 'noi_nhan',
        '#chuong_trinh: stt, noi_dung, nguoi_trinh_bay, thoi_luong', '#ket_luan: stt, noi_dung, nguoi_thuc_hien, thoi_han', '#thanh_vien: stt, ho_ten, chuc_vu, phong, diem_danh', '#khach: stt, ho_ten, don_vi, chuc_vu'] });
  });
  r.post('/templates', auth.requirePerm(PERM_X.templates), ah(async (req, res) => {
    const d = validate(req.body, { doc_type: { type: 'enum', values: Object.keys(DOC_TYPES), required: true, label: 'Loại văn bản' }, meeting_kind: { type: 'enum', values: Object.keys(KINDS), label: 'Loại cuộc họp' },
      name: { type: 'string', required: true, max: 200, label: 'Tên mẫu' }, file_id: { type: 'int', required: true, label: 'Tệp mẫu .docx' } });
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', d.file_id);
    if (!f || f.uploaded_by !== req.user.id || f.entity) throw notFound('Không tìm thấy tệp mẫu vừa tải lên');
    if (!/\.docx$/i.test(f.original_name)) throw badRequest('Mẫu phải là tệp Word .docx');
    let names;
    try { names = listPlaceholders(fs.readFileSync(files.absPath(f))); } catch (e) { throw badRequest('Tệp .docx không hợp lệ'); }
    const t = T();
    const id = db.insert('mt_doc_templates', { doc_type: d.doc_type, meeting_kind: d.meeting_kind || null, name: d.name, file_id: f.id, active: 1, created_by: req.user.id, created_at: t, updated_at: t });
    files.attach(req.user, [f.id], 'meeting_template', id);
    audit.log(req, 'meeting.template.create', 'meeting_template', id, `Thêm mẫu ${DOC_TYPES[d.doc_type].toLowerCase()}: ${d.name}`);
    res.json({ id, placeholders: names });
  }));
  r.delete('/templates/:tid', auth.requirePerm(PERM_X.templates), ah(async (req, res) => {
    const tpl = db.get('SELECT * FROM mt_doc_templates WHERE id = ? AND deleted_at IS NULL', toInt(req.params.tid));
    if (!tpl) throw notFound('Không tìm thấy mẫu');
    db.update('mt_doc_templates', tpl.id, { deleted_at: T() });
    audit.log(req, 'meeting.template.delete', 'meeting_template', tpl.id, `Xóa mẫu: ${tpl.name}`);
    res.json({ ok: true });
  }));

  // ---------------------------------------------------------------- Chương trình họp
  const agSchema = { title: { type: 'string', required: true, max: 1000, label: 'Nội dung' }, presenter_id: { type: 'int' }, presenter_text: { type: 'string', max: 300 },
    duration_min: { type: 'int', min: 0, max: 1440, label: 'Thời lượng (phút)' }, note: { type: 'string', max: 2000 }, sort_order: { type: 'int' } };
  r.post('/:id/agenda', ah(async (req, res) => {
    const m = load(req); requireManage(req, m);
    const d = validate(req.body, agSchema);
    const max = db.value('SELECT COALESCE(MAX(sort_order), 0) FROM mt_agenda_items WHERE meeting_id = ?', m.id);
    const id = db.insert('mt_agenda_items', { meeting_id: m.id, ...d, sort_order: d.sort_order ?? max + 1, created_by: req.user.id, created_at: T(), updated_at: T() });
    svc.hist(m.id, req.user.id, 'agenda', `thêm mục chương trình: ${d.title.slice(0, 200)}`);
    if (d.presenter_id && d.presenter_id !== req.user.id) notifyM(m, [d.presenter_id], 'Bạn được phân công trình bày', d.title.slice(0, 200), req.user.id);
    audit.log(req, 'meeting.agenda.create', 'meeting', m.id, `Thêm mục chương trình: ${d.title.slice(0, 200)}`);
    res.json({ id });
  }));
  const loadAg = (req) => {
    const a = db.get('SELECT * FROM mt_agenda_items WHERE id = ? AND deleted_at IS NULL', toInt(req.params.aid));
    if (!a) throw notFound('Không tìm thấy mục chương trình');
    const m = svc.get(a.meeting_id);
    if (!m || !svc.canView(req.user, m)) throw forbidden();
    requireManage(req, m);
    return { a, m };
  };
  r.put('/agenda/:aid', ah(async (req, res) => {
    const { a, m } = loadAg(req);
    const d = validate(req.body, agSchema, { partial: true });
    db.update('mt_agenda_items', a.id, { ...d, updated_at: T() });
    if (d.presenter_id && d.presenter_id !== a.presenter_id && d.presenter_id !== req.user.id) notifyM(m, [d.presenter_id], 'Bạn được phân công trình bày', (d.title || a.title).slice(0, 200), req.user.id);
    audit.log(req, 'meeting.agenda.update', 'meeting', m.id, `Sửa mục chương trình #${a.id}`, d);
    res.json({ ok: true });
  }));
  r.delete('/agenda/:aid', ah(async (req, res) => {
    const { a, m } = loadAg(req);
    db.update('mt_agenda_items', a.id, { deleted_at: T() });
    db.run('UPDATE mt_prep_items SET agenda_item_id = NULL WHERE agenda_item_id = ?', a.id);
    svc.hist(m.id, req.user.id, 'agenda', `xóa mục chương trình: ${a.title.slice(0, 200)}`);
    audit.log(req, 'meeting.agenda.delete', 'meeting', m.id, `Xóa mục chương trình #${a.id}`);
    res.json({ ok: true });
  }));
  r.post('/:id/agenda/reorder', ah(async (req, res) => {
    const m = load(req); requireManage(req, m);
    const { ids } = validate(req.body, { ids: { type: 'array', of: 'int', required: true, label: 'Thứ tự' } });
    db.tx(() => ids.forEach((aid, i) => db.run('UPDATE mt_agenda_items SET sort_order = ?, updated_at = ? WHERE id = ? AND meeting_id = ?', i + 1, T(), aid, m.id)));
    res.json({ ok: true });
  }));

  // ---------------------------------------------------------------- Chuẩn bị trước
  const prepSchema = { user_id: { type: 'int', required: true, label: 'Người chuẩn bị' }, content: { type: 'string', required: true, max: 3000, label: 'Nội dung cần chuẩn bị' },
    due_at: { type: 'datetime', label: 'Hạn hoàn thành' }, agenda_item_id: { type: 'int' } };
  r.post('/:id/prep', ah(async (req, res) => {
    const m = load(req); requireManage(req, m);
    if (m.status !== 'scheduled') throw badRequest('Cuộc họp đã hủy');
    const d = validate(req.body, prepSchema);
    if (!db.get(`SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, d.user_id)) throw badRequest('Người chuẩn bị không hợp lệ');
    if (d.agenda_item_id && !db.get('SELECT 1 FROM mt_agenda_items WHERE id = ? AND meeting_id = ? AND deleted_at IS NULL', d.agenda_item_id, m.id)) throw badRequest('Mục chương trình không thuộc cuộc họp');
    const id = db.tx(() => {
      const pid = db.insert('mt_prep_items', { meeting_id: m.id, ...d, status: 'pending', created_by: req.user.id, created_at: T(), updated_at: T() });
      // Người được giao chuẩn bị chưa có trong thành phần → thêm vào để xem được cuộc họp, tài liệu
      if (!svc.isMember(m.id, d.user_id)) db.run(`INSERT INTO mt_members (meeting_id, user_id, role, response) VALUES (?, ?, 'member', 'pending')`, m.id, d.user_id);
      svc.hist(m.id, req.user.id, 'prep', `giao chuẩn bị cho ${svc.nameOf(d.user_id)}: ${d.content.slice(0, 200)}`);
      return pid;
    });
    notifyM(m, [d.user_id], 'Yêu cầu chuẩn bị trước cuộc họp', `${d.content.slice(0, 200)}${d.due_at ? ` (hạn ${hm(d.due_at)} ${fmtD(d.due_at)})` : ''}`, req.user.id);
    audit.log(req, 'meeting.prep.create', 'meeting', m.id, `Giao chuẩn bị cho ${svc.nameOf(d.user_id)}`);
    res.json({ id });
  }));
  const loadPrep = (req) => {
    const p = db.get('SELECT * FROM mt_prep_items WHERE id = ? AND deleted_at IS NULL', toInt(req.params.pid));
    if (!p) throw notFound('Không tìm thấy yêu cầu chuẩn bị');
    const m = svc.get(p.meeting_id);
    if (!m || !svc.canView(req.user, m)) throw forbidden();
    return { p, m };
  };
  r.put('/prep/:pid', ah(async (req, res) => {
    const { p, m } = loadPrep(req); requireManage(req, m);
    const d = validate(req.body, prepSchema, { partial: true });
    db.update('mt_prep_items', p.id, { ...d, updated_at: T() });
    if (d.user_id && d.user_id !== p.user_id) {
      if (!svc.isMember(m.id, d.user_id)) db.run(`INSERT INTO mt_members (meeting_id, user_id, role, response) VALUES (?, ?, 'member', 'pending')`, m.id, d.user_id);
      notifyM(m, [d.user_id], 'Yêu cầu chuẩn bị trước cuộc họp', (d.content || p.content).slice(0, 200), req.user.id);
    }
    audit.log(req, 'meeting.prep.update', 'meeting', m.id, `Sửa yêu cầu chuẩn bị #${p.id}`, d);
    res.json({ ok: true });
  }));
  r.delete('/prep/:pid', ah(async (req, res) => {
    const { p, m } = loadPrep(req); requireManage(req, m);
    db.update('mt_prep_items', p.id, { deleted_at: T() });
    audit.log(req, 'meeting.prep.delete', 'meeting', m.id, `Xóa yêu cầu chuẩn bị #${p.id}`);
    res.json({ ok: true });
  }));
  r.post('/prep/:pid/done', ah(async (req, res) => {
    const { p, m } = loadPrep(req);
    if (p.user_id !== req.user.id) throw forbidden('Chỉ người được giao xác nhận đã chuẩn bị');
    if (p.status === 'done') throw badRequest('Đã xác nhận trước đó');
    const d = validate(req.body, { note: { type: 'string', max: 2000 }, file_ids: { type: 'array', of: 'int' } });
    db.tx(() => {
      db.update('mt_prep_items', p.id, { status: 'done', done_at: T(), done_note: d.note || null, updated_at: T() });
      if (d.file_ids && d.file_ids.length) files.attach(req.user, d.file_ids, 'meeting', m.id);
      svc.hist(m.id, req.user.id, 'prep', `xác nhận đã chuẩn bị: ${p.content.slice(0, 200)}`);
    });
    notifyM(m, [m.created_by, m.chair_id, m.secretary_id, p.created_by].filter(Boolean), `${req.user.full_name} đã chuẩn bị xong`, p.content.slice(0, 200), req.user.id);
    audit.log(req, 'meeting.prep.done', 'meeting', m.id, `Xác nhận đã chuẩn bị #${p.id}`);
    res.json({ ok: true });
  }));
  r.post('/prep/:pid/undo', ah(async (req, res) => {
    const { p, m } = loadPrep(req);
    if (p.user_id !== req.user.id && !svc.canManage(req.user, m)) throw forbidden();
    db.update('mt_prep_items', p.id, { status: 'pending', done_at: null, updated_at: T() });
    audit.log(req, 'meeting.prep.undo', 'meeting', m.id, `Bỏ xác nhận đã chuẩn bị #${p.id}`);
    res.json({ ok: true });
  }));

  // ---------------------------------------------------------------- Ghi chú
  r.put('/:id/my-note', ah(async (req, res) => {
    const m = load(req);
    const { body } = validate(req.body, { body: { type: 'string', max: 50000, label: 'Ghi chú' } });
    const ex = db.get(`SELECT id FROM mt_notes WHERE meeting_id = ? AND user_id = ? AND scope = 'private' AND deleted_at IS NULL`, m.id, req.user.id);
    if (!body) { if (ex) db.update('mt_notes', ex.id, { deleted_at: T() }); return res.json({ ok: true, cleared: true }); }
    if (ex) db.update('mt_notes', ex.id, { body, updated_at: T() });
    else db.insert('mt_notes', { meeting_id: m.id, user_id: req.user.id, scope: 'private', body, created_at: T(), updated_at: T() });
    res.json({ ok: true }); // ghi chú cá nhân: không ghi nhật ký nội dung
  }));
  r.post('/:id/notes', ah(async (req, res) => {
    const m = load(req);
    if (!svc.canManage(req.user, m) && !svc.isMember(m.id, req.user.id)) throw forbidden('Chỉ thành phần cuộc họp được ghi chú chung');
    const { body } = validate(req.body, { body: { type: 'string', required: true, max: 20000, label: 'Nội dung ghi chú' } });
    const id = db.insert('mt_notes', { meeting_id: m.id, user_id: req.user.id, scope: 'shared', body, created_at: T(), updated_at: T() });
    audit.log(req, 'meeting.note.create', 'meeting', m.id, 'Thêm ghi chú chung');
    res.json({ id });
  }));
  const loadNote = (req) => {
    const n = db.get(`SELECT * FROM mt_notes WHERE id = ? AND scope = 'shared' AND deleted_at IS NULL`, toInt(req.params.nid));
    if (!n) throw notFound('Không tìm thấy ghi chú');
    const m = svc.get(n.meeting_id);
    if (!m || !svc.canView(req.user, m)) throw forbidden();
    if (n.user_id !== req.user.id && !svc.canManage(req.user, m)) throw forbidden('Chỉ người viết hoặc người tổ chức được sửa, xóa ghi chú');
    return { n, m };
  };
  r.put('/notes/:nid', ah(async (req, res) => {
    const { n, m } = loadNote(req);
    const { body } = validate(req.body, { body: { type: 'string', required: true, max: 20000, label: 'Nội dung ghi chú' } });
    db.update('mt_notes', n.id, { body, updated_at: T() });
    audit.log(req, 'meeting.note.update', 'meeting', m.id, `Sửa ghi chú chung #${n.id}`);
    res.json({ ok: true });
  }));
  r.delete('/notes/:nid', ah(async (req, res) => {
    const { n, m } = loadNote(req);
    db.update('mt_notes', n.id, { deleted_at: T() });
    audit.log(req, 'meeting.note.delete', 'meeting', m.id, `Xóa ghi chú chung #${n.id}`);
    res.json({ ok: true });
  }));

  // ---------------------------------------------------------------- Biểu quyết
  r.post('/:id/polls', ah(async (req, res) => {
    const m = load(req); requireManage(req, m, 'Chỉ chủ trì, thư ký hoặc người tạo được tổ chức biểu quyết');
    const d = validate(req.body, { question: { type: 'string', required: true, max: 1000, label: 'Nội dung biểu quyết' }, options: { type: 'array', required: true, label: 'Các lựa chọn' },
      multi: { type: 'bool' }, secret: { type: 'bool' } });
    const opts = [...new Set(d.options.map((o) => String(o || '').trim()).filter(Boolean))].map((o) => o.slice(0, 300));
    if (opts.length < 2) throw badRequest('Cần ít nhất 02 lựa chọn khác nhau');
    if (opts.length > 20) throw badRequest('Tối đa 20 lựa chọn');
    const id = db.insert('mt_polls', { meeting_id: m.id, question: d.question, options_json: JSON.stringify(opts), multi: d.multi ? 1 : 0, secret: d.secret ? 1 : 0, status: 'open', created_by: req.user.id, created_at: T(), updated_at: T() });
    svc.hist(m.id, req.user.id, 'poll', `mở biểu quyết${d.secret ? ' kín' : ''}: ${d.question.slice(0, 200)}`);
    notify.emit(svc.memberIds(m.id, { excludeDeclined: true }), 'meetings', 'poll', { meeting_id: m.id, poll_id: id });
    audit.log(req, 'meeting.poll.create', 'meeting', m.id, `Mở biểu quyết: ${d.question.slice(0, 200)}`, { secret: !!d.secret, options: opts.length });
    res.json({ id });
  }));
  const loadPoll = (req) => {
    const p = db.get('SELECT * FROM mt_polls WHERE id = ? AND deleted_at IS NULL', toInt(req.params.pollId));
    if (!p) throw notFound('Không tìm thấy biểu quyết');
    const m = svc.get(p.meeting_id);
    if (!m || !svc.canView(req.user, m)) throw forbidden();
    return { p, m };
  };
  r.post('/polls/:pollId/vote', ah(async (req, res) => {
    const { p, m } = loadPoll(req);
    if (p.status !== 'open') throw badRequest('Biểu quyết đã kết thúc');
    if (!x.canVote(req.user, m)) throw forbidden('Chỉ người tham dự cuộc họp được biểu quyết');
    const { choices } = validate(req.body, { choices: { type: 'array', of: 'int', required: true, label: 'Lựa chọn' } });
    const opts = x.J(p.options_json, []);
    const pick = [...new Set(choices)].filter((i) => i >= 0 && i < opts.length);
    if (!pick.length) throw badRequest('Chưa chọn phương án');
    if (!p.multi && pick.length > 1) throw badRequest('Biểu quyết này chỉ được chọn 01 phương án');
    const voted = db.get('SELECT 1 FROM mt_poll_voters WHERE poll_id = ? AND user_id = ?', p.id, req.user.id);
    if (voted && p.secret) throw badRequest('Biểu quyết kín: mỗi người chỉ bỏ phiếu một lần, không sửa được');
    db.tx(() => {
      if (voted) db.run('DELETE FROM mt_poll_votes WHERE poll_id = ? AND user_id = ?', p.id, req.user.id);
      else db.run('INSERT INTO mt_poll_voters (poll_id, user_id, voted_at) VALUES (?, ?, ?)', p.id, req.user.id, T());
      // Phiếu kín: không lưu người bỏ phiếu cùng phương án đã chọn
      for (const i of pick) db.run('INSERT INTO mt_poll_votes (poll_id, user_id, option_idx, created_at) VALUES (?, ?, ?, ?)', p.id, p.secret ? null : req.user.id, i, p.secret ? null : T());
    });
    audit.log(req, 'meeting.poll.vote', 'meeting', m.id, `Bỏ phiếu biểu quyết #${p.id}`); // không ghi phương án đã chọn
    res.json({ ok: true });
  }));
  r.post('/polls/:pollId/close', ah(async (req, res) => {
    const { p, m } = loadPoll(req); requireManage(req, m);
    if (p.status === 'closed') throw badRequest('Biểu quyết đã kết thúc');
    db.update('mt_polls', p.id, { status: 'closed', closed_at: T(), closed_by: req.user.id, updated_at: T() });
    const view = x.pollView({ ...p, status: 'closed' }, req.user, m);
    svc.hist(m.id, req.user.id, 'poll', `kết thúc biểu quyết: ${p.question.slice(0, 150)} (${view.voters_count}/${view.eligible} người bỏ phiếu)`);
    audit.log(req, 'meeting.poll.close', 'meeting', m.id, `Kết thúc biểu quyết #${p.id}`);
    res.json({ ok: true });
  }));
  r.post('/polls/:pollId/reopen', ah(async (req, res) => {
    const { p, m } = loadPoll(req); requireManage(req, m);
    if (p.status === 'open') throw badRequest('Biểu quyết đang mở');
    db.update('mt_polls', p.id, { status: 'open', closed_at: null, closed_by: null, updated_at: T() });
    audit.log(req, 'meeting.poll.reopen', 'meeting', m.id, `Mở lại biểu quyết #${p.id}`);
    res.json({ ok: true });
  }));
  r.delete('/polls/:pollId', ah(async (req, res) => {
    const { p, m } = loadPoll(req); requireManage(req, m);
    if (db.value('SELECT COUNT(*) FROM mt_poll_voters WHERE poll_id = ?', p.id)) throw badRequest('Biểu quyết đã có người bỏ phiếu — chỉ được kết thúc, không xóa');
    db.update('mt_polls', p.id, { deleted_at: T() });
    audit.log(req, 'meeting.poll.delete', 'meeting', m.id, `Xóa biểu quyết #${p.id}`);
    res.json({ ok: true });
  }));
  r.get('/polls/:pollId/export', (req, res) => {
    const { p, m } = loadPoll(req);
    const v = x.pollView(p, req.user, m);
    if (!v.results) throw forbidden('Kết quả biểu quyết chỉ xem được sau khi bỏ phiếu hoặc khi biểu quyết kết thúc');
    const rows = v.options.map((o, i) => ({ option: o, count: v.results[i], pct: v.voters_count ? Math.round((v.results[i] / v.voters_count) * 1000) / 10 : 0, voters: v.by_option ? v.by_option[i].map((z) => z.full_name).join(', ') : '' }));
    audit.log(req, 'meeting.poll.export', 'meeting', m.id, `Xuất kết quả biểu quyết #${p.id}`);
    sendXlsx(res, `ket-qua-bieu-quyet-${p.id}.xlsx`, [{
      name: 'Kết quả biểu quyết',
      columns: [{ label: 'Phương án', key: 'option' }, { label: 'Số phiếu', key: 'count' }, { label: 'Tỷ lệ trên số người bỏ phiếu (%)', key: 'pct' }, ...(p.secret ? [] : [{ label: 'Người chọn', key: 'voters' }])],
      rows: [...rows, { option: `Cuộc họp: ${m.title} (${fmtD(m.start_at)})` }, { option: `Nội dung: ${p.question}` }, { option: `Hình thức: ${p.secret ? 'biểu quyết kín' : 'biểu quyết công khai'}${p.multi ? ', được chọn nhiều phương án' : ''}` },
        { option: `Số người bỏ phiếu: ${v.voters_count}/${v.eligible} người tham dự; trạng thái: ${p.status === 'closed' ? 'đã kết thúc' : 'đang mở'}` }],
    }]);
  });

  // ---------------------------------------------------------------- Kết luận: người tổng hợp, chủ trì phê duyệt, gửi thông báo, quyền xem
  r.put('/:id/conclusion/settings', ah(async (req, res) => {
    const m = load(req); requireManage(req, m);
    const d = validate(req.body, {
      drafter_id: { type: 'int', label: 'Người tổng hợp' }, visibility: { type: 'enum', values: Object.keys(CONCL_VIS), label: 'Quyền xem kết luận' },
      recipients: { type: 'array', of: 'int', label: 'Người liên quan' }, notice_no: { type: 'string', max: 30 }, notice_date: { type: 'date', label: 'Ngày thông báo' },
      signer_mode: { type: 'enum', values: ['tl', 'gd'] }, signer_name: { type: 'string', max: 200 }, invite_no: { type: 'string', max: 30 }, minutes_no: { type: 'string', max: 30 },
    }, { partial: true });
    const upd = { updated_at: T() };
    if (d.drafter_id !== undefined) upd.concl_drafter_id = d.drafter_id || null;
    if (d.visibility !== undefined) upd.concl_visibility = d.visibility;
    if (d.recipients !== undefined) upd.concl_recipients = JSON.stringify(uniq(d.recipients));
    for (const k of ['notice_no', 'notice_date', 'signer_mode', 'signer_name', 'invite_no', 'minutes_no']) if (d[k] !== undefined) upd[k] = d[k] || null;
    db.update('mt_meetings', m.id, upd);
    if (upd.concl_drafter_id && upd.concl_drafter_id !== m.concl_drafter_id && upd.concl_drafter_id !== req.user.id) notifyM(m, [upd.concl_drafter_id], 'Bạn được giao tổng hợp kết luận cuộc họp', null, req.user.id);
    svc.hist(m.id, req.user.id, 'conclusion', 'cập nhật thiết lập kết luận (người tổng hợp, quyền xem, số văn bản)');
    audit.log(req, 'meeting.conclusion.settings', 'meeting', m.id, `Thiết lập kết luận: ${m.title}`, d);
    res.json({ ok: true });
  }));
  r.post('/:id/conclusion/submit', ah(async (req, res) => {
    const m = load(req);
    if (!svc.canManage(req.user, m) && x.drafterOf(m) !== req.user.id) throw forbidden('Chỉ người tổng hợp hoặc người tổ chức trình kết luận');
    if ((m.concl_status || 'draft') !== 'draft') throw badRequest('Kết luận đã được trình hoặc đã phê duyệt');
    const nc = db.value('SELECT COUNT(*) FROM mt_conclusions WHERE meeting_id = ? AND deleted_at IS NULL', m.id);
    if (!nc && !String(m.conclusion_notice || '').trim()) throw badRequest('Chưa có nội dung kết luận để trình');
    db.update('mt_meetings', m.id, { concl_status: 'submitted', concl_submitted_at: T(), concl_return_note: null, concl_drafter_id: m.concl_drafter_id || req.user.id, updated_at: T() });
    svc.hist(m.id, req.user.id, 'conclusion', 'trình chủ trì phê duyệt kết luận');
    const chair = m.chair_id || m.created_by;
    if (chair) notifyM(m, [chair], `${req.user.full_name} trình phê duyệt kết luận cuộc họp`, null, req.user.id);
    audit.log(req, 'meeting.conclusion.submit', 'meeting', m.id, `Trình phê duyệt kết luận: ${m.title}`);
    res.json({ ok: true });
  }));
  r.post('/:id/conclusion/approve', ah(async (req, res) => {
    const m = load(req);
    if (!x.isChair(req.user, m) && !rbac.isAdmin(req.user)) throw forbidden('Chỉ chủ trì cuộc họp phê duyệt kết luận');
    if (m.concl_status !== 'submitted') throw badRequest('Kết luận chưa được trình phê duyệt');
    const { note } = validate(req.body, { note: { type: 'string', max: 2000 } });
    db.update('mt_meetings', m.id, { concl_status: 'approved', concl_approved_by: req.user.id, concl_approved_at: T(), notice_date: m.notice_date || today(), updated_at: T() });
    svc.hist(m.id, req.user.id, 'conclusion', `phê duyệt kết luận${note ? `: ${note}` : ''}`);
    notifyM(m, [x.drafterOf(m), m.secretary_id, m.created_by].filter((v) => v && v !== req.user.id), 'Chủ trì đã phê duyệt kết luận', 'Có thể gửi thông báo kết luận cho thành phần dự họp và người liên quan.', req.user.id);
    audit.log(req, 'meeting.conclusion.approve', 'meeting', m.id, `Phê duyệt kết luận: ${m.title}`);
    res.json({ ok: true });
  }));
  r.post('/:id/conclusion/return', ah(async (req, res) => {
    const m = load(req);
    if (!x.isChair(req.user, m) && !rbac.isAdmin(req.user)) throw forbidden('Chỉ chủ trì cuộc họp trả lại kết luận');
    if (m.concl_status !== 'submitted') throw badRequest('Kết luận chưa được trình phê duyệt');
    const { note } = validate(req.body, { note: { type: 'string', required: true, max: 2000, label: 'Ý kiến chỉnh sửa' } });
    db.update('mt_meetings', m.id, { concl_status: 'draft', concl_return_note: note, updated_at: T() });
    svc.hist(m.id, req.user.id, 'conclusion', `trả lại kết luận để chỉnh sửa: ${note}`);
    notifyM(m, [x.drafterOf(m)], 'Chủ trì trả lại kết luận để chỉnh sửa', note, req.user.id);
    audit.log(req, 'meeting.conclusion.return', 'meeting', m.id, `Trả lại kết luận: ${m.title}`);
    res.json({ ok: true });
  }));
  r.post('/:id/conclusion/reopen', ah(async (req, res) => {
    const m = load(req);
    if (!x.isChair(req.user, m) && !svc.canManage(req.user, m)) throw forbidden();
    if (m.concl_status !== 'approved') throw badRequest('Kết luận chưa được phê duyệt');
    db.update('mt_meetings', m.id, { concl_status: 'draft', concl_approved_at: null, concl_approved_by: null, updated_at: T() });
    svc.hist(m.id, req.user.id, 'conclusion', 'mở lại kết luận để chỉnh sửa (cần phê duyệt lại)');
    audit.log(req, 'meeting.conclusion.reopen', 'meeting', m.id, `Mở lại kết luận: ${m.title}`);
    res.json({ ok: true });
  }));
  r.post('/:id/conclusion/send', ah(async (req, res) => {
    const m = load(req); requireManage(req, m, 'Chỉ người tổ chức cuộc họp gửi thông báo kết luận');
    if (m.concl_status !== 'approved') throw badRequest('Kết luận chưa được chủ trì phê duyệt');
    const d = validate(req.body, { include_members: { type: 'bool' }, recipients: { type: 'array', of: 'int' }, email_guests: { type: 'bool' } });
    const related = uniq([...x.recipientsOf(m), ...(d.recipients || [])]);
    if (d.recipients) db.update('mt_meetings', m.id, { concl_recipients: JSON.stringify(related) });
    const assignees = db.all('SELECT DISTINCT assignee_id FROM mt_conclusions WHERE meeting_id = ? AND deleted_at IS NULL AND assignee_id IS NOT NULL', m.id).map((r0) => r0.assignee_id);
    const to = uniq([...(d.include_members === 0 ? [] : svc.memberIds(m.id)), ...related, ...assignees]);
    if (!to.length) throw badRequest('Chưa có người nhận thông báo');
    const t = T();
    db.update('mt_meetings', m.id, { concl_sent_at: t, concl_sent_by: req.user.id, updated_at: t });
    // Bảo đảm người liên quan xem được kết luận (kể cả khi không trong thành phần)
    notify.send(to, { type: 'meeting.conclusion', title: `Thông báo kết luận: ${m.title}`.slice(0, 300), body: `Cuộc họp ngày ${fmtD(m.start_at)}${m.notice_no ? `, số ${m.notice_no}` : ''}`, link: `/meetings/${m.id}`, entity: 'meeting', entityId: m.id, actorId: req.user.id });
    let emailed = 0;
    if (d.email_guests) {
      if (!ctx.mail || !ctx.mail.isConfigured()) throw badRequest('Chưa cấu hình máy chủ thư (SMTP) — không gửi được thư cho khách ngoài');
      const pd = x.printData(req.user, svc.get(m.id), 'notice');
      for (const g of db.all(`SELECT * FROM mt_guests WHERE meeting_id = ? AND deleted_at IS NULL AND email IS NOT NULL AND email <> ''`, m.id)) {
        const body = ctx.mail.layout({ title: `Thông báo kết luận: ${m.title}`, lines: [`Kính gửi: ${g.name}${g.org ? `, ${g.org}` : ''}`, `${pd.subtitle}.`, pd.meeting.notice_text || pd.conclusions.map((c) => `${c.stt}. ${c.content}`).join('\n'), `${pd.org.name}${pd.org.phone ? `, điện thoại ${pd.org.phone}` : ''}`] });
        if (ctx.mail.enqueue({ to: g.email, subject: `Thông báo kết luận: ${m.title}`, text: body.text, html: body.html, kind: 'meeting.conclusion' })) emailed++;
      }
    }
    svc.hist(m.id, req.user.id, 'conclusion', `gửi thông báo kết luận cho ${to.length} người${emailed ? `, ${emailed} khách ngoài qua thư điện tử` : ''}`);
    audit.log(req, 'meeting.conclusion.send', 'meeting', m.id, `Gửi thông báo kết luận: ${m.title}`, { recipients: to.length, emailed });
    res.json({ ok: true, sent: to.length, emailed });
  }));

  // ---------------------------------------------------------------- Khách mời ngoài (thư điện tử)
  r.post('/:id/guests', ah(async (req, res) => {
    const m = load(req); requireManage(req, m);
    const d = validate(req.body, { items: { type: 'array', required: true, label: 'Danh sách khách mời' } });
    const t = T(); const out = []; const errors = [];
    d.items.slice(0, 200).forEach((it, i) => {
      const name = String((it && it.name) || '').trim().slice(0, 200); const email = String((it && it.email) || '').trim().toLowerCase().slice(0, 200);
      if (!name && !email) return;
      if (email && !EMAIL_RE.test(email)) { errors.push(`Dòng ${i + 1}: địa chỉ thư không hợp lệ (${email})`); return; }
      if (email && db.get('SELECT 1 FROM mt_guests WHERE meeting_id = ? AND email = ? AND deleted_at IS NULL', m.id, email)) { errors.push(`Dòng ${i + 1}: ${email} đã có trong danh sách`); return; }
      out.push({ name: name || email, email: email || null, org: String((it && it.org) || '').trim().slice(0, 300) || null, title: String((it && it.title) || '').trim().slice(0, 200) || null });
    });
    if (errors.length) throw badRequest(errors[0], { errors });
    if (!out.length) throw badRequest('Danh sách khách mời trống');
    db.tx(() => { for (const g of out) db.insert('mt_guests', { meeting_id: m.id, ...g, status: g.email ? 'pending' : 'no_email', created_by: req.user.id, created_at: t, updated_at: t }); });
    svc.hist(m.id, req.user.id, 'guests', `thêm ${out.length} khách mời ngoài cơ quan`);
    audit.log(req, 'meeting.guests.add', 'meeting', m.id, `Thêm ${out.length} khách mời ngoài cơ quan`); // không ghi địa chỉ thư vào nhật ký
    res.json({ added: out.length });
  }));
  r.delete('/guests/:gid', ah(async (req, res) => {
    const g = db.get('SELECT * FROM mt_guests WHERE id = ? AND deleted_at IS NULL', toInt(req.params.gid));
    if (!g) throw notFound('Không tìm thấy khách mời');
    const m = svc.get(g.meeting_id);
    if (!m || !svc.canView(req.user, m)) throw forbidden();
    requireManage(req, m);
    db.update('mt_guests', g.id, { deleted_at: T() });
    audit.log(req, 'meeting.guests.delete', 'meeting', m.id, `Xóa khách mời #${g.id}`);
    res.json({ ok: true });
  }));
  r.post('/:id/guests/send', ah(async (req, res) => {
    const m = load(req); requireManage(req, m);
    if (m.status !== 'scheduled') throw badRequest('Cuộc họp đã hủy');
    if (!ctx.mail || !ctx.mail.isConfigured()) throw badRequest('Chưa cấu hình máy chủ thư (SMTP). Đề nghị quản trị hệ thống cấu hình tại Quản trị, Thư điện tử trước khi gửi giấy mời qua thư.');
    const d = validate(req.body, { ids: { type: 'array', of: 'int' }, resend: { type: 'bool' } });
    let guests = db.all(`SELECT * FROM mt_guests WHERE meeting_id = ? AND deleted_at IS NULL AND email IS NOT NULL AND email <> ''`, m.id);
    if (d.ids && d.ids.length) guests = guests.filter((g) => d.ids.includes(g.id));
    if (!d.resend) guests = guests.filter((g) => g.status !== 'sent');
    if (!guests.length) throw badRequest('Không có khách mời nào cần gửi (đã gửi hoặc chưa có địa chỉ thư)');
    const pd = x.printData(req.user, m, 'invite');
    const org = pd.org; const mt = pd.meeting;
    let sent = 0; const t = T();
    for (const g of guests) {
      const lines = [
        `Kính gửi: ${g.title ? `${g.title} ` : ''}${g.name}${g.org ? `, ${g.org}` : ''}.`,
        `${org.name} trân trọng kính mời ${g.org ? 'đại diện Quý cơ quan' : 'Ông/Bà'} đến dự ${mt.kind_name.toLowerCase()}: ${mt.title}.`,
        `Thời gian: ${mt.time}, ${mt.weekday}, ngày ${mt.date}.`, `Địa điểm: ${mt.place || org.address}.`, mt.chair ? `Chủ trì: ${mt.chair_title ? `${mt.chair_title} ` : ''}${mt.chair}.` : '',
        pd.agenda.length ? `Nội dung: ${pd.agenda.map((a) => `${a.stt}. ${a.title}`).join('; ')}.` : (mt.agenda_text ? `Nội dung: ${mt.agenda_text}` : ''),
        `Mọi thông tin xin liên hệ ${org.hcth_name}${org.phone ? `, điện thoại ${org.phone}` : ''}. Rất mong sự có mặt của ${g.org ? 'Quý cơ quan' : 'Ông/Bà'}.`,
      ].filter(Boolean);
      const body = ctx.mail.layout({ title: `Giấy mời: ${m.title}`, lines, footer: pd.number_raw ? `Giấy mời số ${pd.number.replace(/^Số: /, '')}` : null });
      const qid = ctx.mail.enqueue({ to: g.email, subject: `Giấy mời họp: ${m.title} (${hm(m.start_at)} ngày ${fmtD(m.start_at)})`, text: body.text, html: body.html, kind: 'meeting.invite', priority: 1 });
      db.update('mt_guests', g.id, qid ? { status: 'sent', sent_at: t, sent_by: req.user.id, last_error: null, updated_at: t } : { status: 'failed', last_error: 'Địa chỉ thư không hợp lệ', updated_at: t });
      if (qid) sent++;
    }
    svc.hist(m.id, req.user.id, 'guests', `gửi giấy mời qua thư điện tử cho ${sent} khách mời`);
    audit.log(req, 'meeting.guests.send', 'meeting', m.id, `Gửi giấy mời qua thư cho ${sent} khách mời`);
    res.json({ ok: true, sent });
  }));

  // ---------------------------------------------------------------- In ấn: dữ liệu mẫu HTML, xuất Word theo mẫu
  r.get('/:id/print-data', (req, res) => {
    const m = load(req);
    const doc = DOC_TYPES[req.query.doc] ? req.query.doc : 'invite';
    if (doc === 'notice' && !x.canViewConclusion(req.user, m)) throw forbidden('Bạn không có quyền xem kết luận cuộc họp này');
    res.json(x.printData(req.user, m, doc));
  });
  r.get('/:id/docx', ah(async (req, res) => {
    const m = load(req);
    const tpl = db.get('SELECT * FROM mt_doc_templates WHERE id = ? AND deleted_at IS NULL AND active = 1', toInt(req.query.template_id));
    if (!tpl) throw notFound('Không tìm thấy mẫu văn bản');
    if (tpl.doc_type === 'notice' && !x.canViewConclusion(req.user, m)) throw forbidden('Bạn không có quyền xem kết luận cuộc họp này');
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', tpl.file_id);
    if (!f) throw notFound('Tệp mẫu đã bị xóa');
    const pd = x.printData(req.user, m, tpl.doc_type);
    let buf;
    try { buf = renderDocx(fs.readFileSync(files.absPath(f)), x.docxData(pd)); } catch (e) { throw badRequest(`Không điền được mẫu: ${e.message}`); }
    audit.log(req, 'meeting.docx', 'meeting', m.id, `Xuất ${DOC_TYPES[tpl.doc_type].toLowerCase()} theo mẫu "${tpl.name}"`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`${DOC_TYPES[tpl.doc_type]} - ${m.title}`.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 120) + '.docx')}`);
    res.send(buf);
  }));
}

/**
 * Bàn giao khi nhân sự nghỉ/điều chuyển: cuộc họp SẮP TỚI (chưa hủy) do người A chủ trì hoặc làm thư ký chuyển sang B;
 * chuỗi họp định kỳ đang áp dụng cũng chuyển; B được thêm vào thành phần. dryRun: chỉ đếm.
 */
async function handover(ctx, { from, to, dryRun = false, actor = null } = {}) {
  const { db } = ctx;
  const fromId = Number(from); const toId = Number(to);
  const n = now();
  const rows = db.all(`SELECT id, title, chair_id, secretary_id FROM mt_meetings WHERE deleted_at IS NULL AND status = 'scheduled' AND start_at >= ? AND (chair_id = ? OR secretary_id = ?)`, n, fromId, fromId);
  const series = db.all(`SELECT id, chair_id, secretary_id FROM mt_series WHERE deleted_at IS NULL AND status <> 'ended' AND (chair_id = ? OR secretary_id = ?)`, fromId, fromId);
  const prep = db.all(`SELECT p.id FROM mt_prep_items p JOIN mt_meetings m ON m.id = p.meeting_id WHERE p.deleted_at IS NULL AND p.status <> 'done' AND p.user_id = ? AND m.deleted_at IS NULL AND m.status = 'scheduled' AND m.start_at >= ?`, fromId, n);
  const count = rows.length + series.length + prep.length;
  const label = `Lịch họp: ${rows.filter((r) => r.chair_id === fromId).length} cuộc họp sắp tới chủ trì, ${rows.filter((r) => r.secretary_id === fromId).length} cuộc làm thư ký, ${series.length} cuộc họp định kỳ, ${prep.length} yêu cầu chuẩn bị`;
  if (dryRun || !count || !toId || toId === fromId) return { label, count };
  const actorId = actor && actor.id ? actor.id : (Number(actor) || null);
  const svc = ctx.meetingsService;
  db.tx(() => {
    for (const m of rows) {
      const upd = { updated_at: n };
      if (m.chair_id === fromId) upd.chair_id = toId;
      if (m.secretary_id === fromId) upd.secretary_id = toId;
      db.update('mt_meetings', m.id, upd);
      const role = upd.chair_id ? 'chair' : 'secretary';
      if (db.get('SELECT 1 FROM mt_members WHERE meeting_id = ? AND user_id = ?', m.id, toId)) db.run('UPDATE mt_members SET role = ? WHERE meeting_id = ? AND user_id = ?', role, m.id, toId);
      else db.run(`INSERT INTO mt_members (meeting_id, user_id, role, response) VALUES (?, ?, ?, 'pending')`, m.id, toId, role);
      db.run(`UPDATE mt_members SET role = 'member' WHERE meeting_id = ? AND user_id = ?`, m.id, fromId);
      if (svc) svc.hist(m.id, actorId, 'handover', `bàn giao ${upd.chair_id ? 'chủ trì' : ''}${upd.chair_id && upd.secretary_id ? ', ' : ''}${upd.secretary_id ? 'thư ký' : ''} cho ${svc.nameOf(toId)}`);
    }
    for (const s of series) {
      const upd = { updated_at: n };
      if (s.chair_id === fromId) upd.chair_id = toId;
      if (s.secretary_id === fromId) upd.secretary_id = toId;
      db.update('mt_series', s.id, upd);
    }
    for (const p of prep) db.update('mt_prep_items', p.id, { user_id: toId, updated_at: n });
  });
  if (ctx.notify && rows.length) ctx.notify.send([toId], { type: 'meeting', title: `Bạn nhận bàn giao ${rows.length} cuộc họp sắp tới (chủ trì, thư ký)`, link: '/meetings?tab=mine', actorId });
  return { label, count };
}

module.exports = { buildExtRoutes, makeExt, handover, MIGRATION_SQL, PERM_X, CONCL_STATUS, CONCL_VIS, DOC_TYPES };
