'use strict';
/**
 * DANH MỤC VỊ TRÍ VIỆC LÀM (NĐ 106/2020/NĐ-CP) và ĐỊNH BIÊN THEO PHÒNG:
 *  mã, tên, nhóm (lãnh đạo quản lý; chuyên môn nghiệp vụ; hỗ trợ phục vụ), bản mô tả công việc, khung năng lực,
 *  chức danh nghề nghiệp / hạng tương ứng, định biên từng phòng, số hiện có (tự đếm từ hồ sơ), vô hiệu hóa.
 *  Gán vị trí cho nhân sự (giữ trường chữ cũ job_position, thêm liên kết job_position_id).
 *  Báo cáo định biên – hiện có – thiếu/thừa theo phòng; xuất Excel.
 *  Dịch vụ: ctx.hrmService.positions() → danh sách vị trí đang dùng (module Tuyển dụng gọi).
 */
const { ah, validate, badRequest, notFound, toInt, sendCsv, now, today } = require('../../core/http');
const { buildXlsx } = require('../../lib/xlsx');
const { inList } = require('./service');

const SCHEMA = {
  code: { type: 'string', required: true, max: 30, label: 'Mã vị trí', pattern: /^[A-Za-z0-9.\-_]+$/ },
  name: { type: 'string', required: true, max: 200, label: 'Tên vị trí việc làm' },
  group_kind: { type: 'enum', values: ['leader', 'professional', 'support'], required: true, label: 'Nhóm vị trí' },
  description: { type: 'string', max: 10000, label: 'Bản mô tả công việc' },
  competency: { type: 'string', max: 10000, label: 'Khung năng lực' },
  rank_title: { type: 'string', max: 200, label: 'Chức danh nghề nghiệp tương ứng' },
  rank_grade: { type: 'string', max: 60, label: 'Hạng' },
  rank_code: { type: 'string', max: 30, label: 'Mã số chức danh nghề nghiệp' },
  sort_order: { type: 'int', min: 0, max: 9999, label: 'Thứ tự' },
  active: { type: 'bool', label: 'Đang sử dụng' },
  note: { type: 'string', max: 2000, label: 'Ghi chú' },
};

