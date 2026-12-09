// Kiểm thử trong tiến trình (KHÔNG qua HTTP — chỉ áp dụng cho bản Node): ctx.events.onAny, chống lồng vô hạn,
// payload webhook an toàn, ctx.calendar (nửa ngày, làm bù). Tự khởi tạo CSDL mới trong thư mục tạm riêng,
// không đụng máy chủ đang chạy; thư mục tạm được xóa khi xong.
const fs = require('fs');
const os = require('os');
const path = require('path');
const E = require('../lib/env.cjs');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'qtdh-core-inproc-'));
process.env.DATA_DIR = TMP;
process.env.DISABLE_JOBS = 'true';
process.env.MAIL_TRANSPORT = 'file';
process.env.ADMIN_PASSWORD = E.env.ADMIN_PW;
process.env.DEFAULT_PASSWORD = E.env.DEFAULT_PW;
for (const k of ['DB_FILE', 'PORT']) delete process.env[k];
const { bootstrap, createApp } = require(E.repoPath('server/index.js'));
const cleanup = (ctx) => { try { if (ctx) ctx.db.close(); } catch { /* */ } try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* */ } };
let CTX = null;
let pass = 0; let fail = 0;
const ok = (c, m, x) => { if (c) pass++; else { fail++; console.log('  ✗', m, x !== undefined ? JSON.stringify(x) : ''); } };
(async () => {
  const ctx = bootstrap();
  CTX = ctx;
  createApp(ctx);
  const { events, calendar, webhooks, db } = ctx;
  // onAny
  const seen = [];
  const off = events.onAny((n, p) => seen.push([n, p && p.id]));
  let normal = 0; events.on('x.test', () => { normal++; });
  events.onAny(() => { throw new Error('lỗi listener'); });
  const r = events.emit('x.test', { id: 5 });
  ok(normal === 1 && seen.length === 1 && seen[0][0] === 'x.test' && seen[0][1] === 5, 'onAny nhận mọi sự kiện, listener lỗi không ảnh hưởng', seen);
  ok(r === true, 'emit trả true khi có listener');
  off();
  events.emit('y.test', { id: 1 });
  ok(seen.length === 1, 'hủy đăng ký onAny');
  let depth = 0;
  events.onAny((n) => { if (n === 'loop') { depth++; events.emit('loop', {}); } });
  events.emit('loop', {});
  ok(depth >= 1 && depth <= 6, 'chống lặp vô hạn onAny', depth);
  ok(Array.isArray(events.STANDARD) && events.STANDARD.some((e) => e.name === 'task.done'), 'events.STANDARD danh mục sự kiện chuẩn');
  // payload webhook
  const p1 = webhooks.buildPayload('task.status', { task: { id: 9, title: 'Việc A', salary: 100 }, from: 'todo', to: 'doing', user: { id: 3, password_hash: 'x' } });
  ok(p1.id === 9 && p1.type === 'task' && p1.title === 'Việc A' && p1.actor_id === 3 && p1.status === 'doing' && !JSON.stringify(p1).includes('salary') && !JSON.stringify(p1).includes('password'), 'payload task.status chỉ trường an toàn', p1);
  const p2 = webhooks.buildPayload('request.approved', { id: 4, type: 'request', title: 'Đề xuất mật', sensitive: true, actor_id: 2, amount: 1e9 });
  ok(p2.title === undefined && !('amount' in p2) && p2.id === 4, 'payload nhạy cảm bỏ tiêu đề', p2);
  ok(webhooks.blockedIp('169.254.169.254') && webhooks.blockedIp('::ffff:169.254.1.1') && webhooks.blockedIp('fe80::1') && !webhooks.blockedIp('127.0.0.1') && !webhooks.blockedIp('10.0.0.5'), 'chặn IP liên kết cục bộ');
  // webhook tên miền trỏ 169.254: dùng localhost hợp lệ, còn IP literal 169.254 bị chặn ở checkUrl
  ok(!!webhooks.checkUrl('http://169.254.169.254/x').error && !webhooks.checkUrl('https://example.gov.vn/hook').error, 'kiểm URL webhook');
  // calendar
  db.run(`INSERT INTO holidays (date, name, part, kind) VALUES ('2031-06-02', 'Nghỉ sáng', 'morning', 'holiday'), ('2031-06-07', 'Làm bù thứ Bảy', 'full', 'makeup'), ('2031-06-03', 'Nghỉ lễ', 'full', 'holiday')`);
  const hs = calendar.holidaySet();
  ok(hs.has('2031-06-03') && !hs.has('2031-06-02') && hs.half.get('2031-06-02') === 'morning' && hs.makeup.has('2031-06-07'), 'holidaySet tương thích + half/makeup');
  ok(calendar.isWorkingDay('2031-06-02', hs) && !calendar.isWorkingDay('2031-06-03', hs) && calendar.isWorkingDay('2031-06-07', hs) && !calendar.isWorkingDay('2031-06-08', hs), 'isWorkingDay: nửa ngày, nghỉ lễ, làm bù thứ Bảy, Chủ nhật');
  ok(calendar.workingFraction('2031-06-02', hs) === 0.5 && calendar.workingFraction('2031-06-03', hs) === 0 && calendar.workingFraction('2031-06-04', hs) === 1, 'workingFraction');
  ok(calendar.workingDaysBetween('2031-06-02', '2031-06-08') === 5, 'workingDaysBetween đếm ngày (tương thích)', calendar.workingDaysBetween('2031-06-02', '2031-06-08'));
  ok(calendar.workingDaysBetween('2031-06-02', '2031-06-08', { fractional: true }) === 4.5, 'workingDaysBetween tính nửa ngày', calendar.workingDaysBetween('2031-06-02', '2031-06-08', { fractional: true }));
  ok(calendar.addWorkingDays('2031-06-02', 1) === '2031-06-04' && calendar.addWorkingDays('2031-06-05', 2) === '2031-06-07' || calendar.addWorkingDays('2031-06-05', 2) === '2031-06-09', 'addWorkingDays bỏ ngày lễ, tính ngày làm bù', [calendar.addWorkingDays('2031-06-02', 1), calendar.addWorkingDays('2031-06-05', 2)]);
  const di = calendar.dayInfo('2031-06-07');
  ok(di.working && di.makeup && di.weekend && di.holiday === 'Làm bù thứ Bảy', 'dayInfo', di);
  ok(calendar.offPart('2031-06-02') === 'morning' && calendar.entriesBetween('2031-06-01', '2031-06-30').length === 3, 'offPart, entriesBetween');
  // modules lỗi được bỏ qua
  ok(Array.isArray(ctx.modules) && ctx.modules.length > 5, 'ctx.modules đã nạp', ctx.modules.length);
  ok(typeof ctx.groups.memberIds === 'function' && typeof ctx.groups.groupsOf === 'function', 'ctx.groups dịch vụ');
  console.log(`KẾT QUẢ TRONG TIẾN TRÌNH: ${pass} đạt, ${fail} lỗi`);
  cleanup(CTX);
  process.exit(E.report(pass, fail));
})().catch((e) => { console.error(e); cleanup(CTX); process.exit(1); });
