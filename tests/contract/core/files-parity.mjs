// Đối chiếu quyền tệp Node ↔ cổng Rust trên CÙNG CSDL: mọi loại thực thể × mọi nhân sự.
// Cần NODE_BASE (bản Node), BASE (cổng Rust bật PORTED_CORE=files), DB_PATH, UPLOAD dưới DATA_DIR/uploads.
// CHỈ chạy trên CSDL thử: chèn tệp giả, xóa thử rồi khôi phục. Nên chạy sau các bộ test phân hệ để có dữ liệu.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import E from '../lib/env.cjs';

const NODE = (process.env.NODE_BASE || '').replace(/\/+$/, '');
if (!NODE || !process.env.DB_PATH) { console.log('(bỏ qua: cần NODE_BASE và DB_PATH)'); process.exit(E.report(0, 0)); }
const RUST = E.BASE;
let pass = 0; let fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; if (fail <= 60) console.log('  ✗', msg); } };

const db = new DatabaseSync(process.env.DB_PATH);
db.exec('PRAGMA busy_timeout = 8000');
const TABLE = {
  user: 'users', asset: 'ast_assets', asset_move: 'ast_moves', asset_audit: 'ast_audits', attendance_correction: 'att_corrections',
  booking: 'bk_bookings', chat_conversation: 'chat_conversations', chat_message: 'chat_messages', citizen_petition: 'ct_petitions',
  citizen_reception: 'ct_receptions', citizen_template: 'ct_templates', doc_incoming: 'doc_incoming', doc_outgoing: 'doc_outgoing',
  doc_outgoing_signed: 'doc_outgoing', doc_internal: 'doc_internal', doc_archive_file: 'doc_archive_files', doc_incoming_mat: 'doc_incoming',
  doc_outgoing_mat: 'doc_outgoing', doc_outgoing_signed_mat: 'doc_outgoing', doc_template: 'doc_templates', drive_file: 'drive_files',
  esign_doc: 'esign_docs', esign_signature: 'esign_signatures', goal: 'gl_goals', gpmb_case: 'gpmb_cases', hrm_contract: 'hrm_contracts',
  hrm_profile: 'users', hrm_document: 'hrm_documents', hrm_change_request: 'hrm_change_requests', hrm_decision: 'hrm_decisions',
  hrm_template: 'hrm_templates', ipm_project: 'ipm_projects', ipm_legal: 'ipm_legal_items', ipm_contract: 'ipm_contracts',
  ipm_package: 'ipm_packages', kpi_evaluation: 'kpi_evaluations', kpi_violation: 'kpi_violations', meeting: 'mt_meetings',
  meeting_template: 'mt_templates', meeting_minutes: 'mt_meetings', news_kb: 'news_kb_articles', news_lib: 'news_library',
  news_post: 'news_posts', ob_process: 'ob_processes', ob_template_item: 'ob_template_items', rc_candidate: 'rc_candidates',
  rc_campaign: 'rc_campaigns', rc_plan: 'rc_plans', request: 'req_requests', request_print_tpl: 'req_print_templates',
  tables_record: 'tbl_records', task: 'tasks', task_cf: 'tasks', task_project: 'task_projects', timeoff_request: 'to_requests',
  timeoff_template: 'to_templates', tr_lesson: 'tr_lessons', tr_course: 'tr_courses', tr_plan: 'tr_plans', workflow_job: 'wf_jobs',
  workflow_print_tpl: 'wf_print_templates', workflow_template: 'wf_templates',
};
const hasTable = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);

const users = db.prepare("SELECT id, username FROM users WHERE deleted_at IS NULL AND status = 'active' AND COALESCE(account_type, 'staff') = 'staff' ORDER BY id LIMIT 40").all();

