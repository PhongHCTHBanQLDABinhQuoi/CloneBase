'use strict';
/**
 * Mở rộng module ĐÁNH GIÁ, XẾP LOẠI (đợt 3):
 *  1) So sánh kết quả giữa các kỳ (tháng, quý) cho cá nhân, phòng, toàn Ban; xu hướng; xuất Excel.
 *  2) Tổng hợp năm, xếp loại chất lượng năm (4 mức) và phiếu đánh giá năm (tự đánh giá → lãnh đạo trực tiếp nhận xét →
 *     Giám đốc phê duyệt). Căn cứ: Nghị định 90/2020/NĐ-CP (sửa đổi, bổ sung bởi Nghị định 48/2023/NĐ-CP) về đánh giá,
 *     xếp loại chất lượng viên chức; QĐ 09/QĐ-BQLDA-HCTH (Điều 3 khoản 5; Hướng dẫn Điều 8: kết quả quý là căn cứ đánh giá năm);
 *     HD 06-HD/BTCTU mục 7.5 (có quý Không hoàn thành nhiệm vụ thì không xếp loại Hoàn thành xuất sắc cả năm).
 *  3) Ma trận 9 ô: hiệu suất (điểm KPI kỳ chọn) × tiềm năng (lãnh đạo đánh giá 3 mức theo năm); xem theo phòng; lịch sử.
 * Ngưỡng, tỷ lệ, điều kiện đều cấu hình được (settings 'kpi.ext_config'), có giá trị mặc định và ghi chú căn cứ.
 * Danh mục sản phẩm công việc chuẩn (Phụ lục 4 HD 06): xem products.js.
 */
const C = require('./criteria');
const S = require('./scoring');
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today, sendCsv } = require('../../core/http');
const { buildXlsx } = require('../../lib/xlsx');

// ------------------------------------------------------------------ Cấu hình mặc định (có ghi chú căn cứ)
const DEFAULT_CONFIG = {
  annual: {
    thresholds: { HTXS: 90, HTT: 75, HT: 50 }, // QĐ 09 Điều 8 khoản 2 (áp dụng cho điểm bình quân năm)
    basis: 'quarters', // quarters: bình quân điểm các quý; months: bình quân điểm các tháng đã phê duyệt
    noHtxsIfQuarterKht: true, // HD 06-HD/BTCTU mục 7.5
    disciplineKht: true, // NĐ 90/2020 (sửa đổi bởi NĐ 48/2023): bị kỷ luật trong năm đánh giá → KHTNV
    htxsCapPercent: 20, // NĐ 90/2020 (sửa đổi NĐ 48/2023): HTXSNV không vượt quá 20% số HTTNV trở lên
    capBase: 'HTT_UP', // HTT_UP: tính trên số xếp loại HTTNV trở lên; HTT: chỉ số HTTNV
  },
  matrix: { perfHigh: 90, perfMid: 75 }, // hiệu suất: Cao ≥ 90 (HTXS), Trung bình 75 đến dưới 90 (HTT), Thấp dưới 75
  product: {
    weights: { progress: 30, result: 70 }, // HD 06 Phụ lục 4 cột 8
    progressByLate: [{ max: 0, pct: 100 }, { max: 3, pct: 80 }, { max: 5, pct: 60 }, { max: null, pct: 0 }], // cột 6
    resultLevels: [100, 80, 60, 0], // cột 7
    kpiMax: 70, generalMax: 30, // 30 tiêu chuẩn chung + 70 KPI
    bonusPerItemPct: 5, bonusCapPct: 10, bonusCapPoints: 7, // HD 06 mục 7.3
    thresholds: { HTXS: 90, HTT: 70, HT: 50 }, exceedMinPct: 30, lateMaxPctForHT: 20, // HD 06 chú thích 4, mục 7.2
    defaultStdPoints: 10, defaultDifficulty: 100,
  },
};
const CONFIG_NOTES = {
  'annual.thresholds': 'Khung điểm xếp loại năm áp dụng như khung điểm quý tại QĐ 09/QĐ-BQLDA-HCTH (Điều 8). Cần Phòng HCTH xác nhận khi có hướng dẫn mới.',
  'annual.basis': 'Điểm năm = bình quân điểm các quý (Hướng dẫn Điều 8: kết quả quý là căn cứ đánh giá năm); chưa có quý thì dùng bình quân các tháng đã phê duyệt.',
  'annual.noHtxsIfQuarterKht': 'HD 06-HD/BTCTU mục 7.5: có 01 quý xếp loại Không hoàn thành nhiệm vụ thì không xếp loại Hoàn thành xuất sắc nhiệm vụ cả năm.',
  'annual.disciplineKht': 'Nghị định 90/2020/NĐ-CP (sửa đổi, bổ sung bởi Nghị định 48/2023/NĐ-CP): viên chức bị kỷ luật trong năm đánh giá xếp loại Không hoàn thành nhiệm vụ (trừ trường hợp pháp luật có quy định khác).',
  'annual.htxsCapPercent': 'Nghị định 90/2020/NĐ-CP (sửa đổi bởi Nghị định 48/2023/NĐ-CP): số được xếp loại Hoàn thành xuất sắc nhiệm vụ không vượt quá tỷ lệ 20% số được xếp loại Hoàn thành tốt nhiệm vụ trở lên (làm tròn từ 0,5 lên 1). Hệ thống chỉ cảnh báo, không tự hạ bậc.',
  'matrix': 'Trục hiệu suất của ma trận 9 ô chia 3 mức theo điểm KPI kỳ chọn; trục tiềm năng do lãnh đạo đánh giá 3 mức theo năm (công cụ quản trị nhân sự nội bộ, không thay thế kết quả xếp loại).',
  'product': 'HD 06-HD/BTCTU ngày 12/8/2026 (Phụ lục 4): Điểm thực hiện = Điểm chuẩn × (30% Tiến độ + 70% Kết quả); KPI = B/A × 70; điểm thưởng 5%/việc, tối đa 10% (07 điểm).',
};

function deepMerge(base, over) {
  if (Array.isArray(base)) return Array.isArray(over) ? over : base;
  if (!base || typeof base !== 'object') return over === undefined ? base : over;
  const out = {};
  for (const k of Object.keys(base)) out[k] = deepMerge(base[k], over && typeof over === 'object' ? over[k] : undefined);
  return out;
}
const round2 = S.round2;
const avg = (arr) => (arr.length ? round2(arr.reduce((a, x) => a + Number(x), 0) / arr.length) : null);
/** Số người có điểm tối thiểu trong kỳ để người NGOÀI nhóm (không xem toàn bộ, không quản lý phòng/Ban đó) được thấy bình quân nhóm.
 *  Nhóm nhỏ hơn ⇒ biết điểm mình + bình quân là suy ngược được điểm/xếp loại đồng nghiệp. Khớp `MIN_GROUP` ở `kpi/annual.rs` (Rust). */
const MIN_GROUP = 5;
/** Che một điểm của chuỗi bình quân nhóm với người ngoài nhóm: luôn bỏ số người và phân bố xếp loại (giữ khoá, giá trị null);
 *  nhóm có dưới MIN_GROUP người có điểm ⇒ không trả bình quân (`value: null`, `suppressed: true`). */
function maskGroupPoint(p, n) {
  const out = { ...p, n: null, ranks: null };
  if (n < MIN_GROUP) { out.value = null; out.suppressed = true; }
  return out;
}
const RANK_ORDER = C.RANK_ORDER;
const rankLabel = (r) => (r && C.RANKS[r] ? C.RANKS[r].label : '');
const rankShort = (r) => (r && C.RANKS[r] ? C.RANKS[r].short : '');
function rankBy(score, th) {
  if (score === null || score === undefined || !Number.isFinite(Number(score))) return null;
  const s = Number(score);
  if (s >= th.HTXS) return 'HTXS';
  if (s >= th.HTT) return 'HTT';
  if (s >= th.HT) return 'HT';
  return 'KHT';
}

function sendXlsx(res, filename, sheets) {
  const buf = buildXlsx(sheets);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.send(buf);
}

