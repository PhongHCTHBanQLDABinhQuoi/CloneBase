'use strict';
/**
 * BÁO CÁO BIẾN ĐỘNG NHÂN SỰ: theo tháng trong năm (đầu kỳ, tăng, giảm, cuối kỳ, tỷ lệ nghỉ việc), giảm theo lý do nghỉ việc,
 * cơ cấu tại cuối kỳ theo thâm niên, độ tuổi, trình độ. Xuất Excel nhiều trang.
 * Ngày tăng: ngày vào làm (users.joined_at, không có thì ngày tuyển dụng); ngày giảm: ngày nghỉ việc trong hồ sơ (left_at).
 * Tài khoản đã khóa nhưng chưa ghi ngày nghỉ việc không được tính vào số đang làm việc.
 */
const { toInt, today } = require('../../core/http');
const { buildXlsx } = require('../../lib/xlsx');

const SENIORITY = [['Dưới 1 năm', 0, 1], ['Từ 1 đến dưới 3 năm', 1, 3], ['Từ 3 đến dưới 5 năm', 3, 5], ['Từ 5 đến dưới 10 năm', 5, 10], ['Từ 10 đến dưới 20 năm', 10, 20], ['Từ 20 năm trở lên', 20, 999]];
const AGES = [['Dưới 30 tuổi', 0, 30], ['Từ 30 đến 39 tuổi', 30, 40], ['Từ 40 đến 49 tuổi', 40, 50], ['Từ 50 đến 59 tuổi', 50, 60], ['Từ 60 tuổi trở lên', 60, 999]];

