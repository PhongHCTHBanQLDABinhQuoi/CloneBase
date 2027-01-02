// Kiểm thử hợp đồng API Cổng nhân viên (/api/portal/*): dữ liệu của chính mình, lịch, .ics, mã đăng ký lịch, tài khoản khách.
import E from '../lib/env.cjs';

const BASE = E.BASE;
const P = await E.personas();
const NEWPW = E.env.TEST_PW;
let pass = 0; let fail = 0;
const ok = (cond, msg, extra) => { if (cond) pass++; else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };

function client() {
  let cookie = '';
  return async (method, p, body, { csrf = true } = {}) => {
    const h = csrf ? { 'X-Requested-With': 'qtdh' } : {};
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const res = await fetch(BASE + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie()) { const m = /^(qtdh_sid=[^;]*)/.exec(c); if (m) cookie = m[1]; }
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, ct, data: ct.includes('json') ? await res.json() : await res.text() };
  };
}
async function login(username, password) {
  const c = client();
  let used = password;
  let r = await c('POST', '/api/auth/login', { username, password });
  if (r.status !== 200) { used = NEWPW; r = await c('POST', '/api/auth/login', { username, password: NEWPW }); }
  if (r.status !== 200) throw new Error(`login ${username}: ${r.status}`);
  const me = (await c('GET', '/api/auth/me')).data;
  if (used !== NEWPW && (me.user || me).must_change_password) await c('POST', '/api/auth/change-password', { old_password: used, new_password: NEWPW });
  return c;
}
const dayAdd = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

const anon = client();
for (const p of ['/api/portal', '/api/portal/calendar', '/api/portal/calendar.ics', '/api/portal/ical-token']) {
  const r = await anon('GET', p); ok(r.status === 401, `chưa đăng nhập: 401 ${p}`, r.status);
}

const staff = await login(P.staff.username, E.env.DEFAULT_PW);
let r = await staff('GET', '/api/portal');
ok(r.status === 200 && r.data.profile && r.data.profile.id === P.staff.id && Array.isArray(r.data.blocks) && r.data.generated_at, 'cổng của chính mình', r.data);
ok(r.data.blocks?.every((b) => !b.error), 'không khối nào lỗi', r.data.blocks?.filter((b) => b.error));
ok(r.data.blocks?.every((b) => b.key && b.title && Array.isArray(b.items) && Array.isArray(b.list)), 'khối đúng hợp đồng');
ok(r.data.blocks?.every((b, i, a) => !i || a[i - 1].order <= b.order), 'khối xếp theo thứ tự');
r = await staff('GET', `/api/portal?user_id=${P.mgr.id}`);
ok(r.status === 200 && r.data.profile.id === P.staff.id, 'tham số user_id bị bỏ qua');

r = await staff('GET', '/api/portal/calendar');
ok(r.status === 200 && Array.isArray(r.data.items) && r.data.sources.length === 6 && Array.isArray(r.data.holidays), 'lịch tháng', r.data);
ok(r.data.sources.every((s) => !s.error), 'không nguồn lịch nào lỗi', r.data.sources);
r = await staff('GET', '/api/portal/calendar?from=2026-02-01&to=2026-01-01'); ok(r.status === 400, 'khoảng ngược: 400', r.status);
r = await staff('GET', '/api/portal/calendar?from=2026-01-01&to=2027-12-31'); ok(r.status === 400, 'khoảng quá dài: 400', r.status);
r = await staff('GET', `/api/portal/calendar.ics?from=${dayAdd(-30)}&to=${dayAdd(60)}`);
ok(r.status === 200 && r.ct.includes('text/calendar') && r.data.includes('BEGIN:VCALENDAR') && r.data.includes('END:VCALENDAR'), 'xuất .ics', r.status);

