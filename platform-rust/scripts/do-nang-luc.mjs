#!/usr/bin/env node
// Dò một NĂNG LỰC ở CẢ HAI BẢN (Node + Rust), KHÔNG cắt bớt kết quả.
//
// Vì sao có tệp này: đêm 31/12/2026, khi soát lại 135 dòng "Cần máy chủ" của
// `docs/giao-dien/BASE-LARK-CON-THIEU.md`, bảy lần kết luận "chưa có" hoá ra sai — việc đã làm
// xong từ lâu. Nguyên nhân lặp đi lặp lại đúng ba kiểu:
//   1. Dò bằng `grep … | head -3` cho gọn rồi đọc "không thấy" thành "không có". `head` CẮT BẰNG
//      CHỨNG, không phải KHÔNG CÓ BẰNG CHỨNG. (Dòng 548 nằm ở kết quả thứ 4 nên bị cắt đúng nó.)
//   2. Chỉ dò MỘT BẢN rồi kết luận cho cả hệ thống.
//   3. Dò theo CƠ CHẾ mình đoán sẵn (một tên tuyến, một tên lớp) thay vì theo NĂNG LỰC cần tìm —
//      suýt dựng trùng cả một tuyến đã có, kèm bản sao thứ hai của luật phân quyền.
//
// Dùng:  node platform-rust/scripts/do-nang-luc.mjs <phân-hệ> <từ-khoá…>
// Ví dụ: node platform-rust/scripts/do-nang-luc.mjs training "xlsx|as_xlsx|ack"
//
// In ra: (a) ĐẾM TỔNG số dòng khớp trước — để biết mình đang nhìn bao nhiêu phần của sự thật;
//        (b) TOÀN BỘ dòng khớp ở cả hai bản, không cắt;
//        (c) TOÀN BỘ tuyến thật của phân hệ ở cả hai bản — vì nhiều năng lực không nằm ở tuyến
//            riêng mà đã được GỘP SẴN vào phản hồi của tuyến chi tiết.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const [, , mod, ...kws] = process.argv;
if (!mod) {
  console.error('Thiếu tên phân hệ. Ví dụ: node platform-rust/scripts/do-nang-luc.mjs training "xlsx|ack"');
  process.exit(2);
}
const goc = path.resolve(__dirname, '..', '..');
const vung = [
  ['Rust', path.join(goc, 'platform-rust', 'crates', 'platform-web', 'src'), /\.rs$/],
  ['Node', path.join(goc, 'server'), /\.(js|mjs)$/],
];

function quet(dir, hop) {
  const ra = [];
  const di = (d) => {
    let ds;
    try { ds = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ds) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') di(p); } else if (hop.test(e.name)) ra.push(p);
    }
  };
  di(dir);
  return ra;
}

// Tệp "thuộc" phân hệ: tên tệp hoặc tên thư mục cha có chứa tên phân hệ.
const thuoc = (p) => path.relative(goc, p).replace(/\\/g, '/').toLowerCase().includes(mod.toLowerCase());
const re = kws.length ? new RegExp(kws.join('|'), 'i') : null;
const tuyenRust = /\.route\(\s*"([^"]+)"/g;
const tuyenNode = /\br\.(get|post|put|patch|delete)\(\s*'([^']*)'/g;

for (const [ten, dir, hop] of vung) {
  const teps = quet(dir, hop);
  const cua = teps.filter(thuoc);
  console.log(`\n${'='.repeat(78)}\n== ${ten}: ${cua.length} tệp thuộc phân hệ \`${mod}\` (trên tổng ${teps.length})`);

  if (re) {
    // (a)+(b): đếm trước, rồi in TẤT CẢ — chủ ý không có `head`, không có giới hạn.
    const hit = [];
    for (const f of teps) {
      const noi = fs.readFileSync(f, 'utf8').split('\n');
      noi.forEach((l, i) => { if (re.test(l)) hit.push([path.relative(goc, f).replace(/\\/g, '/'), i + 1, l.trim()]); });
    }
    const trong = hit.filter((h) => thuoc(path.join(goc, h[0])));
    console.log(`\n-- Khớp từ khoá: ${trong.length} dòng TRONG phân hệ, ${hit.length} dòng trên toàn bản ${ten}.`);
    console.log('   (Nếu con số ngoài phân hệ lớn hơn hẳn, năng lực có thể nằm ở phân hệ KHÁC — đọc hết trước khi kết luận.)');
    for (const [f, n, l] of hit) console.log(`   ${f}:${n}: ${l.slice(0, 200)}`);
  }

  // (c): toàn bộ tuyến thật của phân hệ.
  const ds = new Set();
  for (const f of cua) {
    const noi = fs.readFileSync(f, 'utf8');
    for (const m of noi.matchAll(ten === 'Rust' ? tuyenRust : tuyenNode)) ds.add(ten === 'Rust' ? m[1] : `${m[1].toUpperCase()} ${m[2]}`);
  }
  console.log(`\n-- Tuyến thật (${ds.size}):`);
  for (const t of [...ds].sort()) console.log(`   ${t}`);
}

console.log(`\n${'='.repeat(78)}`);
console.log('Trước khi kết luận "CHƯA CÓ", tự hỏi đủ ba câu:');
console.log('  1. Đã đọc HẾT số dòng khớp ở trên chưa, hay mới nhìn vài dòng đầu?');
console.log('  2. Đã xem CẢ HAI bản chưa? Việc có thể chạy ở bản kia (ví dụ: Rust xếp hàng, Node gửi thư).');
console.log('  3. Năng lực này có thể đã được GỘP SẴN vào phản hồi của một tuyến chi tiết, thay vì có tuyến riêng?');
