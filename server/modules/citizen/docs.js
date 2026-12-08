'use strict';
/**
 * Văn bản mẫu của module Tiếp công dân – Đơn thư:
 *  - Biến dữ liệu dùng chung cho mẫu in HTML mặc định (giao diện) và mẫu Word .docx do quản trị tải lên (renderDocx).
 *  - Mẫu .docx gốc dựng sẵn (thể thức theo Nghị định 30/2020/NĐ-CP) để quản trị tải về, chỉnh sửa, tải lên lại.
 * Người không có quyền xem danh tính người tố cáo nhận biến họ tên, địa chỉ ở dạng "(Được giữ bí mật)". Không xuất số CCCD.
 */
const { createZip } = require('../../lib/zip');
const C = require('./constants');

/** Danh sách biến (trang liệt kê biến cho quản trị). */
const VARS = [
  ['co_quan_chu_quan', 'Cơ quan chủ quản (chữ in hoa), VD: ỦY BAN NHÂN DÂN PHƯỜNG BÌNH QUỚI'],
  ['ten_co_quan', 'Tên cơ quan ban hành (chữ in hoa)'],
  ['ten_co_quan_thuong', 'Tên cơ quan ban hành (chữ thường)'],
  ['dia_chi_co_quan', 'Địa chỉ cơ quan'],
  ['dien_thoai_co_quan', 'Số điện thoại cơ quan'],
  ['so_van_ban', 'Số, ký hiệu văn bản (nhập khi in)'],
  ['dia_danh_ngay', 'Địa danh, ngày tháng năm ban hành, VD: Bình Quới, ngày 08 tháng 12 năm 2026'],
  ['ngay', 'Ngày ban hành (2 chữ số)'], ['thang', 'Tháng ban hành (2 chữ số)'], ['nam', 'Năm ban hành'],
  ['ma_don', 'Số vào sổ đơn thư, VD: DT-2026-0012'],
  ['ma_tra_cuu', 'Mã tra cứu tình trạng giải quyết đơn (khi Ban bật chức năng tra cứu)'],
  ['ngay_nhan_don', 'Ngày nhận đơn (dd/mm/yyyy)'],
  ['nguon_don', 'Nguồn tiếp nhận đơn'],
  ['co_quan_chuyen_den', 'Cơ quan, tổ chức chuyển đơn đến (nếu có)'],
  ['so_van_ban_chuyen_den', 'Số, ngày văn bản chuyển đơn đến (nếu có)'],
  ['nguoi_dung_don', 'Họ tên người đứng đơn (nhiều người: nối bằng dấu phẩy)'],
  ['dia_chi_nguoi_dung_don', 'Địa chỉ người đứng đơn thứ nhất'],
  ['so_dien_thoai', 'Số điện thoại người đứng đơn thứ nhất'],
  ['so_nguoi', 'Số người đứng đơn'],
  ['nguoi_dai_dien', 'Người đại diện (đơn nhiều người)'],
  ['loai_don', 'Phân loại đơn, VD: Khiếu nại'],
  ['loai_don_thuong', 'Phân loại đơn (chữ thường), VD: khiếu nại'],
  ['noi_dung', 'Tóm tắt nội dung đơn'],
  ['linh_vuc', 'Lĩnh vực'],
  ['du_an', 'Dự án liên quan'],
  ['co_quan_tham_quyen', 'Cơ quan, người có thẩm quyền giải quyết (hướng dẫn, chuyển đơn)'],
  ['ly_do', 'Lý do (không thụ lý, trả đơn, lưu đơn…)'],
  ['ngay_thu_ly', 'Ngày thụ lý'],
  ['han_giai_quyet', 'Hạn giải quyết (dd/mm/yyyy)'],
  ['thoi_han_giai_quyet', 'Thời hạn giải quyết, VD: 30 ngày kể từ ngày thụ lý'],
  ['can_cu', 'Căn cứ pháp lý về thời hạn theo cấu hình'],
  ['nguoi_xu_ly', 'Người được giao xử lý'],
  ['chuc_vu_nguoi_ky', 'Chức vụ người ký (chữ in hoa)'],
  ['nguoi_ky', 'Họ tên người ký'],
  ['ds_nguoi_dung_don', 'Bảng lặp người đứng đơn: đặt {{#ds_nguoi_dung_don}}…{{/ds_nguoi_dung_don}} trong một dòng bảng; trường: stt, ho_ten, dia_chi, so_dien_thoai'],
];