r = await staff('POST', '/api/portal/ical-token', {}, { csrf: false }); ok(r.status === 403, 'thiếu header CSRF: 403', r.status);
r = await staff('POST', '/api/portal/ical-token', {});
ok(r.status === 200 && r.data.active && r.data.url && r.data.url.endsWith(r.data.path) && /^https?:\/\//.test(r.data.url), 'tạo đường dẫn đăng ký lịch', r.data);
const first = r.data.path;
r = await anon('GET', first); ok(r.status === 200 && r.ct.includes('text/calendar'), 'nguồn lịch công khai', r.status);
r = await staff('GET', '/api/portal/ical-token'); ok(r.data.active && r.data.use_count === 1 && !('token_hash' in r.data) && !('path' in r.data), 'trạng thái không lộ mã', r.data);
const second = (await staff('POST', '/api/portal/ical-token', {})).data.path;
r = await anon('GET', first); ok(r.status === 404, 'mã cũ bị thu hồi: 404', r.status);
r = await anon('GET', '/api/public/portal/ical/' + 'a'.repeat(43) + '.ics'); ok(r.status === 404, 'mã sai: 404', r.status);
r = await staff('DELETE', '/api/portal/ical-token', undefined, { csrf: false }); ok(r.status === 403, 'thu hồi thiếu CSRF: 403', r.status);
r = await staff('DELETE', '/api/portal/ical-token'); ok(r.status === 200 && r.data.revoked === 1, 'thu hồi', r.data);
r = await anon('GET', second); ok(r.status === 404, 'đã thu hồi: 404', r.status);

// Tài khoản khách chưa được cấp phân hệ portal
const admin = await login('admin', E.env.ADMIN_PW);
const guestName = `khach.portal${Date.now() % 100000}`;
r = await admin('POST', '/api/admin/users', { username: guestName, full_name: 'Khách Thử Cổng', account_type: 'guest', allowed_modules: ['tasks'], expires_at: dayAdd(5), job_group: 'support' });
ok(r.status === 200 || r.status === 201, 'tạo tài khoản khách', r.data);
const guest = await login(guestName, E.env.DEFAULT_PW);
for (const p of ['/api/portal', '/api/portal/calendar', '/api/portal/ical-token']) {
  r = await guest('GET', p); ok(r.status === 403, `khách không được cấp portal: 403 ${p}`, r.status);
}

// ============ Dòng 619 — GHI CHÚ CÁ NHÂN & TÀI LIỆU GHIM (chỉ cổng Rust) ============
{
  const thu = await staff('GET', '/api/portal/notes');
  const coGhiChu = thu.status === 200 && Array.isArray(thu.data.rows);
  if (!coGhiChu) {
    ok([404, 501].includes(thu.status), 'không phải cổng Rust: bỏ qua phần ghi chú — mã khác 404/501 ⇒ phép dò hỏng', thu.status);
  } else {
    const staff2 = await login(P.staff2.username, E.env.DEFAULT_PW);

    // --- ghi chú
    let r = await staff('POST', '/api/portal/notes', { title: 'Việc cần nhớ', body: 'Gọi lại cho bên thi công', pinned: true });
    ok(r.status === 200 && r.data.id > 0, 'tạo ghi chú', r.data);
    const nid = r.data.id;
    ok((await staff('POST', '/api/portal/notes', {})).status === 400, 'ghi chú rỗng hoàn toàn: 400');
    r = await staff('GET', '/api/portal/notes');
    const g = (r.data.rows || []).find((x) => x.id === nid);
    ok(g && g.title === 'Việc cần nhớ' && g.pinned === 1, 'ghi chú hiện trong danh sách, có cờ ghim', g);

    // Ghi chú là của RIÊNG mình: người khác không thấy, không sửa, không xóa.
    ok(!((await staff2('GET', '/api/portal/notes')).data.rows || []).some((x) => x.id === nid), 'người khác KHÔNG thấy ghi chú của tôi');
    ok((await staff2('PUT', `/api/portal/notes/${nid}`, { title: 'Đổi trộm' })).status === 404, 'người khác không sửa được (404, không phải 403 — đừng để dò ra ai có ghi chú nào)');
    ok((await staff2('DELETE', `/api/portal/notes/${nid}`)).status === 404, 'người khác không xóa được');

    // Sửa MỘT PHẦN giữ nguyên phần còn lại.
    ok((await staff('PUT', `/api/portal/notes/${nid}`, { pinned: false })).status === 200, 'bỏ ghim');
    const g2 = ((await staff('GET', '/api/portal/notes')).data.rows || []).find((x) => x.id === nid);
    ok(g2 && g2.pinned === 0 && g2.title === 'Việc cần nhớ' && g2.body === 'Gọi lại cho bên thi công', 'sửa một phần giữ nguyên tiêu đề và nội dung', g2);
    ok((await staff('PUT', `/api/portal/notes/${nid}`, { title: '', body: '' })).status === 400, 'xóa sạch cả tiêu đề lẫn nội dung: 400');
    ok((await staff('DELETE', `/api/portal/notes/${nid}`)).status === 200, 'xóa ghi chú');
    ok((await staff('DELETE', `/api/portal/notes/${nid}`)).status === 404, 'xóa hai lần: 404');

    // --- tài liệu ghim
    r = await staff('GET', '/api/portal/pinned-docs');
    ok(r.status === 200 && Array.isArray(r.data.rows), 'đọc được danh sách tài liệu ghim', r.status);
    ok((await staff('POST', '/api/portal/pinned-docs', {})).status === 400, 'thiếu tài liệu: 400');
    ok((await staff('POST', '/api/portal/pinned-docs', { drive_file_id: 99999999 })).status === 404, 'tài liệu không có thật: 404');

    // Tự tạo một tài liệu trong kho rồi ghim: chỉ ghim được tài liệu CỦA CHÍNH MÌNH.
    const mk = await staff('POST', '/api/drive/docs', { name: `Ghi chú riêng ${Date.now() % 100000}`, space: 'my' });
    if (mk.status === 200 && mk.data.id) {
      const fid = mk.data.id;
      r = await staff('POST', '/api/portal/pinned-docs', { drive_file_id: fid, note: 'Xem lại cuối tuần' });
      ok(r.status === 200 && r.data.id > 0, 'ghim tài liệu của chính mình', r.data);
      const pid2 = r.data.id;
      ok((await staff('POST', '/api/portal/pinned-docs', { drive_file_id: fid })).status === 409, 'ghim lại tài liệu đã ghim: 409');
      const ds = (await staff('GET', '/api/portal/pinned-docs')).data.rows || [];
      ok(ds.some((x) => x.id === pid2 && x.drive_file_id === fid && x.name), 'tài liệu ghim trả kèm tên tài liệu', ds.length);
      ok(!((await staff2('GET', '/api/portal/pinned-docs')).data.rows || []).some((x) => x.id === pid2), 'người khác không thấy tài liệu tôi ghim');
      ok((await staff2('POST', '/api/portal/pinned-docs', { drive_file_id: fid })).status === 404, 'người khác không ghim được tài liệu của tôi');
      ok((await staff2('DELETE', `/api/portal/pinned-docs/${pid2}`)).status === 404, 'người khác không bỏ ghim hộ được');
      ok((await staff('DELETE', `/api/portal/pinned-docs/${pid2}`)).status === 200, 'bỏ ghim');
      ok((await staff('DELETE', `/api/portal/pinned-docs/${pid2}`)).status === 404, 'bỏ ghim hai lần: 404');
    } else {
      ok(false, 'không tạo được tài liệu trong kho để thử ghim (phép kiểm chưa phủ được phần ghim)', mk.data);
    }
  }
}

process.exit(E.report(pass, fail));
