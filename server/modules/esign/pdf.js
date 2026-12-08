'use strict';
/**
 * Xử lý PDF cho Ký điện tử nội bộ (pdf-lib + fontkit + qrcode, phía máy chủ):
 *  - kiểm tra/đọc PDF (số trang, chặn tệp mã hóa),
 *  - đóng ảnh chữ ký + dòng "Đã ký: Họ tên – Chức danh – HH:MM dd/mm/yyyy" vào đúng vị trí đã đặt
 *    (tọa độ tương đối theo trang HIỂN THỊ của pdf.js — tính cả CropBox và /Rotate),
 *  - tạo trang xác nhận cuối (người ký, thời điểm, IP, mã băm từng phiên bản, mã QR xác minh).
 * Phông tiếng Việt: Times New Roman (settings esign.font_path, mặc định C:\Windows\Fonts\times.ttf);
 * không có phông → dùng Times chuẩn của PDF và in KHÔNG DẤU (kèm cảnh báo).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PDFDocument, StandardFonts, rgb, degrees } = require('pdf-lib');
const fontkit = require('@pdf-lib/fontkit');
const QRCode = require('qrcode');

const DEFAULT_FONT = 'C:\\Windows\\Fonts\\times.ttf';
const INK = rgb(0.05, 0.18, 0.55);       // xanh đậm cho dòng xác nhận chữ ký
const DARK = rgb(0.1, 0.12, 0.16);
const GRAY = rgb(0.4, 0.43, 0.48);
const LINE = rgb(0.72, 0.75, 0.8);

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// ------------------------------------------------------------------ Phông chữ
const fontCache = new Map(); // đường dẫn -> { bytes, mtime }
function readFontFile(p) {
  if (!p) return null;
  try {
    const st = fs.statSync(p);
    if (!st.isFile()) return null;
    const c = fontCache.get(p);
    if (c && c.mtime === st.mtimeMs) return c.bytes;
    const bytes = fs.readFileSync(p);
    fontCache.set(p, { bytes, mtime: st.mtimeMs });
    return bytes;
  } catch (_) { return null; }
}

/** Xác định phông dùng để đóng dấu: { unicode, path, regular, bold, warning } */
function resolveFonts(settings) {
  const p = String(settings.get('esign.font_path', '') || '').trim() || DEFAULT_FONT;
  const regular = readFontFile(p);
  if (!regular) {
    return {
      unicode: false, path: p,
      warning: `Không tìm thấy phông tiếng Việt tại "${p}" — chữ trên PDF sẽ in KHÔNG DẤU. Quản trị hệ thống cần cấu hình đường dẫn phông (esign.font_path).`,
    };
  }
  let bp = String(settings.get('esign.font_bold_path', '') || '').trim();
  if (!bp) bp = path.join(path.dirname(p), path.basename(p).replace(/\.ttf$/i, 'bd.ttf'));
  const bold = readFontFile(bp);
  const italic = readFontFile(path.join(path.dirname(p), path.basename(p).replace(/\.ttf$/i, 'i.ttf')));
  return { unicode: true, path: p, regular, bold: bold || regular, italic: italic || regular, warning: null };
}

/** Chuỗi không dấu, chỉ ký tự WinAnsi an toàn (dùng khi thiếu phông Unicode). */
function toAscii(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .replace(/[–—]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\x20-\x7E]/g, '?');
}

async function embedFonts(pdf, fonts) {
  if (fonts.unicode) {
    pdf.registerFontkit(fontkit);
    const regular = await pdf.embedFont(fonts.regular, { subset: true });
    const bold = fonts.bold === fonts.regular ? regular : await pdf.embedFont(fonts.bold, { subset: true });
    let italic = regular;
    if (fonts.italic && fonts.italic !== fonts.regular) { try { italic = await pdf.embedFont(fonts.italic, { subset: true }); } catch (_) { italic = regular; } }
    return { regular, bold, italic, txt: (s) => String(s ?? '').normalize('NFC').replace(/[\r\n\t]+/g, ' ') };
  }
  return {
    regular: await pdf.embedFont(StandardFonts.TimesRoman),
    bold: await pdf.embedFont(StandardFonts.TimesRomanBold),
    italic: await pdf.embedFont(StandardFonts.TimesRomanItalic),
    txt: (s) => toAscii(String(s ?? '').replace(/[\r\n\t]+/g, ' ')),
  };
}

