'use strict';
/**
 * Mở rộng module MỤC TIÊU (đợt 3):
 *  - Phạm vi xem: công khai, nội bộ phòng, hạn chế (+ chia sẻ riêng cho từng người) — service.canView;
 *  - Khóa cây mục tiêu theo kỳ (không thêm, sửa, xóa mục tiêu, kết quả then chốt; vẫn check-in, đánh giá);
 *  - Lãnh đạo đánh giá mục tiêu (điểm 0–100%) → bảng điểm, xếp hạng cá nhân, phòng: điểm = tiến độ × điểm lãnh đạo đánh giá;
 *  - Check-in hộ (người quản lý) — xử lý trong routes.js (doCheckin, cột on_behalf_of);
 *  - Nhập mục tiêu, kết quả then chốt từ Excel (mẫu tải về, xem trước, ghi), xuất Excel.
 */
const fs = require('node:fs');
const { ah, validate, badRequest, forbidden, notFound, toInt, now, unaccent } = require('../../core/http');
const { buildXlsx, readXlsx, excelSerialToYmd } = require('../../lib/xlsx');
const S = require('./service');

const MIGRATION_SQL = `
ALTER TABLE gl_periods ADD COLUMN tree_locked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE gl_periods ADD COLUMN locked_by INTEGER;
ALTER TABLE gl_periods ADD COLUMN locked_at TEXT;
ALTER TABLE gl_checkins ADD COLUMN on_behalf_of INTEGER;
CREATE TABLE IF NOT EXISTS gl_goal_viewers (
  goal_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_by INTEGER, created_at TEXT, PRIMARY KEY (goal_id, user_id));
CREATE INDEX IF NOT EXISTS idx_gl_viewers_user ON gl_goal_viewers(user_id);
CREATE TABLE IF NOT EXISTS gl_goal_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT, goal_id INTEGER NOT NULL UNIQUE, reviewer_id INTEGER, score REAL NOT NULL, comment TEXT,
  created_at TEXT, updated_at TEXT);
`;

const LEVEL_TEXT = { org: 'Cấp Ban', dept: 'Cấp phòng', personal: 'Cá nhân' };
const KIND_TEXT = { number: 'Số lượng', percent: 'Phần trăm', boolean: 'Có/không' };
const VIS_TEXT = { public: 'Công khai', dept: 'Nội bộ phòng', private: 'Hạn chế' };
const round1 = (x) => Math.round(Number(x) * 10) / 10;

function sendXlsx(res, filename, sheets) {
  const buf = buildXlsx(sheets);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.send(buf);
}

