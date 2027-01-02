'use strict';
/**
 * Kiểm thử vòng quét SSE của thông báo (hệ quả bên lề của lớp Rust).
 * Chạy: node server/core/notify-sse-sweep.test.js
 *
 * Vì sao có tệp này: thông báo do bản Rust ghi THẲNG vào bảng `notifications` không đi qua
 * `notify.send` nên không có lượt đẩy SSE nào — chuông trên giao diện im lặng tới khi tải lại
 * trang. Cổng kiểm hợp đồng không thấy lớp lỗi này vì nó chỉ so thân JSON của lời gọi.
 */
const assert = require('assert');
const { createNotify } = require('./services');

/** CSDL giả tối thiểu: đủ cho `value`, `all` và bộ đếm id tăng dần. */
function fakeDb(rows = []) {
  return {
    rows,
    value(sql) {
      if (/MAX\(id\)/.test(sql)) return rows.reduce((m, r) => Math.max(m, r.id), 0);
      return 0;
    },
    all(sql, last, limit) {
      return rows.filter((r) => r.id > Number(last)).slice(0, Number(limit));
    },
    run() { return { id: 0 }; }
  };
}
function fakeSettings(init = {}) {
  const kho = { ...init };
  return {
    kho,
    get(k, d) { return Object.prototype.hasOwnProperty.call(kho, k) ? kho[k] : d; },
    set(k, v) { kho[k] = v; }
  };
}
/** Một "trình duyệt đang mở" của người dùng uid: ghi lại mọi khung SSE nhận được. */
function openSse(notify, uid) {
  const viet = [];
  const res = {
    writeHead() { return this; },
    write(s) { viet.push(s); return true; },
  };
  const req = { user: { id: uid }, on() {} };
  notify.sseHandler(req, res);
  return viet;
}

// ── 1. Lần chạy đầu trên CSDL đã có dữ liệu: CHỈ đặt mốc, không dội lại lịch sử ──
{
  const db = fakeDb([
    { id: 1, user_id: 7, type: 'kpi.review', title: 'Cũ 1', body: '', link: '/kpi', created_at: '2027-01-01 08:00:00', action: 1 },
    { id: 2, user_id: 7, type: 'kpi.review', title: 'Cũ 2', body: '', link: '/kpi', created_at: '2027-01-01 08:01:00', action: 0 }
  ]);
  const st = fakeSettings();
  const notify = createNotify(db, {}, st);
  const khung = openSse(notify, 7);
  const soKhungDauVao = khung.length; // lời chào `hello`
  assert.strictEqual(notify.sweepSse(), 0, 'lần đầu không đẩy gì');
  assert.strictEqual(Number(st.get(notify.SSE_SWEEP_KEY, -1)), 2, 'lần đầu đặt mốc ở dòng mới nhất');
  assert.strictEqual(khung.length, soKhungDauVao, 'không dội lại thông báo cũ vào mặt người dùng');
}

// ── 2. Thông báo MỚI (do Rust ghi) được đẩy SSE đúng một lần ──
{
  const db = fakeDb([]);
  const st = fakeSettings();
  const notify = createNotify(db, {}, st);
  notify.sweepSse(); // đặt mốc trên bảng trống
  assert.strictEqual(Number(st.get(notify.SSE_SWEEP_KEY, -1)), 0, 'bảng trống thì mốc là 0, không phải "chưa quét"');
  const khung = openSse(notify, 7);
  db.rows.push({ id: 5, user_id: 7, type: 'kpi.review', title: 'Phiếu chờ duyệt', body: 'Thân', link: '/kpi/5', created_at: '2027-01-02 09:00:00', action: 1 });
  assert.strictEqual(notify.sweepSse(), 1, 'đẩy đúng 1 thông báo');
  const moi = khung.filter((x) => x.includes('event: notification'));
  assert.strictEqual(moi.length, 1, 'trình duyệt nhận đúng một khung thông báo');
  const data = JSON.parse(moi[0].match(/data: (.*)\n/)[1]);
  assert.strictEqual(data.id, 5);
  assert.strictEqual(data.title, 'Phiếu chờ duyệt');
  assert.strictEqual(data.link, '/kpi/5');
  assert.strictEqual(data.action, true, 'cờ "cần xử lý" giữ nguyên kiểu boolean như `send()`');
  // Quét lại KHÔNG được đẩy trùng.
  assert.strictEqual(notify.sweepSse(), 0, 'quét lại không đẩy trùng');
  assert.strictEqual(khung.filter((x) => x.includes('event: notification')).length, 1, 'vẫn đúng một khung sau lần quét thứ hai');
}

// ── 3. Thông báo của người KHÁC không lọt sang trình duyệt này ──
{
  const db = fakeDb([]);
  const st = fakeSettings();
  const notify = createNotify(db, {}, st);
  notify.sweepSse();
  const cuaBay = openSse(notify, 7);
  db.rows.push({ id: 9, user_id: 8, type: 'kpi.review', title: 'Của người khác', body: '', link: '/kpi/9', created_at: '2027-01-02 09:05:00', action: 0 });
  notify.sweepSse();
  assert.strictEqual(cuaBay.filter((x) => x.includes('event: notification')).length, 0, 'không lộ thông báo của người khác');
  assert.strictEqual(Number(st.get(notify.SSE_SWEEP_KEY, -1)), 9, 'mốc vẫn tiến qua dòng của người không online');
}

// ── 4. Không ai mở trình duyệt: mốc GIỮ NGUYÊN để vòng sau còn đẩy được ──
{
  const db = fakeDb([]);
  const st = fakeSettings();
  const notify = createNotify(db, {}, st);
  notify.sweepSse();
  db.rows.push({ id: 11, user_id: 7, type: 'kpi.review', title: 'Chưa ai mở', body: '', link: '/kpi/11', created_at: '2027-01-02 09:10:00', action: 1 });
  assert.strictEqual(notify.sweepSse(), 0, 'không ai online thì không đẩy');
  assert.strictEqual(Number(st.get(notify.SSE_SWEEP_KEY, -1)), 0, 'mốc KHÔNG tiến khi chưa ai mở — nếu tiến thì thông báo mất hẳn');
  const khung = openSse(notify, 7);
  assert.strictEqual(notify.sweepSse(), 1, 'người dùng mở trình duyệt ở vòng sau thì vẫn nhận được');
  assert.strictEqual(khung.filter((x) => x.includes('event: notification')).length, 1);
}

// ── 5. Không có `settings` thì im lặng bỏ qua, không làm sập tiến trình nền ──
{
  const notify = createNotify(fakeDb([]), {});
  assert.strictEqual(notify.sweepSse(), 0, 'thiếu settings thì trả 0, không ném lỗi');
}

console.log('notify-sse-sweep: 15 phép kiểm ĐẠT');
