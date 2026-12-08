'use strict';
/**
 * BỘ TÍNH ĐIỂM, XẾP LOẠI — hàm THUẦN (không truy cập CSDL, không phụ thuộc thời gian thực) để kiểm thử đơn vị.
 * Căn cứ QĐ 09/QĐ-BQLDA-HCTH: Quy chế Điều 6, 7, 8, 11; Hướng dẫn chấm điểm Điều 3, 4, 5, 6, 7.
 *
 *  - applyDeductions : áp điểm trừ theo sổ vi phạm vào từng tiêu chí (không vượt điểm tối đa của tiêu chí),
 *                      phần vượt của nhóm I → trừ bổ sung (≤ 10 điểm/tháng); nhóm II, III không trừ bổ sung.
 *  - monthFlags      : căn cứ hạ 01 bậc tự động (đi muộn ≥30' từ 05 lần, nghỉ không phép ≥ 05 ngày, vắng chào cờ ≥ 03 lần),
 *                      số văn bản phê bình / nhắc nhở, kỷ luật.
 *  - computeColumn   : điểm từng tiêu chí sau trừ, tổng điểm, tổng điểm chính thức = tổng − trừ bổ sung.
 *  - classify        : xếp loại theo điểm + giới hạn Điều 8 + hạ bậc (không cộng dồn) + quyết định của người có thẩm quyền.
 *  - quarterSummary  : tổng hợp quý = bình quân 03 tháng (làm tròn 02 chữ số) → xếp loại; tháng bị hạ bậc → quý hạ 01 bậc.
 *  - suggestFromTaskStats : gợi ý điểm nhóm III và tiêu chí “vượt tiến độ” từ thống kê Công việc.
 */
const { RANKS, RANK_ORDER, RULES, CATALOG_MAP } = require('./criteria');

/** Làm tròn 02 chữ số thập phân theo cách thông thường (khắc phục sai số dấu phẩy động, ví dụ 74,995 → 75,00). */
function round2(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return x;
  return Math.round(parseFloat((x * 100).toPrecision(12))) / 100;
}
const isHalfStep = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v * 2 - Math.round(v * 2)) < 1e-9;
const fmtNum = (n) => (n === null || n === undefined ? '' : String(round2(n)).replace('.', ','));

// ------------------------------------------------------------------------------------------- Bậc xếp loại
function rankFromScore(score) {
  if (score === null || score === undefined || score === '' || !Number.isFinite(Number(score))) return null;
  const s = Number(score);
  if (s >= RANKS.HTXS.min) return 'HTXS';
  if (s >= RANKS.HTT.min) return 'HTT';
  if (s >= RANKS.HT.min) return 'HT';
  return 'KHT';
}
const rankIndex = (r) => RANK_ORDER.indexOf(r);
const lowerRank = (r, n = 1) => RANK_ORDER[Math.max(0, rankIndex(r) - n)];
const minRank = (a, b) => (rankIndex(a) <= rankIndex(b) ? a : b);
/** Tỷ lệ chi thu nhập tăng thêm (Quy chế Điều 11): HTXS 100%, HTT tối đa 80%, còn lại không chi. */
const tnttRate = (r) => (r && RANKS[r] ? RANKS[r].tntt : 0);

/** Kiểm tra điểm nhập cho một tiêu chí. Trả về chuỗi lỗi hoặc null (null/'' = chưa chấm, hợp lệ). */
function checkScore(criterion, value) {
  if (value === null || value === undefined || value === '') return null;
  const v = Number(value);
  if (!Number.isFinite(v)) return `Tiêu chí ${criterion.no}: điểm không hợp lệ`;
  if (criterion.type === 'level') {
    if (!criterion.levels.some((l) => l.value === v)) return `Tiêu chí ${criterion.no}: chỉ được chọn 01 mức (${criterion.levels.map((l) => l.value).join(' / ')} điểm)`;
    return null;
  }
  if (v < 0 || v > criterion.max) return `Tiêu chí ${criterion.no}: điểm phải từ 0 đến ${criterion.max}`;
  if (!isHalfStep(v)) return `Tiêu chí ${criterion.no}: chỉ được chấm điểm lẻ đến 0,5`;
  return null;
}