const upper = (s) => String(s || '').toLocaleUpperCase('vi-VN');

/**
 * Dữ liệu điền mẫu. p: đơn (đã kiểm quyền xem), people: người đứng đơn (đã che theo quyền), opts: { doc_no, doc_date, to_org, reason }.
 */
function buildVars(ctx, svc, user, p, people, kind, opts = {}) {
  const { settings } = ctx;
  const cfg = svc.cfg();
  const d = String(opts.doc_date || ctx.today()).slice(0, 10);
  const visible = svc.identityVisible(user, p);
  const names = visible ? people.map((x) => x.full_name).filter(Boolean) : [svc.SECRET];
  const first = people[0] || {};
  const t = svc.typeCfg(p);
  const signerId = ctx.rbac.directorId ? ctx.rbac.directorId() : null;
  const orgName = settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới');
  const reps = people.filter((x) => x.is_representative).map((x) => x.full_name);
  const vars = {
    co_quan_chu_quan: upper(settings.get('org.parent', 'Ủy ban nhân dân phường Bình Quới')),
    ten_co_quan: upper(orgName),
    ten_co_quan_thuong: orgName,
    dia_chi_co_quan: settings.get('org.address', ''),
    dien_thoai_co_quan: settings.get('org.phone', ''),
    so_van_ban: opts.doc_no || `     /${kind === 'accept' || kind === 'reject' ? 'TB' : 'PC'}-${cfg.doc_symbol || 'BQLDA'}`,
    ngay: d.slice(8, 10), thang: d.slice(5, 7), nam: d.slice(0, 4),
    dia_danh_ngay: `${cfg.place || 'Bình Quới'}, ngày ${d.slice(8, 10)} tháng ${d.slice(5, 7)} năm ${d.slice(0, 4)}`,
    ma_don: p.code,
    ma_tra_cuu: cfg.public_lookup ? (p.lookup_code || '') : '',
    ngay_nhan_don: svc.fmtVn(p.received_date),
    nguon_don: C.SOURCE[p.source] || '',
    co_quan_chuyen_den: p.source_org || '',
    so_van_ban_chuyen_den: [p.source_doc_no, p.source_doc_date ? `ngày ${svc.fmtVn(p.source_doc_date)}` : ''].filter(Boolean).join(' '),
    nguoi_dung_don: names.join(', '),
    dia_chi_nguoi_dung_don: visible ? (first.address || '') : svc.SECRET,
    so_dien_thoai: visible ? (first.phone || '') : '',
    so_nguoi: String(p.group_size || people.length || 1),
    nguoi_dai_dien: visible ? reps.join(', ') : (reps.length ? svc.SECRET : ''),
    loai_don: p.category === 'khieu_nai' && Number(p.complaint_round) === 2 ? 'Khiếu nại lần hai' : (C.CATEGORY[p.category] || ''),
    loai_don_thuong: svc.typeLabelOf(p),
    noi_dung: p.summary || '',
    linh_vuc: p.field || '',
    du_an: p.project_name || '',
    co_quan_tham_quyen: opts.to_org || p.close_to_org || p.authority_org || '',
    ly_do: opts.reason || p.close_reason || '',
    ngay_thu_ly: svc.fmtVn(p.accepted_date || (kind === 'accept' ? d : '')),
    han_giai_quyet: svc.fmtVn(p.resolve_due || (kind === 'accept' ? svc.resolveDue(p, p.accepted_date || d) : '')),
    thoi_han_giai_quyet: `${t.resolve_days} ${svc.unitLabel(t.resolve_unit)} kể từ ngày thụ lý${t.complex_days ? `; vụ việc phức tạp không quá ${t.complex_days} ${svc.unitLabel(t.resolve_unit)}` : ''}`,
    can_cu: t.basis || '',
    nguoi_xu_ly: svc.userName(p.handler_id),
    chuc_vu_nguoi_ky: upper(opts.signer_title || cfg.signer_title || 'GIÁM ĐỐC'),
    nguoi_ky: opts.signer_name || cfg.signer_name || svc.userName(signerId),
    ds_nguoi_dung_don: (visible ? people : [{ full_name: svc.SECRET }]).map((x, i) => ({
      stt: i + 1, ho_ten: x.full_name || '', dia_chi: visible ? (x.address || '') : '', so_dien_thoai: visible ? (x.phone || '') : '',
    })),
    // Cờ phụ cho mẫu HTML mặc định
    _multi: !!p.is_multi,
    _categories: (svc.json(p.categories, []) || []).map((c) => C.CATEGORY[c]).filter(Boolean),
    _secret: !visible,
    _kind: kind,
    _category: p.category,
    _round: Number(p.complaint_round) || 1,
  };
  return vars;
}