/** Ngắt dòng theo độ rộng (pt). */
function wrapText(text, font, size, maxWidth) {
  const out = [];
  for (const para of String(text ?? '').split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = '';
    for (let w of words) {
      const cand = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(cand, size) <= maxWidth) { line = cand; continue; }
      if (line) out.push(line);
      // Từ dài hơn cả dòng (VD mã băm) → cắt theo ký tự
      while (font.widthOfTextAtSize(w, size) > maxWidth && w.length > 1) {
        let n = w.length - 1;
        while (n > 1 && font.widthOfTextAtSize(w.slice(0, n), size) > maxWidth) n--;
        out.push(w.slice(0, n)); w = w.slice(n);
      }
      line = w;
    }
    out.push(line);
  }
  return out;
}

// ------------------------------------------------------------------ Đọc PDF
/** Kiểm tra tệp PDF: trả về { pageCount }; ném lỗi tiếng Việt nếu không hợp lệ. */
async function inspectPdf(bytes) {
  const head = Buffer.from(bytes.subarray(0, 1024)).toString('latin1');
  if (!head.includes('%PDF-')) throw new Error('Tệp không phải định dạng PDF');
  let pdf;
  try { pdf = await PDFDocument.load(bytes, { updateMetadata: false }); } catch (e) {
    if (/encrypt/i.test(e.message)) throw new Error('Tệp PDF đã được mã hóa/đặt mật khẩu — không thể ký. Hãy gỡ mật khẩu rồi tải lại.');
    throw new Error('Không đọc được tệp PDF (tệp hỏng hoặc không đúng chuẩn)');
  }
  if (pdf.isEncrypted) throw new Error('Tệp PDF đã được mã hóa/đặt mật khẩu — không thể ký. Hãy gỡ mật khẩu rồi tải lại.');
  const pageCount = pdf.getPageCount();
  if (!pageCount) throw new Error('Tệp PDF không có trang nào');
  return { pageCount };
}

/** Kiểm tra ảnh chữ ký (PNG/JPEG) có nhúng được vào PDF không. */
async function checkImage(bytes) {
  const type = imageType(bytes);
  if (!type) throw new Error('Ảnh chữ ký phải là PNG hoặc JPG');
  const pdf = await PDFDocument.create();
  try {
    const img = type === 'png' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
    if (img.width < 10 || img.height < 5) throw new Error('Ảnh chữ ký quá nhỏ');
    if (img.width > 5000 || img.height > 5000) throw new Error('Ảnh chữ ký quá lớn (tối đa 5000 px mỗi chiều)');
    return { type, width: img.width, height: img.height };
  } catch (e) {
    if (/Ảnh chữ ký/.test(e.message)) throw e;
    throw new Error('Không đọc được ảnh chữ ký');
  }
}
function imageType(b) {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  return null;
}

// ------------------------------------------------------------------ Tọa độ
/**
 * Bộ chuyển tọa độ cho một trang: (u, v) tính bằng pt theo trang HIỂN THỊ (gốc trên-trái, v hướng xuống)
 * → (x, y) trong không gian người dùng PDF. Xử lý CropBox lệch gốc và /Rotate 0/90/180/270.
 */
function pageMapper(page) {
  const box = page.getCropBox();
  const rot = (((page.getRotation().angle || 0) % 360) + 360) % 360;
  const { x: cx, y: cy, width: w, height: h } = box;
  const W = rot % 180 ? h : w; const H = rot % 180 ? w : h;
  const map = (u, v) => {
    switch (rot) {
      case 90: return { x: cx + v, y: cy + u };
      case 180: return { x: cx + w - u, y: cy + v };
      case 270: return { x: cx + w - v, y: cy + h - u };
      default: return { x: cx + u, y: cy + h - v };
    }
  };
  return { W, H, rot, map };
}

// ------------------------------------------------------------------ Đóng chữ ký
/**
 * Đóng chữ ký vào PDF.
 * opts: { placements:[{page,x,y,w,h}] (tương đối 0..1), image: Buffer (PNG/JPG), text: dòng xác nhận, fonts }
 * Trả về Uint8Array PDF mới.
 */
