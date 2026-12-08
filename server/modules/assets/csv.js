'use strict';
/**
 * Đọc CSV (xuất từ Excel/Base) để nhập tài sản hàng loạt: tự nhận dấu phân cách , hoặc ;
 * hỗ trợ ngoặc kép, xuống dòng trong ô, BOM; tiêu đề cột tiếng Việt có/không dấu.
 */
const { unaccent } = require('../../core/http');

function parseCsv(text) {
  const src = String(text || '').replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] || '';
  const delim = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';'
    : ((firstLine.match(/\t/g) || []).length > (firstLine.match(/,/g) || []).length ? '\t' : ',');
  const rows = []; let row = []; let cur = ''; let q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some((x) => String(x).trim() !== '')) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => String(x).trim() !== '')) rows.push(row);
  return rows.map((r) => r.map((x) => String(x).trim()));
}

const normKey = (s) => unaccent(s).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

/** Cột chuẩn → các tên cột chấp nhận (đã chuẩn hóa không dấu). */
const COLS = {
  code: ['ma_tai_san', 'ma_ts', 'ma', 'code'],
  name: ['ten_tai_san', 'ten_ts', 'ten', 'name'],
  category: ['loai_tai_san', 'loai', 'nhom_tai_san', 'category'],
  spec: ['quy_cach', 'quy_cach_thong_so', 'thong_so_ky_thuat', 'thong_so', 'spec'],
  serial_no: ['so_seri', 'so_serial', 'seri', 'serial'],
  origin_country: ['nuoc_san_xuat', 'nuoc_sx', 'xuat_xu'],
  manufacture_year: ['nam_san_xuat', 'nam_sx'],
  purchase_date: ['ngay_mua', 'ngay_mua_sam'],
  in_use_date: ['ngay_dua_vao_su_dung', 'ngay_su_dung', 'ngay_bat_dau_su_dung'],
  original_cost: ['nguyen_gia', 'gia_tri'],
  source: ['nguon_hinh_thanh', 'nguon_von', 'nguon'],
  quantity: ['so_luong', 'sl'],
  unit: ['don_vi_tinh', 'dvt'],
  department: ['phong_su_dung', 'bo_phan_su_dung', 'phong_ban', 'phong', 'bo_phan'],
  holder: ['nguoi_su_dung', 'nguoi_giu', 'nguoi_quan_ly'],
  location: ['dia_diem', 'vi_tri', 'noi_dat'],
  status: ['tinh_trang', 'trang_thai'],
  depreciation_rate: ['ty_le_hao_mon', 'ty_le'],
  opening_depreciation: ['hao_mon_luy_ke', 'luy_ke_hao_mon'],
  opening_year: ['nam_so_du_hao_mon', 'nam_so_du', 'den_het_nam'],
  voucher_no: ['so_chung_tu', 'so_hoa_don', 'chung_tu'],
  supplier: ['nha_cung_cap', 'don_vi_cung_cap'],
  maintenance_months: ['chu_ky_bao_duong', 'chu_ky_bao_duong_thang'],
  note: ['ghi_chu', 'note'],
};
const TEMPLATE_HEADERS = [
  ['code', 'Mã tài sản'], ['name', 'Tên tài sản'], ['category', 'Loại tài sản'], ['spec', 'Quy cách'], ['serial_no', 'Số seri'],
  ['origin_country', 'Nước sản xuất'], ['manufacture_year', 'Năm sản xuất'], ['purchase_date', 'Ngày mua'],
  ['in_use_date', 'Ngày đưa vào sử dụng'], ['original_cost', 'Nguyên giá'], ['source', 'Nguồn hình thành'],
  ['quantity', 'Số lượng'], ['unit', 'Đơn vị tính'], ['department', 'Phòng sử dụng'], ['holder', 'Người sử dụng'],
  ['location', 'Địa điểm'], ['status', 'Tình trạng'], ['depreciation_rate', 'Tỷ lệ hao mòn'],
  ['opening_depreciation', 'Hao mòn lũy kế'], ['opening_year', 'Năm số dư hao mòn'], ['voucher_no', 'Số chứng từ'],
  ['supplier', 'Nhà cung cấp'], ['maintenance_months', 'Chu kỳ bảo dưỡng'], ['note', 'Ghi chú'],
];

/** Ánh xạ tiêu đề → cột chuẩn. Trả về { map: [field|null theo vị trí], unknown: [tiêu đề không nhận ra] }. */
function mapHeaders(header) {
  const used = new Set();
  const map = header.map((h) => {
    const k = normKey(h);
    for (const [field, aliases] of Object.entries(COLS)) {
      if (used.has(field)) continue;
      if (aliases.includes(k)) { used.add(field); return field; }
    }
    for (const [field, aliases] of Object.entries(COLS)) {
      if (used.has(field)) continue;
      if (aliases.some((a) => a.length > 2 && k.startsWith(`${a}_`))) { used.add(field); return field; }
    }
    return null;
  });
  return { map, unknown: header.filter((h, i) => !map[i] && h) };
}

module.exports = { parseCsv, mapHeaders, normKey, COLS, TEMPLATE_HEADERS };