function buildGoalsExtRoutes(r, ctx) {
  const { db, audit, notify, settings, files } = ctx;
  const svc = ctx.goalsService;
  const T = () => now();
  r.param('pid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  r.param('gid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));

  const unreviewedScore = () => {
    const v = settings.get('goals.unreviewed_score', 100);
    return v === null || v === undefined || v === '' ? null : Number(v);
  };
  const loadGoal = (req) => {
    const g = svc.getGoal(toInt(req.params.gid));
    if (!g) throw notFound('Không tìm thấy mục tiêu');
    if (!svc.canView(req.user, g)) throw forbidden('Bạn không có quyền xem mục tiêu này');
    return g;
  };

  // ---------------------------------------------------------------- Cấu hình bảng điểm
  r.get('/ext/config', (req, res) => {
    res.json({ unreviewed_score: unreviewedScore(), visibility: S.VISIBILITY, can_manage: svc.canManagePeriods(req.user),
      note: 'Điểm mục tiêu = tiến độ × điểm lãnh đạo đánh giá (%). Mục tiêu chưa được đánh giá tạm tính theo hệ số cấu hình (mặc định 100%; để trống thì không tính vào bảng điểm).' });
  });
  r.put('/ext/config', ah(async (req, res) => {
    if (!svc.canManagePeriods(req.user)) throw forbidden('Chỉ lãnh đạo Ban hoặc người quản trị phân hệ Mục tiêu được cấu hình');
    const d = validate(req.body, { unreviewed_score: { type: 'number', min: 0, max: 100, label: 'Hệ số tạm tính khi chưa đánh giá' } });
    settings.set('goals.unreviewed_score', d.unreviewed_score === undefined ? null : d.unreviewed_score, req.user.id);
    audit.log(req, 'goal.config', 'goal', null, 'Cập nhật cấu hình bảng điểm mục tiêu', d);
    res.json({ ok: true });
  }));

  // ---------------------------------------------------------------- Khóa cây mục tiêu theo kỳ
  r.post('/periods/:pid/lock', ah(async (req, res) => {
    if (!svc.canManagePeriods(req.user)) throw forbidden('Chỉ lãnh đạo Ban hoặc người quản trị phân hệ Mục tiêu được khóa cây mục tiêu');
    const p = svc.getPeriod(toInt(req.params.pid));
    if (!p) throw notFound('Không tìm thấy kỳ mục tiêu');
    const { locked } = validate(req.body, { locked: { type: 'bool', required: true, label: 'Trạng thái khóa' } });
    db.update('gl_periods', p.id, { tree_locked: locked ? 1 : 0, locked_by: locked ? req.user.id : null, locked_at: locked ? T() : null, updated_at: T() });
    if (locked) {
      const owners = db.all(`SELECT DISTINCT owner_id FROM gl_goals WHERE period_id = ? AND deleted_at IS NULL AND status = 'active'`, p.id).map((x) => x.owner_id);
      notify.send(owners, { type: 'goal.locked', title: `Cây mục tiêu kỳ ${p.name} đã được khóa`, body: 'Không thêm, sửa, xóa mục tiêu và kết quả then chốt; tiếp tục check-in tiến độ định kỳ.', link: `/goals?period=${p.id}`, actorId: req.user.id });
    }
    audit.log(req, locked ? 'goal_period.lock' : 'goal_period.unlock', 'goal_period', p.id, `${locked ? 'Khóa' : 'Mở khóa'} cây mục tiêu kỳ ${p.name}`);
    res.json({ ok: true });
  }));

  // ---------------------------------------------------------------- Chia sẻ riêng (phạm vi nội bộ phòng, hạn chế)
  r.put('/:gid/viewers', ah(async (req, res) => {
    const g = loadGoal(req);
    if (!svc.canEdit(req.user, g)) throw forbidden('Chỉ người có quyền sửa mục tiêu được chia sẻ');
    const d = validate(req.body, { user_ids: { type: 'array', of: 'int', required: true, label: 'Người được xem' } });
    const ids = [...new Set(d.user_ids)].filter((x) => x > 0).slice(0, 200);
    db.tx(() => {
      db.run('DELETE FROM gl_goal_viewers WHERE goal_id = ?', g.id);
      for (const uid of ids) db.run('INSERT OR IGNORE INTO gl_goal_viewers (goal_id, user_id, created_by, created_at) VALUES (?, ?, ?, ?)', g.id, uid, req.user.id, T());
    });
    audit.log(req, 'goal.share', 'goal', g.id, `Chia sẻ mục tiêu "${g.title}" cho ${ids.length} người`);
    res.json({ ok: true, count: ids.length });
  }));

  // ---------------------------------------------------------------- Lãnh đạo đánh giá mục tiêu
  r.put('/:gid/review', ah(async (req, res) => {
    const g = loadGoal(req);
    if (!svc.canReview(req.user, g)) throw forbidden('Chỉ lãnh đạo, người quản lý trực tiếp đánh giá mục tiêu (không tự đánh giá mục tiêu mình phụ trách)');
    const d = validate(req.body, { score: { type: 'number', min: 0, max: 100, label: 'Điểm đánh giá (%)' }, comment: { type: 'string', max: 3000 } });
    if (d.score === null || d.score === undefined) {
      db.run('DELETE FROM gl_goal_reviews WHERE goal_id = ?', g.id);
      audit.log(req, 'goal.review.delete', 'goal', g.id, `Bỏ đánh giá mục tiêu: ${g.title}`);
      return res.json({ ok: true, removed: true });
    }
    const t = T();
    const ex = db.get('SELECT id FROM gl_goal_reviews WHERE goal_id = ?', g.id);
    if (ex) db.update('gl_goal_reviews', ex.id, { reviewer_id: req.user.id, score: d.score, comment: d.comment || null, updated_at: t });
    else db.insert('gl_goal_reviews', { goal_id: g.id, reviewer_id: req.user.id, score: d.score, comment: d.comment || null, created_at: t, updated_at: t });
    notify.send([g.owner_id], { type: 'goal.review', title: `${req.user.full_name} đánh giá mục tiêu: ${g.title}`, body: `Điểm đánh giá: ${d.score}%${d.comment ? `. ${d.comment.slice(0, 200)}` : ''}`, link: `/goals/${g.id}`, entity: 'goal', entityId: g.id, actorId: req.user.id });
    audit.log(req, 'goal.review', 'goal', g.id, `Đánh giá mục tiêu "${g.title}": ${d.score}%`);
    res.json({ ok: true });
  }));

  // ---------------------------------------------------------------- Bảng điểm, xếp hạng
  function scoreboard(user, periodId, type) {
    const p = svc.getPeriod(periodId);
    if (!p) throw notFound('Không tìm thấy kỳ mục tiêu');
    const level = type === 'dept' ? 'dept' : 'personal';
    const goals = db.all(`SELECT g.*, d.name AS department_name, u.full_name AS owner_name, rv.score AS review_score, rv.comment AS review_comment, rv.reviewer_id
                          FROM gl_goals g LEFT JOIN departments d ON d.id = g.department_id LEFT JOIN users u ON u.id = g.owner_id
                          LEFT JOIN gl_goal_reviews rv ON rv.goal_id = g.id
                          WHERE g.deleted_at IS NULL AND g.period_id = ? AND g.level = ? AND g.status <> 'cancelled'`, p.id, level)
      .filter((g) => svc.canView(user, g));
    const def = unreviewedScore();
    const groups = new Map();
    for (const g of goals) {
      const key = level === 'dept' ? g.department_id : g.owner_id;
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, { key, name: level === 'dept' ? g.department_name : g.owner_name, department_name: g.department_name, goals: [] });
      const eff = g.review_score !== null && g.review_score !== undefined ? Number(g.review_score) : def;
      groups.get(key).goals.push({
        id: g.id, title: g.title, weight: Number(g.weight) || 0, progress: Number(g.progress) || 0, review_score: g.review_score, effective_score: eff,
        points: eff === null ? null : round1(((Number(g.progress) || 0) * eff) / 100), status: g.status, provisional: g.review_score === null || g.review_score === undefined,
      });
    }
    const rows = [...groups.values()].map((x) => {
      const counted = x.goals.filter((g) => g.points !== null);
      const sw = counted.reduce((a, g) => a + Math.max(0, g.weight), 0);
      const wavg = (f) => (counted.length ? round1(sw ? counted.reduce((a, g) => a + f(g) * Math.max(0, g.weight), 0) / sw : counted.reduce((a, g) => a + f(g), 0) / counted.length) : null);
      const sw2 = x.goals.reduce((a, g) => a + Math.max(0, g.weight), 0);
      const progress = x.goals.length ? round1(sw2 ? x.goals.reduce((a, g) => a + g.progress * Math.max(0, g.weight), 0) / sw2 : x.goals.reduce((a, g) => a + g.progress, 0) / x.goals.length) : 0;
      const reviewed = x.goals.filter((g) => !g.provisional);
      return {
        key: x.key, name: x.name, department_name: x.department_name, goal_count: x.goals.length, reviewed_count: reviewed.length,
        progress, review_avg: reviewed.length ? round1(reviewed.reduce((a, g) => a + Number(g.review_score), 0) / reviewed.length) : null,
        points: wavg((g) => g.points), provisional: reviewed.length < x.goals.length, goals: x.goals,
      };
    }).sort((a, b) => (b.points ?? -1) - (a.points ?? -1) || b.progress - a.progress || String(a.name).localeCompare(String(b.name), 'vi'));
    let rank = 0; let prev = null;
    rows.forEach((row, i) => { if (row.points === null) { row.rank = null; return; } if (row.points !== prev) { rank = i + 1; prev = row.points; } row.rank = rank; });
    return { period: p, type: level === 'dept' ? 'dept' : 'personal', rows, unreviewed_score: def };
  }
  r.get('/scoreboard', (req, res) => {
    const pid = toInt(req.query.period_id);
    if (!pid) throw badRequest('Cần chọn kỳ mục tiêu');
    const d = scoreboard(req.user, pid, req.query.type);
    if (req.query.format === 'xlsx') {
      audit.log(req, 'goal.scoreboard.export', 'goal_period', pid, `Xuất bảng điểm mục tiêu ${d.type === 'dept' ? 'theo phòng' : 'cá nhân'} kỳ ${d.period.name}`);
      return sendXlsx(res, `bang-diem-muc-tieu-${d.type}-${d.period.id}.xlsx`, [{
        name: d.type === 'dept' ? 'Xếp hạng phòng' : 'Xếp hạng cá nhân',
        columns: [{ label: 'Hạng', key: 'rank' }, { label: d.type === 'dept' ? 'Phòng' : 'Họ và tên', key: 'name' }, ...(d.type === 'dept' ? [] : [{ label: 'Phòng', key: 'department_name' }]),
          { label: 'Số mục tiêu', key: 'goal_count' }, { label: 'Đã được đánh giá', key: 'reviewed_count' }, { label: 'Tiến độ bình quân (%)', key: 'progress' },
          { label: 'Điểm lãnh đạo đánh giá bình quân (%)', key: 'review_avg' }, { label: 'Điểm (tiến độ × đánh giá)', key: 'points' }, { label: 'Ghi chú', value: (x) => (x.provisional ? 'Có mục tiêu chưa được đánh giá (tạm tính)' : '') }],
        rows: d.rows,
      }, {
        name: 'Chi tiết mục tiêu',
        columns: [{ label: d.type === 'dept' ? 'Phòng' : 'Người phụ trách', key: 'owner' }, { label: 'Mục tiêu', key: 'title' }, { label: 'Trọng số', key: 'weight' }, { label: 'Tiến độ (%)', key: 'progress' },
          { label: 'Điểm lãnh đạo đánh giá (%)', key: 'review_score' }, { label: 'Điểm', key: 'points' }],
        rows: d.rows.flatMap((x) => x.goals.map((g) => ({ ...g, owner: x.name }))),
      }]);
    }
    res.json(d);
  });

  // ---------------------------------------------------------------- Xuất Excel
  const COLS_GOAL = ['Mã dòng', 'Loại', 'Thuộc mục tiêu / mục tiêu cha', 'Cấp', 'Phòng', 'Tên', 'Người phụ trách (tên đăng nhập)', 'Trọng số', 'Kiểu chỉ số', 'Giá trị đầu', 'Giá trị đích', 'Đơn vị', 'Hạn', 'Mô tả', 'Phạm vi xem'];
  r.get('/export', (req, res) => {
    const pid = toInt(req.query.period_id);
    const p = svc.getPeriod(pid);
    if (!p) throw notFound('Không tìm thấy kỳ mục tiêu');
    const goals = db.all(`SELECT g.*, d.name AS department_name, u.full_name AS owner_name, u.username AS owner_username, rv.score AS review_score
                          FROM gl_goals g LEFT JOIN departments d ON d.id = g.department_id LEFT JOIN users u ON u.id = g.owner_id LEFT JOIN gl_goal_reviews rv ON rv.goal_id = g.id
                          WHERE g.deleted_at IS NULL AND g.period_id = ? ORDER BY CASE g.level WHEN 'org' THEN 0 WHEN 'dept' THEN 1 ELSE 2 END, g.sort_order, g.id`, p.id)
      .filter((g) => svc.canView(req.user, g));
    const ids = goals.map((g) => g.id);
    const krs = ids.length ? db.all(`SELECT k.*, u.username AS owner_username, u.full_name AS owner_name FROM gl_key_results k LEFT JOIN users u ON u.id = k.owner_id
                                     WHERE k.deleted_at IS NULL AND k.goal_id IN (${ids.map(() => '?').join(',')}) ORDER BY k.goal_id, k.sort_order, k.id`, ...ids) : [];
    const code = (g) => `G${g.id}`;
    const rows = goals.map((g) => ({
      code: code(g), type: 'Mục tiêu', parent: g.parent_id ? (ids.includes(g.parent_id) ? `G${g.parent_id}` : `#${g.parent_id}`) : '', level: LEVEL_TEXT[g.level], dept: g.department_name || '',
      title: g.title, owner: g.owner_username, owner_name: g.owner_name, weight: g.weight, kind: '', start: '', target: '', unit: '', due: '', desc: g.description || '', vis: VIS_TEXT[g.visibility] || '',
      progress: g.progress, status: S.GOAL_STATUS[g.status] || g.status, review: g.review_score ?? '',
    }));
    const krRows = krs.map((k) => ({
      code: `K${k.id}`, type: 'KR', parent: `G${k.goal_id}`, level: '', dept: '', title: k.title, owner: k.owner_username, owner_name: k.owner_name, weight: k.weight,
      kind: k.auto_tasks ? 'Theo công việc' : KIND_TEXT[k.kind], start: k.start_value, target: k.target_value, unit: k.unit || '', due: k.due_date || '', desc: '', vis: '',
      progress: k.progress, current: k.current_value, status: '', review: '',
    }));
    const base = [
      { label: COLS_GOAL[0], key: 'code', type: 'text' }, { label: COLS_GOAL[1], key: 'type' }, { label: COLS_GOAL[2], key: 'parent', type: 'text' }, { label: COLS_GOAL[3], key: 'level' },
      { label: COLS_GOAL[4], key: 'dept' }, { label: COLS_GOAL[5], key: 'title' }, { label: COLS_GOAL[6], key: 'owner', type: 'text' }, { label: COLS_GOAL[7], key: 'weight' },
      { label: COLS_GOAL[8], key: 'kind' }, { label: COLS_GOAL[9], key: 'start' }, { label: COLS_GOAL[10], key: 'target' }, { label: COLS_GOAL[11], key: 'unit' },
      { label: COLS_GOAL[12], key: 'due', type: 'date' }, { label: COLS_GOAL[13], key: 'desc' }, { label: COLS_GOAL[14], key: 'vis' },
    ];
    audit.log(req, 'goal.export', 'goal_period', p.id, `Xuất mục tiêu kỳ ${p.name} (${goals.length} mục tiêu, ${krs.length} KR)`);
    sendXlsx(res, `muc-tieu-${p.name.replace(/[^\p{L}\p{N}]+/gu, '-')}.xlsx`, [
      { name: 'Mục tiêu và KR', columns: [...base, { label: 'Họ tên người phụ trách', key: 'owner_name' }, { label: 'Giá trị hiện tại', key: 'current' }, { label: 'Tiến độ (%)', key: 'progress' }, { label: 'Trạng thái', key: 'status' }, { label: 'Điểm lãnh đạo đánh giá (%)', key: 'review' }],
        rows: goals.flatMap((g) => [rows.find((x) => x.code === code(g)), ...krRows.filter((k) => k.parent === code(g))]) },
    ]);
  });

  // ---------------------------------------------------------------- Nhập từ Excel
  r.get('/import/template', (req, res) => {
    const cols = COLS_GOAL.map((label, i) => ({ label, key: `c${i}`, type: [0, 2, 6].includes(i) ? 'text' : undefined }));
    const me = req.user.username;
    sendXlsx(res, 'mau-nhap-muc-tieu.xlsx', [{
      name: 'Mục tiêu',
      columns: cols,
      rows: [
        { c0: 'M1', c1: 'Mục tiêu', c2: '', c3: 'Cá nhân', c4: '', c5: 'Hoàn thành hồ sơ chuẩn bị đầu tư dự án A', c6: me, c7: 1, c13: 'Ví dụ: căn chỉnh vào mục tiêu có sẵn ghi #<mã số mục tiêu> ở cột C', c14: 'Công khai' },
        { c0: 'K1', c1: 'KR', c2: 'M1', c5: 'Số hồ sơ trình thẩm định', c6: me, c7: 1, c8: 'Số lượng', c9: 0, c10: 5, c11: 'hồ sơ', c12: '' },
        { c0: 'K2', c1: 'KR', c2: 'M1', c5: 'Quyết định phê duyệt được ban hành', c6: me, c7: 1, c8: 'Có/không' },
      ],
    }, {
      name: 'Hướng dẫn',
      columns: [{ label: 'Cột', key: 'a' }, { label: 'Cách ghi', key: 'b' }],
      rows: [
        { a: 'Mã dòng', b: 'Mã tự đặt, không trùng (VD M1, M2, K1). Dùng để KR chỉ ra mục tiêu chứa nó và mục tiêu con chỉ ra mục tiêu cha.' },
        { a: 'Loại', b: 'Mục tiêu hoặc KR (kết quả then chốt).' },
        { a: 'Thuộc mục tiêu / mục tiêu cha', b: 'Với KR: mã dòng của mục tiêu. Với mục tiêu: mã dòng mục tiêu cha trong tệp, hoặc #<mã số> của mục tiêu đã có trên hệ thống; để trống nếu là mục tiêu gốc.' },
        { a: 'Cấp', b: 'Cấp Ban, Cấp phòng hoặc Cá nhân (mục tiêu).' },
        { a: 'Phòng', b: 'Tên phòng (bắt buộc với mục tiêu cấp phòng).' },
        { a: 'Người phụ trách', b: 'Tên đăng nhập hoặc họ tên đầy đủ; để trống thì là người nhập.' },
        { a: 'Kiểu chỉ số', b: 'Số lượng, Phần trăm hoặc Có/không (KR).' },
        { a: 'Hạn', b: 'Ngày dạng dd/mm/yyyy (KR, không bắt buộc).' },
        { a: 'Phạm vi xem', b: 'Công khai, Nội bộ phòng hoặc Hạn chế (mục tiêu).' },
      ],
    }]);
  });
  const norm = (v) => unaccent(String(v ?? '')).replace(/\s+/g, ' ').trim();
  function parseDate(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number' || /^\d{5}(\.\d+)?$/.test(String(v))) return excelSerialToYmd(Number(v));
    const s = String(v).trim();
    let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return 'invalid';
  }
  const numOrNull = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(String(v).replace(',', '.').replace('%', '')); return Number.isFinite(n) ? n : NaN; };
  r.post('/import', ah(async (req, res) => {
    const d = validate(req.body, { file_id: { type: 'int', required: true, label: 'Tệp Excel' }, period_id: { type: 'int', required: true, label: 'Kỳ mục tiêu' }, dry_run: { type: 'bool' } });
    const period = svc.getPeriod(d.period_id);
    if (!period) throw notFound('Không tìm thấy kỳ mục tiêu');
    if (period.status !== 'open' && !svc.canManage(req.user)) throw badRequest('Kỳ mục tiêu đã đóng');
    svc.assertUnlocked(period.id);
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', d.file_id);
    if (!f || f.uploaded_by !== req.user.id) throw notFound('Không tìm thấy tệp đã tải lên');
    let sheets;
    try { sheets = readXlsx(fs.readFileSync(files.absPath(f))); } catch (e) { throw badRequest('Không đọc được tệp Excel (.xlsx)'); }
    const rows = ((sheets[0] && sheets[0].rows) || []).slice(1).map((row, i) => ({ line: i + 2, c: Array.from({ length: 15 }, (_, k) => (row[k] === undefined ? '' : row[k])) }))
      .filter((x) => String(x.c[5] ?? '').trim());
    const users = db.all(`SELECT id, username, full_name, department_id FROM users WHERE deleted_at IS NULL AND status = 'active'`);
    const depts = db.all('SELECT id, name FROM departments WHERE deleted_at IS NULL');
    const findUser = (v) => {
      const s = norm(v); if (!s) return req.user.id;
      const byU = users.find((u) => norm(u.username) === s); if (byU) return byU.id;
      const byN = users.filter((u) => norm(u.full_name) === s); return byN.length === 1 ? byN[0].id : null;
    };
    const LV = { 'cap ban': 'org', ban: 'org', 'cap phong': 'dept', phong: 'dept', 'ca nhan': 'personal' };
    const KD = { 'so luong': 'number', 'phan tram': 'percent', 'co/khong': 'boolean', 'co khong': 'boolean', 'co-khong': 'boolean' };
    const VS = { 'cong khai': 'public', 'noi bo phong': 'dept', 'han che': 'private' };
    const errors = []; const goals = []; const krs = []; const codes = new Set();
    for (const { line, c } of rows) {
      const code = String(c[0] ?? '').trim(); const type = norm(c[1]);
      const err = (m) => errors.push(`Dòng ${line}: ${m}`);
      if (!code) { err('thiếu mã dòng'); continue; }
      if (codes.has(code)) { err(`mã dòng "${code}" bị trùng`); continue; }
      codes.add(code);
      const ownerId = findUser(c[6]);
      if (!ownerId) { err(`không xác định được người phụ trách "${c[6]}"`); continue; }
      const weight = numOrNull(c[7]); if (Number.isNaN(weight) || (weight !== null && (weight < 0 || weight > 1000))) { err('trọng số không hợp lệ'); continue; }
      const title = String(c[5]).trim().slice(0, 300);
      if (type === 'muc tieu') {
        const level = LV[norm(c[3])] || (norm(c[3]) ? null : 'personal');
        if (!level) { err(`cấp "${c[3]}" không hợp lệ`); continue; }
        let deptId = null;
        if (level === 'dept') { const dm = depts.find((x) => norm(x.name) === norm(c[4])); if (!dm) { err(`không tìm thấy phòng "${c[4]}"`); continue; } deptId = dm.id; }
        const vis = norm(c[14]) ? VS[norm(c[14])] : 'public';
        if (!vis) { err(`phạm vi xem "${c[14]}" không hợp lệ`); continue; }
        const parentRef = String(c[2] ?? '').trim();
        const scope = level === 'personal' ? { department_id: svc.deptOf(ownerId), owner_id: ownerId } : { department_id: deptId, owner_id: ownerId };
        if (!svc.canCreate(req.user, { level, ...scope })) { err(svc.createError(level).message); continue; }
        goals.push({ line, code, level, ...scope, title, weight: weight ?? 1, description: String(c[13] ?? '').trim() || null, visibility: vis, parentRef });
      } else if (type === 'kr') {
        const goalCode = String(c[2] ?? '').trim();
        if (!goalCode) { err('KR cần ghi mã dòng mục tiêu ở cột C'); continue; }
        const kind = norm(c[8]) ? KD[norm(c[8])] : 'number';
        if (!kind) { err(`kiểu chỉ số "${c[8]}" không hợp lệ`); continue; }
        const start = numOrNull(c[9]); const target = numOrNull(c[10]);
        if (Number.isNaN(start) || Number.isNaN(target)) { err('giá trị đầu, đích phải là số'); continue; }
        if (kind !== 'boolean' && target === null && kind !== 'percent') { err('KR số lượng cần giá trị đích'); continue; }
        if (kind !== 'boolean' && (target ?? 100) === (start ?? 0)) { err('giá trị đích phải khác giá trị đầu'); continue; }
        const due = parseDate(c[12]); if (due === 'invalid') { err('hạn không đúng định dạng ngày'); continue; }
        krs.push({ line, code, goalCode, title, owner_id: ownerId, weight: weight ?? 1, kind, start_value: kind === 'boolean' ? 0 : (start ?? 0), target_value: kind === 'boolean' ? 1 : (target ?? 100),
          unit: kind === 'percent' ? (String(c[11] || '%').trim() || '%') : (kind === 'boolean' ? null : String(c[11] ?? '').trim() || null), due_date: due });
      } else err(`loại "${c[1]}" không hợp lệ (Mục tiêu hoặc KR)`);
    }
    // Kiểm tra tham chiếu
    const goalCodes = new Set(goals.map((g) => g.code));
    for (const k of krs) if (!goalCodes.has(k.goalCode)) errors.push(`Dòng ${k.line}: không tìm thấy mục tiêu "${k.goalCode}" trong tệp`);
    for (const g of goals) {
      if (!g.parentRef) continue;
      if (g.parentRef.startsWith('#')) {
        // Như checkParent của luồng tạo thường: mục tiêu cha mà người nhập không được xem bị báo đúng như
        // "không tìm thấy" (không cho căn chỉnh vào, không dò được tồn tại); cha đã hủy cũng bị từ chối.
        const p = svc.getGoal(toInt(g.parentRef.slice(1)));
        if (!p || !svc.canView(req.user, p)) { errors.push(`Dòng ${g.line}: không tìm thấy mục tiêu cha ${g.parentRef}`); continue; }
        if (p.status === 'cancelled') { errors.push(`Dòng ${g.line}: mục tiêu cha ${g.parentRef} đã bị hủy`); continue; }
        if (S.LEVEL_RANK[p.level] > S.LEVEL_RANK[g.level]) errors.push(`Dòng ${g.line}: mục tiêu ${S.LEVEL[g.level].toLowerCase()} không thể căn chỉnh vào mục tiêu ${S.LEVEL[p.level].toLowerCase()}`);
      } else if (!goalCodes.has(g.parentRef)) errors.push(`Dòng ${g.line}: không tìm thấy mục tiêu cha "${g.parentRef}" trong tệp`);
      else {
        const p = goals.find((x) => x.code === g.parentRef);
        if (S.LEVEL_RANK[p.level] > S.LEVEL_RANK[g.level]) errors.push(`Dòng ${g.line}: mục tiêu ${S.LEVEL[g.level].toLowerCase()} không thể căn chỉnh vào mục tiêu ${S.LEVEL[p.level].toLowerCase()}`);
      }
    }
    if (!goals.length && !errors.length) errors.push('Tệp không có dòng mục tiêu nào');
    const preview = { goals: goals.length, krs: krs.length, errors, items: goals.slice(0, 100).map((g) => ({ code: g.code, level: g.level, title: g.title, owner: svc.nameOf(g.owner_id), krs: krs.filter((k) => k.goalCode === g.code).length })) };
    if (d.dry_run || errors.length) return res.json({ ok: !errors.length, dry_run: true, ...preview });
    // Ghi: theo thứ tự cấp để mục tiêu cha được tạo trước
    const t = T(); const idOf = new Map();
    db.tx(() => {
      const order = [...goals].sort((a, b) => S.LEVEL_RANK[a.level] - S.LEVEL_RANK[b.level]);
      let guard = 0;
      while (order.length && guard++ < 1000) {
        const i = order.findIndex((g) => !g.parentRef || g.parentRef.startsWith('#') || idOf.has(g.parentRef));
        if (i < 0) throw badRequest('Quan hệ mục tiêu cha – con bị vòng lặp');
        const g = order.splice(i, 1)[0];
        const parentId = g.parentRef ? (g.parentRef.startsWith('#') ? toInt(g.parentRef.slice(1)) : idOf.get(g.parentRef)) : null;
        const gid = db.insert('gl_goals', {
          period_id: period.id, parent_id: parentId, level: g.level, department_id: g.department_id, owner_id: g.owner_id, title: g.title, description: g.description,
          weight: g.weight, progress_mode: 'auto', progress: 0, status: 'active', visibility: g.visibility, checkin_freq: 'weekly', sort_order: 0,
          created_by: req.user.id, created_at: t, updated_at: t,
        });
        idOf.set(g.code, gid);
      }
      let so = 0;
      for (const k of krs) {
        const kid = db.insert('gl_key_results', {
          goal_id: idOf.get(k.goalCode), title: k.title, kind: k.kind, start_value: k.start_value, target_value: k.target_value, current_value: k.start_value,
          unit: k.unit, weight: k.weight, owner_id: k.owner_id, auto_tasks: 0, progress: 0, due_date: k.due_date, sort_order: ++so,
          created_by: req.user.id, created_at: t, updated_at: t,
        });
        svc.recalcKr(kid, { propagate: false });
      }
      for (const gid of idOf.values()) svc.recalcGoal(gid);
    });
    const others = [...new Set(goals.map((g) => g.owner_id).filter((x) => x !== req.user.id))];
    if (others.length) notify.send(others, { type: 'goal.assigned', title: `${req.user.full_name} nhập mục tiêu kỳ ${period.name} cho bạn`, link: `/goals?period=${period.id}&tab=mine`, actorId: req.user.id });
    audit.log(req, 'goal.import', 'goal_period', period.id, `Nhập ${goals.length} mục tiêu, ${krs.length} KR từ Excel vào kỳ ${period.name}`);
    res.json({ ok: true, dry_run: false, created_goals: goals.length, created_krs: krs.length });
  }));
}

module.exports = { buildGoalsExtRoutes, MIGRATION_SQL };