async function stampSignature(pdfBytes, { placements, image, text, fonts, color = 'blue' }) {
  const pdf = await PDFDocument.load(pdfBytes);
  const f = await embedFonts(pdf, fonts);
  let img = null;
  if (image) { const type = imageType(image); img = type === 'png' ? await pdf.embedPng(image) : await pdf.embedJpg(image); }
  const pages = pdf.getPages();
  const label = f.txt(text || '');
  const ink = color === 'black' ? DARK : INK;
  for (const p of placements) {
    const page = pages[p.page - 1];
    if (!page) continue;
    const { W, H, rot, map } = pageMapper(page);
    const bx = p.x * W; const by = p.y * H; const bw = p.w * W; const bh = p.h * H;
    const fs = img ? Math.max(5, Math.min(8.5, bh * 0.13)) : Math.max(5, Math.min(10, bh * 0.22));
    const lineH = fs * 1.2;
    const lines = label ? wrapText(label, f.regular, fs, bw) : [];
    const textH = lines.length * lineH;
    let imgAreaH = 0;
    if (img) {
      imgAreaH = lines.length ? Math.max(bh - textH - 1, bh * 0.4) : bh;
      const scale = Math.min(bw / img.width, imgAreaH / img.height);
      const iw = img.width * scale; const ih = img.height * scale;
      const ix = bx + (bw - iw) / 2; const iyTop = by + (imgAreaH - ih) / 2;
      const a = map(ix, iyTop + ih);
      page.drawImage(img, { x: a.x, y: a.y, width: iw, height: ih, rotate: degrees(rot) });
    }
    const top = img ? by + imgAreaH + 1 : by + Math.max(0, (bh - textH) / 2);
    lines.forEach((ln, i) => {
      const tw = f.regular.widthOfTextAtSize(ln, fs);
      const tx = bx + Math.max(0, (bw - tw) / 2);
      const baseline = top + i * lineH + fs * 0.95;
      const t = map(tx, baseline);
      page.drawText(ln, { x: t.x, y: t.y, size: fs, font: f.regular, color: ink, rotate: degrees(rot) });
    });
  }
  pdf.setModificationDate(new Date());
  return pdf.save();
}

// ------------------------------------------------------------------ Điền số, ngày ban hành (văn thư)
/**
 * Điền chữ (số, ký hiệu; địa danh, ngày tháng năm) vào ô đã đặt trước trên PDF — mực đen, Times New Roman.
 * items: [{ placement:{page,x,y,w,h}, text, italic?, align?: 'left'|'center' }]
 */
async function stampText(pdfBytes, items, fonts) {
  const pdf = await PDFDocument.load(pdfBytes);
  const f = await embedFonts(pdf, fonts);
  const pages = pdf.getPages();
  for (const it of items) {
    const p = it.placement;
    const page = p && pages[p.page - 1];
    if (!page || !it.text) continue;
    const { W, H, rot, map } = pageMapper(page);
    const bx = p.x * W; const by = p.y * H; const bw = p.w * W; const bh = p.h * H;
    const font = it.italic ? f.italic : f.regular;
    const label = f.txt(it.text);
    let fs = Math.max(6, Math.min(13, bh * 0.75));
    while (fs > 6 && font.widthOfTextAtSize(label, fs) > bw) fs -= 0.5;
    const tw = font.widthOfTextAtSize(label, fs);
    const tx = it.align === 'center' ? bx + Math.max(0, (bw - tw) / 2) : bx + 1;
    const baseline = by + (bh + fs * 0.7) / 2;
    const t = map(tx, baseline);
    page.drawText(label, { x: t.x, y: t.y, size: fs, font, color: DARK, rotate: degrees(rot) });
  }
  pdf.setModificationDate(new Date());
  return pdf.save();
}

// ------------------------------------------------------------------ Biên bản ký (tệp PDF riêng)
/**
 * Biên bản ký điện tử: thông tin hồ sơ, các bước (thời điểm kích hoạt, thực hiện, thời gian xử lý, IP, kết quả),
 * mã băm SHA-256 từng phiên bản, nhật ký thao tác.
 * info: { orgParent, orgName, code, title, status, creator, createdAt, completedAt, signOrder, source, verifyUrl,
 *         steps:[{name,title,role,activated,acted,duration,ip,result,note}], versions:[{label,sha256}], events:[{time,user,text,ip}],
 *         generatedAt, generatedBy, disclaimer }
 */