const ANNUAL_STATUS = {
  draft: 'Chờ cá nhân tự đánh giá', self_submitted: 'Chờ lãnh đạo trực tiếp nhận xét', reviewed: 'Chờ Giám đốc phê duyệt', approved: 'Đã phê duyệt',
};
const POTENTIAL = { 1: 'Thấp', 2: 'Trung bình', 3: 'Cao' };
const PERF = { 1: 'Thấp', 2: 'Trung bình', 3: 'Cao' };
/** Tên 9 ô (tiềm năng, hiệu suất). */
const BOX = {
  '3-1': 'Tiềm năng cần khai thác', '3-2': 'Tiềm năng phát triển', '3-3': 'Nhân tố nổi bật',
  '2-1': 'Cần cải thiện', '2-2': 'Nòng cốt', '2-3': 'Hiệu suất cao',
  '1-1': 'Cần xem xét', '1-2': 'Ổn định', '1-3': 'Chuyên môn vững',
};
const BOX_HINT = {
  '3-3': 'Bồi dưỡng, quy hoạch, giao nhiệm vụ thử thách', '3-2': 'Kèm cặp, tạo cơ hội thể hiện', '3-1': 'Tìm nguyên nhân hiệu suất thấp, điều chỉnh công việc',
  '2-3': 'Ghi nhận, giao thêm trách nhiệm', '2-2': 'Duy trì, đào tạo nâng cao', '2-1': 'Kế hoạch cải thiện, theo dõi hằng tháng',
  '1-3': 'Phát huy chuyên môn, chuyển giao kinh nghiệm', '1-2': 'Duy trì, hướng dẫn thêm', '1-1': 'Xem xét bố trí lại, kế hoạch cải thiện cụ thể',
};

const MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS kpi_annual (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  year INTEGER NOT NULL, user_id INTEGER NOT NULL, department_id INTEGER, position_name TEXT, title TEXT, form_code TEXT, is_director INTEGER NOT NULL DEFAULT 0,
  quarters_json TEXT, months_json TEXT, score REAL, basis TEXT, computed_rank TEXT, base_rank TEXT, reasons_json TEXT, notes_json TEXT, computed_at TEXT,
  self_report TEXT, self_rank TEXT, self_submitted_at TEXT,
  leader_id INTEGER, leader_comment TEXT, leader_rank TEXT, leader_reviewed_at TEXT,
  final_rank TEXT, approver_id INTEGER, approved_at TEXT, approve_note TEXT,
  status TEXT NOT NULL DEFAULT 'draft', return_note TEXT, returned_by INTEGER, returned_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_kpi_annual_user ON kpi_annual(year, user_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_kpi_annual_year ON kpi_annual(year, status);
CREATE TABLE IF NOT EXISTS kpi_annual_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, annual_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_kpi_annual_hist ON kpi_annual_history(annual_id);
CREATE TABLE IF NOT EXISTS kpi_potential (
  id INTEGER PRIMARY KEY AUTOINCREMENT, year INTEGER NOT NULL, user_id INTEGER NOT NULL, level INTEGER NOT NULL, note TEXT,
  rated_by INTEGER, rated_at TEXT, created_at TEXT, updated_at TEXT, UNIQUE (year, user_id));
`;

function makeExt(ctx) {
  const { db, settings, rbac } = ctx;
  const svc = ctx.kpiService;
  const { PERM, J } = svc;

  function config() { return deepMerge(DEFAULT_CONFIG, settings.get('kpi.ext_config', null) || {}); }
  const ADMIN = { id: 0, perms: new Set(['*']), managedDeptIds: [] };
  const canManageX = (u) => svc.can(u, PERM.manage);
  const canApproveX = (u) => svc.can(u, PERM.approve);
  /** Phòng người dùng được xem tổng hợp: 'all' hoặc danh sách id. */
  function deptScope(u) {
    if (svc.canSeeAll(u)) return 'all';
    return u.managedDeptIds || [];
  }

  // ================================================================ So sánh giữa các kỳ
  /** Điểm tháng đã phê duyệt trong khoảng năm. */
  function monthRows(y1, y2) {
    return db.all(`SELECT e.user_id, e.department_id, e.official_score AS score, e.final_rank AS rank, p.id AS period_id, p.year, p.month
                   FROM kpi_evaluations e JOIN kpi_periods p ON p.id = e.period_id
                   WHERE p.kind = 'month' AND p.deleted_at IS NULL AND e.deleted_at IS NULL AND e.status = 'approved' AND p.year BETWEEN ? AND ?
                   ORDER BY p.year, p.month`, y1, y2);
  }
  function quarterList(y1, y2) {
    return db.all(`SELECT DISTINCT year, quarter FROM kpi_periods WHERE kind = 'month' AND deleted_at IS NULL AND year BETWEEN ? AND ? ORDER BY year, quarter`, y1, y2);
  }
  /** Kết quả quý của mọi người (ảnh chụp khi đã chốt; ngược lại tính trực tiếp từ các tháng đã phê duyệt). */
  function quarterResults(year, quarter) {
    return svc.quarterRows(year, quarter, ADMIN).rows.map((r) => ({ user_id: r.user_id, department_id: r.department_id, score: r.average, rank: r.rank, discipline: !!r.discipline }));
  }
  function trendOf(points) {
    const vals = points.map((p, i) => ({ i, v: p.value })).filter((x) => x.v !== null && x.v !== undefined);
    if (vals.length < 2) return { direction: 'none', label: 'Chưa đủ dữ liệu để xác định xu hướng', slope: null, delta: null, first: vals[0] ? vals[0].v : null, last: vals[0] ? vals[0].v : null };
    const n = vals.length; const mx = vals.reduce((a, x) => a + x.i, 0) / n; const my = vals.reduce((a, x) => a + x.v, 0) / n;
    const num = vals.reduce((a, x) => a + (x.i - mx) * (x.v - my), 0); const den = vals.reduce((a, x) => a + (x.i - mx) ** 2, 0) || 1;
    const slope = round2(num / den);
    const first = vals[0].v; const last = vals[n - 1].v; const delta = round2(last - first);
    const direction = Math.abs(slope) < 0.5 ? 'flat' : slope > 0 ? 'up' : 'down';
    const label = direction === 'flat' ? 'Ổn định' : direction === 'up' ? 'Tăng' : 'Giảm';
    return { direction, label: `${label} (bình quân ${slope > 0 ? '+' : ''}${S.fmtNum(slope)} điểm mỗi kỳ; từ ${S.fmtNum(first)} đến ${S.fmtNum(last)})`, slope, delta, first, last };
  }
  function compare(user, q) {
    const scope = ['user', 'dept', 'org'].includes(q.scope) ? q.scope : 'user';
    const kind = q.kind === 'quarter' ? 'quarter' : 'month';
    const cy = Number(today().slice(0, 4));
    let y2 = toInt(q.to_year) || cy; let y1 = toInt(q.from_year) || y2;
    if (y1 > y2) [y1, y2] = [y2, y1];
    if (y1 < 2020 || y2 > 2100 || y2 - y1 > 5) throw badRequest('Khoảng năm không hợp lệ (tối đa 06 năm)');
    const ds = deptScope(user);
    let subjectId = null; let subjectLabel = '';
    if (scope === 'user') {
      subjectId = toInt(q.user_id) || user.id;
      if (subjectId !== user.id && ds !== 'all' && !rbac.manages(user, subjectId)) throw forbidden('Bạn chỉ xem được kết quả của mình hoặc nhân sự do mình quản lý');
      subjectLabel = svc.nameOf(subjectId) || `#${subjectId}`;
    } else if (scope === 'dept') {
      subjectId = toInt(q.dept_id) || user.department_id;
      if (!subjectId) throw badRequest('Cần chọn phòng');
      if (ds !== 'all' && !ds.includes(subjectId)) throw forbidden('Bạn chỉ xem được tổng hợp của phòng mình phụ trách');
      subjectLabel = db.value('SELECT name FROM departments WHERE id = ?', subjectId) || `Phòng #${subjectId}`;
    } else {
      if (ds !== 'all') throw forbidden('Chỉ lãnh đạo Ban, Phòng HCTH xem được tổng hợp toàn Ban');
      subjectLabel = 'Toàn Ban';
    }
    // Dữ liệu theo kỳ
    const periods = [];
    if (kind === 'month') {
      const rows = monthRows(y1, y2);
      const keys = db.all(`SELECT id, year, month FROM kpi_periods WHERE kind = 'month' AND deleted_at IS NULL AND year BETWEEN ? AND ? ORDER BY year, month`, y1, y2);
      for (const k of keys) periods.push({ key: `${k.year}-${S.pad(k.month)}`, label: `T${S.pad(k.month)}/${k.year}`, long: `Tháng ${S.pad(k.month)}/${k.year}`, rows: rows.filter((r) => r.period_id === k.id) });
    } else {
      for (const k of quarterList(y1, y2)) periods.push({ key: `${k.year}-Q${k.quarter}`, label: `Q${S.ROMAN[k.quarter]}/${k.year}`, long: `Quý ${S.ROMAN[k.quarter]}/${k.year}`, rows: quarterResults(k.year, k.quarter).filter((r) => r.score !== null) });
    }
    const userDept = scope === 'user' ? db.value('SELECT department_id FROM users WHERE id = ?', subjectId) : null;
    const pick = (rows, which) => {
      if (which === 'user') return rows.filter((r) => r.user_id === subjectId);
      if (which === 'dept') return rows.filter((r) => r.department_id === (scope === 'dept' ? subjectId : userDept));
      return rows;
    };
    // Chuỗi bình quân của nhóm mà người gọi không xem toàn bộ và không quản lý (phòng của đối tượng / toàn Ban) ⇒ che (xem maskGroupPoint).
    const deptMasked = ds !== 'all' && !ds.includes(scope === 'dept' ? subjectId : userDept);
    const mk = (which, label) => {
      const masked = which === 'dept' ? deptMasked : which === 'org' ? ds !== 'all' : false;
      return {
        key: which, label,
        points: periods.map((p) => {
          const rs = pick(p.rows, which).filter((r) => r.score !== null && r.score !== undefined);
          const ranks = { HTXS: 0, HTT: 0, HT: 0, KHT: 0 };
          for (const r of rs) if (ranks[r.rank] !== undefined) ranks[r.rank]++;
          const pt = { key: p.key, label: p.label, value: rs.length ? avg(rs.map((r) => r.score)) : null, n: rs.length, ranks, rank: which === 'user' && rs[0] ? rs[0].rank : null };
          return masked ? maskGroupPoint(pt, rs.length) : pt;
        }),
      };
    };
    const series = [];
    if (scope === 'user') {
      series.push(mk('user', subjectLabel));
      if (userDept) series.push(mk('dept', `Bình quân ${db.value('SELECT name FROM departments WHERE id = ?', userDept) || 'phòng'}`));
      series.push(mk('org', 'Bình quân toàn Ban'));
    } else if (scope === 'dept') {
      series.push(mk('dept', subjectLabel));
      series.push(mk('org', 'Bình quân toàn Ban'));
    } else series.push(mk('org', 'Toàn Ban'));
    const main = series[0];
    main.points.forEach((p, i) => {
      const prev = main.points.slice(0, i).reverse().find((x) => x.value !== null);
      p.delta = p.value !== null && prev ? round2(p.value - prev.value) : null;
    });
    // Bảng theo người (phòng / toàn Ban)
    let members = null;
    if (scope !== 'user') {
      const byUser = new Map();
      periods.forEach((p, idx) => {
        for (const r of pick(p.rows, scope === 'dept' ? 'dept' : 'org')) {
          if (!byUser.has(r.user_id)) byUser.set(r.user_id, { user_id: r.user_id, full_name: svc.nameOf(r.user_id), values: periods.map(() => null), ranks: periods.map(() => null) });
          const x = byUser.get(r.user_id); x.values[idx] = r.score; x.ranks[idx] = r.rank;
        }
      });
      members = [...byUser.values()].map((m) => ({ ...m, average: avg(m.values.filter((v) => v !== null)), trend: trendOf(m.values.map((v) => ({ value: v }))).direction }))
        .sort((a, b) => (b.average ?? -1) - (a.average ?? -1));
    }
    return { scope, kind, from_year: y1, to_year: y2, subject: { id: subjectId, label: subjectLabel }, periods: periods.map((p) => ({ key: p.key, label: p.label, long: p.long })), series, trend: trendOf(main.points), members };
  }

  // ================================================================ Tổng hợp năm
  function computeYear(year) {
    const cfg = config().annual;
    const map = new Map();
    const ent = (uid) => { if (!map.has(uid)) map.set(uid, { quarters: {}, months: {}, discipline: false, department_id: null }); return map.get(uid); };
    for (let q = 1; q <= 4; q++) {
      const data = svc.quarterRows(year, q, ADMIN);
      const qp = data.quarterPeriod;
      const st = qp ? (qp.approved_at ? 'approved' : qp.closed_at ? 'closed' : 'live') : 'live';
      for (const r of data.rows) {
        const e = ent(r.user_id);
        e.quarters[q] = { quarter: q, score: r.average, rank: r.rank, status: st, discipline: !!r.discipline, demoted: !!r.demoted };
        e.department_id = e.department_id || r.department_id;
      }
    }
    for (const r of monthRows(year, year)) { const e = ent(r.user_id); e.months[r.month] = { month: r.month, score: r.score, rank: r.rank }; e.department_id = e.department_id || r.department_id; }
    for (const r of db.all(`SELECT user_id, COUNT(*) AS n FROM kpi_violations WHERE deleted_at IS NULL AND excused = 0 AND discipline = 1 AND date BETWEEN ? AND ? GROUP BY user_id`, `${year}-01-01`, `${year}-12-31`)) ent(r.user_id).discipline = r.n > 0;
    for (const [, e] of map) {
      const qs = Object.values(e.quarters).filter((x) => x.score !== null && x.score !== undefined);
      const ms = Object.values(e.months).filter((x) => x.score !== null && x.score !== undefined);
      let score = null; let basis = null;
      if (cfg.basis !== 'months' && qs.length) { score = avg(qs.map((x) => x.score)); basis = 'quarters'; } else if (ms.length) { score = avg(ms.map((x) => x.score)); basis = 'months'; } else if (qs.length) { score = avg(qs.map((x) => x.score)); basis = 'quarters'; }
      const baseRank = rankBy(score, cfg.thresholds);
      let rank = baseRank; const reasons = []; const notes = [];
      if (rank) {
        if (cfg.disciplineKht && (e.discipline || qs.some((x) => x.discipline))) {
          if (rank !== 'KHT') reasons.push('Bị kỷ luật trong năm đánh giá: xếp loại Không hoàn thành nhiệm vụ (Nghị định 90/2020/NĐ-CP, sửa đổi bởi Nghị định 48/2023/NĐ-CP)');
          rank = 'KHT';
        } else if (cfg.noHtxsIfQuarterKht && rank === 'HTXS' && qs.some((x) => x.rank === 'KHT')) {
          reasons.push('Có quý xếp loại Không hoàn thành nhiệm vụ: không xếp loại Hoàn thành xuất sắc nhiệm vụ cả năm (HD 06-HD/BTCTU mục 7.5)');
          rank = 'HTT';
        }
      }
      if (qs.length && qs.length < 4) notes.push(`Có ${qs.length}/4 quý có kết quả; điểm năm tính trên số quý có kết quả`);
      if (!qs.length && ms.length) notes.push(`Chưa có kết quả quý; tạm tính bình quân ${ms.length} tháng đã phê duyệt`);
      if (qs.filter((x) => x.rank === 'KHT').length >= 2) notes.push('Có từ 02 quý trở lên xếp loại Không hoàn thành nhiệm vụ (HD 06-HD/BTCTU mục 7.5)');
      if (qs.some((x) => x.status !== 'approved')) notes.push('Có quý chưa được Giám đốc phê duyệt kết quả');
      if (!score && score !== 0) notes.push('Chưa có kết quả đánh giá tháng, quý được phê duyệt trong năm');
      Object.assign(e, { score, basis, baseRank, rank, reasons, notes });
    }
    return map;
  }
  const getAnnual = (id) => db.get(`SELECT a.*, u.full_name, d.name AS department_name FROM kpi_annual a JOIN users u ON u.id = a.user_id
                                     LEFT JOIN departments d ON d.id = a.department_id WHERE a.id = ? AND a.deleted_at IS NULL`, id);
  function ahist(id, uid, action, text) { db.run('INSERT INTO kpi_annual_history (annual_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)', id, uid, action, String(text || '').slice(0, 2000), now()); }
  function applyComputed(row, c) {
    const upd = {
      quarters_json: JSON.stringify(Object.values(c ? c.quarters : {})), months_json: JSON.stringify(Object.values(c ? c.months : {})),
      score: c ? c.score : null, basis: c ? c.basis : null, base_rank: c ? c.baseRank : null, computed_rank: c ? c.rank : null,
      reasons_json: JSON.stringify(c ? c.reasons : []), notes_json: JSON.stringify(c ? c.notes : ['Chưa có kết quả đánh giá trong năm']), computed_at: now(),
    };
    db.update('kpi_annual', row.id, upd);
  }
  function generateYear(year, actorId) {
    const map = computeYear(year);
    const t = now(); const dId = svc.directorId();
    let created = 0;
    db.tx(() => {
      for (const u of svc.activeUsers()) {
        if (db.get('SELECT id FROM kpi_annual WHERE year = ? AND user_id = ? AND deleted_at IS NULL', year, u.id)) continue;
        const id = db.insert('kpi_annual', {
          year, user_id: u.id, department_id: u.department_id || null, position_name: u.position_name || null, title: u.title || null,
          form_code: C.formCodeFor(u), is_director: dId === u.id ? 1 : 0, status: 'draft', created_by: actorId, created_at: t, updated_at: t,
        });
        applyComputed({ id }, map.get(u.id));
        ahist(id, actorId, 'create', 'lập phiếu đánh giá năm');
        created++;
      }
    });
    return created;
  }
  function recomputeYear(year) {
    const map = computeYear(year);
    let n = 0;
    db.tx(() => {
      for (const row of db.all(`SELECT id, user_id FROM kpi_annual WHERE year = ? AND deleted_at IS NULL AND status <> 'approved'`, year)) { applyComputed(row, map.get(row.user_id)); n++; }
    });
    return n;
  }
  const leaderIdsOf = (row) => svc.deptReviewerIds({ user_id: row.user_id, department_id: row.department_id, is_director: row.is_director ? 1 : 0 });
  function canViewAnnual(u, row) {
    if (!row) return false;
    return row.user_id === u.id || svc.canSeeAll(u) || rbac.manages(u, row.user_id) || leaderIdsOf(row).includes(u.id);
  }
  function annualActions(u, row) {
    const owner = row.user_id === u.id;
    const isLeader = !owner && !row.is_director && (leaderIdsOf(row).includes(u.id) || (rbac.manages(u, row.user_id) && !rbac.isAdmin(u)) || rbac.isAdmin(u));
    const approver = !owner && (row.is_director ? canManageX(u) : canApproveX(u));
    const a = {
      self: owner && row.status === 'draft',
      review: isLeader && row.status === 'self_submitted',
      approve: approver && (row.status === 'reviewed' || (row.is_director && row.status === 'self_submitted')),
      revoke: approver && row.status === 'approved',
    };
    a.return = (row.status === 'self_submitted' && (isLeader || approver)) || (row.status === 'reviewed' && approver);
    a.role = { owner, leader: isLeader, approver };
    return a;
  }
  function annualPayload(row) {
    return {
      ...row, quarters: J(row.quarters_json, []), months: J(row.months_json, []), reasons: J(row.reasons_json, []), notes: J(row.notes_json, []),
      quarters_json: undefined, months_json: undefined, reasons_json: undefined, notes_json: undefined,
      proposed_rank: row.final_rank || row.leader_rank || row.computed_rank || null,
    };
  }
  function annualList(u, year, q = {}) {
    let rows = db.all(`SELECT a.*, u.full_name, u.sort_order, d.name AS department_name, d.sort_order AS dept_sort FROM kpi_annual a JOIN users u ON u.id = a.user_id
                       LEFT JOIN departments d ON d.id = a.department_id WHERE a.year = ? AND a.deleted_at IS NULL
                       ORDER BY COALESCE(d.sort_order, 99), u.sort_order, u.full_name`, year);
    const ds = deptScope(u);
    if (ds !== 'all') rows = rows.filter((r) => r.user_id === u.id || ds.includes(r.department_id) || leaderIdsOf(r).includes(u.id));
    if (q.dept_id) rows = rows.filter((r) => r.department_id === toInt(q.dept_id));
    if (q.status && ANNUAL_STATUS[q.status]) rows = rows.filter((r) => r.status === q.status);
    return rows.map(annualPayload);
  }
  function capInfo(rows) {
    const cfg = config().annual;
    const rk = (r) => r.final_rank || r.leader_rank || r.computed_rank;
    const htxs = rows.filter((r) => rk(r) === 'HTXS' && !r.is_director).length;
    const base = rows.filter((r) => !r.is_director && (cfg.capBase === 'HTT' ? rk(r) === 'HTT' : ['HTXS', 'HTT'].includes(rk(r)))).length;
    const cap = Math.round((cfg.htxsCapPercent / 100) * base);
    return { htxs, base, cap, percent: cfg.htxsCapPercent, exceeded: htxs > cap, basis: cfg.capBase };
  }

  // ================================================================ Ma trận 9 ô
  function perfBand(score) {
    const m = config().matrix;
    if (score === null || score === undefined) return null;
    return score >= m.perfHigh ? 3 : score >= m.perfMid ? 2 : 1;
  }
  /** Danh sách kỳ có dữ liệu để chọn. */
  function matrixPeriods() {
    const out = [];
    const years = db.all(`SELECT DISTINCT year FROM kpi_periods WHERE kind = 'month' AND deleted_at IS NULL ORDER BY year DESC`).map((r) => r.year);
    for (const y of years) {
      out.push({ value: `y:${y}`, label: `Năm ${y}`, year: y });
      for (const q of db.all(`SELECT DISTINCT quarter FROM kpi_periods WHERE kind = 'month' AND deleted_at IS NULL AND year = ? ORDER BY quarter DESC`, y)) out.push({ value: `q:${y}-${q.quarter}`, label: `Quý ${S.ROMAN[q.quarter]}/${y}`, year: y });
      for (const p of db.all(`SELECT id, month FROM kpi_periods WHERE kind = 'month' AND deleted_at IS NULL AND year = ? ORDER BY month DESC`, y)) out.push({ value: `m:${p.id}`, label: `Tháng ${S.pad(p.month)}/${y}`, year: y });
    }
    return out;
  }
  function scoresFor(period) {
    const m = /^(y|q|m):(\d{4})?-?(\d+)?$/.exec(String(period || ''));
    const map = new Map();
    if (!m) return { map, label: '', year: null };
    if (m[1] === 'y') {
      const year = Number(m[2] || m[3]);
      for (const [uid, e] of computeYear(year)) if (e.score !== null) map.set(uid, { score: e.score, rank: e.rank });
      // Năm đã phê duyệt: dùng xếp loại cuối cùng
      for (const a of db.all(`SELECT user_id, score, final_rank FROM kpi_annual WHERE year = ? AND deleted_at IS NULL AND status = 'approved'`, year)) if (a.score !== null) map.set(a.user_id, { score: a.score, rank: a.final_rank });
      return { map, label: `Năm ${year}`, year };
    }
    if (m[1] === 'q') {
      const year = Number(m[2]); const q = Number(m[3]);
      if (!(q >= 1 && q <= 4)) return { map, label: '', year: null };
      for (const r of quarterResults(year, q)) if (r.score !== null) map.set(r.user_id, { score: r.score, rank: r.rank });
      return { map, label: `Quý ${S.ROMAN[q]}/${year}`, year };
    }
    const pid = Number(m[3] || m[2]);
    const p = svc.getPeriod(pid);
    if (!p || p.kind !== 'month') return { map, label: '', year: null };
    for (const r of db.all(`SELECT user_id, official_score, final_rank FROM kpi_evaluations WHERE period_id = ? AND deleted_at IS NULL AND status = 'approved'`, p.id)) map.set(r.user_id, { score: r.official_score, rank: r.final_rank });
    return { map, label: p.name, year: p.year };
  }
  function canRatePotential(u, uid) {
    if (!u || u.id === uid) return false;
    return canApproveX(u) || canManageX(u) || rbac.manages(u, uid);
  }

  /** Việc cần xử lý về phiếu đánh giá năm (trang Tổng quan). */
  function annualInbox(u) {
    const out = [];
    for (const row of db.all(`SELECT a.*, u.full_name FROM kpi_annual a JOIN users u ON u.id = a.user_id WHERE a.deleted_at IS NULL AND a.status <> 'approved'`)) {
      const a = annualActions(u, row);
      if (a.self) out.push({ kind: 'self', title: `Tự đánh giá, xếp loại năm ${row.year}`, subtitle: row.return_note ? `Bị trả lại: ${row.return_note}` : 'Chưa nộp phiếu tự đánh giá năm', link: `/kpi/annual/${row.id}`, badge: 'Đánh giá năm', badgeColor: 'orange' });
      else if (a.review) out.push({ kind: 'review', title: `Nhận xét phiếu đánh giá năm ${row.year}: ${row.full_name}`, subtitle: 'Lãnh đạo trực tiếp nhận xét, đề xuất xếp loại', link: `/kpi/annual/${row.id}`, badge: 'Đánh giá năm', badgeColor: 'blue' });
      else if (a.approve) out.push({ kind: 'approve', title: `Phê duyệt xếp loại năm ${row.year}: ${row.full_name}`, subtitle: rankLabel(row.leader_rank || row.computed_rank), link: `/kpi/annual/${row.id}`, badge: 'Đánh giá năm', badgeColor: 'violet' });
    }
    return out;
  }

  return {
    annualInbox, config, compare, computeYear, getAnnual, ahist, applyComputed, generateYear, recomputeYear, canViewAnnual, annualActions, annualPayload, annualList, capInfo,
    leaderIdsOf, perfBand, matrixPeriods, scoresFor, canRatePotential, deptScope, quarterResults, monthRows, canManageX, canApproveX,
  };
}

