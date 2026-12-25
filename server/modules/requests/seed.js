'use strict';
/**
 * Mẫu loại đề xuất theo cấu hình Base Request thực tế của Ban QLDA ĐTXD phường Bình Quới
 * (khảo sát 07/12/2026 — docs/06-KHAO-SAT-THUC-TE-BASE.md, phụ lục "Request": 12 nhóm đề xuất).
 *
 *  - Cài đặt mới: seed() nạp 12 loại này.
 *  - CSDL đã có dữ liệu: quản trị bấm "Nạp mẫu loại đề xuất theo Base" (POST /api/requests/types/load-base) —
 *    chạy nhiều lần không tạo trùng (so khớp theo tên loại, không phân biệt hoa thường).
 *  - Người duyệt tra theo tên đăng nhập; tài khoản/phòng không tồn tại → bỏ qua an toàn (bỏ người đó / bỏ bước).
 *  - Trường kiểu tệp (filebox) của Base được ánh xạ sang mục "Tài liệu đính kèm" của đề xuất (nhãn + bắt buộc).
 *  - Ký số (sign_enable) của Base: hệ thống chưa hỗ trợ — ghi chú trong mô tả loại.
 */
const F = require('./fields');
const PC = require('../../core/phan-cong');

/** Các loại mẫu cũ (bản trước) — có thể ẩn khi nạp mẫu Base. */
const OLD_SAMPLE_NAMES = [
  'Đề xuất chung', 'Đề xuất mua sắm', 'Đề nghị thanh toán / tạm ứng', 'Đăng ký sử dụng xe công',
  'Đề nghị cấp văn phòng phẩm, thiết bị', 'Xin ý kiến lãnh đạo', 'Đề nghị sửa chữa tài sản, trang thiết bị',
];

/** Danh sách cấu hình — điểm cần Phòng HCTH xác nhận ghi trong `note` của bước. */
const CONFIRM = {
  pgd: 'Trên Base là điều kiện “người tạo thuộc nhóm id 1005040” — tạm hiểu là Phòng QLCTXD (Phó Giám đốc phụ trách khối này). Cần Phòng HCTH xác nhận.',
  itThreshold: 'Ngưỡng chi phí 5.000.000 đồng — cần Phòng HCTH xác nhận.',
  congVanStaff: 'Bước “Nhân viên phòng phối hợp” (Phiếu trình Công văn): vị trí bước và danh sách người được chọn cần Phòng HCTH xác nhận.',
  notRecorded: 'Luồng duyệt chưa ghi nhận được khi khảo sát — tạm đặt, cần Phòng HCTH xác nhận.',
};

