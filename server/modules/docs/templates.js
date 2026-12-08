'use strict';
/**
 * Mẫu in Word (.docx) MẶC ĐỊNH cho module Văn bản — tạo bằng mã (không cần tệp mẫu đi kèm), dùng cú pháp của
 * server/lib/docx-template.js ({{bien}}, dòng bảng lặp {{#ds}}…{{/ds}}). Văn thư có thể tải mẫu mặc định về,
 * sửa trong Word rồi tải lên thay thế (giữ nguyên tên biến).
 * Thể thức theo NĐ 30/2020/NĐ-CP: phông Times New Roman, khổ A4, lề trên/dưới 20 mm, trái 30 mm, phải 15 mm;
 * sổ đăng ký (Phụ lục IV) in khổ A4 ngang.
 */
const { createZip } = require('../../lib/zip');

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const run = (text, { b = false, i = false, sz = 13, u = false } = {}) => `<w:r><w:rPr>${b ? '<w:b/><w:bCs/>' : ''}${i ? '<w:i/><w:iCs/>' : ''}${u ? '<w:u w:val="single"/>' : ''}<w:sz w:val="${sz * 2}"/><w:szCs w:val="${sz * 2}"/></w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
const para = (runs, { align = 'left', before = 0, after = 60, ind = 0, keep = false } = {}) => `<w:p><w:pPr>${keep ? '<w:keepNext/>' : ''}<w:spacing w:before="${before}" w:after="${after}" w:line="276" w:lineRule="auto"/>${ind ? `<w:ind w:left="${ind}"/>` : ''}<w:jc w:val="${align === 'justify' ? 'both' : align}"/></w:pPr>${Array.isArray(runs) ? runs.join('') : runs}</w:p>`;
const P = (text, o = {}, r = {}) => para(run(text, r), o);
const cell = (content, w, { shade = false, vAlign = 'top' } = {}) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${shade ? '<w:shd w:val="clear" w:color="auto" w:fill="EEF2F7"/>' : ''}<w:vAlign w:val="${vAlign}"/></w:tcPr>${content}</w:tc>`;
function table(rows, widths, { borders = true } = {}) {
  const b = borders ? 'single' : 'nil';
  const grid = widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, x) => a + x, 0)}" w:type="dxa"/><w:tblLayout w:type="fixed"/>
<w:tblBorders><w:top w:val="${b}" w:sz="4" w:space="0" w:color="000000"/><w:left w:val="${b}" w:sz="4" w:space="0" w:color="000000"/><w:bottom w:val="${b}" w:sz="4" w:space="0" w:color="000000"/><w:right w:val="${b}" w:sz="4" w:space="0" w:color="000000"/><w:insideH w:val="${b}" w:sz="4" w:space="0" w:color="000000"/><w:insideV w:val="${b}" w:sz="4" w:space="0" w:color="000000"/></w:tblBorders>
<w:tblCellMar><w:left w:w="70" w:type="dxa"/><w:right w:w="70" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows.join('')}</w:tbl>`;
}
const tr = (cells, { header = false } = {}) => `<w:tr>${header ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells.join('')}</w:tr>`;

/** Phần đầu văn bản: tên cơ quan (trái) – quốc hiệu, tiêu ngữ, địa danh ngày tháng (phải). */
function header({ right = true, date = '{{dia_danh}}, {{ngay_thang_nam}}' } = {}) {
  const left = P('{{co_quan_chu_quan}}', { align: 'center', after: 0 }, { sz: 13 }) + P('{{co_quan}}', { align: 'center', after: 0 }, { sz: 13, b: true }) + P('________', { align: 'center', after: 0 }, { sz: 10 });
  const rightC = P('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', { align: 'center', after: 0 }, { sz: 12, b: true })
    + P('Độc lập - Tự do - Hạnh phúc', { align: 'center', after: 0 }, { sz: 13, b: true }) + P('________________________', { align: 'center', after: 40 }, { sz: 10 })
    + (date ? P(date, { align: 'center', after: 0 }, { sz: 13, i: true }) : '');
  return table([tr([cell(left, 3800), cell(right ? rightC : P(''), 5600)])], [3800, 5600], { borders: false });
}
const sect = (landscape = false) => (landscape
  ? '<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="1134" w:right="851" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>'
  : '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="851" w:bottom="1134" w:left="1701" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>');

function pack(body, { landscape = false } = {}) {
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body}${sect(landscape)}</w:body></w:document>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="26"/><w:szCs w:val="26"/><w:lang w:val="vi-VN" w:eastAsia="vi-VN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="60" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>`;
  return createZip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: 'word/_rels/document.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
    { name: 'word/document.xml', data: doc },
    { name: 'word/styles.xml', data: styles },
  ]);
}

