'use strict';
/**
 * Nạp mẫu quy trình theo cấu hình Base Workflow (13 quy trình, xem base-templates.js).
 *  - seedTemplates(ctx): chạy một lần khi cài đặt mới.
 *  - seedBaseTemplates(ctx): dùng cho nút quản trị "Nạp mẫu quy trình theo Base" — chạy nhiều lần không tạo trùng
 *    (bỏ qua quy trình đã có cùng tên, chưa xóa). Quy trình đã có KHÔNG bị ghi đè cấu hình.
 * Người phụ trách bước được tra theo tên đăng nhập; không có tài khoản → giao PHÒNG DỰ PHÒNG của bước.
 * Dạng `u:@<khóa nghiệp vụ>:<mã phòng>` tra tên đăng nhập trong `data/phan-cong.json` (ngoài kho, vì kho CÔNG KHAI).
 */
const F = require('./fields');
const { BASE_TEMPLATES } = require('./base-templates');
const { unaccent } = require('../../core/http');
const PC = require('../../core/phan-cong');

const normName = (s) => unaccent(String(s || '')).replace(/\s+/g, ' ').trim();

function seedBaseTemplates(ctx) {
  const { db } = ctx;
  const t = ctx.now();
  const uid = (username) => {
    const r = db.get(`SELECT id FROM users WHERE lower(username) = lower(?) AND deleted_at IS NULL AND status = 'active'`, username);
    return r ? r.id : null;
  };
  const dept = (code) => { const r = db.get('SELECT id FROM departments WHERE code = ? AND deleted_at IS NULL', code); return r ? r.id : null; };
  // `@<khóa>` = tra tên đăng nhập trong bảng phân công ngoài kho (`data/phan-cong.json` → workflow).
  // Không có tệp / không khai báo khóa → coi như không có tài khoản → rơi về PHÒNG DỰ PHÒNG của bước.
  const tenDangNhap = (x) => (String(x).startsWith('@') ? PC.wf(ctx.config.dataDir, String(x).slice(1)) : x);
  const who = (spec) => {
    if (!spec || spec === 'creator') return { assignee_type: 'creator' };
    if (['director', 'direct_manager', 'dept_head', 'dept_leader'].includes(spec)) return { assignee_type: spec };
    const [, username, deptCode] = String(spec).split(':');
    const name = tenDangNhap(username);
    const id = name ? uid(name) : null;
    if (id) return { assignee_type: 'user', assignee_user_id: id };
    const d = dept(deptCode);
    return d ? { assignee_type: 'department', assignee_dept_id: d } : { assignee_type: 'creator' };
  };
  /** Người quản lý quy trình: mảng tên đăng nhập, hoặc '@<khóa>' tra trong bảng phân công. */
  const managersOf = (def) => (typeof def.managers === 'string'
    ? PC.wfList(ctx.config.dataDir, def.managers.replace(/^@/, ''))
    : def.managers || []);
  const existing = new Map(db.all('SELECT id, name FROM wf_templates WHERE deleted_at IS NULL').map((r) => [normName(r.name), r.id]));
  const created = []; const skipped = []; const newIds = new Map();

  for (const def of BASE_TEMPLATES) {
    const key = normName(def.name);
    if (existing.has(key)) { skipped.push(def.name); continue; }
    // Bước + khóa bước; trường chung + trường theo bước (gắn stage_key)
    const steps = def.steps.map((s, i) => ({ ...s, step_key: `b${i + 1}` }));
    const rawFields = [
      ...(def.fields || []).map((f) => ({ ...f, stage_key: '' })),
      ...steps.flatMap((s) => (s.fields || []).map((f) => ({ ...f, stage_key: s.step_key, io: f.io || 'output' }))),
    ];
    let n = 0;
    for (const f of rawFields) if (!f.key) f.key = `tieu_de_${++n}`;
    const fields = F.normFields(rawFields, { stepKeys: new Set(steps.map((s) => s.step_key)) });
    const ids = (list) => (list || []).map(dept).filter(Boolean);
    const counter = def.counter || {};
    const id = db.insert('wf_templates', {
      name: def.name, code: def.code, description: def.description, department_id: dept(def.dept), color: def.color,
      fields: JSON.stringify(fields), default_followers: '[]', is_active: 1, sort_order: def.sort || 0,
      fail_reasons: JSON.stringify(def.fail_reasons || []), forwards: '[]',
      create_depts: JSON.stringify(ids(def.create_depts)), view_depts: JSON.stringify(ids(def.view_depts)),
      managers: JSON.stringify(managersOf(def).map(uid).filter(Boolean)),
      counter_enabled: counter.enabled ? 1 : 0, counter_pattern: counter.pattern || '{counter}/{day}-{month}-{year}', counter_reset: counter.reset || 'none',
      counter_value: 0, counter_period: '', start_step_key: def.start !== undefined && steps[def.start] ? steps[def.start].step_key : null,
      created_at: t, updated_at: t,
    });
    steps.forEach((s, k) => db.insert('wf_steps', {
      template_id: id, step_no: k + 1, step_key: s.step_key, name: s.name, description: s.desc || null, ...{
        assignee_type: 'creator', assignee_user_id: null, assignee_role: null, assignee_dept_id: null, ...who(s.who),
      },
      duration_days: s.days || null, is_final: s.final ? 1 : 0, followers: '[]', follower_depts: '[]',
    }));
    existing.set(key, id); newIds.set(def.name, id);
    created.push(def.name);
  }
  // Chuyển tiếp: chỉ thiết lập cho quy trình vừa tạo (quy trình đã có giữ nguyên cấu hình của người quản trị)
  for (const def of BASE_TEMPLATES) {
    const id = newIds.get(def.name);
    if (!id || !(def.forwards || []).length) continue;
    const fw = def.forwards.map((nm) => existing.get(normName(nm))).filter((x) => x && x !== id);
    db.run('UPDATE wf_templates SET forwards = ? WHERE id = ?', JSON.stringify(fw), id);
  }
  return { created, skipped };
}

/** Cài đặt mới: nạp sẵn 13 quy trình theo Base. */
function seedTemplates(ctx) {
  if (ctx.db.value('SELECT COUNT(*) FROM wf_templates')) return;
  seedBaseTemplates(ctx);
}

module.exports = { seedTemplates, seedBaseTemplates };
