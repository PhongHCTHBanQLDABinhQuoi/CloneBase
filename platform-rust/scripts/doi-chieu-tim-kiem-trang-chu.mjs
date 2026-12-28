// Đối chiếu GET /api/search và GET /api/home/summary giữa Node và cổng Rust trên CÙNG một CSDL thử,
// với NHIỀU người khác quyền (ra-check chỉ có phiên admin). Chỉ đọc — không ghi nghiệp vụ.
//   node doi-chieu-tim-kiem-trang-chu.mjs <url-node> <url-rust> <app.db>
// Mật khẩu lấy từ QTDH_ADMIN_PW, QTDH_DEFAULT_PW, QTDH_TEST_PW (không gắn trong tệp).
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';

const [NODE, RUST, DB] = process.argv.slice(2);
if (!DB) { console.error('Dùng: node doi-chieu-tim-kiem-trang-chu.mjs <url-node> <url-rust> <app.db>'); process.exit(2); }
if ([NODE, RUST].some((u) => /:808[01]\b/.test(u))) { console.error('Không chạy vào cổng 8080/8081'); process.exit(2); }
const PWS = [process.env.QTDH_TEST_PW, process.env.QTDH_DEFAULT_PW, process.env.QTDH_ADMIN_PW].filter(Boolean);

const db = new DatabaseSync(DB, { readOnly: true });
const users = db.prepare("SELECT username FROM users WHERE deleted_at IS NULL AND status = 'active' AND COALESCE(account_type,'staff') <> 'service' ORDER BY id").all();

// Từ khóa lấy từ chính tiêu đề/tên trong CSDL thử để chạm được kết quả của từng phân hệ.
const SOURCES = [
  ['users', 'full_name'], ['user_groups', 'name'], ['news_posts', 'title'], ['news_kb_articles', 'title'], ['news_library', 'title'],
  ['tasks', 'title'], ['gl_goals', 'title'], ['doc_incoming', 'summary'], ['doc_outgoing', 'summary'], ['doc_internal', 'summary'],
  ['doc_archive_files', 'title'], ['req_requests', 'title'], ['wf_jobs', 'title'], ['esign_docs', 'title'], ['to_requests', 'reason'],
  ['mt_meetings', 'title'], ['bk_bookings', 'title'], ['ipm_projects', 'name'], ['drv_files', 'name'], ['drv_folders', 'name'],
  ['tbl_tables', 'name'], ['tbl_records', 'label'], ['ast_assets', 'name'], ['kpi_periods', 'name'], ['ob_processes', 'template_name'],
  ['pr_periods', 'name'], ['rc_campaigns', 'title'], ['tr_courses', 'title'], ['chat_conversations', 'name'], ['chat_messages', 'body'],
  ['hrm_profiles', 'job_position'],
];
const terms = new Set(['an', 'ng', 'ph', 'th', 'ke', '%%', '__', "''", 'a%', '  x  ', 'zzkhongco', 'ung luong', 'phieu luong', 'bang luong']);
for (const [table, col] of SOURCES) {
  let rows = [];
  try { rows = db.prepare(`SELECT ${col} AS v FROM ${table} WHERE ${col} IS NOT NULL AND ${col} <> '' ORDER BY rowid DESC LIMIT 4`).all(); }
  catch (e) { console.log(`(bỏ nguồn từ khóa ${table}.${col}: ${e.message})`); continue; }
  for (const { v } of rows) {
    const words = String(v).split(/\s+/).filter((w) => w.length >= 3);
    if (words.length) terms.add(words[words.length - 1]);
    terms.add(String(v).slice(0, 12).trim());
  }
}
db.close();

async function login(username) {
  for (const password of PWS) {
    const r = await fetch(`${NODE}/api/auth/login`, { method: 'POST', headers: { 'X-Requested-With': 'qtdh', 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
    if (r.status !== 200) continue;
    const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('qtdh_sid='));
    const data = await r.json();
    if ((data.user || data).must_change_password) {
      const c = await fetch(`${NODE}/api/auth/change-password`, { method: 'POST', headers: { 'X-Requested-With': 'qtdh', 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ old_password: password, new_password: process.env.QTDH_TEST_PW }) });
      if (c.status !== 200) return null;
    }
    return cookie;
  }
  return null;
}
const get = async (base, path, cookie) => {
  const r = await fetch(base + path, { headers: cookie ? { Cookie: cookie } : {} });
  const text = await r.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  return { status: r.status, body };
};
const firstDiff = (a, b, at = '$') => {
  if (isDeepStrictEqual(a, b)) return null;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = firstDiff(a[k], b[k], `${at}.${k}`);
      if (d) return d;
    }
  }
  return `${at}: node=${JSON.stringify(a)?.slice(0, 200)} | rust=${JSON.stringify(b)?.slice(0, 200)}`;
};

let same = 0; let diff = 0; let people = 0; let hits = 0; let blocks = 0;
const seen = new Map();
const hitTypes = new Set(); const blockModules = new Set();
for (const { username } of users) {
  const cookie = await login(username);
  if (!cookie) continue;
  people++;
  const paths = ['/api/home/summary', ...[...terms].map((q) => `/api/search?q=${encodeURIComponent(q)}`)];
  for (const p of paths) {
    const [a, b] = await Promise.all([get(NODE, p, cookie), get(RUST, p, cookie)]);
    if (a.status === b.status && isDeepStrictEqual(a.body, b.body)) same++;
    else {
      diff++;
      const d = a.status !== b.status ? `status node=${a.status} rust=${b.status}` : firstDiff(a.body, b.body);
      const key = `${p.startsWith('/api/search') ? 'search' : 'home'} ${d.slice(0, 60)}`;
      if (!seen.has(key)) seen.set(key, `người #${people}: ${decodeURIComponent(p)}\n    ${d}`);
    }
    if (Array.isArray(a.body)) {
      if (p === '/api/home/summary') { blocks += a.body.length; a.body.forEach((x) => blockModules.add(x.module)); }
      else { hits += a.body.length; a.body.forEach((x) => hitTypes.add(x.type)); }
    }
  }
}
for (const d of [...seen.values()].slice(0, 30)) console.log('LỆCH', d);
console.log(`Người: ${people} · từ khóa: ${terms.size} · giống: ${same} · lệch: ${diff} (${seen.size} dạng)`);
console.log(`Độ phủ: ${hits} kết quả tìm thuộc ${hitTypes.size} loại [${[...hitTypes].join(', ')}]`);
console.log(`        ${blocks} khối tổng quan thuộc ${blockModules.size} phân hệ [${[...blockModules].join(', ')}]`);
process.exit(diff || !people ? 1 : 0);