// ------------------------------------------------------------------------------------------- Trừ điểm
/**
 * Áp trừ điểm của MỘT người trong MỘT tháng (Hướng dẫn Điều 3).
 * criteria   : [{ key, group, max }]
 * violations : [{ id, date, criterion_key, points (điểm trừ/lần), times, excused }]
 * Vi phạm được xét theo thứ tự thời gian: phần còn trong khung điểm tiêu chí bị trừ trước; phần vượt của nhóm I
 * chuyển thành trừ bổ sung (cộng dồn tối đa `cap` điểm/tháng); phần vượt của nhóm II, III bỏ qua (không trừ bổ sung).
 * Vi phạm có excused = 1 (khách quan, bất khả kháng, được chấp thuận) KHÔNG bị trừ.
 */
function applyDeductions(criteria, violations, { cap = RULES.extraDeductionCapPerMonth, extraGroups = RULES.extraGroups } = {}) {
  const byKey = new Map((criteria || []).map((c) => [c.key, c]));
  const used = {}; const overflow = {};
  for (const c of criteria || []) { used[c.key] = 0; overflow[c.key] = 0; }
  const list = (violations || []).filter((v) => v && !v.excused && v.criterion_key)
    .slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (Number(a.id) || 0) - (Number(b.id) || 0));
  let extraRaw = 0; let extra = 0; let discarded = 0;
  const perViolation = []; const unmatched = [];
  for (const v of list) {
    const c = byKey.get(v.criterion_key);
    if (!c) { unmatched.push(v.id); continue; }
    const times = v.times === undefined || v.times === null ? 1 : Math.max(0, Number(v.times) || 0);
    const amount = round2(Math.max(0, Number(v.points) || 0) * times);
    const room = round2(Math.max(0, c.max - used[c.key]));
    const applied = round2(Math.min(amount, room));
    used[c.key] = round2(used[c.key] + applied);
    const over = round2(amount - applied);
    overflow[c.key] = round2(overflow[c.key] + over);
    let ex = 0;
    if (over > 0) {
      if (extraGroups.includes(c.group)) {
        extraRaw = round2(extraRaw + over);
        ex = round2(Math.max(0, Math.min(over, cap - extra)));
        extra = round2(extra + ex);
      } else discarded = round2(discarded + over);
    }
    perViolation.push({ id: v.id, criterion_key: c.key, group: c.group, amount, applied, overflow: over, extra: ex });
  }
  return { byCriterion: used, overflow, extraRaw, extra, extraCapped: extraRaw > extra, discarded, perViolation, unmatched };
}

/**
 * Căn cứ điều chỉnh xếp loại trong THÁNG từ sổ vi phạm.
 * violations: [{ code, times, excused, criticism, reminder, discipline, demote, label, date }]
 * Hạ bậc: nhiều căn cứ trong cùng tháng chỉ hạ 01 lần (không cộng dồn) — HD Điều 4.1.a(ii).
 */
function monthFlags(violations) {
  let late30 = 0; let unpaid = 0; let flag = 0; let criticisms = 0; let reminders = 0; let discipline = false;
  const manual = [];
  for (const v of violations || []) {
    if (!v || v.excused) continue;
    const item = CATALOG_MAP[v.code] || {};
    const times = v.times === undefined || v.times === null ? 1 : Math.max(0, Number(v.times) || 0);
    if (item.counter === 'late30') late30 += times;
    if (item.counter === 'unpaid') unpaid = round2(unpaid + times * (item.counterWeight || 1));
    if (item.counter === 'flag') flag += times;
    if (v.criticism) criticisms += Math.max(1, times);
    if (v.reminder) reminders += Math.max(1, times);
    if (v.discipline) discipline = true;
    if (v.demote) manual.push(v);
  }
  const reasons = [];
  const demoteLate30 = late30 >= RULES.demoteLate30Times;
  if (demoteLate30) reasons.push(`Đi muộn/về sớm từ 30 phút trở lên ${late30} lần trong tháng (từ 05 lần) — HD Điều 4.1.a(i)`);
  if (unpaid >= RULES.demoteUnpaidDays) reasons.push(`Nghỉ không phép ${fmtNum(unpaid)} ngày làm việc trong tháng (từ 05 ngày) — HD Điều 4.1.a(ii)`);
  if (flag >= RULES.demoteFlagAbsences) reasons.push(`Vắng Lễ chào cờ đầu tuần ${flag} lần trong tháng (từ 03 lần) — HD Điều 4.1.a(iii)`);
  for (const v of manual) reasons.push(`Giám đốc quyết định hạ 01 bậc: ${v.label || v.code}${v.date ? ` (ngày ${v.date})` : ''}`);
  return { late30, unpaid, flag, criticisms, reminders, discipline, demote: reasons.length > 0, demoteReasons: reasons, demoteLate30 };
}

