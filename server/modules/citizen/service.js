'use strict';
/**
 * Dịch vụ module TIẾP CÔNG DÂN – ĐƠN THƯ: quyền xem (dữ liệu công dân là dữ liệu nhạy cảm), che thông tin người tố cáo,
 * tính hạn (ngày làm việc qua ctx.calendar hoặc ngày lịch), cấp số, phát hiện đơn trùng, dự án liên quan, giao việc.
 *
 * Quy tắc dữ liệu nhạy cảm:
 *  - Kiểm quyền bằng user.perms.has(...) trực tiếp — tài khoản quản trị (quyền '*') KHÔNG tự xem được thông tin công dân.
 *  - Danh tính người tố cáo (và mọi bản ghi đánh dấu "giữ bí mật") chỉ hiện với người có quyền citizen.denunciation
 *    hoặc chính người đã tiếp nhận (vào sổ) bản ghi đó.
 *  - Số CCCD chỉ hiện đầy đủ với người có quyền tiếp nhận (citizen.receive) hoặc quản lý (citizen.manage).
 *  - Không đưa họ tên, địa chỉ, CCCD, nội dung đơn vào thông báo, nhật ký hệ thống, tìm kiếm toàn cục, sự kiện liên module.
 */
const crypto = require('crypto');
const { badRequest, forbidden, notFound, now, today, unaccent } = require('../../core/http');
const C = require('./constants');
const diaDanh = require('../../lib/dia-danh');