async function buildRecord(info, fonts) {
  const pdf = await PDFDocument.create();
  const f = await embedFonts(pdf, fonts);
  const T = f.txt;
  const PW = 595.28; const PH = 841.89; const M = 42; const CW = PW - 2 * M;
  let page; let y;
  const newPage = () => { page = pdf.addPage([PW, PH]); y = PH - M; };
  newPage();
  const ensure = (h) => { if (y - h < M + 16) newPage(); };
  const text = (s, { x = M, size = 10, bold = false, color = DARK, maxWidth = CW, gap = 1.3, center = false } = {}) => {
    const font = bold ? f.bold : f.regular;
    for (const ln of wrapText(T(s), font, size, maxWidth)) {
      ensure(size * gap);
      const tw = font.widthOfTextAtSize(ln, size);
      page.drawText(ln, { x: center ? x + (maxWidth - tw) / 2 : x, y: y - size, size, font, color });
      y -= size * gap;
    }
  };
  const table = (cols, rows, { size = 8 } = {}) => {
    const drawRow = (cells, { bold = false, fill = null } = {}) => {
      const pad = 3; const lh = size * 1.25;
      const wrapped = cells.map((c, i) => wrapText(T(c), bold ? f.bold : f.regular, size, cols[i].w - 2 * pad));
      const h = Math.max(...wrapped.map((w) => w.length)) * lh + 2 * pad;
      ensure(h);
      let x = M;
      if (fill) page.drawRectangle({ x: M, y: y - h, width: CW, height: h, color: fill });
      wrapped.forEach((lines, i) => {
        lines.forEach((ln, j) => page.drawText(ln, { x: x + pad, y: y - pad - size - j * lh + 1.5, size, font: bold ? f.bold : f.regular, color: DARK }));
        page.drawRectangle({ x, y: y - h, width: cols[i].w, height: h, borderColor: LINE, borderWidth: 0.6 });
        x += cols[i].w;
      });
      y -= h;
    };
    drawRow(cols.map((c) => c.label), { bold: true, fill: rgb(0.93, 0.95, 0.98) });
    rows.forEach((r) => drawRow(r));
  };
  text((info.orgParent || '').toUpperCase(), { size: 9.5, color: GRAY });
  text((info.orgName || '').toUpperCase(), { size: 10, bold: true });
  y -= 8;
  text('BIÊN BẢN KÝ ĐIỆN TỬ NỘI BỘ', { size: 15, bold: true, center: true });
  text(`Mã hồ sơ: ${info.code}. Trạng thái: ${info.status}`, { size: 10, center: true, color: GRAY });
  y -= 8;
  const kv = (k, v) => text(`${k}: ${v || '—'}`, { size: 9.5 });
  kv('Tài liệu', info.title); kv('Người trình ký', info.creator); kv('Thời điểm trình', info.createdAt);
  kv('Thời điểm hoàn thành', info.completedAt); kv('Thứ tự ký', info.signOrder); kv('Nơi ký', info.source);
  if (info.replaces) kv('Thay thế cho hồ sơ', info.replaces);
  if (info.replacedBy) kv('Được thay thế bởi hồ sơ', info.replacedBy);
  kv('Đường dẫn xác minh', info.verifyUrl);
  y -= 6;
  text('1. CÁC BƯỚC KÝ, XÁC NHẬN', { size: 10.5, bold: true });
  table([
    { label: 'STT', w: 24 }, { label: 'Người thực hiện', w: 112 }, { label: 'Vai trò', w: 52 }, { label: 'Đến lượt lúc', w: 68 },
    { label: 'Thực hiện lúc', w: 68 }, { label: 'Thời gian xử lý', w: 56 }, { label: 'Địa chỉ IP', w: 62 }, { label: 'Kết quả', w: CW - 24 - 112 - 52 - 68 - 68 - 56 - 62 },
  ], info.steps.map((s, i) => [String(i + 1), `${s.name}${s.title ? ` – ${s.title}` : ''}`, s.role, s.activated || '—', s.acted || '—', s.duration || '—', s.ip || '—', `${s.result}${s.note ? `. ${s.note}` : ''}`]));
  y -= 10;
  text('2. MÃ BĂM SHA-256 CÁC PHIÊN BẢN', { size: 10.5, bold: true });
  for (const v of info.versions) { text(`${v.label}:`, { size: 8.5 }); text(v.sha256, { size: 8.5, x: M + 14, maxWidth: CW - 14, color: GRAY }); }
  y -= 8;
  text('3. NHẬT KÝ THAO TÁC', { size: 10.5, bold: true });
  table([{ label: 'Thời điểm', w: 92 }, { label: 'Người thực hiện', w: 110 }, { label: 'Nội dung', w: CW - 92 - 110 - 80 }, { label: 'Địa chỉ IP', w: 80 }],
    info.events.map((e) => [e.time, e.user || 'Hệ thống', e.text, e.ip || '—']));
  y -= 10;
  text(info.disclaimer, { size: 8.5, color: GRAY });
  y -= 6;
  text(`Biên bản do hệ thống lập tự động lúc ${info.generatedAt}${info.generatedBy ? `, theo yêu cầu của ${info.generatedBy}` : ''}.`, { size: 8, color: GRAY });
  pdf.setTitle(T(`Biên bản ký ${info.code}`));
  pdf.setProducer('He thong Quan tri - Dieu hanh: Ky dien tu noi bo');
  pdf.setCreationDate(new Date());
  return pdf.save();
}