// ------------------------------------------------------------------------------------------- Tính cột điểm
/**
 * Tính một cột điểm của phiếu (tự chấm / trưởng phòng / HCTH / điểm thực tế).
 * Điểm từng tiêu chí = min(điểm nhập, điểm tối đa − điểm đã trừ theo sổ vi phạm), không âm.
 */
function computeColumn(criteria, scores, deducted = {}, extra = 0) {
  const items = {}; const groups = { I: 0, II: 0, III: 0 }; const missing = [];
  let total = 0;
  for (const c of criteria || []) {
    const cap = round2(Math.max(0, c.max - (Number(deducted[c.key]) || 0)));
    const v = scores ? scores[c.key] : undefined;
    const raw = v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
    let eff = null;
    if (raw === null) missing.push(c.key);
    else {
      eff = round2(Math.max(0, Math.min(raw, cap)));
      total = round2(total + eff);
      groups[c.group] = round2(groups[c.group] + eff);
    }
    items[c.key] = { entered: raw, cap, effective: eff, capped: raw !== null && raw > cap };
  }
  const ex = round2(Number(extra) || 0);
  return { items, groups, total, extra: ex, official: round2(Math.max(0, total - ex)), complete: missing.length === 0, missing };
}

// ------------------------------------------------------------------------------------------- Xếp loại
/**
 * Xếp loại chất lượng (Quy chế Điều 8). Thứ tự áp dụng:
 *  (1) bậc theo tổng điểm chính thức;
 *  (2) giới hạn khoản 3 (có văn bản phê bình → không HTXS; ≥ 02 văn bản phê bình trong quý → không HTT),
 *      khoản 4 (kỷ luật, khởi tố, tạm giữ, tạm giam → KHT);
 *  (3) hạ 01 bậc (nếu có căn cứ; không thấp hơn KHT);
 *  (4) quyết định của người có thẩm quyền — chỉ được bằng hoặc thấp hơn kết quả tính.
 * criticisms: số văn bản phê bình trong kỳ đánh giá; criticismsQuarter: số văn bản phê bình lũy kế trong quý.
 */
function classify({ score, criticisms = 0, criticismsQuarter = null, discipline = false, demote = false, demoteReason = null, override = null } = {}) {
  const baseRank = rankFromScore(score);
  if (!baseRank) return { baseRank: null, rank: null, reasons: [], tntt: 0, demoted: false };
  const reasons = [];
  let rank = baseRank;
  const cq = Math.max(Number(criticismsQuarter) || 0, Number(criticisms) || 0);
  let demoted = false;
  if (discipline) {
    if (rank !== 'KHT') reasons.push('Bị kỷ luật, khởi tố, tạm giữ, tạm giam → Không hoàn thành nhiệm vụ (Quy chế Điều 8 khoản 4)');
    rank = 'KHT';
  } else {
    if (cq >= 2 && rankIndex(rank) > rankIndex('HT')) {
      reasons.push(`Có ${cq} văn bản phê bình trong quý → không được xếp loại Hoàn thành tốt nhiệm vụ trở lên (Quy chế Điều 8 khoản 3)`);
      rank = 'HT';
    } else if ((Number(criticisms) || 0) >= 1 && rank === 'HTXS') {
      reasons.push('Có văn bản phê bình → không được xếp loại Hoàn thành xuất sắc nhiệm vụ (Quy chế Điều 8 khoản 3)');
      rank = 'HTT';
    }
    if (demote) {
      const r2 = lowerRank(rank);
      demoted = true;
      reasons.push(r2 !== rank
        ? `${demoteReason || 'Hạ 01 bậc xếp loại'}: ${RANKS[rank].label} → ${RANKS[r2].label}`
        : `${demoteReason || 'Hạ 01 bậc xếp loại'} (đã ở mức thấp nhất)`);
      rank = r2;
    }
  }
  if (override && RANKS[override] && rankIndex(override) < rankIndex(rank)) {
    reasons.push(`Người có thẩm quyền quyết định xếp loại: ${RANKS[override].label}`);
    rank = override;
  }
  return { baseRank, rank, reasons, tntt: tnttRate(rank), demoted };
}

