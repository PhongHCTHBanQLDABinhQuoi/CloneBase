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
  // ── Thông báo do bản RUST ghi thẳng vào bảng vẫn phải ra email ────────────────────────────
  // Lỗi có thật đã vá 31/12: bản Rust phục vụ 100% HTTP và ghi thông báo THẲNG vào bảng
  // `notifications` (36 chỗ), không qua `createNotify` của Node, nên hook `afterSend` cũ không
  // bắt được -> người dùng đã bật "nhận email nhóm X" mà không nhận được thư nào. Nay tác vụ
  // `core.notify_mail` quét bảng. Phép kiểm dưới đây mô phỏng ĐÚNG cách Rust ghi: chèn thẳng.
  {
    const { mail, settings } = ctx;
    for (const [k, v] of [['mail.host', 'smtp.test'], ['mail.port', 25], ['mail.from_addr', 'he-thong@test.vn'], ['mail.from_name', 'Thu thu nghiem']]) settings.set(k, v);
    ok(mail.isConfigured(), 'đã cấu hình máy chủ thư để kiểm');
    // CSDL kiểm là bản mới dựng, chưa chắc có ai đặt địa chỉ thư — tự đặt cho người đầu tiên.
    const uid = db.get(`SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' ORDER BY id LIMIT 1`);
    ok(!!uid, 'có người dùng còn hoạt động để kiểm');
    db.run(`UPDATE users SET email = ?, email_notify = ? WHERE id = ?`, 'nguoi.kiem.thu@test.vn', JSON.stringify(['tasks']), uid.id);
    const dem = () => Number(db.value(`SELECT COUNT(*) FROM email_queue WHERE user_id = ? AND kind = 'notify:tasks'`, uid.id));
    const truoc = dem();
    // Lần quét đầu (chưa có mốc) chỉ ĐẶT MỐC, không dội lại cả lịch sử. `null` = chưa quét bao giờ;
    // 0 nghĩa KHÁC hẳn: đã quét tới 0, tức bảng còn trống lúc đặt mốc.
    settings.set('mail.notify_swept_id', null);
    ok(mail.sweepNotifyMail() === 0 && dem() === truoc, 'lần quét đầu chỉ đặt mốc, không gửi lại lịch sử');
    const chen = (title, type, at) => db.run(`INSERT INTO notifications (user_id, type, title, body, link, is_read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)`,
      uid.id, type, title, 'Hạn hoàn thành hôm nay', '/tasks/1', at || ctx.now());
    chen('Sắp đến hạn: Rà soát hồ sơ', 'task.due_soon');
    ok(mail.sweepNotifyMail() >= 1 && dem() === truoc + 1, 'thông báo ghi thẳng vào bảng đã được xếp thành email', { truoc, sau: dem() });
    const thu = db.get(`SELECT subject, body_text FROM email_queue WHERE user_id = ? AND kind = 'notify:tasks' ORDER BY id DESC LIMIT 1`, uid.id);
    ok(/Sắp đến hạn: Rà soát hồ sơ/.test(thu.subject || '') && /Hạn hoàn thành hôm nay/.test(thu.body_text || ''), 'thư mang đúng tiêu đề và nội dung của thông báo', thu && thu.subject);
    // Gọi lại KHÔNG được gửi trùng (mốc chỉ tiến).
    ok(mail.sweepNotifyMail() === 0 && dem() === truoc + 1, 'quét lại không gửi trùng');
    // Nhóm người dùng KHÔNG chọn thì không gửi.
    chen('Đề xuất mới chờ duyệt', 'request.created');
    mail.sweepNotifyMail();
    ok(Number(db.value(`SELECT COUNT(*) FROM email_queue WHERE user_id = ? AND kind = 'notify:requests'`, uid.id)) === 0, 'nhóm người dùng không chọn thì không gửi email');
    // Thông báo quá cũ thì bỏ qua, nhưng mốc vẫn phải tiến (nếu không sẽ kẹt mãi).
    const cu = new Date(Date.now() - 48 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
    chen('Sắp đến hạn: việc tồn đọng', 'task.due_soon', cu);
    const mocTruoc = Number(settings.get('mail.notify_swept_id', 0));
    mail.sweepNotifyMail();
    ok(dem() === truoc + 1 && Number(settings.get('mail.notify_swept_id', 0)) > mocTruoc, 'thông báo quá cũ bị bỏ qua nhưng mốc vẫn tiến');
  }
  console.log(`KẾT QUẢ TRONG TIẾN TRÌNH: ${pass} đạt, ${fail} lỗi`);
  cleanup(CTX);
  process.exit(E.report(pass, fail));
})().catch((e) => { console.error(e); cleanup(CTX); process.exit(1); });