// ------------------------------------------------------------------ Mẫu .docx gốc (thể thức NĐ 30/2020/NĐ-CP)
const xe = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function run(text, { b = false, i = false, sz = 28, u = false } = {}) {
  return `<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>${b ? '<w:b/>' : ''}${i ? '<w:i/>' : ''}${u ? '<w:u w:val="single"/>' : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${xe(text)}</w:t></w:r>`;
}
function para(runs, { align = 'both', indent = false, after = 60, before = 0 } = {}) {
  const r = (Array.isArray(runs) ? runs : [runs]).map((x) => (typeof x === 'string' ? run(x) : run(x.t, x))).join('');
  return `<w:p><w:pPr><w:spacing w:before="${before}" w:after="${after}" w:line="300" w:lineRule="auto"/>${indent ? '<w:ind w:firstLine="567"/>' : ''}<w:jc w:val="${align}"/></w:pPr>${r}</w:p>`;
}
function cell(content, width) {
  return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${content}</w:tc>`;
}
function table2(left, right, [w1, w2] = [3800, 5600]) {
  return `<w:tbl><w:tblPr><w:tblW w:w="${w1 + w2}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders></w:tblPr>`
    + `<w:tblGrid><w:gridCol w:w="${w1}"/><w:gridCol w:w="${w2}"/></w:tblGrid><w:tr>${cell(left, w1)}${cell(right, w2)}</w:tr></w:tbl>`;
}

/** Nội dung từng loại mẫu (dạng đoạn), dùng biến {{...}}. */
function bodyOf(kind) {
  const P = (t, o) => para(t, { indent: true, ...o });
  switch (kind) {
    case 'guide': return {
      title: 'PHIẾU HƯỚNG DẪN', sub: null, to: 'Ông (bà) {{nguoi_dung_don}}',
      lines: [
        P('Địa chỉ: {{dia_chi_nguoi_dung_don}}.'),
        P('Ngày {{ngay_nhan_don}}, {{ten_co_quan_thuong}} nhận được đơn {{loai_don_thuong}} của ông (bà) (số vào sổ {{ma_don}}), nội dung: {{noi_dung}}.'),
        P('Sau khi xem xét nội dung đơn, căn cứ quy định của pháp luật, nội dung đơn không thuộc thẩm quyền giải quyết của {{ten_co_quan_thuong}}. Đề nghị ông (bà) gửi đơn đến {{co_quan_tham_quyen}} để được xem xét, giải quyết theo quy định của pháp luật.'),
        P('Trường hợp đơn có nhiều nội dung khác nhau, đề nghị ông (bà) tách riêng từng nội dung và gửi đến cơ quan, tổ chức, đơn vị, cá nhân có thẩm quyền giải quyết.'),
      ],
      recipients: ['Như trên;', 'Lưu: VT, HCTH.'],
    };
    case 'forward': return {
      title: 'PHIẾU CHUYỂN ĐƠN', sub: null, to: '{{co_quan_tham_quyen}}',
      lines: [
        P('Ngày {{ngay_nhan_don}}, {{ten_co_quan_thuong}} nhận được đơn {{loai_don_thuong}} của ông (bà) {{nguoi_dung_don}}, địa chỉ: {{dia_chi_nguoi_dung_don}} ({{nguon_don}}; {{co_quan_chuyen_den}} {{so_van_ban_chuyen_den}}).'),
        P('Nội dung đơn: {{noi_dung}}.'),
        P('Căn cứ quy định của pháp luật, {{ten_co_quan_thuong}} chuyển đơn đến {{co_quan_tham_quyen}} để xem xét, giải quyết theo thẩm quyền và thông báo kết quả cho người gửi đơn theo quy định.'),
        P('Kèm theo: đơn và tài liệu có liên quan (nếu có).'),
      ],
      recipients: ['Như trên;', 'Người gửi đơn (để biết);', 'Lưu: VT, HCTH.'],
    };
    case 'accept': return {
      title: 'THÔNG BÁO', sub: 'Về việc thụ lý giải quyết đơn {{loai_don_thuong}}', to: 'Ông (bà) {{nguoi_dung_don}}',
      lines: [
        P('Địa chỉ: {{dia_chi_nguoi_dung_don}}.'),
        P('Ngày {{ngay_nhan_don}}, {{ten_co_quan_thuong}} nhận được đơn {{loai_don_thuong}} của ông (bà) (số vào sổ {{ma_don}}), nội dung: {{noi_dung}}.'),
        P('Xét thấy đơn đủ điều kiện thụ lý và thuộc thẩm quyền giải quyết, {{ten_co_quan_thuong}} thông báo đã thụ lý giải quyết đơn kể từ ngày {{ngay_thu_ly}}. Thời hạn giải quyết: {{thoi_han_giai_quyet}} (dự kiến đến ngày {{han_giai_quyet}}).'),
        P('Mã tra cứu tình trạng giải quyết đơn: {{ma_tra_cuu}}.'),
        P('{{ten_co_quan_thuong}} thông báo để ông (bà) biết.'),
      ],
      recipients: ['Như trên;', 'Cơ quan, đơn vị chuyển đơn (nếu có);', 'Lưu: VT, HCTH.'],
    };
    case 'reject': return {
      title: 'THÔNG BÁO', sub: 'Về việc không thụ lý giải quyết đơn {{loai_don_thuong}}', to: 'Ông (bà) {{nguoi_dung_don}}',
      lines: [
        P('Địa chỉ: {{dia_chi_nguoi_dung_don}}.'),
        P('Ngày {{ngay_nhan_don}}, {{ten_co_quan_thuong}} nhận được đơn {{loai_don_thuong}} của ông (bà) (số vào sổ {{ma_don}}), nội dung: {{noi_dung}}.'),
        P('Qua xem xét, đơn của ông (bà) không đủ điều kiện thụ lý giải quyết với lý do: {{ly_do}}.'),
        P('Căn cứ quy định của pháp luật, {{ten_co_quan_thuong}} thông báo không thụ lý giải quyết đơn của ông (bà).'),
      ],
      recipients: ['Như trên;', 'Cơ quan, đơn vị chuyển đơn (nếu có);', 'Lưu: VT, HCTH.'],
    };
    default: return null;
  }
}

