'use strict';
/**
 * Dấu chìm cho văn bản mật khi XEM / TẢI (pdf-lib + fontkit, phía máy chủ):
 *  - mỗi trang: chữ chéo mờ lặp lại (họ tên, tên đăng nhập, thời điểm, IP) + dòng chân trang chỉ dẫn,
 *  - ảnh JPG/PNG (bản scan) được chuyển thành PDF một trang rồi đóng dấu chìm,
 *  - phông tiếng Việt: settings docs.font_path → esign.font_path → C:\Windows\Fonts\times.ttf;
 *    không có phông → in KHÔNG DẤU bằng phông Times chuẩn của PDF.
 * Không thay đổi tệp gốc; bản có dấu chìm tạo mới cho mỗi lượt xem/tải.
 */
const fs = require('fs');
const { PDFDocument, StandardFonts, rgb, degrees } = require('pdf-lib');
const fontkit = require('@pdf-lib/fontkit');

const DEFAULT_FONT = 'C:\\Windows\\Fonts\\times.ttf';
const cache = new Map();

function readFont(p) {
  if (!p) return null;
  try {
    const st = fs.statSync(p);
    if (!st.isFile()) return null;
    const c = cache.get(p);
    if (c && c.mtime === st.mtimeMs) return c.bytes;
    const bytes = fs.readFileSync(p);
    cache.set(p, { bytes, mtime: st.mtimeMs });
    return bytes;
  } catch (_) { return null; }
}
/** { unicode, path, bytes } — phông dùng cho dấu chìm. */
function resolveFont(settings) {
  const cands = [settings.get('docs.font_path', ''), settings.get('esign.font_path', ''), DEFAULT_FONT].map((x) => String(x || '').trim()).filter(Boolean);
  for (const p of cands) {
    const bytes = readFont(p);
    if (bytes) return { unicode: true, path: p, bytes };
  }
  return { unicode: false, path: cands[0] || DEFAULT_FONT, bytes: null };
}
function toAscii(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .replace(/[–—]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\x20-\x7E]/g, '?');
}
const isPdf = (b) => Buffer.from(b.subarray(0, 1024)).toString('latin1').includes('%PDF-');
function imageType(b) {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  return null;
}
/** Tệp có thể xem/tải kèm dấu chìm: PDF hoặc ảnh JPG/PNG. */
const canWatermark = (bytes) => isPdf(bytes) || !!imageType(bytes);

/** Ảnh → PDF một trang (khổ A4 dọc/ngang theo tỉ lệ ảnh). */
async function imageToPdf(bytes) {
  const pdf = await PDFDocument.create();
  const t = imageType(bytes);
  const img = t === 'png' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  const landscape = img.width > img.height;
  const [PW, PH] = landscape ? [841.89, 595.28] : [595.28, 841.89];
  const page = pdf.addPage([PW, PH]);
  const s = Math.min((PW - 36) / img.width, (PH - 36) / img.height);
  page.drawImage(img, { x: (PW - img.width * s) / 2, y: (PH - img.height * s) / 2, width: img.width * s, height: img.height * s });
  return pdf;
}

/**
 * Đóng dấu chìm.
 * info: { name, username, time ('HH:MM:SS dd/mm/yyyy'), ip, label ('Văn bản mật – Mật'), note? }
 * Trả về Buffer PDF mới. Ném lỗi tiếng Việt khi tệp không đọc được / đã mã hóa.
 */
async function watermarkPdf(bytes, info, font) {
  let pdf;
  if (isPdf(bytes)) {
    try { pdf = await PDFDocument.load(bytes, { updateMetadata: false }); } catch (e) {
      if (/encrypt/i.test(e.message)) throw new Error('Tệp PDF đã đặt mật khẩu/mã hóa — không đóng được dấu chìm');
      throw new Error('Không đọc được tệp PDF để đóng dấu chìm');
    }
    if (pdf.isEncrypted) throw new Error('Tệp PDF đã đặt mật khẩu/mã hóa — không đóng được dấu chìm');
  } else if (imageType(bytes)) {
    pdf = await imageToPdf(bytes);
  } else {
    throw new Error('Chỉ đóng dấu chìm được tệp PDF hoặc ảnh JPG/PNG');
  }
  let f; let T;
  if (font && font.unicode && font.bytes) {
    pdf.registerFontkit(fontkit);
    f = await pdf.embedFont(font.bytes, { subset: true });
    T = (s) => String(s ?? '').normalize('NFC').replace(/[\r\n\t]+/g, ' ');
  } else {
    f = await pdf.embedFont(StandardFonts.TimesRoman);
    T = (s) => toAscii(String(s ?? '').replace(/[\r\n\t]+/g, ' '));
  }
  const line1 = T(`${info.name} (${info.username})`);
  const line2 = T(`${info.time}, IP ${info.ip || 'không xác định'}`);
  const label = T(info.label || 'Văn bản mật');
  const foot = T(`${info.label || 'Văn bản mật'}: bản xem có dấu chìm cấp cho ${info.name} (${info.username}) lúc ${info.time}, IP ${info.ip || 'không xác định'}. Không sao chụp, phát tán khi chưa được phép (Luật Bảo vệ bí mật nhà nước 2018).`);
  const gray = rgb(0.45, 0.47, 0.52);
  const red = rgb(0.7, 0.1, 0.1);
  for (const page of pdf.getPages()) {
    const box = page.getCropBox();
    const { x: bx, y: by, width: W, height: H } = box;
    const size = Math.max(11, Math.min(30, Math.min(W, H) / 20));
    const ang = Math.atan2(H, W) * (180 / Math.PI);
    const rad = (ang * Math.PI) / 180;
    // Ba khối chữ chéo dọc theo đường chéo trang
    for (const k of [0.22, 0.5, 0.78]) {
      const cx = bx + W * k; const cy = by + H * k;
      const lines = [label, line1, line2];
      lines.forEach((ln, i) => {
        const fs0 = i === 0 ? size * 0.85 : size;
        const tw = f.widthOfTextAtSize(ln, fs0);
        const off = (i - 1) * size * 1.25; // dịch theo pháp tuyến
        const x = cx - (tw / 2) * Math.cos(rad) + off * Math.sin(rad);
        const y = cy - (tw / 2) * Math.sin(rad) - off * Math.cos(rad);
        page.drawText(ln, { x, y, size: fs0, font: f, color: i === 0 ? red : gray, opacity: 0.16, rotate: degrees(ang) });
      });
    }
    // Chân trang
    const fsz = 6.5;
    const maxW = W - 24;
    let text = foot;
    while (text.length > 10 && f.widthOfTextAtSize(text, fsz) > maxW) text = `${text.slice(0, -12)}…`;
    page.drawText(text, { x: bx + 12, y: by + 8, size: fsz, font: f, color: red, opacity: 0.75 });
  }
  pdf.setProducer('He thong Quan tri - Dieu hanh: dau chim van ban mat');
  pdf.setModificationDate(new Date());
  return Buffer.from(await pdf.save());
}

module.exports = { watermarkPdf, resolveFont, canWatermark, isPdf, imageType, toAscii, DEFAULT_FONT };