// ------------------------------------------------------------------ Phiếu giải quyết văn bản đến (Phụ lục IV NĐ 30)
function phieuGiaiQuyet() {
  const ind = 360;
  const sign = (title, name) => P(title, { align: 'right', before: 120, after: 600 }, { i: true }) + P(name, { align: 'right', after: 120 }, { b: true });
  const body = [
    header(),
    P('PHIẾU GIẢI QUYẾT VĂN BẢN ĐẾN', { align: 'center', before: 360, after: 60 }, { sz: 14, b: true }),
    P('{{loai_van_ban}} số {{so_ky_hieu}} ngày {{ngay_van_ban}} của {{co_quan_ban_hanh}}', { align: 'center', after: 0 }),
    P('V/v {{trich_yeu}}', { align: 'center', after: 0 }, { i: true }),
    P('(Số đến: {{so_den}} — Ngày đến: {{ngay_den}}{{do_khan_mat}})', { align: 'center', after: 240 }, { sz: 12 }),
    P('1. Ý kiến của lãnh đạo cơ quan, tổ chức:', { after: 60 }, { b: true }),
    P('{{y_kien_chi_dao}}', { ind, align: 'justify' }),
    P('- Giao đơn vị, cá nhân chủ trì: {{chu_tri}}', { ind }),
    P('- Giao các đơn vị, cá nhân tham gia phối hợp: {{phoi_hop}}', { ind }),
    P('- Thời hạn giải quyết: {{han_xu_ly}}', { ind }),
    P('- Ngày tháng cho ý kiến: {{ngay_chi_dao}}', { ind }),
    sign('Lãnh đạo cơ quan', '{{lanh_dao}}'),
    P('2. Ý kiến của lãnh đạo đơn vị:', { after: 60 }, { b: true }),
    P('{{y_kien_phong}}', { ind, align: 'justify' }),
    P('- Giao cho cá nhân: {{ca_nhan_giai_quyet}}', { ind }),
    P('- Ngày tháng cho ý kiến: {{ngay_y_kien_phong}}', { ind }),
    sign('Lãnh đạo đơn vị', '{{lanh_dao_phong}}'),
    P('3. Ý kiến đề xuất của người giải quyết:', { after: 60 }, { b: true }),
    P('{{de_xuat}}', { ind, align: 'justify' }),
    P('- Ngày tháng đề xuất ý kiến: {{ngay_de_xuat}}', { ind }),
    sign('Người giải quyết', '{{nguoi_giai_quyet}}'),
  ].join('');
  return pack(body);
}

// ------------------------------------------------------------------ Phiếu trình ký văn bản đi
function phieuTrinh() {
  const W = [2700, 6700];
  const row = (k, v) => tr([cell(P(k, { after: 0 }, { b: true }), W[0]), cell(P(v, { after: 0 }), W[1])]);
  const body = [
    header(),
    P('PHIẾU TRÌNH', { align: 'center', before: 360, after: 0 }, { sz: 14, b: true }),
    P('Về việc: {{trich_yeu}}', { align: 'center', after: 240 }, { b: true }),
    P('Kính gửi: {{kinh_gui}}', { align: 'center', after: 200 }),
    table([
      row('Loại văn bản', '{{loai_van_ban}}'), row('Số, ký hiệu (dự kiến)', '{{so_ky_hieu}}'), row('Đơn vị soạn thảo', '{{don_vi_soan}}'),
      row('Người soạn thảo', '{{nguoi_soan}}'), row('Người ký nháy', '{{nguoi_ky_nhay}}'), row('Người ký', '{{nguoi_ky}} ({{hinh_thuc_ky}})'),
      row('Độ khẩn, độ mật', '{{do_khan}}, {{do_mat}}'), row('Nơi nhận', '{{noi_nhan}}'), row('Số bản phát hành', '{{so_ban}}'),
      row('Trả lời văn bản đến', '{{tra_loi_van_ban}}'), row('Tài liệu kèm theo', '{{tai_lieu_kem}}'),
    ], W),
    P('Nội dung trình, đề xuất:', { before: 200, after: 60 }, { b: true }),
    P('{{noi_dung_trinh}}', { align: 'justify', after: 200 }),
    table([tr([
      cell(P('Ý KIẾN CỦA LÃNH ĐẠO PHÒNG', { align: 'center', after: 0 }, { b: true, sz: 12 }) + P('{{y_kien_ky_nhay}}', { align: 'center', before: 60, after: 600 }, { i: true }) + P('{{nguoi_ky_nhay}}', { align: 'center' }, { b: true }), 4700),
      cell(P('Ý KIẾN CỦA LÃNH ĐẠO BAN', { align: 'center', after: 0 }, { b: true, sz: 12 }) + P('{{y_kien_ky}}', { align: 'center', before: 60, after: 600 }, { i: true }) + P('{{nguoi_ky}}', { align: 'center' }, { b: true }), 4700),
    ])], [4700, 4700]),
    P('NGƯỜI TRÌNH', { align: 'right', before: 240, after: 600 }, { b: true }),
    P('{{nguoi_soan}}', { align: 'right' }, { b: true }),
  ].join('');
  return pack(body);
}

