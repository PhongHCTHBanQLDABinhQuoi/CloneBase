'use strict';
/**
 * Mẫu in đơn nghỉ phép – công tác dạng Word (.docx):
 *  - VARIABLES: danh sách biến dùng trong mẫu ({{ho_ten}}, {{phong}}…), có nhãn và ví dụ — hiển thị ở trang “Mẫu in đơn”.
 *  - buildData(ctx, svc, r): dữ liệu điền mẫu từ một đơn (đã kèm tên người dùng, phòng, người duyệt…).
 *  - sampleTemplate(): tạo mẫu .docx gợi ý (thể thức văn bản hành chính, Times New Roman 13) để Phòng HCTH tải về, chỉnh sửa trong Word rồi tải lên.
 * Điền mẫu bằng server/lib/docx-template.js (renderDocx).
 */
const { createZip } = require('../../lib/zip');

const VARIABLES = [
  { key: 'so_don', label: 'Số đơn trên hệ thống', example: '125' },
  { key: 'tieu_de', label: 'Tiêu đề đơn (ĐƠN XIN NGHỈ PHÉP / ĐƠN XIN NGHỈ / GIẤY ĐĂNG KÝ ĐI CÔNG TÁC)', example: 'ĐƠN XIN NGHỈ PHÉP' },
  { key: 'ho_ten', label: 'Họ và tên người làm đơn', example: 'Nguyễn Văn A' },
  { key: 'chuc_vu', label: 'Chức vụ / chức danh', example: 'Chuyên viên' },
  { key: 'phong', label: 'Phòng, đơn vị công tác', example: 'Phòng Hành chính - Tổng hợp' },
  { key: 'loai_nghi', label: 'Tên loại nghỉ / vắng mặt', example: 'Nghỉ phép năm' },
  { key: 'loai_nghi_thuong', label: 'Tên loại viết thường (dùng giữa câu)', example: 'nghỉ phép năm' },
  { key: 'ma_loai', label: 'Mã loại', example: 'PN' },
  { key: 'tu_ngay', label: 'Từ ngày (dd/mm/yyyy)', example: '15/12/2026' },
  { key: 'den_ngay', label: 'Đến ngày (dd/mm/yyyy)', example: '16/12/2026' },
  { key: 'tu_buoi', label: 'Buổi bắt đầu', example: 'Cả ngày' },
  { key: 'den_buoi', label: 'Buổi kết thúc', example: 'Buổi sáng' },
  { key: 'tu_gio', label: 'Từ giờ (đơn nghỉ theo giờ)', example: '08:00' },
  { key: 'den_gio', label: 'Đến giờ (đơn nghỉ theo giờ)', example: '10:00' },
  { key: 'so_gio', label: 'Số giờ nghỉ (đơn nghỉ theo giờ)', example: '2' },
  { key: 'thoi_gian', label: 'Thời gian nghỉ diễn đạt bằng lời', example: 'từ ngày 15/12/2026 đến hết ngày 16/12/2026 (buổi sáng)' },
  { key: 'so_ngay', label: 'Số ngày làm việc', example: '1,5' },
  { key: 'ngay_tro_lai', label: 'Ngày trở lại làm việc', example: '16/12/2026' },
  { key: 'ly_do', label: 'Lý do / nội dung', example: 'Giải quyết việc gia đình' },
  { key: 'dia_diem', label: 'Địa điểm (đi họp, công tác)', example: 'UBND phường Bình Quới' },
  { key: 'nguoi_ban_giao', label: 'Người nhận bàn giao công việc', example: 'Trần Thị B' },
  { key: 'noi_dung_ban_giao', label: 'Nội dung bàn giao', example: 'Hồ sơ dự án X' },
  { key: 'nghi_dot_xuat', label: 'Nghỉ đột xuất (Có / để trống)', example: 'Có' },
  { key: 'nguoi_duyet', label: 'Người duyệt (người đã duyệt hoặc người được giao duyệt)', example: 'Lư Vĩnh Phúc' },
  { key: 'cap_duyet', label: 'Cấp duyệt', example: 'Phụ trách phòng' },
  { key: 'trang_thai', label: 'Trạng thái đơn', example: 'Đã duyệt' },
  { key: 'ket_qua_duyet', label: 'Kết quả duyệt (Đồng ý / Không đồng ý / để trống)', example: 'Đồng ý' },
  { key: 'y_kien_duyet', label: 'Ý kiến người duyệt', example: 'Đồng ý cho nghỉ' },
  { key: 'ngay_duyet', label: 'Ngày duyệt', example: '12/12/2026' },
  { key: 'ngay_lam_don', label: 'Ngày làm đơn (dd/mm/yyyy)', example: '10/12/2026' },
  { key: 'ngay_thang_nam', label: 'Ngày làm đơn dạng “ngày … tháng … năm …”', example: 'ngày 10 tháng 12 năm 2026' },
  { key: 'dia_danh', label: 'Địa danh ghi ngày tháng', example: 'Thành phố Hồ Chí Minh' },
  { key: 'co_quan', label: 'Tên cơ quan', example: 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới' },
  { key: 'co_quan_in_hoa', label: 'Tên cơ quan (in hoa)', example: 'BAN QUẢN LÝ DỰ ÁN ĐẦU TƯ XÂY DỰNG PHƯỜNG BÌNH QUỚI' },
  { key: 'co_quan_chu_quan', label: 'Cơ quan chủ quản', example: 'Ủy ban nhân dân phường Bình Quới' },
  { key: 'co_quan_chu_quan_in_hoa', label: 'Cơ quan chủ quản (in hoa)', example: 'ỦY BAN NHÂN DÂN PHƯỜNG BÌNH QUỚI' },
  { key: 'phep_nam_tong', label: 'Tổng số ngày phép năm được nghỉ trong năm', example: '12' },
  { key: 'phep_nam_da_nghi', label: 'Số ngày phép năm đã nghỉ (đã duyệt)', example: '3' },
  { key: 'phep_nam_con_lai', label: 'Số ngày phép năm còn lại', example: '9' },
  { key: 'nghi_bu_con_lai', label: 'Số ngày nghỉ bù còn lại', example: '0,5' },
  { key: 'tru_quy', label: 'Đơn trừ vào quỹ nào', example: 'Phép năm 2026: 1,5 ngày' },
  { key: '#ds_ngay', label: 'Bảng lặp các ngày nghỉ (đặt trong một dòng bảng; trong dòng dùng {{stt}}, {{ngay}}, {{thu}}, {{buoi}}, {{so_ngay}}; kết thúc bằng {{/ds_ngay}})', example: '' },
];

const pad = (n) => String(n).padStart(2, '0');
const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const fmtD = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
const fmtN = (n) => String(Math.round((Number(n) || 0) * 1000) / 1000).replace('.', ',');
const dateWords = (s) => { const d = String(s || '').slice(0, 10); return d ? `ngày ${d.slice(8, 10)} tháng ${d.slice(5, 7)} năm ${d.slice(0, 4)}` : ''; };
const PARTS = { full: 'Cả ngày', am: 'Buổi sáng', pm: 'Buổi chiều' };
const partWords = (p) => (p === 'am' ? ' (buổi sáng)' : p === 'pm' ? ' (buổi chiều)' : '');

function rangeWords(r) {
  if (r.unit === 'hour') return `ngày ${fmtD(r.from_date)}, từ ${r.from_time} đến ${r.to_time}`;
  if (r.from_date === r.to_date) {
    if (r.from_part === r.to_part && r.from_part !== 'full') return `${r.from_part === 'am' ? 'buổi sáng' : 'buổi chiều'} ngày ${fmtD(r.from_date)}`;
    return `ngày ${fmtD(r.from_date)}`;
  }
  return `từ ngày ${fmtD(r.from_date)}${partWords(r.from_part)} đến hết ngày ${fmtD(r.to_date)}${partWords(r.to_part)}`;
}

/** Dữ liệu điền mẫu từ đơn r (bản ghi to_requests kèm user_name, department_name, approver_name, decided_by_name, handover_name). */
function buildData(ctx, svc, r) {
  const { db, settings } = ctx;
  const u = db.get('SELECT u.title, p.name AS position_name FROM users u LEFT JOIN positions p ON p.id = u.position_id WHERE u.id = ?', r.user_id) || {};
  const days = db.all('SELECT date, part, portion, from_time, to_time, hours FROM to_request_days WHERE request_id = ? ORDER BY date', r.id);
  const business = r.kind === 'business';
  const org = settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới');
  const parent = settings.get('org.parent', 'Ủy ban nhân dân phường Bình Quới');
  const allocs = svc.allocationsOf(r.id);
  let bal = null;
  if (r.fund_mode === 'pool' || r.deduct_annual) bal = svc.balance(r.user_id, Number(r.from_date.slice(0, 4)));
  const comp = r.fund_mode === 'comp' ? svc.compBalance(r.user_id) : null;
  return {
    so_don: r.id,
    tieu_de: business ? 'GIẤY ĐĂNG KÝ ĐI CÔNG TÁC' : (r.type_code === 'PN' ? 'ĐƠN XIN NGHỈ PHÉP' : 'ĐƠN XIN NGHỈ'),
    ho_ten: r.user_name || svc.nameOf(r.user_id), chuc_vu: u.title || u.position_name || '', phong: r.department_name || '',
    loai_nghi: r.type_name, loai_nghi_thuong: String(r.type_name || '').toLowerCase(), ma_loai: r.type_code,
    tu_ngay: fmtD(r.from_date), den_ngay: fmtD(r.to_date), tu_buoi: r.unit === 'hour' ? '' : PARTS[r.from_part] || '', den_buoi: r.unit === 'hour' ? '' : PARTS[r.to_part] || '',
    tu_gio: r.from_time || '', den_gio: r.to_time || '', so_gio: r.unit === 'hour' ? fmtN(r.hours) : '',
    thoi_gian: rangeWords(r), so_ngay: fmtN(r.days), ngay_tro_lai: fmtD(r.return_date),
    ly_do: r.reason || '', dia_diem: r.location || '', nguoi_ban_giao: r.handover_name || '', noi_dung_ban_giao: r.handover_note || '',
    nghi_dot_xuat: r.is_urgent ? 'Có' : '',
    nguoi_duyet: r.status === 'pending' ? (r.approver_name || '') : (r.decided_by_name || r.approver_name || ''),
    cap_duyet: svc.LEVEL_NAME[r.approver_level] || '', trang_thai: svc.STATUS[r.status] || r.status,
    ket_qua_duyet: r.status === 'approved' ? 'Đồng ý' : r.status === 'rejected' ? 'Không đồng ý' : '',
    y_kien_duyet: r.decision_note || '', ngay_duyet: r.decided_at ? fmtD(r.decided_at.slice(0, 10)) : '',
    ngay_lam_don: fmtD(String(r.created_at || '').slice(0, 10)), ngay_thang_nam: dateWords(r.created_at), dia_danh: 'Thành phố Hồ Chí Minh',
    co_quan: org, co_quan_in_hoa: String(org).toUpperCase(), co_quan_chu_quan: parent, co_quan_chu_quan_in_hoa: String(parent).toUpperCase(),
    phep_nam_tong: bal ? fmtN(bal.total) : '', phep_nam_da_nghi: bal ? fmtN(bal.used) : '', phep_nam_con_lai: bal ? fmtN(bal.remaining) : '',
    nghi_bu_con_lai: comp ? fmtN(comp.available) : '', tru_quy: svc.allocationText(allocs),
    ds_ngay: days.map((d) => {
      const dt = new Date(Number(d.date.slice(0, 4)), Number(d.date.slice(5, 7)) - 1, Number(d.date.slice(8, 10)));
      return { ngay: fmtD(d.date), thu: WEEKDAYS[dt.getDay()], buoi: d.from_time ? `${d.from_time} đến ${d.to_time}` : PARTS[d.part], so_ngay: fmtN(d.portion) };
    }),
  };
}

// ------------------------------------------------------------------ Mẫu .docx gợi ý
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function run(text, { b = false, i = false, sz = 26 } = {}) {
  return `<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>${b ? '<w:b/>' : ''}${i ? '<w:i/>' : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}
function para(runs, { align = 'both', ind = 0, before = 0, after = 60 } = {}) {
  const body = Array.isArray(runs) ? runs.join('') : run(runs);
  return `<w:p><w:pPr><w:spacing w:before="${before}" w:after="${after}" w:line="300" w:lineRule="auto"/>${ind ? `<w:ind w:firstLine="${ind}"/>` : ''}<w:jc w:val="${align}"/></w:pPr>${body}</w:p>`;
}
function cell(content, { w = 4500, borders = false } = {}) {
  const b = borders ? '<w:tcBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/></w:tcBorders>' : '';
  return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${b}</w:tcPr>${content}</w:tc>`;
}
const row = (cells) => `<w:tr>${cells.join('')}</w:tr>`;
const table = (rows, widths) => `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows.join('')}</w:tbl>`;

/** Tạo tệp .docx mẫu gợi ý có đủ biến chính (A4, lề trái 30 mm, Times New Roman 13). */
function sampleTemplate() {
  const I = 567; // thụt đầu dòng 1 cm
  const head = table([row([
    cell(para([run('{{co_quan_chu_quan_in_hoa}}', { sz: 24 })], { align: 'center', after: 0 }) + para([run('{{co_quan_in_hoa}}', { b: true, sz: 24 })], { align: 'center', after: 0 }), { w: 4200 }),
    cell(para([run('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', { b: true, sz: 24 })], { align: 'center', after: 0 }) + para([run('Độc lập - Tự do - Hạnh phúc', { b: true })], { align: 'center', after: 0 }), { w: 5300 }),
  ])], [4200, 5300]);
  const days = table([
    row(['STT', 'Ngày', 'Thứ', 'Thời gian', 'Số ngày'].map((t, i) => cell(para([run(t, { b: true, sz: 24 })], { align: 'center', after: 0 }), { w: [800, 2000, 1700, 3200, 1500][i], borders: true }))),
    row([
      cell(para([run('{{#ds_ngay}}{{stt}}', { sz: 24 })], { align: 'center', after: 0 }), { w: 800, borders: true }),
      cell(para([run('{{ngay}}', { sz: 24 })], { align: 'center', after: 0 }), { w: 2000, borders: true }),
      cell(para([run('{{thu}}', { sz: 24 })], { align: 'center', after: 0 }), { w: 1700, borders: true }),
      cell(para([run('{{buoi}}', { sz: 24 })], { align: 'center', after: 0 }), { w: 3200, borders: true }),
      cell(para([run('{{so_ngay}}{{/ds_ngay}}', { sz: 24 })], { align: 'center', after: 0 }), { w: 1500, borders: true }),
    ]),
  ], [800, 2000, 1700, 3200, 1500]);
  const sign = table([row([
    cell(para([run('NGƯỜI DUYỆT', { b: true })], { align: 'center', after: 0 }) + para([run('(Ký, ghi rõ họ tên)', { i: true })], { align: 'center', after: 900 }) + para([run('{{nguoi_duyet}}', { b: true })], { align: 'center' }), { w: 4750 }),
    cell(para([run('NGƯỜI LÀM ĐƠN', { b: true })], { align: 'center', after: 0 }) + para([run('(Ký, ghi rõ họ tên)', { i: true })], { align: 'center', after: 900 }) + para([run('{{ho_ten}}', { b: true })], { align: 'center' }), { w: 4750 }),
  ])], [4750, 4750]);
  const body = [
    head,
    para([run('{{dia_danh}}, {{ngay_thang_nam}}', { i: true })], { align: 'right', before: 200, after: 240 }),
    para([run('{{tieu_de}}', { b: true, sz: 28 })], { align: 'center', after: 0 }),
    para([run('({{loai_nghi}})')], { align: 'center', after: 240 }),
    para([run('Kính gửi: Giám đốc {{co_quan}};')], { align: 'left', ind: 1700 }),
    para([run('{{cap_duyet}} ({{nguoi_duyet}});')], { align: 'left', ind: 2550 }),
    para([run('Phòng Hành chính - Tổng hợp.')], { align: 'left', ind: 2550, after: 200 }),
    para([run('Tôi tên là: '), run('{{ho_ten}}', { b: true })], { ind: I }),
    para([run('Chức vụ: {{chuc_vu}}')], { ind: I }),
    para([run('Đơn vị công tác: {{phong}}')], { ind: I }),
    para([run('Nay tôi làm đơn này kính đề nghị cho tôi được {{loai_nghi_thuong}} {{thoi_gian}}, tổng cộng '), run('{{so_ngay}}', { b: true }), run(' ngày làm việc; ngày trở lại làm việc: {{ngay_tro_lai}}.')], { ind: I }),
    para([run('Lý do: {{ly_do}}')], { ind: I }),
    para([run('Người nhận bàn giao công việc: {{nguoi_ban_giao}}. Nội dung bàn giao: {{noi_dung_ban_giao}}')], { ind: I }),
    para([run('Số ngày phép năm: được nghỉ {{phep_nam_tong}} ngày, đã nghỉ {{phep_nam_da_nghi}} ngày, còn lại {{phep_nam_con_lai}} ngày. Đơn này trừ: {{tru_quy}}.')], { ind: I }),
    para([run('Chi tiết các ngày nghỉ:')], { ind: I, after: 60 }),
    days,
    para([run('Tôi xin cam kết thực hiện đúng nội quy, quy chế của cơ quan và chịu trách nhiệm về nội dung đơn này.')], { ind: I, before: 120 }),
    para([run('Ý kiến của người duyệt: {{ket_qua_duyet}} {{y_kien_duyet}}')], { ind: I, after: 200 }),
    sign,
  ].join('');
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1701" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return createZip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: 'word/_rels/document.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>' },
    { name: 'word/document.xml', data: doc },
  ]);
}

module.exports = { VARIABLES, buildData, sampleTemplate, rangeWords };