/** Tiện ích: tính trọn một phiếu từ điểm + sổ vi phạm của tháng. */
function evaluate({ criteria, scores, violations, criticismsQuarter = null, override = null }) {
  const deductions = applyDeductions(criteria, violations);
  const column = computeColumn(criteria, scores, deductions.byCriterion, deductions.extra);
  const flags = monthFlags(violations);
  const classification = column.complete ? classify({
    score: column.official, criticisms: flags.criticisms, criticismsQuarter, discipline: flags.discipline, demote: flags.demote, override,
  }) : null;
  return { deductions, column, flags, classification };
}

// ------------------------------------------------------------------------------------------- Tổng hợp quý
/**
 * Tổng hợp quý (Hướng dẫn Điều 7).
 * months: [{ month, score (tổng điểm chính thức của tháng, null nếu chưa có), demoted, demoteLate30, criticisms, discipline }]
 * Điểm bình quân = tổng điểm các tháng / số tháng, làm tròn 02 chữ số thập phân; xếp loại theo điểm bình quân đã làm tròn.
 * Tháng bị hạ bậc → quý hạ 01 bậc (không thấp hơn KHT). Phê bình, kỷ luật trong quý → Quy chế Điều 8.
 */
function quarterSummary(months, { override = null, expected = 3 } = {}) {
  const list = (months || []).filter(Boolean);
  const valid = list.filter((m) => m.score !== null && m.score !== undefined && m.score !== '' && Number.isFinite(Number(m.score)));
  const notes = [];
  const criticisms = list.reduce((a, m) => a + (Number(m.criticisms) || 0), 0);
  const discipline = list.some((m) => m.discipline);
  const demotedMonths = list.filter((m) => m.demoted).map((m) => m.month);
  if (!valid.length) {
    return { average: null, sum: null, monthsCount: 0, criticisms, discipline, demotedMonths, baseRank: null, rank: null, reasons: [], tntt: 0, demoted: false, notes: ['Chưa có kết quả đánh giá tháng nào được phê duyệt'] };
  }
  const sum = round2(valid.reduce((a, m) => a + Number(m.score), 0));
  const average = round2(sum / valid.length);
  if (valid.length < expected) {
    notes.push(`Chỉ có ${valid.length}/${expected} tháng có kết quả được phê duyệt — điểm bình quân tạm tính trên số tháng có kết quả; Phòng HCTH báo cáo Giám đốc quyết định (HD Điều 7 khoản 4.c)`);
  }
  if (list.filter((m) => m.demoteLate30).length >= 2) {
    notes.push('Có từ 02 tháng trở lên bị hạ bậc do đi muộn/về sớm → Phòng HCTH báo cáo Giám đốc xem xét, tổ chức kiểm điểm, nhắc nhở bằng văn bản (HD Điều 4.1.a(i))');
  }
  const cls = classify({
    score: average, criticisms, criticismsQuarter: criticisms, discipline,
    demote: demotedMonths.length > 0,
    demoteReason: demotedMonths.length ? `Trong quý có tháng bị hạ 01 bậc (tháng ${demotedMonths.join(', ')}) → kết quả quý hạ tương ứng 01 bậc (HD Điều 7 khoản 4.a)` : null,
    override,
  });
  return { average, sum, monthsCount: valid.length, criticisms, discipline, demotedMonths, ...cls, notes };
}

// ------------------------------------------------------------------------------------------- Gợi ý điểm
/** Mức điểm theo tỷ lệ % (bảng Quy chế Điều 6 khoản 3). */
function levelFor(levels, rate) {
  if (rate === null || rate === undefined || !Number.isFinite(Number(rate))) return null;
  const r = Number(rate);
  for (const l of levels) if (r >= l.min - 1e-9) return l.value;
  return 0;
}
const pct = (n) => (n === null || n === undefined ? '—' : `${fmtNum(n)}%`);

/**
 * Gợi ý điểm từ thống kê Công việc của tháng (tasks.statsForUser).
 * stats: { total, completed, onTime, early, overdueOpen, qualityOk, qualityRated, completionRate, onTimeRate, qualityRate, earlyRate } | null
 * Trả về { [key]: { value|null, note, rate } } cho các tiêu chí có thuộc tính auto (so_luong, tien_do, chat_luong, vuot_tien_do).
 */
