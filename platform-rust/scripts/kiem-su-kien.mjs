#!/usr/bin/env node
// Rà xem bản Rust có phát ĐỦ các sự kiện mà bộ nghe của Node đang trông chờ hay không.
//
// Vì sao cần. Cổng kiểm hợp đồng đối chiếu **phản hồi HTTP** của hai bản. Mọi thứ xảy ra **bên lề**
// phản hồi — phát sự kiện, webhook ra ngoài, liên kết tự động, xếp thư — nó **không nhìn thấy**. Vì
// bản Rust nay phục vụ 100% HTTP, một sự kiện mà Node vẫn phát còn Rust thì không sẽ làm webhook và
// liên kết tự động **lặng lẽ ngừng chạy** mà **cổng vẫn xanh**. Đêm 31/12/2026 đã dính đúng vậy ở
// `citizen.petition.created` (vào sổ đơn thư).
//
// Dùng:  node platform-rust/scripts/kiem-su-kien.mjs
// Mã thoát khác 0 nếu có sự kiện thiếu.
//
// ⚠️ HAI CÁI BẪY ĐÃ MẮC KHI VIẾT CHÍNH TỆP NÀY, đã vá — đừng lặp lại:
//   1. **Dò theo TÊN xuất hiện trong mã** cho ra "10/19 thiếu" — sai hẳn, vì phần lớn chuỗi đó là
//      **tên nhật ký kiểm toán và khoá quyền**, không phải lệnh phát. Phải dò theo **CHỖ GỌI**.
//   2. Dò chỗ gọi **theo từng dòng** lại cho ra 2 thiếu oan (`docs.incoming.created`,
//      `docs.outgoing.issued`) vì `ev.emit(` xuống dòng rồi mới tới tên. Phải đọc **cả khối**.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const goc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { STANDARD_EVENTS } = createRequire(import.meta.url)(path.join(goc, 'server', 'core', 'webhooks.js'));

const teps = [];
(function quet(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) quet(p); else if (e.name.endsWith('.rs')) teps.push(p);
  }
}(path.join(goc, 'platform-rust', 'crates', 'platform-web', 'src')));

// Chỗ gọi lệnh phát. Cách dò: tìm lệnh gọi, **đếm ngoặc cân bằng** để lấy đúng cả khối đối số
// (payload hay có `json!({…})` lồng bên trong), rồi lấy **MỌI** chuỗi dạng `a.b` trong khối đó.
//
// ⚠️ BA CÁI BẪY ĐÃ MẮC KHI VIẾT CHÍNH ĐOẠN NÀY — cả ba đều cho kết quả SAI mà trông rất thuyết phục:
//   1. Dò theo **TÊN xuất hiện trong mã** ⇒ "10/19 thiếu". Sai hẳn: phần lớn chuỗi đó là **tên nhật
//      ký kiểm toán và khoá quyền** (`hrm.manage`, `esign.use`…), không phải lệnh phát.
//   2. Dò chỗ gọi **theo từng dòng** ⇒ thiếu oan `docs.incoming.created`, `docs.outgoing.issued`:
//      `ev.emit(` xuống dòng rồi mới tới tên.
//   3. Lấy **literal ĐẦU TIÊN** trong khối ⇒ thiếu oan `request.returned`: tên nằm trong một biểu
//      thức `if reject { "request.rejected" } else { "request.returned" }`.
// Và một cách nữa đã thử rồi bỏ: "ngó lại ~220 ký tự phía trước tên" — bắt đủ, nhưng **quá rộng**,
// dễ báo "có" cho một tên chỉ tình cờ nằm gần một lệnh phát khác. Với công cụ đi tìm lỗ hổng thì
// báo "có" nhầm nguy hiểm hơn hẳn báo "thiếu" nhầm.
// Giới hạn còn lại, nói thẳng: lấy MỌI literal trong khối nên nếu một tên sự kiện tình cờ nằm
// trong payload của một lệnh phát KHÁC thì nó bị tính là "có". Hiện không có trường hợp nào như
// vậy (đã thử phá: bẻ đúng một lệnh phát thì tệp này báo THIẾU ngay). Thấy kết quả đáng ngờ thì
// mở thẳng dòng mã mà cột bên phải chỉ tới.
const noi = new Map();
const GOI = /(?:^|[^a-z_])(?:emit|emit_task|emit_after_commit|queue_event)\s*\(/g;
for (const f of teps) {
  const t = fs.readFileSync(f, 'utf8');
  for (const m of t.matchAll(GOI)) {
    const mo = m.index + m[0].length - 1;
    let sau = 0; let j = mo;
    for (; j < t.length; j++) {
      if (t[j] === '(') sau++;
      else if (t[j] === ')' && --sau === 0) break;
    }
    const khoi = t.slice(mo, j + 1);
    for (const g of khoi.matchAll(/"([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+)"/g)) {
      if (!noi.has(g[1])) noi.set(g[1], `${path.relative(goc, f).replace(/\\/g, '/')}:${t.slice(0, mo).split('\n').length}`);
    }
  }
}

// Sự kiện mà Node NGHE đích danh — hỏng thì một mạch nghiệp vụ đứt hẳn, không chỉ webhook.
const nghe = new Map();
(function quetJs(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') quetJs(p); } else if (/\.(js|mjs|cjs)$/.test(e.name)) {
      const t = fs.readFileSync(p, 'utf8');
      t.split('\n').forEach((l, i) => {
        const m = /events\.on\('([a-z0-9_.]+)'/.exec(l);
        if (m) nghe.set(m[1], `${path.relative(goc, p).replace(/\\/g, '/')}:${i + 1}`);
      });
    }
  }
}(path.join(goc, 'server')));

let thieu = 0;
const bang = (nhan, ds, chu) => {
  console.log(`\n== ${nhan} (${ds.length})`);
  for (const [n, o] of ds) {
    const w = noi.get(n);
    if (!w) thieu++;
    console.log(`  ${w ? 'có   ' : 'THIẾU'}  ${n.padEnd(30)} ${w || `← ${chu} ${o}`}`);
  }
};
bang('Sự kiện chuẩn của webhook', STANDARD_EVENTS.map((e) => [e.name || e, '']), '');
bang('Sự kiện Node nghe đích danh', [...nghe], 'Node nghe ở');

console.log(`\nRust phát tất cả ${noi.size} tên sự kiện khác nhau.`);
if (thieu) {
  console.log(`\n⛔ THIẾU ${thieu} sự kiện — webhook và liên kết tự động gắn với chúng KHÔNG chạy, mà cổng kiểm vẫn xanh.`);
  console.log('   Vá: phát qua cầu nối A3 (`crate::events`) ngay sau khi ghi xong, payload TỐI THIỂU, giữ y bộ trường của bản Node.');
} else {
  console.log('\nKhông thiếu sự kiện nào.');
}
process.exitCode = thieu ? 1 : 0;