// ------------------------------------------------------------------ Sổ đăng ký (Phụ lục IV) — A4 ngang
function soDangKy(kind) {
  const defs = {
    so_den: { title: 'SỔ ĐĂNG KÝ VĂN BẢN ĐẾN', cols: [['Ngày đến', 1100, 'ngay_den'], ['Số đến', 800, 'so_den'], ['Tác giả', 1900, 'tac_gia'], ['Số, ký hiệu văn bản', 1500, 'so_ky_hieu'], ['Ngày tháng văn bản', 1100, 'ngay_van_ban'], ['Tên loại và trích yếu nội dung văn bản', 3700, 'trich_yeu'], ['Đơn vị hoặc người nhận', 2300, 'noi_nhan'], ['Ngày chuyển', 1000, 'ngay_chuyen'], ['Ký nhận', 800, 'ky_nhan'], ['Ghi chú', 1300, 'ghi_chu']] },
    so_di: { title: 'SỔ ĐĂNG KÝ VĂN BẢN ĐI', cols: [['Số, ký hiệu văn bản', 1600, 'so_ky_hieu'], ['Ngày tháng văn bản', 1100, 'ngay_van_ban'], ['Tên loại và trích yếu nội dung văn bản', 3700, 'trich_yeu'], ['Người ký', 1700, 'nguoi_ky'], ['Nơi nhận văn bản', 2400, 'noi_nhan'], ['Đơn vị, người nhận bản lưu', 1300, 'ban_luu'], ['Số lượng bản', 800, 'so_ban'], ['Ngày chuyển', 1000, 'ngay_chuyen'], ['Ký nhận', 800, 'ky_nhan'], ['Ghi chú', 1100, 'ghi_chu']] },
    so_noi_bo: { title: 'SỔ ĐĂNG KÝ VĂN BẢN NỘI BỘ', cols: [['Số, ký hiệu văn bản', 1600, 'so_ky_hieu'], ['Ngày tháng văn bản', 1100, 'ngay_van_ban'], ['Tên loại và trích yếu nội dung văn bản', 3900, 'trich_yeu'], ['Người ký', 1700, 'nguoi_ky'], ['Nơi nhận văn bản', 2600, 'noi_nhan'], ['Đơn vị, người nhận bản lưu', 1300, 'ban_luu'], ['Ngày chuyển', 1000, 'ngay_chuyen'], ['Ký nhận', 900, 'ky_nhan'], ['Ghi chú', 1400, 'ghi_chu']] },
  };
  const d = defs[kind];
  const widths = d.cols.map((c) => c[1]);
  const head = tr(d.cols.map(([l, w]) => cell(P(l, { align: 'center', after: 0 }, { b: true, sz: 11 }), w, { shade: true, vAlign: 'center' })), { header: true });
  const nums = tr(d.cols.map(([, w], i) => cell(P(`(${i + 1})`, { align: 'center', after: 0 }, { sz: 10, i: true }), w)), { header: true });
  const loop = tr(d.cols.map(([, w, key], i) => cell(P(`${i === 0 ? '{{#ds}}' : ''}{{${key}}}${i === d.cols.length - 1 ? '{{/ds}}' : ''}`, { after: 0 }, { sz: 11 }), w)));
  const body = [
    P('{{co_quan_chu_quan}}', { align: 'center', after: 0 }, { sz: 12 }), P('{{co_quan}}', { align: 'center', after: 120 }, { sz: 12, b: true }),
    P(d.title, { align: 'center', after: 0 }, { sz: 15, b: true }), P('{{ten_so}}', { align: 'center', after: 0 }),
    P('Từ ngày {{tu_ngay}} đến ngày {{den_ngay}}', { align: 'center', after: 200 }, { i: true }),
    table([head, nums, loop], widths),
    P('Tổng số: {{tong_so}} văn bản. Sổ in ngày {{ngay_in}}.', { before: 120 }, { sz: 11, i: true }),
  ].join('');
  return pack(body, { landscape: true });
}

