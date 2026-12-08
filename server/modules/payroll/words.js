'use strict';
/**
 * Đọc số tiền thành chữ tiếng Việt (tự viết), dùng cho bảng lương, phiếu lương:
 *   docSo(1250000)        → "một triệu hai trăm năm mươi nghìn"
 *   soTienBangChu(105000) → "Một trăm linh năm nghìn đồng"
 * Quy tắc: "mốt" (21, 31…), "lăm" (15, 25…), "linh" (105), "mười" (10–19), "không trăm" ở nhóm giữa (1.005.000),
 * nhóm nghìn – triệu – tỷ, lặp lại "nghìn tỷ", "triệu tỷ". Số lẻ thập phân được làm tròn đến đồng.
 */
const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
const SCALES = ['', 'nghìn', 'triệu', 'tỷ'];

/** Đọc nhóm 3 chữ số. full: nhóm không đứng đầu (phải đọc "không trăm", "linh"). */
function readGroup(n, full) {
  const h = Math.floor(n / 100);
  const t = Math.floor((n % 100) / 10);
  const u = n % 10;
  const out = [];
  if (h > 0 || full) out.push(`${DIGITS[h]} trăm`);
  if (t === 0) {
    if (u > 0 && (h > 0 || full)) out.push('linh');
  } else if (t === 1) {
    out.push('mười');
  } else {
    out.push(`${DIGITS[t]} mươi`);
  }
  if (u > 0) {
    if (u === 1 && t >= 2) out.push('mốt');
    else if (u === 5 && t >= 1) out.push('lăm');
    else out.push(DIGITS[u]);
  }
  return out.join(' ');
}

/** Tên đơn vị của nhóm thứ i (0 = đơn vị, 1 = nghìn, 2 = triệu, 3 = tỷ, 4 = nghìn tỷ, 5 = triệu tỷ, 6 = tỷ tỷ…). */
function scaleName(i) {
  if (i === 0) return '';
  const base = SCALES[((i - 1) % 3) + 1];
  const ty = Math.floor((i - 1) / 3);
  return [base, ...Array(ty).fill('tỷ')].join(' ');
}

/** Đọc số nguyên không âm thành chữ thường (không có đơn vị). */
function docSo(value) {
  let n = Math.round(Math.abs(Number(value) || 0));
  if (!Number.isFinite(n)) return '';
  if (n === 0) return 'không';
  if (n > 999999999999999999) return String(n); // ngoài phạm vi đọc an toàn
  const groups = [];
  while (n > 0) { groups.push(n % 1000); n = Math.floor(n / 1000); }
  const parts = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (g === 0) continue; // nhóm trống không đọc (VD 1.000.000.000.000 = một nghìn tỷ)
    const isLeading = i === groups.length - 1;
    const text = readGroup(g, !isLeading);
    const sc = scaleName(i);
    parts.push(sc ? `${text} ${sc}` : text);
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** "Một triệu hai trăm nghìn đồng"; số âm thêm "Âm". */
function soTienBangChu(value) {
  const v = Math.round(Number(value) || 0);
  const s = `${v < 0 ? 'âm ' : ''}${docSo(v)} đồng`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

module.exports = { docSo, soTienBangChu, readGroup };