// ==================================================================== ROUTES
function buildExtRoutes(r, ctx) {
  const { db, audit, notify, settings, rbac } = ctx;
  const svc = ctx.kpiService;
  const x = makeExt(ctx);
  ctx.kpiExt = x;
  const { PERM } = svc;
  const need = (...p) => ctx.auth.requirePerm(...p);
  r.param('annualId', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));

  // ---------------------------------------------------------------- Cấu hình
  r.get('/ext/meta', (req, res) => {
    const u = req.user;
    res.json({
      config: x.config(), defaults: DEFAULT_CONFIG, notes: CONFIG_NOTES, annualStatus: ANNUAL_STATUS, potential: POTENTIAL, perf: PERF, boxes: BOX, boxHints: BOX_HINT,
      perms: {
        manage: svc.can(u, PERM.manage), approve: svc.can(u, PERM.approve), viewAll: svc.canSeeAll(u), managedDeptIds: u.managedDeptIds || [],
        matrix: svc.canSeeAll(u) || (u.managedDeptIds || []).length > 0 || svc.can(u, PERM.approve), admin: rbac.isAdmin(u),
      },
    });
  });
  r.put('/ext/config', need(PERM.manage), ah(async (req, res) => {
    const body = req.body || {};
    const cur = x.config();
    const num = (v, lo, hi, label) => { const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi) throw badRequest(`${label} phải từ ${lo} đến ${hi}`); return n; };
    const next = JSON.parse(JSON.stringify(cur));
    if (body.annual) {
      const a = body.annual;
      if (a.thresholds) {
        const t = { HTXS: num(a.thresholds.HTXS, 0, 100, 'Ngưỡng HTXSNV'), HTT: num(a.thresholds.HTT, 0, 100, 'Ngưỡng HTTNV'), HT: num(a.thresholds.HT, 0, 100, 'Ngưỡng HTNV') };
        if (!(t.HTXS > t.HTT && t.HTT > t.HT)) throw badRequest('Ngưỡng phải giảm dần: HTXSNV > HTTNV > HTNV');
        next.annual.thresholds = t;
      }
      if (a.basis !== undefined) { if (!['quarters', 'months'].includes(a.basis)) throw badRequest('Cách tính điểm năm không hợp lệ'); next.annual.basis = a.basis; }
      if (a.noHtxsIfQuarterKht !== undefined) next.annual.noHtxsIfQuarterKht = !!a.noHtxsIfQuarterKht;
      if (a.disciplineKht !== undefined) next.annual.disciplineKht = !!a.disciplineKht;
      if (a.htxsCapPercent !== undefined) next.annual.htxsCapPercent = num(a.htxsCapPercent, 0, 100, 'Tỷ lệ tối đa HTXSNV');
      if (a.capBase !== undefined) { if (!['HTT_UP', 'HTT'].includes(a.capBase)) throw badRequest('Cơ sở tính tỷ lệ không hợp lệ'); next.annual.capBase = a.capBase; }
    }
    if (body.matrix) {
      const hi = num(body.matrix.perfHigh, 0, 100, 'Ngưỡng hiệu suất cao'); const mid = num(body.matrix.perfMid, 0, 100, 'Ngưỡng hiệu suất trung bình');
      if (!(hi > mid)) throw badRequest('Ngưỡng hiệu suất cao phải lớn hơn ngưỡng trung bình');
      next.matrix = { perfHigh: hi, perfMid: mid };
    }
    if (body.product) {
      const p = body.product;
      if (p.weights) {
        const w = { progress: num(p.weights.progress, 0, 100, 'Tỷ trọng tiến độ'), result: num(p.weights.result, 0, 100, 'Tỷ trọng kết quả') };
        if (w.progress + w.result !== 100) throw badRequest('Tỷ trọng tiến độ và kết quả phải có tổng 100%');
        next.product.weights = w;
      }
      if (Array.isArray(p.progressByLate)) {
        const list = p.progressByLate.map((it, i) => ({ max: it.max === null || it.max === '' || it.max === undefined ? null : num(it.max, 0, 365, `Số ngày chậm (mức ${i + 1})`), pct: num(it.pct, 0, 100, `Tỷ lệ tiến độ (mức ${i + 1})`) }));
        if (!list.length || list[list.length - 1].max !== null) throw badRequest('Mức cuối của bảng tiến độ phải để trống số ngày (chậm trên các mức trước)');
        next.product.progressByLate = list;
      }
      for (const [k, lo, hi, label] of [['kpiMax', 1, 100, 'Điểm KPI tối đa'], ['generalMax', 0, 100, 'Điểm tiêu chuẩn chung tối đa'], ['bonusPerItemPct', 0, 100, 'Điểm thưởng mỗi việc (%)'],
        ['bonusCapPct', 0, 100, 'Trần điểm thưởng (%)'], ['bonusCapPoints', 0, 100, 'Trần điểm thưởng (điểm)'], ['exceedMinPct', 0, 100, 'Tỷ lệ vượt mức tối thiểu'],
        ['lateMaxPctForHT', 0, 100, 'Tỷ lệ chậm tiến độ tối đa (HTNV)'], ['defaultStdPoints', 0, 1000, 'Điểm chuẩn mặc định'], ['defaultDifficulty', 1, 1000, 'Hệ số độ khó mặc định (%)']]) {
        if (p[k] !== undefined) next.product[k] = num(p[k], lo, hi, label);
      }
      if (p.thresholds) {
        const t = { HTXS: num(p.thresholds.HTXS, 0, 100, 'Ngưỡng HTXSNV'), HTT: num(p.thresholds.HTT, 0, 100, 'Ngưỡng HTTNV'), HT: num(p.thresholds.HT, 0, 100, 'Ngưỡng HTNV') };
        if (!(t.HTXS > t.HTT && t.HTT > t.HT)) throw badRequest('Ngưỡng phải giảm dần: HTXSNV > HTTNV > HTNV');
        next.product.thresholds = t;
      }
    }
    settings.set('kpi.ext_config', next, req.user.id);
    audit.log(req, 'kpi.ext_config', 'kpi', null, 'Cập nhật cấu hình đánh giá năm, ma trận 9 ô, quy đổi sản phẩm công việc', next);
    res.json({ ok: true, config: next });
  }));

  // ---------------------------------------------------------------- 1. So sánh giữa các kỳ
  r.get('/compare', (req, res) => {
    const d = x.compare(req.user, req.query);
    if (req.query.format === 'xlsx' || req.query.format === 'csv') {
      const main = d.series[0];
      const cols = [{ label: 'Kỳ', key: 'label', type: 'text' }, { label: `Điểm ${main.label}`, key: 'value' }, { label: 'Thay đổi so với kỳ trước', key: 'delta' }];
      if (d.scope !== 'user') cols.push({ label: 'Số người', key: 'n' });
      else cols.push({ label: 'Xếp loại', value: (p) => rankLabel(p.rank) });
      d.series.slice(1).forEach((s, i) => cols.push({ label: s.label, value: (p) => (d.series[i + 1].points.find((z) => z.key === p.key) || {}).value ?? '' }));
      if (d.scope !== 'user') for (const rk of ['HTXS', 'HTT', 'HT', 'KHT']) cols.push({ label: `Số ${rankShort(rk)}`, value: (p) => p.ranks[rk] });
      const sheets = [{ name: 'Theo kỳ', columns: cols, rows: main.points }];
      if (d.members) {
        sheets.push({
          name: 'Theo người',
          columns: [{ label: 'STT', value: (m) => d.members.indexOf(m) + 1 }, { label: 'Họ và tên', key: 'full_name' },
            ...d.periods.map((p, i) => ({ label: p.label, value: (m) => m.values[i] ?? '' })), { label: 'Bình quân', key: 'average' },
            { label: 'Xu hướng', value: (m) => ({ up: 'Tăng', down: 'Giảm', flat: 'Ổn định' }[m.trend] || '') }],
          rows: d.members,
        });
      }
      audit.log(req, 'kpi.compare.export', 'kpi', null, `Xuất so sánh kết quả ${d.subject.label} (${d.kind === 'month' ? 'theo tháng' : 'theo quý'}, ${d.from_year}–${d.to_year})`);
      return sendXlsx(res, `so-sanh-ket-qua-${d.scope}-${d.from_year}-${d.to_year}.xlsx`, sheets);
    }
    res.json(d);
  });

  // ---------------------------------------------------------------- 2. Đánh giá, xếp loại năm
  const yearOf = (v) => { const y = toInt(v) || Number(today().slice(0, 4)); if (y < 2020 || y > 2100) throw badRequest('Năm không hợp lệ'); return y; };
  r.get('/annual', (req, res) => {
    const year = yearOf(req.query.year);
    const rows = x.annualList(req.user, year, req.query).map((r0) => ({ ...r0, actions: x.annualActions(req.user, r0) }));
    const all = db.all('SELECT final_rank, leader_rank, computed_rank, is_director FROM kpi_annual WHERE year = ? AND deleted_at IS NULL', year);
    const counts = { HTXS: 0, HTT: 0, HT: 0, KHT: 0, none: 0 };
    for (const r0 of rows) { const rk = r0.final_rank || r0.leader_rank || r0.computed_rank; if (counts[rk] !== undefined) counts[rk]++; else counts.none++; }
    res.json({
      year, rows, counts, cap: svc.canSeeAll(req.user) ? x.capInfo(all) : null,
      total: all.length, generated: all.length > 0, statuses: ANNUAL_STATUS,
      can: { generate: x.canManageX(req.user), recompute: x.canManageX(req.user), bulkApprove: x.canApproveX(req.user), export: svc.canSeeAll(req.user) || (req.user.managedDeptIds || []).length > 0 },
      mine: db.get('SELECT id, status FROM kpi_annual WHERE year = ? AND user_id = ? AND deleted_at IS NULL', year, req.user.id) || null,
    });
  });
  r.post('/annual/generate', need(PERM.manage), ah(async (req, res) => {
    const year = yearOf((req.body || {}).year);
    const created = x.generateYear(year, req.user.id);
    const updated = x.recomputeYear(year);
    if (created) {
      const ids = db.all(`SELECT user_id FROM kpi_annual WHERE year = ? AND deleted_at IS NULL AND status = 'draft'`, year).map((r0) => r0.user_id);
      notify.send(ids, { type: 'kpi.annual', title: `Tự đánh giá, xếp loại chất lượng năm ${year}`, body: 'Đề nghị viết báo cáo tự đánh giá kết quả công tác năm và tự xếp loại trên phiếu đánh giá năm.', link: `/kpi/annual?year=${year}&mine=1`, actorId: req.user.id });
    }
    audit.log(req, 'kpi.annual.generate', 'kpi', null, `Lập phiếu đánh giá năm ${year}: tạo ${created}, tính lại ${updated}`);
    res.json({ created, updated });
  }));
  r.post('/annual/recompute', need(PERM.manage), ah(async (req, res) => {
    const year = yearOf((req.body || {}).year);
    const n = x.recomputeYear(year);
    audit.log(req, 'kpi.annual.recompute', 'kpi', null, `Tính lại điểm năm ${year} (${n} phiếu)`);
    res.json({ updated: n });
  }));
  r.post('/annual/bulk-approve', need(PERM.approve), ah(async (req, res) => {
    const year = yearOf((req.body || {}).year);
    const ids = Array.isArray((req.body || {}).ids) ? req.body.ids.map(Number).filter(Number.isInteger) : null;
    const t = now(); let n = 0; const skipped = [];
    db.tx(() => {
      for (const row of db.all(`SELECT * FROM kpi_annual WHERE year = ? AND deleted_at IS NULL AND status = 'reviewed'`, year)) {
        if (ids && !ids.includes(row.id)) continue;
        const a = x.annualActions(req.user, row);
        if (!a.approve) { skipped.push(row.id); continue; }
        const rank = row.leader_rank || row.computed_rank;
        if (!rank) { skipped.push(row.id); continue; }
        db.update('kpi_annual', row.id, { status: 'approved', final_rank: rank, approver_id: req.user.id, approved_at: t, updated_at: t });
        x.ahist(row.id, req.user.id, 'approve', `phê duyệt xếp loại năm: ${rankLabel(rank)}`);
        notify.send([row.user_id], { type: 'kpi.annual', title: `Kết quả xếp loại chất lượng năm ${year}: ${rankLabel(rank)}`, link: `/kpi/annual/${row.id}`, actorId: req.user.id });
        n++;
      }
    });
    audit.log(req, 'kpi.annual.bulk_approve', 'kpi', null, `Phê duyệt hàng loạt xếp loại năm ${year}: ${n} phiếu`);
    res.json({ approved: n, skipped: skipped.length });
  }));
  r.get('/annual/export', (req, res) => {
    const year = yearOf(req.query.year);
    if (!svc.canSeeAll(req.user) && !(req.user.managedDeptIds || []).length) throw forbidden();
    const rows = x.annualList(req.user, year, req.query).map((r0, i) => ({ ...r0, stt: i + 1 }));
    const qScore = (r0, q) => { const it = (r0.quarters || []).find((k) => k.quarter === q); return it && it.score !== null ? it.score : ''; };
    sendCsv(res, `danh-sach-xep-loai-nam-${year}.csv`, [
      { label: 'STT', key: 'stt' }, { label: 'Họ và tên', key: 'full_name' }, { label: 'Chức vụ, chức danh', value: (r0) => r0.title || r0.position_name || '' },
      { label: 'Phòng', key: 'department_name' },
      ...[1, 2, 3, 4].map((q) => ({ label: `Điểm quý ${S.ROMAN[q]}`, value: (r0) => qScore(r0, q) })),
      { label: 'Điểm bình quân năm', value: (r0) => (r0.score ?? '') }, { label: 'Xếp loại theo điểm', value: (r0) => rankLabel(r0.base_rank) },
      { label: 'Căn cứ điều chỉnh', value: (r0) => (r0.reasons || []).join('; ') }, { label: 'Xếp loại theo tính toán', value: (r0) => rankLabel(r0.computed_rank) },
      { label: 'Cá nhân tự xếp loại', value: (r0) => rankLabel(r0.self_rank) }, { label: 'Lãnh đạo trực tiếp đề xuất', value: (r0) => rankLabel(r0.leader_rank) },
      { label: 'Xếp loại chất lượng năm', value: (r0) => rankLabel(r0.final_rank) }, { label: 'Trạng thái', value: (r0) => ANNUAL_STATUS[r0.status] || r0.status },
      { label: 'Ghi chú', value: (r0) => [...(r0.notes || []), r0.is_director ? 'Thẩm quyền đánh giá: Chủ tịch UBND phường' : ''].filter(Boolean).join('; ') },
    ], rows);
    audit.log(req, 'kpi.annual.export', 'kpi', null, `Xuất danh sách xếp loại năm ${year}`);
  });
  const loadAnnual = (req) => {
    const row = x.getAnnual(toInt(req.params.annualId));
    if (!row) throw notFound('Không tìm thấy phiếu đánh giá năm');
    if (!x.canViewAnnual(req.user, row)) throw forbidden('Bạn không có quyền xem phiếu đánh giá năm này');
    return row;
  };
  r.get('/annual/:annualId', (req, res) => {
    const row = loadAnnual(req);
    const u = svc.userInfo(row.user_id);
    res.json({
      annual: x.annualPayload(row), actions: x.annualActions(req.user, row), user: u, statuses: ANNUAL_STATUS,
      leaders: x.leaderIdsOf(row).map((id) => ({ id, full_name: svc.nameOf(id) })),
      people: { leader: svc.nameOf(row.leader_id), approver: svc.nameOf(row.approver_id), returned_by: svc.nameOf(row.returned_by) },
      history: db.all(`SELECT h.*, u.full_name AS user_name FROM kpi_annual_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.annual_id = ? ORDER BY h.id DESC`, row.id),
      directorName: svc.nameOf(svc.directorId()), authorityNote: row.is_director ? C.AUTHORITY_NOTE_DIRECTOR : null,
    });
  });
  const rankSchema = { type: 'enum', values: RANK_ORDER };
  r.put('/annual/:annualId/self', ah(async (req, res) => {
    const row = loadAnnual(req);
    if (!x.annualActions(req.user, row).self) throw forbidden('Chỉ người được đánh giá sửa phần tự đánh giá khi phiếu chưa nộp');
    const d = validate(req.body, { self_report: { type: 'string', max: 20000, label: 'Báo cáo tự đánh giá' }, self_rank: { ...rankSchema, label: 'Tự xếp loại' }, submit: { type: 'bool' } }, { partial: true });
    const t = now();
    const upd = { updated_at: t };
    if (d.self_report !== undefined) upd.self_report = d.self_report || null;
    if (d.self_rank !== undefined) upd.self_rank = d.self_rank || null;
    if (d.submit) {
      const merged = { ...row, ...upd };
      if (!String(merged.self_report || '').trim()) throw badRequest('Cần viết báo cáo tự đánh giá trước khi nộp');
      if (!merged.self_rank) throw badRequest('Cần tự xếp loại trước khi nộp');
      Object.assign(upd, { status: 'self_submitted', self_submitted_at: t, return_note: null });
    }
    db.update('kpi_annual', row.id, upd);
    x.ahist(row.id, req.user.id, d.submit ? 'submit' : 'self', d.submit ? `nộp phiếu tự đánh giá năm, tự xếp loại: ${rankLabel(upd.self_rank || row.self_rank)}` : 'lưu nháp tự đánh giá');
    if (d.submit) {
      const to = row.is_director ? svc.permUsers(PERM.manage) : x.leaderIdsOf(row);
      notify.send(to, { type: 'kpi.annual', title: `${row.full_name} đã nộp phiếu tự đánh giá năm ${row.year}`, body: row.is_director ? 'Phòng HCTH tổng hợp hồ sơ, ghi nhận kết quả do Chủ tịch UBND phường đánh giá.' : 'Đề nghị lãnh đạo trực tiếp nhận xét, đề xuất xếp loại.', link: `/kpi/annual/${row.id}`, actorId: req.user.id });
    }
    audit.log(req, d.submit ? 'kpi.annual.submit' : 'kpi.annual.self', 'kpi_annual', row.id, `${d.submit ? 'Nộp' : 'Lưu'} tự đánh giá năm ${row.year}`);
    res.json({ ok: true });
  }));
  r.put('/annual/:annualId/review', ah(async (req, res) => {
    const row = loadAnnual(req);
    if (!x.annualActions(req.user, row).review) throw forbidden('Chỉ lãnh đạo trực tiếp nhận xét khi cá nhân đã nộp phiếu');
    const d = validate(req.body, { leader_comment: { type: 'string', required: true, max: 10000, label: 'Nhận xét của lãnh đạo' }, leader_rank: { ...rankSchema, required: true, label: 'Đề xuất xếp loại' } });
    const t = now();
    db.update('kpi_annual', row.id, { leader_comment: d.leader_comment, leader_rank: d.leader_rank, leader_id: req.user.id, leader_reviewed_at: t, status: 'reviewed', return_note: null, updated_at: t });
    x.ahist(row.id, req.user.id, 'review', `nhận xét, đề xuất xếp loại: ${rankLabel(d.leader_rank)}`);
    const approvers = (() => { const dId = svc.directorId(); return dId && dId !== row.user_id ? [dId] : svc.permUsers(PERM.approve); })();
    notify.send(approvers, { type: 'kpi.annual', title: `Trình phê duyệt xếp loại năm ${row.year}: ${row.full_name}`, body: `Lãnh đạo trực tiếp đề xuất: ${rankLabel(d.leader_rank)}`, link: `/kpi/annual/${row.id}`, actorId: req.user.id });
    audit.log(req, 'kpi.annual.review', 'kpi_annual', row.id, `Nhận xét phiếu đánh giá năm ${row.year} của ${row.full_name}`);
    res.json({ ok: true });
  }));
  r.post('/annual/:annualId/approve', ah(async (req, res) => {
    const row = loadAnnual(req);
    if (!x.annualActions(req.user, row).approve) throw forbidden(row.is_director ? 'Phòng HCTH ghi nhận kết quả của Giám đốc do Chủ tịch UBND phường quyết định' : 'Chỉ Giám đốc phê duyệt xếp loại năm');
    const d = validate(req.body, { final_rank: { ...rankSchema, required: true, label: 'Xếp loại chất lượng năm' }, note: { type: 'string', max: 4000 } });
    const proposed = row.leader_rank || row.computed_rank;
    if (proposed && d.final_rank !== proposed && !String(d.note || '').trim()) throw badRequest('Cần nêu căn cứ khi quyết định xếp loại khác mức đề xuất');
    const t = now();
    db.update('kpi_annual', row.id, { status: 'approved', final_rank: d.final_rank, approve_note: d.note || null, approver_id: req.user.id, approved_at: t, updated_at: t });
    x.ahist(row.id, req.user.id, 'approve', `${row.is_director ? 'ghi nhận' : 'phê duyệt'} xếp loại năm: ${rankLabel(d.final_rank)}${d.note ? ` (${d.note})` : ''}`);
    notify.send([row.user_id], { type: 'kpi.annual', title: `Kết quả xếp loại chất lượng năm ${row.year}: ${rankLabel(d.final_rank)}`, link: `/kpi/annual/${row.id}`, actorId: req.user.id });
    audit.log(req, 'kpi.annual.approve', 'kpi_annual', row.id, `Phê duyệt xếp loại năm ${row.year}: ${row.full_name}, ${rankLabel(d.final_rank)}`);
    res.json({ ok: true });
  }));
  r.post('/annual/:annualId/return', ah(async (req, res) => {
    const row = loadAnnual(req);
    const a = x.annualActions(req.user, row);
    if (!a.return) throw forbidden('Không thể trả lại phiếu ở bước này');
    const d = validate(req.body, { note: { type: 'string', required: true, max: 2000, label: 'Lý do trả lại' }, to: { type: 'enum', values: ['draft', 'self_submitted'] } });
    const target = row.status === 'reviewed' && d.to === 'self_submitted' ? 'self_submitted' : 'draft';
    const t = now();
    db.update('kpi_annual', row.id, { status: target, return_note: d.note, returned_by: req.user.id, returned_at: t, updated_at: t });
    x.ahist(row.id, req.user.id, 'return', `trả lại (${ANNUAL_STATUS[target]}): ${d.note}`);
    notify.send(target === 'draft' ? [row.user_id] : x.leaderIdsOf(row), { type: 'kpi.annual', title: `Phiếu đánh giá năm ${row.year} bị trả lại`, body: d.note, link: `/kpi/annual/${row.id}`, actorId: req.user.id });
    audit.log(req, 'kpi.annual.return', 'kpi_annual', row.id, `Trả lại phiếu đánh giá năm ${row.year} của ${row.full_name}`, { to: target });
    res.json({ ok: true, status: target });
  }));
  r.post('/annual/:annualId/revoke', ah(async (req, res) => {
    const row = loadAnnual(req);
    if (!x.annualActions(req.user, row).revoke) throw forbidden();
    const d = validate(req.body, { note: { type: 'string', required: true, max: 2000, label: 'Lý do thu hồi' } });
    db.update('kpi_annual', row.id, { status: 'reviewed', final_rank: null, approver_id: null, approved_at: null, updated_at: now() });
    x.ahist(row.id, req.user.id, 'revoke', `thu hồi phê duyệt: ${d.note}`);
    audit.log(req, 'kpi.annual.revoke', 'kpi_annual', row.id, `Thu hồi phê duyệt xếp loại năm ${row.year} của ${row.full_name}`, { note: d.note });
    res.json({ ok: true });
  }));
  r.post('/annual/:annualId/recompute', ah(async (req, res) => {
    const row = loadAnnual(req);
    if (!x.canManageX(req.user) && row.user_id !== req.user.id) throw forbidden();
    if (row.status === 'approved') throw badRequest('Phiếu đã phê duyệt');
    x.applyComputed(row, x.computeYear(row.year).get(row.user_id));
    res.json({ ok: true });
  }));

  // ---------------------------------------------------------------- 3. Ma trận 9 ô
  r.get('/matrix', (req, res) => {
    const u = req.user;
    const ds = x.deptScope(u);
    if (ds !== 'all' && !ds.length && !x.canApproveX(u)) throw forbidden('Ma trận 9 ô dành cho lãnh đạo Ban, Phòng HCTH và trưởng phòng');
    const periods = x.matrixPeriods();
    const sel = String(req.query.period || (periods.find((p) => p.value.startsWith('q:')) || periods[0] || {}).value || '');
    const sc = x.scoresFor(sel);
    const year = sc.year || Number(today().slice(0, 4));
    const deptId = toInt(req.query.dept_id);
    let users = svc.activeUsers();
    if (ds !== 'all' && !x.canApproveX(u)) users = users.filter((p) => ds.includes(p.department_id));
    if (deptId) users = users.filter((p) => p.department_id === deptId);
    const pots = new Map(db.all('SELECT * FROM kpi_potential WHERE year = ?', year).map((p) => [p.user_id, p]));
    const people = users.map((p) => {
      const s = sc.map.get(p.id); const pot = pots.get(p.id);
      const perf = s ? x.perfBand(s.score) : null;
      return {
        user_id: p.id, full_name: p.full_name, department_id: p.department_id, department_name: p.department_name, title: p.title || p.position_name || '',
        score: s ? s.score : null, rank: s ? s.rank : null, perf, potential: pot ? pot.level : null, potential_note: pot ? pot.note : null,
        rated_by: pot ? svc.nameOf(pot.rated_by) : null, rated_at: pot ? pot.rated_at : null, box: perf && pot ? `${pot.level}-${perf}` : null,
        can_rate: x.canRatePotential(u, p.id),
      };
    });
    const cells = [];
    for (const pot of [3, 2, 1]) for (const perf of [1, 2, 3]) {
      const key = `${pot}-${perf}`;
      cells.push({ key, potential: pot, perf, label: BOX[key], hint: BOX_HINT[key], users: people.filter((p) => p.box === key).map((p) => p.user_id) });
    }
    const depts = ds === 'all' || x.canApproveX(u) ? db.all('SELECT id, name FROM departments WHERE deleted_at IS NULL ORDER BY sort_order, name') : db.all(`SELECT id, name FROM departments WHERE deleted_at IS NULL AND id IN (${ds.map(() => '?').join(',') || 'NULL'}) ORDER BY sort_order, name`, ...ds);
    res.json({ period: sel, period_label: sc.label, year, periods, config: x.config().matrix, people, cells, depts, dept_id: deptId || null, boxes: BOX, potential: POTENTIAL, perf: PERF });
  });
  r.put('/matrix/potential', ah(async (req, res) => {
    const d = validate(req.body, { year: { type: 'int', required: true, min: 2020, max: 2100, label: 'Năm' }, items: { type: 'array', required: true, label: 'Danh sách đánh giá' } });
    const t = now(); let n = 0;
    db.tx(() => {
      for (const it0 of d.items) {
        const it = validate(it0, { user_id: { type: 'int', required: true }, level: { type: 'int', min: 1, max: 3, label: 'Mức tiềm năng' }, note: { type: 'string', max: 1000 } });
        if (!x.canRatePotential(req.user, it.user_id)) throw forbidden(`Bạn không có quyền đánh giá tiềm năng của ${svc.nameOf(it.user_id) || 'người này'}`);
        if (!it.level) { db.run('DELETE FROM kpi_potential WHERE year = ? AND user_id = ?', d.year, it.user_id); n++; continue; }
        const ex = db.get('SELECT id FROM kpi_potential WHERE year = ? AND user_id = ?', d.year, it.user_id);
        if (ex) db.update('kpi_potential', ex.id, { level: it.level, note: it.note || null, rated_by: req.user.id, rated_at: t, updated_at: t });
        else db.insert('kpi_potential', { year: d.year, user_id: it.user_id, level: it.level, note: it.note || null, rated_by: req.user.id, rated_at: t, created_at: t, updated_at: t });
        n++;
      }
    });
    audit.log(req, 'kpi.potential.save', 'kpi', null, `Đánh giá tiềm năng năm ${d.year}: ${n} người`);
    res.json({ ok: true, saved: n });
  }));
  r.get('/matrix/history', (req, res) => {
    const uid = toInt(req.query.user_id);
    if (!uid) throw badRequest('Cần chọn người');
    const u = req.user;
    if (uid !== u.id && !svc.canSeeAll(u) && !rbac.manages(u, uid)) throw forbidden();
    if (uid === u.id && !svc.canSeeAll(u) && !(u.managedDeptIds || []).length) throw forbidden('Ma trận 9 ô dành cho lãnh đạo Ban, Phòng HCTH và trưởng phòng');
    const pots = new Map(db.all('SELECT * FROM kpi_potential WHERE user_id = ?', uid).map((p) => [p.year, p]));
    const years = db.all(`SELECT DISTINCT year FROM kpi_periods WHERE kind = 'month' AND deleted_at IS NULL ORDER BY year`).map((r0) => r0.year);
    const items = [];
    for (const y of years) {
      for (const q of db.all(`SELECT DISTINCT quarter FROM kpi_periods WHERE kind = 'month' AND deleted_at IS NULL AND year = ? ORDER BY quarter`, y).map((r0) => r0.quarter)) {
        const rr = x.quarterResults(y, q).find((r0) => r0.user_id === uid);
        const perf = rr && rr.score !== null ? x.perfBand(rr.score) : null; const pot = pots.get(y);
        items.push({ period: `q:${y}-${q}`, label: `Quý ${S.ROMAN[q]}/${y}`, score: rr ? rr.score : null, rank: rr ? rr.rank : null, perf, potential: pot ? pot.level : null, box: perf && pot ? `${pot.level}-${perf}` : null });
      }
      const ann = x.computeYear(y).get(uid);
      const perf = ann && ann.score !== null ? x.perfBand(ann.score) : null; const pot = pots.get(y);
      items.push({ period: `y:${y}`, label: `Năm ${y}`, score: ann ? ann.score : null, rank: ann ? ann.rank : null, perf, potential: pot ? pot.level : null, box: perf && pot ? `${pot.level}-${perf}` : null, potential_note: pot ? pot.note : null });
    }
    res.json({ user_id: uid, full_name: svc.nameOf(uid), items: items.map((it) => ({ ...it, box_label: it.box ? BOX[it.box] : null })) });
  });
  void notify;
}

module.exports = { buildExtRoutes, makeExt, MIGRATION_SQL, DEFAULT_CONFIG, ANNUAL_STATUS, BOX, sendXlsx, deepMerge, rankBy };
