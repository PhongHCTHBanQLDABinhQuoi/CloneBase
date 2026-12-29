// kiem-danh-tinh-co-quan.mjs — chặn đóng cứng danh tính cơ quan trong mã Rust.
//
// Vì sao có tệp này: CloneBase phải là "cái bàn" bán được cho nhiều cơ quan, không phải
// bản sao cấu hình của Ban QLDA Bình Quới (HCTH chốt hướng 29/12/2026). Ngày 29/12 đã dọn
// 26 chỗ tên phòng + đưa nơi ký, ký hiệu, ngưỡng đến muộn ra thiết lập. Tệp này KHOÁ lại
// thành quả đó: thêm một chỗ đóng cứng mới là cổng kiểm báo đỏ.
//
// Dùng (từ thư mục gốc kho):
//   node platform-rust/scripts/kiem-danh-tinh-co-quan.mjs
//   node platform-rust/scripts/kiem-danh-tinh-co-quan.mjs --chi-tiet   # in từng dòng
//
// Phân loại mỗi chỗ nhắc tên Ban:
//   - mặc định sau thiết lập  → ĐƯỢC. `setting(db, "org.place", "Bình Quới")` là đúng cách:
//                               cơ quan khác đổi thiết lập, không phải sửa mã.
//   - kiểm thử / dữ liệu mẫu  → ĐƯỢC. Không ra tới người dùng.
//   - ghi chú, ví dụ          → ĐƯỢC. Giải thích vì sao mặc định là vậy.
//   - còn lại                 → ĐẾM. So với mốc dưới đây; vượt mốc là hỏng.
//
// MỐC không phải là "đã xong". Là "chưa dọn tới, nhưng không được tệ thêm". Dọn bớt chỗ
// nào thì hạ mốc chỗ đó xuống — cổng kiểm sẽ nhắc nếu bạn quên hạ.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const GOC = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'crates');
const NEN = join(GOC, 'platform-web', 'src');

const DAU_HIEU = [/Bình Quới/, /BQLDA/, /Ban QLDA/, /BT&PTQĐ/, /QLCTXD/];

// Mốc hiện tại (29/12/2026) — số chỗ "còn lại" mỗi tệp. Tổng 35.
const MOC = {
  'timeoff/plan.rs': 5, 'docs/import.rs': 4, 'citizen/consts.rs': 3, 'gpmb/config.rs': 3,
  'timeoff/tpl.rs': 3, 'payroll/cfg.rs': 2, 'assets_http.rs': 1, 'attendance.rs': 1,
  'citizen/tpl.rs': 1, 'docs.rs': 1, 'hrm.rs': 1, 'ipm/projects.rs': 1, 'kpi/annual.rs': 1,
  'kpi.rs': 1, 'meetings/series_api.rs': 1, 'portal.rs': 1, 'recruit.rs': 1,
  'tables_http.rs': 1, 'timeoff/req.rs': 1, 'timeoff.rs': 1, 'training.rs': 1,
};

const duocThaNhoSetting = (d) => /setting|org\.(name|parent|short_name|place|doc_symbol)/.test(d);
const laKiemThu = (d, t) => /tests\.rs$/.test(t) || /assert|Nguyễn Văn A/.test(d);

// Đánh dấu mọi dòng nằm trong khối `#[cfg(test)]` — đếm ngoặc để biết khối kết thúc ở đâu,
// thay vì đoán "test luôn nằm cuối tệp". Dữ liệu mẫu trong test không ra tới người dùng.
function dongTest(dong) {
  const la = new Array(dong.length).fill(false);
  let cho = false, sau = -1; // sau = độ sâu ngoặc khi khối test bắt đầu
  let sauHt = 0;
  dong.forEach((d, i) => {
    const truoc = sauHt;
    for (const c of d) {
      if (c === '{') sauHt++;
      else if (c === '}') sauHt--;
    }
    if (sau >= 0) {
      la[i] = true;
      if (sauHt <= sau) sau = -1; // khối test đóng
      return;
    }
    if (/#\[cfg\(test\)\]/.test(d)) { cho = true; return; }
    if (cho && sauHt > truoc) { cho = false; sau = truoc; la[i] = true; }
  });
  return la;
}
const laGhiChu = (d) => /^\s*(\/\/\/|\/\/!|\/\/)/.test(d);

function moiTep(thuMuc, ra = []) {
  for (const ten of readdirSync(thuMuc)) {
    const p = join(thuMuc, ten);
    if (statSync(p).isDirectory()) moiTep(p, ra);
    else if (ten.endsWith('.rs')) ra.push(p);
  }
  return ra;
}

const chiTiet = process.argv.includes('--chi-tiet');
const dem = { setting: 0, kiemThu: 0, ghiChu: 0 };
const conLai = new Map();
const dongConLai = [];

for (const tep of moiTep(GOC)) {
  const ten = relative(NEN, tep).split(sep).join('/');
  const dong = readFileSync(tep, 'utf8').split(/\r?\n/);
  const trongTest = dongTest(dong);
  dong.forEach((d, i) => {
    if (!DAU_HIEU.some((r) => r.test(d))) return;
    if (duocThaNhoSetting(d)) return dem.setting++;
    if (trongTest[i] || laKiemThu(d, ten)) return dem.kiemThu++;
    if (laGhiChu(d)) return dem.ghiChu++;
    conLai.set(ten, (conLai.get(ten) || 0) + 1);
    dongConLai.push(`${ten}:${i + 1}  ${d.trim().slice(0, 100)}`);
  });
}

console.log('Kiểm đóng cứng danh tính cơ quan trong mã Rust\n');
console.log(`  mặc định sau thiết lập : ${dem.setting}   (được)`);
console.log(`  kiểm thử / dữ liệu mẫu : ${dem.kiemThu}   (được)`);
console.log(`  ghi chú, ví dụ         : ${dem.ghiChu}   (được)`);
const tong = [...conLai.values()].reduce((a, b) => a + b, 0);
console.log(`  còn lại, so với mốc    : ${tong}\n`);

if (chiTiet) dongConLai.forEach((d) => console.log('   ', d));

if (process.argv.includes('--moc')) {
  console.log('\nMốc để dán vào tệp này:');
  [...conLai].sort((a, b) => b[1] - a[1]).forEach(([t, n]) => console.log(`  '${t}': ${n},`));
}

const loi = [];
for (const [ten, n] of conLai) {
  const moc = MOC[ten] ?? 0;
  if (n > moc) loi.push(`  ${ten}: ${n} chỗ, mốc ${moc} — thêm ${n - moc} chỗ đóng cứng mới`);
}
for (const [ten, moc] of Object.entries(MOC)) {
  const n = conLai.get(ten) || 0;
  if (n < moc) console.log(`  ✓ ${ten}: còn ${n}, mốc ${moc} — đã dọn bớt, HẠ MỐC trong tệp này xuống ${n}`);
}

if (loi.length) {
  console.log('\nHỎNG — có chỗ đóng cứng danh tính cơ quan mới:\n' + loi.join('\n'));
  console.log('\nĐưa qua thiết lập `org.*` thay vì viết thẳng vào mã. Xem commit 3db880f làm mẫu.');
  process.exit(1);
}
console.log('\nĐẠT — không có chỗ đóng cứng mới.');