/** Tạo tệp .docx mẫu gốc có biến {{...}} cho loại văn bản. */
function defaultDocx(kind) {
  const b = bodyOf(kind);
  if (!b) return null;
  const left = para({ t: '{{co_quan_chu_quan}}', sz: 26 }, { align: 'center', after: 0 })
    + para({ t: '{{ten_co_quan}}', b: true, sz: 26 }, { align: 'center', after: 0 })
    + para({ t: '_________', sz: 26 }, { align: 'center', after: 60 })
    + para({ t: 'Số: {{so_van_ban}}', sz: 26 }, { align: 'center', after: 0 });
  const right = para({ t: 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', b: true, sz: 26 }, { align: 'center', after: 0 })
    + para({ t: 'Độc lập - Tự do - Hạnh phúc', b: true, sz: 28 }, { align: 'center', after: 0 })
    + para({ t: '_______________________', sz: 26 }, { align: 'center', after: 60 })
    + para({ t: '{{dia_danh_ngay}}', i: true, sz: 28 }, { align: 'center', after: 0 });
  const sign = para({ t: '{{chuc_vu_nguoi_ky}}', b: true, sz: 28 }, { align: 'center', after: 1400 })
    + para({ t: '{{nguoi_ky}}', b: true, sz: 28 }, { align: 'center', after: 0 });
  const recv = para({ t: 'Nơi nhận:', b: true, i: true, sz: 24 }, { align: 'left', after: 0 })
    + b.recipients.map((x) => para({ t: `- ${x}`, sz: 22 }, { align: 'left', after: 0 })).join('');
  const body = [
    table2(left, right),
    para({ t: b.title, b: true, sz: 28 }, { align: 'center', before: 360, after: 0 }),
    b.sub ? para({ t: b.sub, b: true, sz: 28 }, { align: 'center', after: 0 }) : '',
    para({ t: '_________', sz: 28 }, { align: 'center', after: 240 }),
    para([{ t: 'Kính gửi: ', sz: 28 }, { t: b.to, sz: 28 }], { align: 'center', after: 240 }),
    ...b.lines,
    para('', { after: 120 }),
    table2(recv, sign, [4300, 5100]),
  ].join('');
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}`
    + `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="851" w:bottom="1134" w:left="1701" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return createZip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: 'word/document.xml', data: doc },
  ]);
}

module.exports = { VARS, buildVars, defaultDocx };