function routes(r, ctx, H) {
  const { db, audit } = ctx;
  const { svc, needManage, T } = H;

  const get = (id) => svc.jobPosition(id);

  r.get('/positions', (req, res) => {
    const all = req.query.all === '1' && svc.canManage(req.user);
    res.json({ rows: svc.positions({ all }), groups: svc.JP_GROUPS, departments: svc.topDeptMap().roots.map((d) => ({ id: d.id, name: d.name })) });
  });

  /** Báo cáo định biên theo phòng × vị trí. */
  function reportRows() {
    const list = svc.positions();
    const { roots } = svc.topDeptMap();
    const rows = [];
    for (const p of list) {
      for (const q of p.quotas) {
        rows.push({
          department_id: q.department_id, department_name: q.department_name, position_id: p.id, code: p.code, name: p.name, group_name: p.group_name,
          quota: q.quota, current: q.current, diff: q.quota === null || q.quota === undefined ? null : q.current - q.quota,
        });
      }
    }
    const order = new Map(roots.map((d, i) => [d.id, i]));
    rows.sort((a, b) => (order.get(a.department_id) ?? 999) - (order.get(b.department_id) ?? 999) || String(a.code).localeCompare(String(b.code)));
    const byDept = new Map();
    for (const x of rows) {
      const k = x.department_id || 0;
      if (!byDept.has(k)) byDept.set(k, { department_id: x.department_id, department_name: x.department_name, quota: 0, current: 0, lack: 0, excess: 0 });
      const s = byDept.get(k);
      s.quota += Number(x.quota) || 0; s.current += x.current;
      if (x.diff !== null) { if (x.diff < 0) s.lack += -x.diff; else s.excess += x.diff; }
    }
    // Nhân sự đang làm việc chưa gán vị trí
    const unassigned = db.value(`SELECT COUNT(*) FROM users u LEFT JOIN hrm_profiles p ON p.user_id = u.id WHERE u.deleted_at IS NULL AND u.status = 'active'
                                 AND u.username <> 'admin' AND p.job_position_id IS NULL AND COALESCE(p.work_status, 'working') IN ('working', 'leave')`);
    return { rows, departments: [...byDept.values()], unassigned };
  }

  r.get('/positions/report', (req, res) => {
    if (!svc.canViewAll(req.user)) H.needManage(req);
    const rep = reportRows();
    if (req.query.format === 'xlsx') {
      const diffText = (d) => (d === null || d === undefined ? '' : d < 0 ? `Thiếu ${-d}` : d > 0 ? `Thừa ${d}` : 'Đủ');
      const buf = buildXlsx([
        {
          name: 'Định biên theo phòng', columns: [
            { label: 'Phòng', key: 'department_name' }, { label: 'Mã vị trí', key: 'code', type: 'text' }, { label: 'Vị trí việc làm', key: 'name' }, { label: 'Nhóm', key: 'group_name' },
            { label: 'Định biên', key: 'quota', type: 'number' }, { label: 'Hiện có', key: 'current', type: 'number' }, { label: 'Chênh lệch', key: 'diff', type: 'number' }, { label: 'Đánh giá', value: (x) => diffText(x.diff) },
          ], rows: rep.rows,
        },
        {
          name: 'Tổng hợp theo phòng', columns: [
            { label: 'Phòng', key: 'department_name' }, { label: 'Định biên', key: 'quota', type: 'number' }, { label: 'Hiện có', key: 'current', type: 'number' },
            { label: 'Thiếu', key: 'lack', type: 'number' }, { label: 'Thừa', key: 'excess', type: 'number' },
          ], rows: rep.departments,
        },
      ]);
      audit.log(req, 'hrm.positions.export', 'hrm_job_position', null, 'Xuất báo cáo định biên vị trí việc làm');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`dinh-bien-vi-tri-viec-lam-${today()}.xlsx`)}`);
      return res.send(buf);
    }
    res.json(rep);
  });

  /** Xuất danh mục vị trí việc làm (gồm mô tả công việc, khung năng lực). */
  r.get('/positions/export', (req, res) => {
    const rows = svc.positions({ all: svc.canManage(req.user) });
    sendCsv(res, `danh-muc-vi-tri-viec-lam-${today()}.csv`, [
      { label: 'Mã', key: 'code', type: 'text' }, { label: 'Tên vị trí việc làm', key: 'name' }, { label: 'Nhóm', key: 'group_name' },
      { label: 'Chức danh nghề nghiệp', key: 'rank_title' }, { label: 'Hạng', key: 'rank_grade' }, { label: 'Mã số CDNN', key: 'rank_code', type: 'text' },
      { label: 'Định biên', key: 'quota_total' }, { label: 'Hiện có', key: 'current_total' }, { label: 'Đang sử dụng', value: (x) => (x.active ? 'Có' : 'Không') },
      { label: 'Mô tả công việc', key: 'description' }, { label: 'Khung năng lực', key: 'competency' },
    ], rows);
  });

  r.get('/positions/:rid', (req, res) => {
    const p = get(toInt(req.params.rid));
    if (!p) throw notFound('Không tìm thấy vị trí việc làm');
    const full = svc.positions({ all: true }).find((x) => x.id === p.id);
    const deptIds = svc.scopeDeptIds(req.user);
    const people = db.all(`SELECT u.id, u.full_name, u.department_id, d.name AS department_name, u.title FROM hrm_profiles hp JOIN users u ON u.id = hp.user_id
                           LEFT JOIN departments d ON d.id = u.department_id WHERE hp.job_position_id = ? AND u.deleted_at IS NULL AND u.status = 'active'
                           AND COALESCE(hp.work_status, 'working') IN ('working', 'leave') ORDER BY d.sort_order, u.full_name`, p.id)
      .filter((u) => !deptIds || deptIds.includes(u.department_id) || u.id === req.user.id);
    res.json({ ...full, people });
  });

  r.post('/positions', ah(async (req, res) => {
    needManage(req);
    const d = validate(req.body, SCHEMA);
    d.code = d.code.toUpperCase();
    if (db.get('SELECT 1 FROM hrm_job_positions WHERE code = ? AND deleted_at IS NULL', d.code)) throw badRequest(`Mã vị trí ${d.code} đã tồn tại`);
    const id = db.insert('hrm_job_positions', { ...d, active: d.active === 0 ? 0 : 1, created_by: req.user.id, created_at: T(), updated_at: T() });
    audit.log(req, 'hrm.position.create', 'hrm_job_position', id, `Thêm vị trí việc làm: ${d.code} ${d.name}`);
    res.json({ id });
  }));
  r.put('/positions/:rid', ah(async (req, res) => {
    needManage(req);
    const p = get(toInt(req.params.rid));
    if (!p) throw notFound('Không tìm thấy vị trí việc làm');
    const d = validate(req.body, SCHEMA, { partial: true });
    if (d.code) {
      d.code = d.code.toUpperCase();
      if (db.get('SELECT 1 FROM hrm_job_positions WHERE code = ? AND id <> ? AND deleted_at IS NULL', d.code, p.id)) throw badRequest(`Mã vị trí ${d.code} đã tồn tại`);
    }
    db.tx(() => {
      db.update('hrm_job_positions', p.id, { ...d, updated_at: T() });
      // Đổi tên vị trí → cập nhật trường chữ của người đang gắn liên kết (giữ đồng bộ với trích ngang cũ)
      if (d.name && d.name !== p.name) db.run('UPDATE hrm_profiles SET job_position = ? WHERE job_position_id = ?', d.name, p.id);
    });
    audit.log(req, 'hrm.position.update', 'hrm_job_position', p.id, `Sửa vị trí việc làm: ${d.code || p.code} ${d.name || p.name}${d.active === 0 ? ' (vô hiệu hóa)' : ''}`);
    res.json({ ok: true });
  }));
  r.delete('/positions/:rid', ah(async (req, res) => {
    needManage(req);
    const p = get(toInt(req.params.rid));
    if (!p) throw notFound('Không tìm thấy vị trí việc làm');
    const used = db.value('SELECT COUNT(*) FROM hrm_profiles WHERE job_position_id = ?', p.id);
    if (used) throw badRequest(`Vị trí đang gán cho ${used} người: hãy vô hiệu hóa thay vì xóa`);
    db.tx(() => {
      db.update('hrm_job_positions', p.id, { deleted_at: T(), updated_at: T() });
      db.run('DELETE FROM hrm_job_position_quotas WHERE position_id = ?', p.id);
    });
    audit.log(req, 'hrm.position.delete', 'hrm_job_position', p.id, `Xóa vị trí việc làm: ${p.code} ${p.name}`);
    res.json({ ok: true });
  }));

  /** Định biên theo phòng: quotas = [{ department_id, quota, note }] — thay toàn bộ định biên của vị trí. */
  r.put('/positions/:rid/quotas', ah(async (req, res) => {
    needManage(req);
    const p = get(toInt(req.params.rid));
    if (!p) throw notFound('Không tìm thấy vị trí việc làm');
    const { quotas } = validate(req.body, { quotas: { type: 'array', required: true, label: 'Định biên' } });
    const { roots } = svc.topDeptMap();
    const valid = new Set(roots.map((d) => d.id));
    const clean = [];
    for (const q of quotas) {
      const dep = toInt(q && q.department_id); const n = q && q.quota !== '' && q.quota !== null && q.quota !== undefined ? Number(q.quota) : null;
      if (!dep || !valid.has(dep)) throw badRequest('Phòng không hợp lệ (định biên đặt theo phòng cấp cao nhất)');
      if (n === null) continue;
      if (!Number.isInteger(n) || n < 0 || n > 500) throw badRequest('Định biên phải là số nguyên từ 0 đến 500');
      clean.push({ dep, n, note: q.note ? String(q.note).slice(0, 500) : null });
    }
    db.tx(() => {
      db.run('DELETE FROM hrm_job_position_quotas WHERE position_id = ?', p.id);
      for (const q of clean) db.run('INSERT INTO hrm_job_position_quotas (position_id, department_id, quota, note, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)', p.id, q.dep, q.n, q.note, req.user.id, T());
    });
    audit.log(req, 'hrm.position.quota', 'hrm_job_position', p.id, `Cập nhật định biên vị trí ${p.code}: tổng ${clean.reduce((s, x) => s + x.n, 0)}`);
    res.json({ ok: true });
  }));

  /** Gán vị trí cho nhiều nhân sự (giữ trường chữ cũ = tên vị trí). */
  r.post('/positions/:rid/assign', ah(async (req, res) => {
    needManage(req);
    const p = get(toInt(req.params.rid));
    if (!p) throw notFound('Không tìm thấy vị trí việc làm');
    if (!p.active) throw badRequest('Vị trí việc làm đã bị vô hiệu hóa');
    const { user_ids: ids } = validate(req.body, { user_ids: { type: 'array', of: 'int', required: true, label: 'Nhân sự' } });
    if (!ids.length) throw badRequest('Chưa chọn nhân sự');
    const valid = db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND id IN (${inList(ids)})`, ...ids).map((x) => x.id);
    db.tx(() => {
      for (const uid of valid) {
        svc.ensureProfile(uid);
        db.run('UPDATE hrm_profiles SET job_position_id = ?, job_position = ?, updated_by = ?, updated_at = ? WHERE user_id = ?', p.id, p.name, req.user.id, now(), uid);
      }
    });
    audit.log(req, 'hrm.position.assign', 'hrm_job_position', p.id, `Gán vị trí ${p.code} ${p.name} cho ${valid.length} nhân sự`, { user_ids: valid });
    res.json({ ok: true, assigned: valid.length });
  }));
}

module.exports = { routes };