function baseTypeDefs(ctx) {
  const { db } = ctx;
  // Người duyệt tra theo KHÓA NGHIỆP VỤ trong bảng phân công NGOÀI KHO (`data/phan-cong.json` → request),
  // vì kho này CÔNG KHAI. Không có tệp / không khai báo → trả '' → bước bị bỏ qua êm, không lỗi.
  const U = (key) => PC.rq(ctx.config.dataDir, key) || '';
  const UL = (key) => PC.rqList(ctx.config.dataDir, key);
  const uid = (username) => {
    const r = db.get(`SELECT id FROM users WHERE lower(username) = lower(?) AND deleted_at IS NULL`, username);
    return r ? r.id : null;
  };
  // Nhận cả mảng tên đăng nhập lẫn chuỗi "a b c"
  const uids = (list) => [...new Set((Array.isArray(list) ? list : String(list).split(/\s+/)).filter(Boolean).map(uid).filter(Boolean))];
  const deptId = (code) => (db.get('SELECT id FROM departments WHERE code = ? AND deleted_at IS NULL', code) || {}).id || null;

  // ---- Trình tạo bước (trả về null khi thiếu tài khoản/phòng → bước bị bỏ, không lỗi)
  const S = {
    manager: (extra = {}) => ({ name: 'Quản lý trực tiếp', approver_type: 'direct_manager', ...extra }),
    director: (name = 'Giám đốc', extra = {}) => ({ name, approver_type: 'director', ...extra }),
    board: (name = 'Ban Giám đốc', extra = {}) => ({ name, approver_type: 'role', role: 'director', mode: 'any', ...extra }),
    user: (name, username, extra = {}) => { const id = uid(username); return id ? { name, approver_type: 'user', user_id: id, ...extra } : null; },
    users: (name, list, extra = {}) => { const ids = uids(list); return ids.length ? { name, approver_type: 'users', user_ids: ids, ...extra } : null; },
    pick: (name, list, extra = {}) => {
      if (list === '*') return { name, approver_type: 'flexible', candidates_all: true, ...extra };
      const ids = uids(list);
      return ids.length ? { name, approver_type: 'flexible', candidates: ids, ...extra } : null;
    },
    withDept: (step, codes) => {
      if (!step) return null;
      const ids = codes.map(deptId).filter(Boolean);
      return ids.length ? { ...step, dept_condition: { op: 'in', ids } } : null;
    },
  };
  const PHOI_HOP = PC.rqList(ctx.config.dataDir, 'phoi_hop_phong');
  const KE_TOAN = PC.rqList(ctx.config.dataDir, 'ke_toan');
  const PHONG_BAN = ['HCTH', 'KHTC', 'QLCT', 'BT'];
  const SIGN = 'Trên Base có ký số tệp đính kèm — hệ thống chưa hỗ trợ ký số, ký trên bản in hoặc phần mềm ký số riêng.';
  const deptNames = db.all(`SELECT name FROM departments WHERE deleted_at IS NULL AND kind <> 'board' ORDER BY sort_order, name`).map((d) => d.name);
  const phongTo = deptNames.length ? deptNames : ['Phòng Hành chính - Tổng hợp', 'Phòng Kế hoạch - Tài chính', 'Phòng Quản lý công trình xây dựng', 'Phòng Bồi thường và Phát triển quỹ đất'];

  // Phiếu trình / Phiếu trình Công văn: QL trực tiếp → Phòng phối hợp (tự chọn, tùy chọn) → PGĐ theo phòng người trình → Giám đốc; SLA 8 giờ/bước
  const sla8 = { sla_hours: 8 };
  const pgdQlctxd = S.withDept(S.user('Phó Giám đốc phụ trách', U('pgd_qlctxd'), { ...sla8, note: CONFIRM.pgd }), ['QLCTXD']);
  const phieuTrinhFields = [
    { key: 've_viec', label: 'Về việc', type: 'text', required: true },
    { key: 'tom_tat', label: 'Tóm tắt nội dung cần trình', type: 'textarea', required: true },
    { key: 'y_kien_de_xuat', label: 'Ý kiến đề xuất của người trình', type: 'textarea' },
    { key: 'phong_ban', label: 'Phòng ban', type: 'select', options: PHONG_BAN },
  ];

  return [
    // ======================= QUAN TRỌNG
    {
      name: 'Đề xuất trực tiếp', group: 'Quan trọng', attach_label: 'Tài liệu đính kèm',
      description: 'Đề xuất gửi thẳng tới người duyệt do người đề xuất tự chọn trong toàn bộ nhân sự của Ban.',
      fields: [
        { key: 've_viec', label: 'Về việc', type: 'text', required: true },
        { key: 'noi_dung', label: 'Nội dung đề xuất', type: 'textarea', required: true },
      ],
      steps: [S.pick('Người duyệt do người đề xuất chọn', '*', { required: true, max: 5, mode: 'sequential', note: 'Số người được chọn tối đa (5) chưa ghi nhận trên Base — cần xác nhận.' })],
    },
    {
      name: 'Kiểm duyệt Hợp đồng', group: 'Quan trọng', attach_label: 'Hợp đồng, hồ sơ kèm theo', attach_required: true,
      description: `Kiểm duyệt dự thảo hợp đồng trước khi ký. ${SIGN}`,
      fields: [
        { key: 've_viec', label: 'Về việc', type: 'text', required: true },
        { key: 'tom_tat', label: 'Tóm tắt nội dung hợp đồng', type: 'textarea' },
      ],
      steps: [
        S.manager(),
        S.pick('Nhân viên kế toán', KE_TOAN, { required: true, max: 1 }),
        S.pick('Phòng phối hợp', PHOI_HOP, { required: false, max: 8 }),
        S.director(),
      ],
    },
    // ======================= BAN QLDA
    {
      name: 'Phiếu trình', group: 'Ban QLDA', counter_enabled: 1, attach_label: 'Tài liệu trình kèm theo',
      description: `Trình lãnh đạo Ban xem xét, cho ý kiến, phê duyệt. Lưu ý: KHÔNG dùng để trình hồ sơ pháp lý trong quy trình Bồi thường. ${SIGN}`,
      fields: phieuTrinhFields,
      steps: [
        S.manager(sla8),
        S.pick('Phòng phối hợp', PHOI_HOP, { required: false, max: 8, ...sla8 }),
        pgdQlctxd,
        S.director('Giám đốc', sla8),
      ],
    },
    {
      name: 'Phiếu trình Công văn', group: 'Ban QLDA', counter_enabled: 1, attach_label: 'Dự thảo công văn, tài liệu kèm theo',
      description: `Trình duyệt dự thảo công văn trước khi phát hành. ${SIGN}`,
      fields: phieuTrinhFields,
      steps: [
        S.manager(sla8),
        S.pick('Nhân viên phòng phối hợp', '*', { required: false, max: 3, ...sla8, note: CONFIRM.congVanStaff }),
        S.pick('Phòng phối hợp', PHOI_HOP, { required: false, max: 8, ...sla8 }),
        pgdQlctxd,
        S.director('Giám đốc', sla8),
      ],
    },
    {
      name: 'Phiếu trình điểm KPI hằng tháng', group: 'Ban QLDA', attach_label: 'File điểm tải từ hệ thống chấm điểm', attach_required: true,
      description: `Nhân viên tải file điểm từ hệ thống chấm điểm và đính kèm, trình quản lý trực tiếp duyệt. ${SIGN}`,
      fields: [
        { key: 'so_diem', label: 'Số điểm', type: 'number', required: true },
        { key: 'thoi_gian', label: 'Thời gian', type: 'date', required: true, help: 'Tháng đánh giá (chọn một ngày bất kỳ trong tháng)' },
      ],
      steps: [S.manager()],
    },
    {
      name: 'Trình ký văn bản tới UBND phường', group: 'Ban QLDA', attach_label: 'Văn bản', attach_required: true,
      description: 'Trình ký văn bản gửi Ủy ban nhân dân phường.',
      fields: [
        { key: 'ten_van_ban', label: 'Tên văn bản', type: 'text', required: true },
        { key: 'tom_tat', label: 'Tóm tắt', type: 'textarea' },
      ],
      steps: [S.manager({ note: CONFIRM.notRecorded }), S.director()],
    },
    // ======================= MUA SẮM VPP
    {
      name: 'Mua văn phòng phẩm', group: 'Mua sắm VPP', attach_label: 'File danh sách văn phòng phẩm',
      description: 'Đề xuất mua văn phòng phẩm của phòng/tổ; Quản lý văn phòng phẩm của Ban tổng hợp, thực hiện.',
      fields: [
        { key: 'phong_to', label: 'Phòng/Tổ', type: 'select', required: true, options: phongTo },
        { key: 'noi_dung', label: 'Nội dung', type: 'textarea', required: true },
      ],
      steps: [S.manager(), S.user('Quản lý văn phòng phẩm của Ban', U('quan_ly_vpp'))],
    },
    // ======================= P.BT&PTQĐ
    {
      name: 'Thẩm tra, xác minh đơn kiến nghị, phản ánh', group: 'P.BT&PTQĐ', attach_label: 'File đơn, hồ sơ',
      description: 'Trình Ban Giám đốc về việc thẩm tra, xác minh đơn kiến nghị, phản ánh của người dân.',
      fields: [
        { key: 'don_cua', label: 'Đơn của Ông/Bà', type: 'text', required: true },
        { key: 'dia_chi', label: 'Địa chỉ', type: 'text' },
        { key: 'tom_tat', label: 'Tóm tắt', type: 'textarea', required: true },
      ],
      steps: [S.board('Ban Giám đốc')],
    },
    // ======================= P.HCTH
    {
      name: 'Dự thảo văn bản trả lời đơn', group: 'P.HCTH', attach_label: 'File dự thảo văn bản trả lời',
      description: 'Trình duyệt dự thảo văn bản trả lời đơn của công dân.',
      fields: [
        { key: 'ho_ten_cong_dan', label: 'Họ tên công dân', type: 'text', required: true },
        { key: 'dia_chi', label: 'Địa chỉ', type: 'text' },
      ],
      steps: [S.user('Quản lý phòng HCTH', U('phu_trach_hcth'), { sla_hours: 16 }), S.board('Ban Giám đốc', { sla_hours: 16 })],
    },
    {
      name: 'Mua sắm', group: 'P.HCTH', attach_label: 'Báo giá, tài liệu kèm theo',
      description: `Đề xuất mua sắm hàng hóa, dịch vụ. Phòng HCTH và Phòng KH-TC cùng duyệt phối hợp (song song) trước khi trình Giám đốc. ${SIGN}`,
      fields: [
        { key: 'so_tien_du_tru', label: 'Số tiền dự trù', type: 'money', required: true },
        { key: 've_viec', label: 'Về việc', type: 'text', required: true },
        { key: 'tom_tat', label: 'Tóm tắt', type: 'textarea' },
        { key: 'y_kien_de_xuat', label: 'Ý kiến đề xuất', type: 'textarea' },
        { key: 'phong_ban', label: 'Phòng ban', type: 'select', options: PHONG_BAN },
      ],
      steps: [S.manager(), S.users('Duyệt phối hợp HCTH – KHTC', UL('duyet_phoi_hop_hcth_khtc'), { mode: 'parallel' }), S.director()],
    },
    {
      name: 'Tiếp nhận đơn kiến nghị, phản ánh', group: 'P.HCTH', attach_label: 'File đơn',
      description: `Trình tiếp nhận, phân loại đơn kiến nghị, phản ánh. ${SIGN}`,
      fields: [
        { key: 'nguoi_gui_don', label: 'Họ tên người gửi đơn', type: 'text', required: true },
        { key: 'dia_chi', label: 'Địa chỉ', type: 'text' },
        { key: 'tom_tat', label: 'Tóm tắt nội dung đơn', type: 'textarea', required: true },
      ],
      steps: [S.manager(), S.pick('Phòng phối hợp', PHOI_HOP, { required: false, max: 8 }), S.director()],
    },
    {
      name: 'Yêu cầu sửa chữa IT', group: 'P.HCTH', attach_label: 'Hình ảnh, tài liệu kèm theo',
      description: 'Yêu cầu sửa chữa, cài đặt, thay thế phần mềm và trang thiết bị CNTT. Chi phí dự kiến vượt ngưỡng 5.000.000 đồng trình Phụ trách kế toán và Giám đốc; không vượt ngưỡng do Phụ trách Phòng HCTH duyệt.',
      fields: [
        { key: 'loai_yeu_cau', label: 'Loại yêu cầu', type: 'select', required: true, options: ['Sửa chữa', 'Cài đặt', 'Thay thế', 'Cấp mới'] },
        { key: 'muc_do', label: 'Mức độ', type: 'select', required: true, options: ['Bình thường', 'Gấp', 'Khẩn cấp'] },
        { key: 'loai_su_co', label: 'Loại sự cố', type: 'select', required: true, options: ['Máy tính', 'Máy in', 'Mạng', 'Phần mềm', 'Tài khoản', 'Khác'] },
        { key: 'thiet_bi', label: 'Thiết bị', type: 'text' },
        { key: 'mo_ta', label: 'Mô tả', type: 'textarea', required: true },
        { key: 'vi_tri', label: 'Vị trí', type: 'text' },
        { key: 'chi_phi_du_kien', label: 'Chi phí dự kiến', type: 'money', help: 'Để trống nếu không phát sinh chi phí' },
      ],
      steps: [
        S.manager(),
        S.user('Kiểm tra, đánh giá yêu cầu', U('it_thiet_bi')),
        S.users('Phê duyệt chi phí (vượt ngưỡng)', UL('duyet_chi_phi_vuot_nguong'), { mode: 'sequential', condition: { field: 'chi_phi_du_kien', op: '>', value: 5000000 }, note: CONFIRM.itThreshold }),
        S.user('Phê duyệt (không vượt ngưỡng)', U('phu_trach_hcth'), { condition: { field: 'chi_phi_du_kien', op: '<=', value: 5000000 }, note: CONFIRM.itThreshold }),
      ],
    },
  ];
}