function suggestFromTaskStats(form, stats) {
  const out = {};
  for (const c of (form && form.criteria) || []) {
    if (!c.auto || c.auto === 'sang_tao') continue;
    if (!stats) { out[c.key] = { value: null, note: 'Chưa có dữ liệu từ module Công việc' }; continue; }
    if (!stats.total) {
      out[c.key] = { value: null, note: 'Không có công việc có hạn hoàn thành trong kỳ — người chấm căn cứ kế hoạch công việc tháng đã được phê duyệt (HD Điều 6)' };
      continue;
    }
    if (c.auto === 'so_luong') {
      out[c.key] = { value: levelFor(c.levels, stats.completionRate), rate: stats.completionRate, note: `Hoàn thành ${stats.completed}/${stats.total} công việc (${pct(stats.completionRate)})` };
    } else if (c.auto === 'tien_do') {
      out[c.key] = { value: levelFor(c.levels, stats.onTimeRate), rate: stats.onTimeRate, note: `Bảo đảm tiến độ ${stats.onTime}/${stats.total} công việc (${pct(stats.onTimeRate)})` };
    } else if (c.auto === 'chat_luong') {
      if (stats.qualityRate === null || stats.qualityRate === undefined) {
        out[c.key] = { value: null, note: 'Chưa có công việc hoàn thành được người giao xác nhận chất lượng' };
      } else {
        out[c.key] = { value: levelFor(c.levels, stats.qualityRate), rate: stats.qualityRate, note: `Chất lượng đạt ${stats.qualityOk}/${stats.qualityRated || stats.completed} công việc được xác nhận (${pct(stats.qualityRate)}) — do Thủ trưởng trực tiếp xác nhận` };
      }
    } else if (c.auto === 'vuot_tien_do') {
      const lateOrOpen = stats.total - stats.onTime;
      if (!stats.early) {
        out[c.key] = { value: 0, rate: stats.earlyRate, note: 'Không có nhiệm vụ hoàn thành vượt tiến độ → không tính điểm nội dung này (HD Điều 5 khoản 1.đ)' };
      } else if (Number(stats.earlyRate) > RULES.earlyRateThreshold && lateOrOpen === 0 && !stats.overdueOpen) {
        const qNote = stats.qualityRated && stats.qualityOk < stats.qualityRated ? ' Lưu ý: còn công việc chất lượng “Không đạt” — đối chiếu điều kiện Quy chế Điều 6 khoản 2.c.' : '';
        out[c.key] = { value: c.max, rate: stats.earlyRate, note: `Tỷ lệ hoàn thành vượt tiến độ ${pct(stats.earlyRate)} (> 20%), không có việc chậm tiến độ → điểm tối đa.${qNote}` };
      } else {
        out[c.key] = { value: null, rate: stats.earlyRate, note: `Tỷ lệ vượt tiến độ ${pct(stats.earlyRate)}${lateOrOpen ? `; còn ${lateOrOpen} việc chưa hoàn thành đúng hạn` : ''} → Giám đốc xem xét, quyết định mức điểm (Quy chế Điều 6 khoản 2.c; HD Điều 5 khoản 1.đ)` };
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------- Ngày tháng (thuần)
const pad = (n) => String(n).padStart(2, '0');
const quarterOfMonth = (m) => Math.floor((Number(m) - 1) / 3) + 1;
const quarterMonths = (q) => [(q - 1) * 3 + 1, (q - 1) * 3 + 2, (q - 1) * 3 + 3];
const lastDay = (y, m) => new Date(y, m, 0).getDate();
function monthRange(y, m) { return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(lastDay(y, m))}` }; }
function quarterRange(y, q) { const [m1, , m3] = quarterMonths(q); return { from: `${y}-${pad(m1)}-01`, to: `${y}-${pad(m3)}-${pad(lastDay(y, m3))}` }; }
const ROMAN = ['', 'I', 'II', 'III', 'IV'];

module.exports = {
  round2, isHalfStep, fmtNum, rankFromScore, rankIndex, lowerRank, minRank, tnttRate, checkScore,
  applyDeductions, monthFlags, computeColumn, classify, evaluate, quarterSummary, levelFor, suggestFromTaskStats,
  quarterOfMonth, quarterMonths, monthRange, quarterRange, ROMAN, pad,
};