const { PERM } = C;
const LOOKUP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const fmtVn = (s) => (s ? `${String(s).slice(8, 10)}/${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '');
const json = (s, def) => { if (s === null || s === undefined || s === '') return def; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return def; } };
const norm = (s) => unaccent(s || '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const digits = (s) => String(s || '').replace(/\D/g, '');
const STOP = new Set(['cua', 'cho', 'voi', 'trong', 'theo', 'nhung', 'cac', 'mot', 'duoc', 'khong', 'viec', 'den', 'tai', 've', 'va', 'la', 'co', 'da', 'de', 'nay', 'thi', 'ong', 'ba', 'toi', 'chung', 'don', 'nam', 'ngay', 'thang']);
const tokens = (s) => new Set(norm(s).split(' ').filter((w) => w.length >= 3 && !STOP.has(w)));

function makeService(ctx) {
  const { db, settings, calendar } = ctx;

  // ------------------------------------------------------------------ Quyền
  const has = (u, p) => !!u && !!u.perms && u.perms.has(p);
  const canSeeAll = (u) => has(u, PERM.view) || has(u, PERM.receive) || has(u, PERM.manage);
  const canReceive = (u) => has(u, PERM.receive) || has(u, PERM.manage);
  const canHandle = (u) => has(u, PERM.handle) || has(u, PERM.manage);
  const canManage = (u) => has(u, PERM.manage);
  const canSecret = (u) => has(u, PERM.secret);
  const canReport = (u) => has(u, PERM.view) || has(u, PERM.manage) || has(u, PERM.receive);
  /** Lịch tiếp công dân là thông tin niêm yết công khai — mọi người dùng xem được; lập, sửa lịch cần quyền tiếp nhận/quản lý. */
  const canEditSchedule = (u) => canReceive(u);
  const permsOf = (u) => ({
    view: has(u, PERM.view), receive: has(u, PERM.receive), handle: has(u, PERM.handle), manage: has(u, PERM.manage),
    secret: has(u, PERM.secret), see_all: canSeeAll(u), can_receive: canReceive(u), can_handle: canHandle(u), report: canReport(u),
    edit_schedule: canEditSchedule(u), config: canManage(u) || (!!u && u.perms.has('*')),
  });

  const getPetition = (id) => db.get('SELECT * FROM ct_petitions WHERE id = ? AND deleted_at IS NULL', id);
  const getReception = (id) => db.get('SELECT * FROM ct_receptions WHERE id = ? AND deleted_at IS NULL', id);
  const canViewPetition = (u, p) => !!u && !!p && (canSeeAll(u) || p.handler_id === u.id || p.created_by === u.id);
  /** Người xử lý được giao: ghi tiến độ, kết quả, tống đạt; quyết định thụ lý/chuyển/trả… cần quyền xử lý. */
  const canWorkPetition = (u, p) => !!p && (canHandle(u) || (p.handler_id === u.id && canViewPetition(u, p)));
  const canDecidePetition = (u, p) => !!p && canHandle(u) && (canSeeAll(u) || p.handler_id === u.id);
  const canEditPetition = (u, p) => !!p && (canReceive(u) || (canHandle(u) && canViewPetition(u, p)));
  const canViewReception = (u, r) => !!u && !!r && (canSeeAll(u) || r.created_by === u.id || r.receiver_id === u.id);
  const identityVisible = (u, rec) => !rec.confidential || canSecret(u) || rec.created_by === u.id;
  const cccdVisible = (u, rec) => identityVisible(u, rec) && canReceive(u);

  const SECRET = '(Được giữ bí mật)';

  // ------------------------------------------------------------------ Chế độ "giữ bí mật": gỡ cờ, tệp, lịch sử, đơn trùng
  const MSG_UNSECRET = 'Chỉ người được xem danh tính người tố cáo mới được bỏ chế độ giữ bí mật';
  const HIST_SECRET_ON = 'bật chế độ giữ bí mật';
  const HIST_SECRET_OFF = 'bỏ chế độ giữ bí mật';
  /**
   * So cờ "giữ bí mật" trước/sau khi lưu: 'same' | 'on' | 'off' | 'denied'. Người sửa không được xem danh tính mà thao
   * tác làm cờ về 0 → 'denied' (trả 403, KHÔNG lặng lẽ bỏ qua).
   */
  const flagChange = (cur, next, vis) => (cur && !next ? (vis ? 'off' : 'denied') : (!cur && next ? 'on' : 'same'));
  /** Cờ sau khi lưu: lấy từ dữ liệu đã làm sạch nếu có khoá `confidential`, không thì giữ cờ cũ. */
  const nextFlag = (data, cur) => (data.confidential !== undefined ? !!data.confidential : !!cur);
  /**
   * Cắt khỏi MỘT dòng lịch sử phần chỉ người được xem danh tính mới được thấy: tên tệp trong dòng cũ
   * ("đính kèm 2 tệp: a.pdf, b.pdf" → "đính kèm 2 tệp"; "xóa tệp a.pdf" → "xóa 1 tệp đính kèm") và đoạn ", gửi lần thứ N".
   */
  function scrubHistoryText(action, text, hideFiles, hideDup) {
    if (hideFiles && action === 'file') {
      const m = /^đính kèm (\d+) tệp: /.exec(text);
      if (m) return `đính kèm ${m[1]} tệp`;
      if (text.startsWith('xóa tệp ')) return 'xóa 1 tệp đính kèm';
    }
    if (hideDup && action === 'create') return text.replace(/, gửi lần thứ \d+/, '');
    return text;
  }
  const historyView = (rows, hideFiles, hideDup) => (hideFiles || hideDup
    ? rows.map((h) => (typeof h.text === 'string' && h.text ? { ...h, text: scrubHistoryText(String(h.action || ''), h.text, hideFiles, hideDup) } : h))
    : rows);
  /**
   * Tệp đính kèm theo quyền: người không được xem danh tính nhận danh sách RỖNG + số tệp bị ẩn (tên tệp bản quét đơn
   * thường chứa họ tên; nội dung tệp chính là đơn có chữ ký). hidden = null ⇒ không ẩn gì (không trả khoá files_hidden).
   */
  const filesView = (files, vis) => (vis || !files.length ? { files, hidden: null } : { files: [], hidden: files.length });
  const DUP_CONTENT = 'Nội dung gần trùng';
  /**
   * Kết quả dò trùng của một đơn BÍ MẬT mà người gọi không được xem danh tính: chỉ giữ khi trùng theo NỘI DUNG, bỏ mọi
   * lý do/điểm về họ tên, CCCD, địa chỉ. null ⇒ loại khỏi kết quả (chỉ trùng theo người — nếu trả sẽ thành máy dò
   * "ai đứng đơn tố cáo").
   */
  const dupEntryHidden = (reasons) => (reasons.includes(DUP_CONTENT) ? { score: 2, reasons: [DUP_CONTENT] } : null);
  /** Số lần gửi HIỂN THỊ: che (đơn này hoặc đơn nó trùng là bí mật với người xem) → 1; ngược lại trừ số đơn bí mật cùng người vào sổ trước đó. */
  const shownTimes = (stored, hide, hiddenPrior) => (hide ? 1 : (stored > 1 ? Math.max(stored - hiddenPrior, 1) : stored));
  /**
   * Đếm (tương quan theo bí danh `p`, 1 tham số = id người xem) số đơn BÍ MẬT người xem không được xem danh tính, vào sổ
   * TRƯỚC đơn `p` và có chung người đứng đơn (cùng CCCD hoặc cùng họ tên không dấu).
   */
  const HIDDEN_PRIOR_SQL = "(SELECT COUNT(*) FROM ct_petitions c WHERE c.deleted_at IS NULL AND COALESCE(c.confidential, 0) <> 0 AND COALESCE(c.created_by, 0) <> ? AND c.id < p.id "
    + 'AND EXISTS (SELECT 1 FROM ct_petitioners a JOIN ct_petitioners b ON b.petition_id = c.id WHERE a.petition_id = p.id '
    + "AND ((a.id_norm IS NOT NULL AND b.id_norm = a.id_norm) OR (COALESCE(a.name_norm, '') <> '' AND b.name_norm = a.name_norm))))";
  /**
   * Liên kết "đơn trùng" theo quyền người xem → { hideLink, times, masked }: hideLink = không trả liên kết tới đơn trùng
   * (một trong hai đơn của cặp là bí mật với người xem); times = số lần gửi hiển thị; masked = có giá trị bị che so với
   * CSDL (⇒ không nhận lại duplicate_of/times_sent từ biểu mẫu, cắt "gửi lần thứ N" khỏi lịch sử).
   */
  function dupView(u, p) {
    const stored = p.times_sent === null || p.times_sent === undefined ? 1 : Number(p.times_sent);
    const dupOf = p.duplicate_of || null;
    if (canSecret(u) || (!dupOf && stored <= 1)) return { hideLink: false, times: stored, masked: false };
    let hide = !identityVisible(u, p);
    if (!hide && dupOf) { const x = getPetition(dupOf); hide = !!x && !identityVisible(u, x); }
    const prior = !hide && stored > 1 ? Number(db.value(`SELECT ${HIDDEN_PRIOR_SQL} FROM ct_petitions p WHERE p.id = ?`, u.id, p.id)) || 0 : 0;
    const times = shownTimes(stored, hide, prior);
    return { hideLink: hide, times, masked: (hide && !!dupOf) || times !== stored };
  }
  /** Lượt tiếp gắn với đơn BÍ MẬT mà người xem không được xem danh tính của đơn đó. */
  function receptionLinkHidden(u, x) {
    if (canSecret(u) || !x.petition_id) return false;
    const p = getPetition(x.petition_id);
    return !!p && !identityVisible(u, p);
  }
  /**
   * Bản ghi dùng để XÉT QUYỀN xem danh tính của lượt tiếp: bản thân lượt tiếp, hoặc — khi đơn liên kết là bí mật với
   * người xem — một bản coi như bí mật của người khác (identityVisible/cccdVisible/maskPerson đều che).
   */
  const receptionVisRec = (u, x) => (receptionLinkHidden(u, x) ? { ...x, confidential: 1, created_by: null } : x);
  /** Đơn bí mật có gắn lượt tiếp ⇒ lượt tiếp cũng phải bí mật (ghi một dòng lịch sử riêng ở lượt tiếp khi cờ đổi). */
  function syncReceptionSecret(userId, rid, pid) {
    if (!rid) return;
    const r = db.run('UPDATE ct_receptions SET confidential = 1, updated_at = ? WHERE id = ? AND petition_id = ? AND deleted_at IS NULL AND COALESCE(confidential, 0) = 0', now(), rid, pid);
    if (r && r.changes) hist('reception', rid, userId, 'confidential', `${HIST_SECRET_ON} (đơn vào sổ từ lượt tiếp này được giữ bí mật)`);
  }
  const maskId = (s) => { const d = String(s || ''); return d ? `${'*'.repeat(Math.max(0, d.length - 4))}${d.slice(-4)}` : ''; };

  // ------------------------------------------------------------------ Cấu hình
  function cfg() {
    const saved = settings.get('citizen.config', {}) || {};
    const out = { ...C.DEFAULT_CONFIG, ...saved, types: {} };
    out.place = diaDanh(settings, saved.place);
    for (const [k, def] of Object.entries(C.DEFAULT_CONFIG.types)) out.types[k] = { ...def, ...((saved.types || {})[k] || {}) };
    if (!Array.isArray(out.authorities) || !out.authorities.length) out.authorities = C.DEFAULT_CONFIG.authorities;
    if (!Array.isArray(out.fields) || !out.fields.length) out.fields = C.DEFAULT_CONFIG.fields;
    return out;
  }
  const typeKey = (p) => (p.category === 'khieu_nai' && Number(p.complaint_round) === 2 ? 'khieu_nai_2' : p.category);
  const typeCfg = (p) => cfg().types[typeKey(p)] || cfg().types.kien_nghi;
  const authorityLabel = (v) => (cfg().authorities.find((a) => a.value === v) || {}).label || v || '';

  // ------------------------------------------------------------------ Ngày, hạn
  /** Cộng n ngày theo đơn vị: 'work' qua ctx.calendar.addWorkingDays; 'cal' ngày lịch (dời sang ngày làm việc nếu cấu hình). */
  function addDays(from, n, unit) {
    n = Number(n) || 0;
    if (!from) return null;
    if (n <= 0) return String(from).slice(0, 10);
    if (unit === 'work') return calendar.addWorkingDays(String(from).slice(0, 10), n);
    const d = parseYmd(from);
    d.setDate(d.getDate() + n);
    let s = ymd(d);
    if (cfg().shift_holiday) {
      const hs = calendar.holidaySet();
      let guard = 0;
      while (!calendar.isWorkingDay(s, hs) && guard++ < 30) { d.setDate(d.getDate() + 1); s = ymd(d); }
    }
    return s;
  }
  const daysBetween = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 86400000);
  const unitLabel = (u) => (u === 'work' ? 'ngày làm việc' : 'ngày');
  const initialDue = (p, days) => { const t = typeCfg(p); return addDays(p.received_date, days || t.initial_days, t.initial_unit); };
  const resolveDue = (p, accepted, days) => { const t = typeCfg(p); return addDays(accepted, days || t.resolve_days, t.resolve_unit); };
  /** Hạn đang áp dụng của đơn đang mở. */
  const currentDue = (p) => (p.status === 'new' ? p.initial_due : p.status === 'processing' ? p.resolve_due : null);
  function dueState(p, d = today()) {
    const due = currentDue(p);
    if (!due) return null;
    if (due < d) return 'overdue';
    const soon = calendar.addWorkingDays(d, Number(cfg().remind_days) || 0);
    return due <= soon ? 'soon' : 'ok';
  }
  const onTime = (p) => (p.closed_at && p.closed_due ? p.closed_at.slice(0, 10) <= p.closed_due : null);

  // ------------------------------------------------------------------ Số, mã tra cứu
  function nextCode(table, prefix) {
    const year = Number(today().slice(0, 4));
    const seq = (db.value(`SELECT COALESCE(MAX(code_seq), 0) FROM ${table} WHERE code_year = ?`, year) || 0) + 1;
    return { code: `${prefix}-${year}-${String(seq).padStart(4, '0')}`, code_year: year, code_seq: seq };
  }
  function newLookupCode() {
    for (let i = 0; i < 20; i++) {
      let s = '';
      for (let k = 0; k < 10; k++) s += LOOKUP_ALPHABET[crypto.randomInt(LOOKUP_ALPHABET.length)];
      const code = `${s.slice(0, 5)}-${s.slice(5)}`;
      if (!db.get('SELECT 1 FROM ct_petitions WHERE lookup_code = ?', code)) return code;
    }
    throw new Error('Không tạo được mã tra cứu');
  }
  const normLookup = (s) => { const t = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return t.length === 10 ? `${t.slice(0, 5)}-${t.slice(5)}` : null; };

  // ------------------------------------------------------------------ Lịch sử nội bộ (không ghi vào nhật ký hệ thống)
  function hist(entity, entityId, userId, action, text) {
    db.run('INSERT INTO ct_history (entity, entity_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      entity, entityId, userId || null, action, text ? String(text).slice(0, 2000) : null, now());
  }
  const historyOf = (entity, id) => db.all(`SELECT h.*, u.full_name AS user_name FROM ct_history h LEFT JOIN users u ON u.id = h.user_id
                                             WHERE h.entity = ? AND h.entity_id = ? ORDER BY h.id`, entity, id);

  // ------------------------------------------------------------------ Người đứng đơn
  const petitionersOf = (pid) => db.all('SELECT * FROM ct_petitioners WHERE petition_id = ? ORDER BY sort_order, id', pid);
  function savePetitioners(pid, list) {
    db.run('DELETE FROM ct_petitioners WHERE petition_id = ?', pid);
    (list || []).forEach((x, i) => {
      db.insert('ct_petitioners', {
        petition_id: pid, sort_order: i, full_name: x.full_name, id_number: x.id_number || null, address: x.address || null,
        phone: x.phone || null, is_representative: x.is_representative ? 1 : 0, name_norm: norm(x.full_name), id_norm: digits(x.id_number) || null,
      });
    });
  }
  function maskPerson(u, rec, row) {
    // name_norm / id_norm là cột tra cứu nội bộ (tên không dấu + ĐỦ chữ số CCCD): để lọt ra ngoài thì việc che danh
    // tính người tố cáo và che CCCD thành vô nghĩa → KHÔNG BAO GIỜ trả, bất kể quyền người xem.
    const { name_norm: _nameNorm, id_norm: _idNorm, ...x } = row;
    if (!identityVisible(u, rec)) return { ...x, full_name: SECRET, address: null, phone: null, id_number: null, hidden: true };
    return { ...x, id_number: x.id_number ? (cccdVisible(u, rec) ? x.id_number : maskId(x.id_number)) : null };
  }
  /**
   * Người sửa không được xem CCCD đầy đủ sẽ gửi lại số ở dạng che. Khôi phục số thật từ danh sách cũ bằng cách KHỚP
   * CHÍNH DẠNG CHE (ưu tiên cùng vị trí, rồi tới dòng cũ khác chưa dùng) — không khớp theo thứ tự dòng thuần túy, để
   * xóa/đảo dòng không gán số của người này cho người khác. Không khớp ⇒ bỏ trống.
   */
  /** Bộ lọc gửi trong thân yêu cầu (POST …/search) → cùng dạng với query string (mọi giá trị là chuỗi). */
  function bodyFilters(b) {
    const o = {};
    if (!b || typeof b !== 'object' || Array.isArray(b)) return o;
    for (const [k, v] of Object.entries(b)) {
      if (typeof v === 'string') o[k] = v;
      else if (typeof v === 'number' && Number.isFinite(v)) o[k] = String(v);
      else if (typeof v === 'boolean') o[k] = v ? '1' : '0';
    }
    return o;
  }
  function restoreMaskedIds(list, old) {
    const masked = old.map((o) => (o.id_number ? maskId(o.id_number) : null));
    const used = old.map(() => false);
    return list.map((x, i) => {
      if (!x.id_number || !String(x.id_number).includes('*')) return x;
      let j = masked[i] === x.id_number && !used[i] ? i : masked.findIndex((m, k) => !used[k] && m === x.id_number);
      if (j < 0) return { ...x, id_number: null };
      used[j] = true;
      return { ...x, id_number: old[j].id_number };
    });
  }
  /** Tên hiển thị người đứng đơn (đã áp dụng che). */
  function petitionerLabel(u, p, people) {
    if (!identityVisible(u, p)) return p.category === 'to_cao' ? `Người tố cáo ${SECRET.toLowerCase()}` : SECRET;
    if (p.anonymous && !people.length) return 'Đơn không rõ họ tên';
    if (!people.length) return '';
    const first = people[0].full_name;
    return people.length > 1 ? `${first} và ${people.length - 1} người khác` : first;
  }

  // ------------------------------------------------------------------ Phát hiện đơn trùng, gửi nhiều lần
  /**
   * Tìm đơn đã có của cùng người (trùng CCCD, hoặc trùng họ tên và địa chỉ/họ tên) có nội dung tương tự,
   * và đơn có nội dung gần trùng (đơn đông người gửi nhiều lần). Trả về [{ id, code, ..., score, reasons }].
   *
   * viewer: người GỌI kiểm tra trùng (null = hệ thống tự tính khi vào sổ, khớp đầy đủ). Với đơn BÍ MẬT mà người gọi không
   * được xem danh tính, kết quả chỉ còn phần trùng theo nội dung (xem dupEntryHidden) — nếu không, gửi một họ tên/CCCD
   * bất kỳ là biết người đó có đứng đơn tố cáo hay không.
   */
  function findDuplicates({ petitioners = [], summary = '', category = null, excludeId = null, viewer = null }) {
    const people = (petitioners || []).filter((x) => x && x.full_name);
    const ids = [...new Set(people.map((x) => digits(x.id_number)).filter((x) => x.length >= 9))];
    const names = [...new Set(people.map((x) => norm(x.full_name)).filter(Boolean))];
    const addrOf = new Map(people.map((x) => [norm(x.full_name), norm(x.address)]));
    const cand = new Map();
    const add = (pid, reason, w) => { const c = cand.get(pid) || { score: 0, reasons: new Set() }; c.score += w; c.reasons.add(reason); cand.set(pid, c); };
    if (ids.length) {
      for (const r of db.all(`SELECT DISTINCT petition_id FROM ct_petitioners WHERE id_norm IN (${ids.map(() => '?').join(',')})`, ...ids)) add(r.petition_id, 'Trùng số căn cước của người đứng đơn', 3);
    }
    if (names.length) {
      for (const r of db.all(`SELECT petition_id, name_norm, address FROM ct_petitioners WHERE name_norm IN (${names.map(() => '?').join(',')})`, ...names)) {
        const a = addrOf.get(r.name_norm);
        if (a && norm(r.address) && norm(r.address) === a) add(r.petition_id, 'Trùng họ tên và địa chỉ người đứng đơn', 2);
        else add(r.petition_id, 'Trùng họ tên người đứng đơn', 1);
      }
    }
    const tk = tokens(summary);
    const sim = (s) => { const b = tokens(s); if (!tk.size || !b.size) return 0; let n = 0; for (const w of tk) if (b.has(w)) n++; return n / Math.min(tk.size, b.size); };
    // Nội dung gần trùng trong 3 năm gần nhất (kể cả người khác đứng đơn — đơn đông người, gửi nhiều lần)
    const since = `${Number(today().slice(0, 4)) - 3}-01-01`;
    const pool = db.all(`SELECT id, summary, category FROM ct_petitions WHERE deleted_at IS NULL AND received_date >= ? ${category ? 'AND category = ?' : ''} ORDER BY id DESC LIMIT 3000`,
      ...(category ? [since, category] : [since]));
    const simOf = new Map();
    for (const r of pool) { const s = sim(r.summary); simOf.set(r.id, s); if (s >= 0.7) add(r.id, 'Nội dung gần trùng', 2); }
    const out = [];
    for (const [pid, c] of cand) {
      if (excludeId && pid === Number(excludeId)) continue;
      const p = getPetition(pid);
      if (!p) continue;
      if (viewer && !identityVisible(viewer, p)) {
        const h = dupEntryHidden([...c.reasons]);
        if (!h) continue;
        c.score = h.score; c.reasons = new Set(h.reasons);
      }
      const s = simOf.has(pid) ? simOf.get(pid) : sim(p.summary);
      if (s >= 0.4 && !c.reasons.has('Nội dung gần trùng')) { c.score += 1; c.reasons.add('Nội dung tương tự'); }
      const samePerson = [...c.reasons].some((x) => x.startsWith('Trùng'));
      const likely = (samePerson && (s >= 0.4 || (category && p.category === category))) || s >= 0.7;
      if (!likely) continue;
      out.push({
        id: p.id, code: p.code, received_date: p.received_date, category: p.category, status: p.status, similarity: Math.round(s * 100),
        score: c.score, reasons: [...c.reasons], same_person: samePerson,
      });
    }
    return out.sort((a, b) => b.score - a.score || b.id - a.id).slice(0, 10);
  }

  // ------------------------------------------------------------------ Dự án liên quan (bảng của module ipm/gpmb nếu có)
  const PROJECT_TABLES = [['ipm', 'ipm_projects'], ['gpmb', 'gpmb_projects']];
  function projectSources() {
    const out = [];
    if (ctx.ipmService && typeof ctx.ipmService.list === 'function') return [{ mod: 'ipm', service: true }];
    for (const [mod, table] of PROJECT_TABLES) {
      if (!db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`, table)) continue;
      const cols = db.all(`PRAGMA table_info(${table})`).map((c) => c.name);
      const label = ['name', 'title', 'project_name', 'ten'].find((c) => cols.includes(c));
      if (!label) continue;
      out.push({ mod, table, label, code: ['code', 'short_code', 'ma'].find((c) => cols.includes(c)) || null, soft: cols.includes('deleted_at') });
    }
    return out;
  }
  function projectOptions(q = '', limit = 50) {
    const ipm = ctx.ipmService;
    if (ipm && typeof ipm.list === 'function') {
      try { return ipm.list({ q }).slice(0, limit).map((p) => ({ ref: `ipm:${p.id}`, label: p.label || `${p.code}: ${p.name}` })); } catch (e) { console.error('[citizen] ipmService.list:', e.message); }
    }
    const out = [];
    for (const s of projectSources()) {
      if (s.service) continue;
      const where = [s.soft ? 'deleted_at IS NULL' : '1=1'];
      const params = [];
      if (q) { where.push(`(${s.label} LIKE ?${s.code ? ` OR ${s.code} LIKE ?` : ''})`); params.push(`%${q}%`); if (s.code) params.push(`%${q}%`); }
      for (const r of db.all(`SELECT id, ${s.label} AS label${s.code ? `, ${s.code} AS code` : ''} FROM ${s.table} WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ${Number(limit)}`, ...params)) {
        out.push({ ref: `${s.mod}:${r.id}`, label: r.code ? `${r.code} – ${r.label}` : String(r.label) });
      }
    }
    return out;
  }
  /** Chuẩn hóa dự án: { project_ref, project_name } — ref phải tồn tại; không có ref thì giữ tên nhập tay. */
  function resolveProject(ref, name) {
    if (ref) {
      const [mod, id] = String(ref).split(':');
      if (mod === 'ipm' && ctx.ipmService && typeof ctx.ipmService.get === 'function') {
        const x = Number(id) ? ctx.ipmService.get(Number(id)) : null;
        if (!x) throw badRequest('Dự án liên quan không tồn tại');
        return { project_ref: `ipm:${x.id}`, project_name: x.label || `${x.code}: ${x.name}` };
      }
      const s = projectSources().find((x) => x.mod === mod);
      const row = s && Number(id) ? db.get(`SELECT id, ${s.label} AS label${s.code ? `, ${s.code} AS code` : ''} FROM ${s.table} WHERE id = ?`, Number(id)) : null;
      if (!row) throw badRequest('Dự án liên quan không tồn tại');
      return { project_ref: `${mod}:${row.id}`, project_name: row.code ? `${row.code} – ${row.label}` : String(row.label) };
    }
    return { project_ref: null, project_name: name ? String(name).slice(0, 300) : null };
  }

  // ------------------------------------------------------------------ Giao việc (module Công việc)
  const typeLabelOf = (p) => (p.category === 'khieu_nai' && Number(p.complaint_round) === 2 ? 'khiếu nại lần hai' : (C.CATEGORY[p.category] || '').toLowerCase());
  /** Tiêu đề không chứa thông tin công dân — dùng cho công việc, thông báo. */
  const safeTitle = (p) => `Đơn ${p.code} (${typeLabelOf(p)})`;
  function createTask(user, p, { assignee, due, note }) {
    if (!ctx.tasksService || !assignee) return null;
    return ctx.tasksService.create(user, {
      title: `Xử lý ${safeTitle(p)}`,
      description: `Xử lý đơn theo phân hệ Tiếp công dân – Đơn thư (mở đơn ${p.code} để xem nội dung; cần quyền theo quy định).`
        + `${note ? `\nGhi chú giao việc: ${String(note).slice(0, 500)}` : ''}\nKhông ghi họ tên, địa chỉ, số căn cước, nội dung đơn của công dân vào công việc này.`,
      assignee_id: assignee, due_date: due || null, priority: 'high', source_type: 'citizen_petition', source_id: p.id, require_approval: 0,
    });
  }
  function cancelTask(user, p, reason) {
    if (!p.task_id || !ctx.tasksService || typeof ctx.tasksService.cancel !== 'function') return false;
    try { return ctx.tasksService.cancel(user, p.task_id, reason); } catch (e) { console.error('[citizen] cancel task:', e.message); return false; }
  }

  // ------------------------------------------------------------------ Người nhận thông báo (không kèm dữ liệu công dân)
  const managerIds = () => (ctx.rbac.usersWithPerm ? ctx.rbac.usersWithPerm(PERM.manage, { exact: true }) : []).map((x) => (typeof x === 'object' ? x.id : x));
  function notifyPetition(ids, p, title, body, actorId, type = 'citizen.petition', action = false) {
    ctx.notify.send(ids, { type, title, body: body || null, link: `/citizen/petitions/${p.id}`, entity: 'citizen_petition', entityId: p.id, actorId, ...(action ? { action: true } : {}) });
  }
  const userName = (id) => (id ? (db.get('SELECT full_name FROM users WHERE id = ?', id) || {}).full_name || '' : '');
  const isActiveUser = (id) => !!id && !!db.get(`SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'`, id);
  const deptName = (id) => (id ? (db.get('SELECT name FROM departments WHERE id = ?', id) || {}).name || '' : '');

  function ensure(cond, msg, code = 400) { if (!cond) throw (code === 403 ? forbidden(msg) : code === 404 ? notFound(msg) : badRequest(msg)); }

  return {
    PERM, has, canSeeAll, canReceive, canHandle, canManage, canSecret, canReport, canEditSchedule, permsOf,
    getPetition, getReception, canViewPetition, canWorkPetition, canDecidePetition, canEditPetition, canViewReception,
    identityVisible, cccdVisible, maskId, maskPerson, restoreMaskedIds, bodyFilters, petitionerLabel, SECRET,
    MSG_UNSECRET, HIST_SECRET_ON, HIST_SECRET_OFF, flagChange, nextFlag, scrubHistoryText, historyView, filesView, dupEntryHidden,
    shownTimes, HIDDEN_PRIOR_SQL, dupView, receptionLinkHidden, receptionVisRec, syncReceptionSecret,
    cfg, typeKey, typeCfg, authorityLabel, addDays, daysBetween, unitLabel, initialDue, resolveDue, currentDue, dueState, onTime,
    nextCode, newLookupCode, normLookup, hist, historyOf, petitionersOf, savePetitioners, findDuplicates, norm, digits, json,
    projectSources, projectOptions, resolveProject, typeLabelOf, safeTitle, createTask, cancelTask, managerIds, notifyPetition,
    userName, isActiveUser, deptName, ensure, fmtVn, parseYmd, ymd,
  };
}

module.exports = { makeService };