function routes(r, ctx, H) {
  const { db, audit } = ctx;
  const { svc } = H;

  const yearsBetween = (from, to) => {
    if (!from) return null;
    const a = String(from).slice(0, 10); const b = String(to).slice(0, 10);
    let y = Number(b.slice(0, 4)) - Number(a.slice(0, 4));
    if (b.slice(5) < a.slice(5)) y--;
    return y;
  };

  function compute(req) {
    const deptIds = svc.reportScope(req);
    const td = today();
    const year = Math.min(2100, Math.max(2000, toInt(req.query.year) || Number(td.slice(0, 4))));
    const params = [];
    let deptWhere = '';
    if (deptIds) { deptWhere = deptIds.length ? `AND u.department_id IN (${deptIds.map(() => '?').join(',')})` : 'AND 0'; params.push(...deptIds); }
    const people = db.all(`SELECT u.id, u.full_name, u.status, u.birth_date, COALESCE(u.joined_at, p.recruited_at) AS start_date, p.left_at, p.leave_reason_id, p.education_level, p.work_status
                           FROM users u LEFT JOIN hrm_profiles p ON p.user_id = u.id
                           WHERE u.deleted_at IS NULL AND u.username <> 'admin' ${deptWhere}`, ...params);
    const reasons = new Map(db.all('SELECT id, name FROM hrm_leave_reasons').map((x) => [x.id, x.name]));
    const counted = (x) => !(x.status !== 'active' && !x.left_at);
    const activeAt = (x, d) => counted(x) && (!x.start_date || x.start_date <= d) && (!x.left_at || x.left_at > d);
    const headcount = (d) => people.filter((x) => activeAt(x, d)).length;
    const pad = (n) => String(n).padStart(2, '0');
    const months = [];
    const lastMonth = year < Number(td.slice(0, 4)) ? 12 : year > Number(td.slice(0, 4)) ? 0 : Number(td.slice(5, 7));
    for (let m = 1; m <= 12; m++) {
      const start = `${year}-${pad(m)}-01`;
      const end = `${year}-${pad(m)}-${pad(new Date(year, m, 0).getDate())}`;
      const prev = svc.addDays(start, -1);
      const joined = people.filter((x) => x.start_date && x.start_date >= start && x.start_date <= end);
      const left = people.filter((x) => x.left_at && x.left_at >= start && x.left_at <= end);
      const open = headcount(prev); const close = headcount(end);
      const avg = (open + close) / 2;
      const byReason = {};
      for (const x of left) { const k = reasons.get(x.leave_reason_id) || 'Chưa xác định lý do'; byReason[k] = (byReason[k] || 0) + 1; }
      months.push({
        month: m, label: `Tháng ${m}/${year}`, future: m > lastMonth, open, joined: joined.length, left: left.length, close,
        turnover: avg ? Math.round((left.length / avg) * 10000) / 100 : 0, by_reason: byReason,
        joined_names: joined.map((x) => x.full_name), left_names: left.map((x) => x.full_name),
      });
    }
    const asOf = year < Number(td.slice(0, 4)) ? `${year}-12-31` : td;
    const current = people.filter((x) => activeAt(x, asOf));
    const bucket = (list, fn, defs) => {
      const out = defs.map(([label]) => ({ label, value: 0 })); let unknown = 0;
      for (const x of list) {
        const v = fn(x);
        if (v === null || v === undefined || v < 0) { unknown++; continue; }
        const i = defs.findIndex(([, lo, hi]) => v >= lo && v < hi);
        if (i >= 0) out[i].value++; else unknown++;
      }
      if (unknown) out.push({ label: 'Chưa cập nhật', value: unknown });
      return out;
    };
    const edu = new Map();
    for (const x of current) { const k = x.education_level || 'Chưa cập nhật'; edu.set(k, (edu.get(k) || 0) + 1); }
    const yearLeft = people.filter((x) => x.left_at && x.left_at.slice(0, 4) === String(year));
    const reasonTotals = new Map();
    for (const x of yearLeft) { const k = reasons.get(x.leave_reason_id) || 'Chưa xác định lý do'; reasonTotals.set(k, (reasonTotals.get(k) || 0) + 1); }
    const totals = {
      open: months[0].open, joined: months.reduce((s, m) => s + m.joined, 0), left: months.reduce((s, m) => s + m.left, 0), close: headcount(`${year}-12-31` < td ? `${year}-12-31` : td),
    };
    const avgYear = (totals.open + totals.close) / 2;
    totals.turnover = avgYear ? Math.round((totals.left / avgYear) * 10000) / 100 : 0;
    return {
      year, as_of: asOf, months, totals,
      by_reason: [...reasonTotals.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value),
      by_seniority: bucket(current, (x) => yearsBetween(x.start_date, asOf), SENIORITY),
      by_age: bucket(current, (x) => yearsBetween(x.birth_date, asOf), AGES),
      by_education: [...edu.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value),
      headcount: current.length,
    };
  }

  r.get('/reports/movement', (req, res) => {
    const d = compute(req);
    if (req.query.format === 'xlsx') {
      const pct = (n, t) => (t ? Math.round((n / t) * 1000) / 10 : 0);
      const sheet = (name, list) => ({ name, columns: [{ label: 'Nhóm', key: 'label' }, { label: 'Số người', key: 'value', type: 'number' }, { label: 'Tỷ lệ (%)', value: (x) => pct(x.value, d.headcount), type: 'number' }], rows: list });
      const reasonCols = [...new Set(d.months.flatMap((m) => Object.keys(m.by_reason)))];
      const buf = buildXlsx([
        {
          name: `Biến động ${d.year}`, columns: [
            { label: 'Tháng', key: 'label' }, { label: 'Đầu kỳ', key: 'open', type: 'number' }, { label: 'Tăng', key: 'joined', type: 'number' }, { label: 'Giảm', key: 'left', type: 'number' },
            { label: 'Cuối kỳ', key: 'close', type: 'number' }, { label: 'Tỷ lệ nghỉ việc (%)', key: 'turnover', type: 'number' },
            ...reasonCols.map((k) => ({ label: `Giảm: ${k}`, value: (m) => m.by_reason[k] || 0, type: 'number' })),
            { label: 'Người vào làm', value: (m) => m.joined_names.join('; ') }, { label: 'Người nghỉ việc', value: (m) => m.left_names.join('; ') },
          ], rows: d.months.filter((m) => !m.future),
        },
        { name: 'Lý do nghỉ việc', columns: [{ label: 'Lý do', key: 'label' }, { label: 'Số người', key: 'value', type: 'number' }], rows: d.by_reason },
        sheet('Theo thâm niên', d.by_seniority), sheet('Theo độ tuổi', d.by_age), sheet('Theo trình độ', d.by_education),
      ]);
      audit.log(req, 'hrm.movement.export', 'user', null, `Xuất báo cáo biến động nhân sự năm ${d.year}`);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`bien-dong-nhan-su-${d.year}.xlsx`)}`);
      return res.send(buf);
    }
    // Danh sách tên chỉ trả cho người xem được toàn cơ quan / phòng mình (đã giới hạn theo phạm vi)
    res.json(d);
  });
}

module.exports = { routes };