async function session(username) {
  for (const pw of [E.env.TEST_PW, username === 'admin' ? E.env.ADMIN_PW : E.env.DEFAULT_PW]) {
    const res = await fetch(`${NODE}/api/auth/login`, { method: 'POST', headers: { 'X-Requested-With': 'qtdh', 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: pw }) });
    if (res.status !== 200) continue;
    const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('qtdh_sid='));
    const data = await res.json();
    if ((data.user || data).must_change_password) {
      await fetch(`${NODE}/api/auth/change-password`, { method: 'POST', headers: { Cookie: cookie, 'X-Requested-With': 'qtdh', 'Content-Type': 'application/json' }, body: JSON.stringify({ old_password: pw, new_password: E.env.TEST_PW }) });
    }
    return cookie;
  }
  return null;
}
const call = async (base, cookie, method, p) => {
  const res = await fetch(base + p, { method, headers: { Cookie: cookie, 'X-Requested-With': 'qtdh' } });
  const text = await res.text();
  return { status: res.status, text };
};

// Bảng còn trống: chèn vài bản ghi giả (mọi cột bắt buộc + cột người liên quan luân phiên) để luật chạy trên dữ liệu.
const WHO = ['user_id', 'created_by', 'owner_id', 'holder_id', 'leader_id', 'employee_id', 'officer_id', 'manager_id', 'approver_id', 'to_user_id', 'handler_id'];
for (const table of new Set(Object.values(TABLE))) {
  if (!hasTable(table) || db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get()) continue;
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  for (let i = 0; i < 4; i++) {
    const row = {};
    for (const c of cols) {
      if (c.pk) continue;
      if (WHO.includes(c.name)) row[c.name] = users[(i * 5 + 1) % users.length].id;
      else if (c.notnull && c.dflt_value === null) row[c.name] = /INT|REAL|NUM/i.test(c.type) ? 1 : (/_(at|date)$|^date$/.test(c.name) ? '2026-01-01' : `gia-${table}-${i}-${c.name}`);
    }
    const keys = Object.keys(row);
    try { db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => row[k])); } catch (e) { console.log(`  (không chèn được ${table}: ${e.message})`); break; }
  }
}

