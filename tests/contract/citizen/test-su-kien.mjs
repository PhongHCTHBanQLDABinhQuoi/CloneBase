// Sự kiện `citizen.petition.created` phải ra tới bộ nghe của Node: node test-su-kien.mjs setup|check
//
// Vì sao cần phép kiểm này. Tuyến `POST /api/citizen/petitions` nay do bản RUST xử lý, nhưng bộ
// nghe sự kiện (webhook đã đăng ký, liên kết tự động, KPI) nằm trong tiến trình NODE. Bản ghi do
// Rust tạo KHÔNG tự kích hoạt bộ nghe đó — Rust phải phát sang Node qua cầu nối A3
// (`crate::events`). Lỗi có thật đã vá 31/12: Rust vào sổ đơn mà **không phát gì**, nên webhook và
// liên kết tự động của sổ đơn thư lặng lẽ ngừng chạy. Cổng kiểm hợp đồng **không thấy được** lỗi
// kiểu này vì nó chỉ đối chiếu phản hồi HTTP, còn đây là hệ quả bên lề.
//
// PHỤ THUỘC SQLite: bước check đọc bảng webhook_deliveries trong DB_PATH.
import { DatabaseSync } from 'node:sqlite';
import E from '../lib/env.cjs';

const [mode] = process.argv.slice(2);
const BASE = E.BASE;
const ADMIN_PW = E.env.ADMIN_PW;
const EV = 'citizen.petition.created';

// Đăng nhập dùng `E.rawLogin` của chính bộ kiểm: nó thử lần lượt mật khẩu ban đầu rồi mật khẩu
// dùng chung (tài khoản admin có thể đã bị đổi mật khẩu ở bước chuẩn bị), và đã lo sẵn phần cookie
// cùng header chống CSRF `X-Requested-With`.

if (mode === 'setup') {
  const call = await E.rawLogin('admin', [ADMIN_PW, E.env.TEST_PW]);
  const r = await call('POST', '/api/admin/webhooks', { name: 'Kiem thu su kien So don thu', url: 'http://127.0.0.1:9/hook', events: [EV] });
  console.log('webhook', r.status);
  // KHÔNG process.exit() ở đây — xem chú thích cùng cảnh trong docs-esign/test-events.mjs
  // (thoát ngay sau một POST trúng lúc socket keep-alive đóng dở ⇒ libuv abort trên Windows).
  process.exitCode = E.report(r.status === 200 ? 1 : 0, r.status === 200 ? 0 : 1);
  if (r.status !== 200) console.log('  ✗ không đăng ký được webhook', r.status, JSON.stringify(r.data).slice(0, 200));
} else {
  let pass = 0; let fail = 0;
  const ok = (c, m, x) => { if (c) pass++; else { fail++; console.log('  ✗', m, x !== undefined ? JSON.stringify(x).slice(0, 300) : ''); } };
  const db = new DatabaseSync(E.env.DB_PATH, { readOnly: true });
  const rows = db.prepare('SELECT event, payload FROM webhook_deliveries WHERE event = ? ORDER BY id').all(EV);
  const pick = (b) => b.data || b.payload || b;
  const ps = rows.map((x) => pick(JSON.parse(x.payload)));
  ok(ps.length >= 3, `Sự kiện ${EV} được phát khi vào sổ đơn (${ps.length} lượt)`, ps.length);
  ok(ps.every((p) => p.id && p.type === 'citizen_petition' && p.actor_id), 'Dữ liệu gửi đi tối thiểu { id, type, actor_id }', ps[0]);
  ok(ps.every((p) => /^Đơn \S+/.test(String(p.title || '')) && p.url === `/citizen/${p.id}`), 'Tiêu đề "Đơn <mã>" và đường dẫn mở đúng đơn', ps[0] && [ps[0].title, ps[0].url]);
  // Giới hạn lộ thông tin. Node chuẩn hoá payload webhook về đúng một bộ trường
  // (event, id, type, actor_id, occurred_at, title, url) nên các trường thừa bị bỏ — phép kiểm này
  // khoá lại chính điều đó: KHÔNG được có danh tính, số giấy tờ hay địa chỉ người gửi đơn lọt ra.
  const het = JSON.stringify(ps);
  ok(!/full_name|petitioners|id_number|address|\bphone\b|summary/.test(het), 'Không gửi kèm danh tính, số giấy tờ, địa chỉ hay nội dung đơn', het.slice(0, 200));
  const thua = [...new Set(ps.flatMap((p) => Object.keys(p)))].filter((k) => !['event', 'id', 'type', 'actor_id', 'occurred_at', 'title', 'url'].includes(k));
  ok(thua.length === 0, 'Không có trường nào ngoài bộ trường chuẩn của webhook', thua);
  db.close();
  process.exitCode = E.report(pass, fail);
}