/**
 * Nạp các loại đề xuất theo Base: bỏ qua loại đã có cùng tên. deactivateOld → ngừng sử dụng các loại mẫu cũ (không xóa).
 * Trả về { created, skipped, deactivated, warnings }.
 */
function loadBaseTypes(ctx, { svc, deactivateOld = false } = {}) {
  const { db } = ctx;
  const t = ctx.now();
  const out = { created: [], skipped: [], deactivated: [], warnings: [] };
  const defs = baseTypeDefs(ctx);
  defs.forEach((d, i) => {
    if (db.get('SELECT 1 FROM req_types WHERE lower(name) = lower(?) AND deleted_at IS NULL', d.name)) { out.skipped.push(d.name); return; }
    let fields; let steps;
    const raw = d.steps.filter(Boolean);
    if (raw.length < d.steps.length) out.warnings.push(`${d.name}: bỏ ${d.steps.length - raw.length} bước do không tìm thấy tài khoản/phòng`);
    try {
      fields = F.normFields(d.fields);
      steps = svc.normSteps(raw.length ? raw : [{ name: 'Giám đốc', approver_type: 'director' }], fields);
    } catch (e) { out.warnings.push(`${d.name}: ${e.message}`); return; }
    db.insert('req_types', {
      name: d.name, group_name: d.group, description: d.description, fields: JSON.stringify(fields), steps: JSON.stringify(steps),
      default_followers: '[]', is_active: 1, sort_order: i + 1,
      counter_enabled: d.counter_enabled ? 1 : 0, counter_pattern: d.counter_enabled ? svc.COUNTER_DEFAULT : null, counter_start: 1, counter_value: 0,
      attach_label: d.attach_label || null, attach_required: d.attach_required ? 1 : 0,
      created_at: t, updated_at: t,
    });
    out.created.push(d.name);
  });
  if (deactivateOld) {
    for (const name of OLD_SAMPLE_NAMES) {
      const r = db.get('SELECT id FROM req_types WHERE name = ? AND deleted_at IS NULL AND is_active = 1', name);
      if (!r) continue;
      db.update('req_types', r.id, { is_active: 0, updated_at: t });
      out.deactivated.push(name);
    }
  }
  return out;
}

/** Cài đặt mới: nạp sẵn 12 loại đề xuất theo Base. */
function seedTypes(ctx, svc) {
  if (ctx.db.value('SELECT COUNT(*) FROM req_types')) return;
  const out = loadBaseTypes(ctx, { svc });
  if (out.warnings.length) console.log(`[requests] Lưu ý khi nạp mẫu đề xuất: ${out.warnings.join(' | ')}`);
}

module.exports = { seedTypes, loadBaseTypes, baseTypeDefs, OLD_SAMPLE_NAMES, CONFIRM };