// Tệp giả cho từng loại × vài bản ghi (kể cả bản ghi không tồn tại)
const rel = 'parity/tep.txt';
fs.mkdirSync(path.join(path.dirname(process.env.DB_PATH), 'uploads', 'parity'), { recursive: true });
fs.writeFileSync(path.join(path.dirname(process.env.DB_PATH), 'uploads', rel), 'x');
const ins = db.prepare('INSERT INTO files (original_name, stored_path, mime, size, uploaded_by, entity, entity_id, created_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?)');
const targets = [];
const empty = [];
for (const [type, table] of Object.entries(TABLE)) {
  const ids = hasTable(table) ? db.prepare(`SELECT id FROM ${table} ORDER BY id LIMIT 6`).all().map((r) => r.id) : [];
  if (!ids.length) empty.push(type);
  for (const id of [...ids, 999999]) {
    // người tải luân phiên để phủ luật "người tải được xóa"
    const by = users[(targets.length * 7) % users.length].id;
    targets.push({ type, id, by, file: Number(ins.run('p.txt', rel, 'text/plain', by, type, id, '2026-01-01 00:00:00').lastInsertRowid) });
  }
}
// Tệp chưa gắn, tệp 'public', tệp loại lạ
for (const [type, id] of [[null, null], ['public', 1], ['khong_co', 1]]) {
  targets.push({ type, id, by: users[1].id, file: Number(ins.run('p.txt', rel, 'text/plain', users[1].id, type, id, '2026-01-01 00:00:00').lastInsertRowid) });
}
// Khóa trình ký một nửa số tệp của các loại có khóa, để so cả nhánh khóa.
const lockable = targets.filter((t) => /^doc_(incoming|outgoing)|^request$|^workflow_job$/.test(t.type || '')).filter((_, i) => i % 2 === 0);
for (const t of lockable) {
  if (t.type === 'request') db.prepare('INSERT OR IGNORE INTO req_locked_files (file_id, request_id, locked_by, locked_at) VALUES (?, ?, ?, ?)').run(t.file, t.id, t.by, '2026-01-01');
  else if (t.type === 'workflow_job') db.prepare('INSERT OR IGNORE INTO wf_locked_files (file_id, job_id, locked_by, locked_at) VALUES (?, ?, ?, ?)').run(t.file, t.id, t.by, '2026-01-01');
  else {
    const row = { source_type: t.type, source_id: t.id, source_file_id: t.file, status: 'pending' };
    for (const c of db.prepare('PRAGMA table_info(esign_docs)').all()) if (c.notnull && c.dflt_value === null && !c.pk && !(c.name in row)) row[c.name] = /INT/i.test(c.type) ? t.by : `khoa-${t.file}-${c.name}`;
    const keys = Object.keys(row);
    db.prepare(`INSERT INTO esign_docs (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => row[k]));
  }
}
console.log(`Khóa trình ký ${lockable.length} tệp`);
console.log(`Loại chưa có dữ liệu (chỉ thử bản ghi không tồn tại): ${empty.join(', ') || 'không'}`);
console.log(`${targets.length} tệp × ${users.length} người`);

const restore = db.prepare('UPDATE files SET deleted_at = NULL, deleted_by = NULL WHERE id = ?');
let allowedDownloads = 0; let allowedDeletes = 0;
for (const u of users) {
  const cookie = await session(u.username);
  if (!cookie) { console.log(`  (không đăng nhập được ${u.id}, bỏ qua)`); continue; }
  const listed = new Map();
  for (const t of targets) {
    const [n, r] = await Promise.all([call(NODE, cookie, 'GET', `/api/files/${t.file}`), call(RUST, cookie, 'GET', `/api/files/${t.file}`)]);
    ok(n.status === r.status, `GET ${t.type}#${t.id} người ${u.id}: Node ${n.status} / Rust ${r.status}`);
    if (n.status === 200) allowedDownloads++;
    if (t.type === null) continue;
    const q = `/api/files?entity=${t.type}&entity_id=${t.id}`;
    const [ln, lr] = await Promise.all([call(NODE, cookie, 'GET', q), call(RUST, cookie, 'GET', q)]);
    ok(ln.status === lr.status, `LIST ${t.type}#${t.id} người ${u.id}: Node ${ln.status} / Rust ${lr.status}`);
    if (ln.status === 200 && lr.status === 200) {
      const a = JSON.parse(ln.text); const b = JSON.parse(lr.text);
      const strip = ({ can_delete, locked_for_signing, ...x }) => x;
      ok(JSON.stringify(a.map((x) => Object.entries(x).sort())) === JSON.stringify(b.map((x) => Object.entries(strip(x)).sort())), `LIST ${t.type}#${t.id} người ${u.id}: nội dung lệch`);
      listed.set(t.file, b.find((x) => x.id === t.file));
    }
    // Đính kèm: gửi thân JSON (không kèm tệp) → chỉ chạy kiểm quyền
    const attach = (base) => fetch(`${base}/api/files`, { method: 'POST', headers: { Cookie: cookie, 'X-Requested-With': 'qtdh', 'Content-Type': 'application/json' }, body: JSON.stringify({ entity: t.type, entity_id: t.id }) }).then((x) => x.status);
    const [an, ar] = await Promise.all([attach(NODE), attach(RUST)]);
    ok(an === ar, `ATTACH ${t.type}#${t.id} người ${u.id}: Node ${an} / Rust ${ar}`);
  }
  // Xóa: Rust trước rồi Node trên cùng tệp, khôi phục giữa hai lần
  for (const t of targets) {
    const r = await call(RUST, cookie, 'DELETE', `/api/files/${t.file}`);
    if (r.status === 200) restore.run(t.file);
    const n = await call(NODE, cookie, 'DELETE', `/api/files/${t.file}`);
    if (n.status === 200) { restore.run(t.file); allowedDeletes++; }
    ok(n.status === r.status && (n.status !== 403 || n.text === r.text), `DELETE ${t.type}#${t.id} người ${u.id}: Node ${n.status} ${n.text} / Rust ${r.status} ${r.text}`);
    const item = listed.get(t.file);
    if (item) ok(item.can_delete === (r.status === 200), `can_delete ${t.type}#${t.id} người ${u.id}: cờ ${item.can_delete}, DELETE ${r.status}`);
  }
}
db.prepare("UPDATE files SET deleted_at = '2026-01-01 00:00:00' WHERE stored_path = ?").run(rel);
db.close();
console.log(`Node cho tải ${allowedDownloads} lượt, cho xóa ${allowedDeletes} lượt; đạt ${pass}, lệch ${fail}`);
process.exit(E.report(pass, fail));