/** Danh mục mẫu và biến (hiển thị cho văn thư khi tự soạn mẫu). */
const TEMPLATES = {
  phieu_giai_quyet: {
    name: 'Phiếu giải quyết văn bản đến', scope: 'Văn bản đến', build: phieuGiaiQuyet,
    vars: ['co_quan_chu_quan', 'co_quan', 'dia_danh', 'ngay_thang_nam', 'loai_van_ban', 'so_ky_hieu', 'ngay_van_ban', 'co_quan_ban_hanh', 'trich_yeu', 'so_den', 'ngay_den', 'do_khan_mat',
      'y_kien_chi_dao', 'chu_tri', 'phoi_hop', 'han_xu_ly', 'ngay_chi_dao', 'lanh_dao', 'y_kien_phong', 'ca_nhan_giai_quyet', 'ngay_y_kien_phong', 'lanh_dao_phong', 'de_xuat', 'ngay_de_xuat', 'nguoi_giai_quyet', 'ket_qua'],
  },
  phieu_trinh: {
    name: 'Phiếu trình ký văn bản đi', scope: 'Văn bản đi', build: phieuTrinh,
    vars: ['co_quan_chu_quan', 'co_quan', 'dia_danh', 'ngay_thang_nam', 'kinh_gui', 'trich_yeu', 'loai_van_ban', 'so_ky_hieu', 'don_vi_soan', 'nguoi_soan', 'nguoi_ky_nhay', 'nguoi_ky', 'hinh_thuc_ky',
      'do_khan', 'do_mat', 'noi_nhan', 'so_ban', 'tra_loi_van_ban', 'tai_lieu_kem', 'noi_dung_trinh', 'y_kien_ky_nhay', 'y_kien_ky'],
  },
  so_den: { name: 'Sổ đăng ký văn bản đến', scope: 'Sổ văn bản', build: () => soDangKy('so_den'), vars: ['co_quan_chu_quan', 'co_quan', 'ten_so', 'tu_ngay', 'den_ngay', 'tong_so', 'ngay_in', '#ds: stt, ngay_den, so_den, tac_gia, so_ky_hieu, ngay_van_ban, trich_yeu, noi_nhan, ngay_chuyen, ky_nhan, ghi_chu'] },
  so_di: { name: 'Sổ đăng ký văn bản đi', scope: 'Sổ văn bản', build: () => soDangKy('so_di'), vars: ['co_quan_chu_quan', 'co_quan', 'ten_so', 'tu_ngay', 'den_ngay', 'tong_so', 'ngay_in', '#ds: stt, so_ky_hieu, ngay_van_ban, trich_yeu, nguoi_ky, noi_nhan, ban_luu, so_ban, ngay_chuyen, ky_nhan, ghi_chu'] },
  so_noi_bo: { name: 'Sổ đăng ký văn bản nội bộ', scope: 'Sổ văn bản', build: () => soDangKy('so_noi_bo'), vars: ['co_quan_chu_quan', 'co_quan', 'ten_so', 'tu_ngay', 'den_ngay', 'tong_so', 'ngay_in', '#ds: stt, so_ky_hieu, ngay_van_ban, trich_yeu, nguoi_ky, noi_nhan, ban_luu, ngay_chuyen, ky_nhan, ghi_chu'] },
};

module.exports = { TEMPLATES };