// ------------------------------------------------------------------ Trang xác nhận
/**
 * Thêm trang xác nhận cuối (có thể nhiều trang nếu danh sách dài).
 * info: { orgParent, orgName, code, title, creator, createdAt, completedAt, signOrder, pageCount, source,
 *         signers:[{name, title, role, time, ip, result, note}], versions:[{label, sha256}], verifyUrl, token,
 *         generatedAt, disclaimer, fontWarning }
 */
async function appendCertificate(pdfBytes, info, fonts) {
  const pdf = await PDFDocument.load(pdfBytes);
  const f = await embedFonts(pdf, fonts);
  const T = f.txt;
  const PW = 595.28; const PH = 841.89; const M = 48; const CW = PW - 2 * M;
  let page; let y;
  const newPage = () => { page = pdf.addPage([PW, PH]); y = PH - M; };
  newPage();
  const ensure = (h) => { if (y - h < M + 20) { newPage(); } };
  const text = (s, { x = M, size = 10, bold = false, color = DARK, maxWidth = CW, gap = 1.3, center = false } = {}) => {
    const font = bold ? f.bold : f.regular;
    for (const ln of wrapText(T(s), font, size, maxWidth)) {
      ensure(size * gap);
      const tw = font.widthOfTextAtSize(ln, size);
      page.drawText(ln, { x: center ? x + (maxWidth - tw) / 2 : x, y: y - size, size, font, color });
      y -= size * gap;
    }
  };

  // Tiêu đề cơ quan
  text((info.orgParent || '').toUpperCase(), { size: 9.5, color: GRAY });
  text((info.orgName || '').toUpperCase(), { size: 10, bold: true });
  y -= 10;
  text('TRANG XÁC NHẬN KÝ ĐIỆN TỬ NỘI BỘ', { size: 15, bold: true, center: true });
  text(`Mã hồ sơ ký: ${info.code}`, { size: 10, center: true, color: GRAY });
  y -= 8;

  // Thông tin chung (bên trái) + mã QR (bên phải)
  const qrSize = 104;
  const topInfo = y;
  try {
    const png = await QRCode.toBuffer(info.verifyUrl, { type: 'png', margin: 1, width: 300, errorCorrectionLevel: 'M' });
    const qr = await pdf.embedPng(png);
    page.drawImage(qr, { x: PW - M - qrSize, y: topInfo - qrSize, width: qrSize, height: qrSize });
    const cap = wrapText(T('Quét mã để xác minh trong hệ thống'), f.regular, 7.5, qrSize + 10);
    cap.forEach((ln, i) => {
      const tw = f.regular.widthOfTextAtSize(ln, 7.5);
      page.drawText(ln, { x: PW - M - qrSize + (qrSize - tw) / 2, y: topInfo - qrSize - 10 - i * 9, size: 7.5, font: f.regular, color: GRAY });
    });
  } catch (e) { /* không tạo được QR: vẫn in đường dẫn bên dưới */ }
  const infoW = CW - qrSize - 16;
  const kv = (k, v) => {
    const font = f.regular; const size = 10;
    const kw = 118;
    const lines = wrapText(T(v || '—'), font, size, infoW - kw);
    lines.forEach((ln, i) => {
      ensure(size * 1.35);
      if (i === 0) page.drawText(T(k), { x: M, y: y - size, size, font: f.bold, color: DARK });
      page.drawText(ln, { x: M + kw, y: y - size, size, font, color: DARK });
      y -= size * 1.35;
    });
  };
  kv('Tài liệu:', info.title);
  kv('Người trình ký:', info.creator);
  kv('Thời điểm trình:', info.createdAt);
  kv('Thời điểm hoàn thành:', info.completedAt);
  kv('Thứ tự ký:', info.signOrder);
  kv('Số trang tài liệu:', `${info.pageCount} trang (chưa tính trang xác nhận này)`);
  if (info.source) kv('Nơi ký:', info.source);
  y = Math.min(y, topInfo - qrSize - 26);
  y -= 6;

  // Bảng người ký
  text('DANH SÁCH NGƯỜI KÝ / XÁC NHẬN', { size: 10.5, bold: true });
  y -= 2;
  const cols = [
    { label: 'STT', w: 26 }, { label: 'Họ tên – Chức danh', w: 158 }, { label: 'Vai trò', w: 52 },
    { label: 'Thời điểm', w: 78 }, { label: 'Địa chỉ IP', w: 92 }, { label: 'Kết quả', w: CW - 26 - 158 - 52 - 78 - 92 },
  ];
  const drawRow = (cells, { bold = false, fill = null } = {}) => {
    const size = 8.5; const pad = 4; const lh = size * 1.25;
    const wrapped = cells.map((c, i) => wrapText(T(c), bold ? f.bold : f.regular, size, cols[i].w - 2 * pad));
    const h = Math.max(...wrapped.map((w) => w.length)) * lh + 2 * pad;
    ensure(h);
    let x = M;
    if (fill) page.drawRectangle({ x: M, y: y - h, width: CW, height: h, color: fill });
    wrapped.forEach((lines, i) => {
      lines.forEach((ln, j) => page.drawText(ln, { x: x + pad, y: y - pad - size - j * lh + 1.5, size, font: bold ? f.bold : f.regular, color: DARK }));
      page.drawRectangle({ x, y: y - h, width: cols[i].w, height: h, borderColor: LINE, borderWidth: 0.6 });
      x += cols[i].w;
    });
    y -= h;
  };
  drawRow(cols.map((c) => c.label), { bold: true, fill: rgb(0.93, 0.95, 0.98) });
  info.signers.forEach((s, i) => drawRow([
    String(i + 1), `${s.name}${s.title ? ` – ${s.title}` : ''}`, s.role, s.time || '—', s.ip || '—', `${s.result}${s.note ? `. Ý kiến: ${s.note}` : ''}`,
  ]));
  y -= 12;

  // Mã băm các phiên bản
  text('MÃ BĂM SHA-256 CÁC PHIÊN BẢN TÀI LIỆU', { size: 10.5, bold: true });
  for (const v of info.versions) {
    text(`${v.label}:`, { size: 8.5 });
    text(v.sha256, { size: 8.5, x: M + 14, maxWidth: CW - 14, color: GRAY });
  }
  text('Bản cuối cùng (gồm trang xác nhận này) được tính mã băm sau khi tạo và lưu trong hệ thống để đối chiếu.', { size: 8.5, color: GRAY });
  y -= 8;

  // Xác minh + lưu ý pháp lý
  text('XÁC MINH', { size: 10.5, bold: true });
  text(`Đường dẫn xác minh: ${info.verifyUrl}`, { size: 8.5 });
  text(`Mã xác minh: ${info.token}`, { size: 8.5 });
  text('Cách xác minh: đăng nhập hệ thống → Ký điện tử → Xác minh, tải tệp PDF lên để so mã băm SHA-256 với bản cuối đã lưu.', { size: 8.5 });
  y -= 8;
  text('LƯU Ý PHÁP LÝ', { size: 10.5, bold: true, color: rgb(0.6, 0.1, 0.1) });
  text(info.disclaimer, { size: 9, gap: 1.35 });
  if (info.fontWarning) { y -= 4; text('(Phông tiếng Việt chưa được cấu hình trên máy chủ: nội dung trang này in không dấu.)', { size: 8, color: GRAY }); }
  y -= 10;
  text(`Trang xác nhận được hệ thống tạo tự động lúc ${info.generatedAt}.`, { size: 8, color: GRAY });

  pdf.setTitle(T(info.title));
  pdf.setProducer('He thong Quan tri - Dieu hanh: Ky dien tu noi bo');
  pdf.setModificationDate(new Date());
  return pdf.save();
}

module.exports = { resolveFonts, inspectPdf, checkImage, imageType, stampSignature, stampText, buildRecord, appendCertificate, sha256, toAscii, pageMapper, DEFAULT_FONT };
