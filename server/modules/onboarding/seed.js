'use strict';
/**
 * Hai mẫu quy trình mặc định phù hợp đơn vị sự nghiệp công lập (Ban QLDA): hội nhập viên chức, người lao động mới;
 * nghỉ việc, chuyển công tác. Người phụ trách: role (vai trò), manager (quản lý trực tiếp của nhân sự), employee (chính nhân sự).
 * due_days: số ngày làm việc sau ngày bắt đầu quy trình. Phòng HCTH chỉnh sửa tại mục Hội nhập – nghỉ việc, Mẫu quy trình.
 */
const ONBOARD = {
  kind: 'onboard',
  name: 'Hội nhập viên chức, người lao động mới',
  description: 'Áp dụng khi tiếp nhận viên chức, người lao động mới (tuyển dụng, tiếp nhận, điều động về Ban). Ngày bắt đầu là ngày nhân sự đến nhận việc.',
  items: [
    ['Trao quyết định tuyển dụng, tiếp nhận hoặc ký hợp đồng làm việc, hợp đồng lao động', 'role', 'hr', 0,
      'Chuẩn bị quyết định/hợp đồng trình Giám đốc ký; trao cho nhân sự; nhập hợp đồng vào Hồ sơ nhân sự.'],
    ['Cấp tài khoản hệ thống quản trị nội bộ, hộp thư công vụ; phân quyền theo vị trí việc làm', 'role', 'admin', 0,
      'Kích hoạt tài khoản, gán vai trò, hướng dẫn đổi mật khẩu lần đầu; cấp hộp thư công vụ (nếu có).'],
    ['Khai báo quản lý trực tiếp, phòng/tổ công tác trên hệ thống', 'role', 'hr', 0,
      'Cập nhật phòng, chức danh và quản lý trực tiếp của nhân sự tại Quản trị hệ thống, Tài khoản.'],
    ['Bố trí chỗ ngồi, bàn làm việc, tủ hồ sơ', 'manager', null, 0, 'Phối hợp Phòng Hành chính – Tổng hợp bố trí chỗ làm việc.'],
    ['Cấp phát máy tính, công cụ dụng cụ, văn phòng phẩm; lập biên bản bàn giao tài sản', 'role', 'admin', 1,
      'Lập biên bản bàn giao trong module Tài sản để theo dõi tài sản nhân sự đang giữ.'],
    ['Phân công nhiệm vụ, vị trí việc làm; hướng dẫn công việc, giới thiệu đồng nghiệp', 'manager', null, 2,
      'Giao nhiệm vụ cụ thể bằng module Công việc; giới thiệu với phòng và các đầu mối phối hợp.'],
    ['Phổ biến Nội quy cơ quan, Quy chế làm việc, Quy chế chi tiêu nội bộ, quy định văn thư – lưu trữ, an toàn thông tin', 'role', 'hr', 3,
      'Gửi văn bản (Bảng tin, Tài liệu) và hướng dẫn trực tiếp các quy định nội bộ.'],
    ['Hướng dẫn sử dụng hệ thống: giao việc, đề xuất, nghỉ phép, chấm công, lịch họp', 'role', 'admin', 3, null],
    ['Khai báo thông tin cá nhân cho hồ sơ nhân sự (lý lịch, CCCD, BHXH, mã số thuế, tài khoản ngân hàng)', 'employee', null, 3,
      'Người mới tự điền biểu mẫu; thông tin gửi Phòng HCTH duyệt trước khi cập nhật vào Hồ sơ nhân sự.', 'form'],
    ['Đọc và xác nhận đã nắm Nội quy, Quy chế của cơ quan', 'employee', null, 5,
      'Đọc Nội quy cơ quan, Quy chế làm việc, Quy chế chi tiêu nội bộ (tài liệu đính kèm hoặc đường dẫn) và bấm “Tôi đã đọc và xác nhận”.', 'read_ack'],
    ['Tiếp nhận hồ sơ cá nhân; cập nhật Hồ sơ nhân sự (lý lịch, văn bằng, CCCD, BHXH, mã số thuế, tài khoản ngân hàng)', 'role', 'hr', 5, null],
    ['Đăng ký tham gia BHXH, BHYT; khai báo người phụ thuộc giảm trừ gia cảnh (nếu có)', 'role', 'hr', 10, null],
    ['Nhận xét sau 01 tháng làm việc, đề xuất hỗ trợ (nếu cần)', 'manager', null, 22, null],
  ],
};

const OFFBOARD = {
  kind: 'offboard',
  name: 'Nghỉ việc, chuyển công tác',
  description: 'Áp dụng khi viên chức, người lao động thôi việc, nghỉ hưu, chuyển công tác hoặc chấm dứt hợp đồng. Ngày bắt đầu là ngày tiếp nhận đơn hoặc ngày có quyết định.',
  items: [
    ['Tiếp nhận đơn; tham mưu quyết định thôi việc, nghỉ hưu, chuyển công tác hoặc chấm dứt hợp đồng trình Giám đốc', 'role', 'hr', 0, null],
    ['Lập danh mục và bàn giao công việc, hồ sơ, tài liệu đang xử lý (biên bản bàn giao)', 'employee', null, 3,
      'Liệt kê công việc đang thực hiện, hồ sơ, tài liệu, tài khoản phần mềm chuyên ngành; ký biên bản bàn giao với người tiếp nhận.'],
    ['Tiếp nhận công việc bàn giao, phân công người thay thế', 'manager', null, 3, 'Chuyển người chủ trì các công việc đang mở sang người thay thế.'],
    ['Bàn giao hồ sơ, tài liệu phải nộp lưu cho bộ phận văn thư – lưu trữ', 'role', 'clerk', 5, null],
    ['Thu hồi tài sản, máy tính, công cụ dụng cụ đã cấp phát', 'role', 'admin', 5, 'Lập biên bản thu hồi trong module Tài sản.'],
    ['Thanh toán lương, phụ cấp, chế độ còn lại; quyết toán tạm ứng (nếu có)', 'role', 'hr', 7, 'Phối hợp Phụ trách kế toán.'],
    ['Chốt sổ BHXH, cấp giấy xác nhận thời gian công tác; trả hồ sơ cá nhân', 'role', 'hr', 10, null],
    ['Khóa tài khoản hệ thống, thu hồi hộp thư công vụ và quyền truy cập', 'role', 'admin', 10,
      'Khóa sau ngày làm việc cuối cùng; chuyển quyền sở hữu tài liệu trên Tài liệu (nếu có).'],
  ],
};

/** Bước khai báo thông tin cá nhân (bổ sung vào mẫu hội nhập đang có qua migration). */
const FORM_STEP = {
  title: 'Khai báo thông tin cá nhân cho hồ sơ nhân sự (lý lịch, CCCD, BHXH, mã số thuế, tài khoản ngân hàng)',
  description: 'Người mới tự điền biểu mẫu; thông tin gửi Phòng HCTH duyệt trước khi cập nhật vào Hồ sơ nhân sự.',
  due_days: 3,
  fields: ['birth_place', 'hometown', 'ethnicity', 'religion', 'permanent_address', 'current_address', 'emergency_name', 'emergency_relation', 'emergency_phone',
    'id_number', 'id_issue_date', 'id_issue_place', 'social_insurance_no', 'tax_code', 'bank_account', 'bank_name', 'education_level', 'major', 'political_theory', 'it_level', 'foreign_language'],
};

function seedTemplates(ctx) {
  const { db } = ctx;
  if (db.value('SELECT COUNT(*) FROM ob_templates') > 0) return;
  const t = ctx.now();
  for (const tpl of [ONBOARD, OFFBOARD]) {
    const tid = db.insert('ob_templates', { kind: tpl.kind, name: tpl.name, description: tpl.description, active: 1, created_at: t, updated_at: t });
    tpl.items.forEach(([title, ownerType, role, dueDays, description, kind], i) => {
      db.insert('ob_template_items', {
        template_id: tid, sort_order: i + 1, title, description: description || null, owner_type: ownerType, owner_role: role,
        owner_user_id: null, due_days: dueDays, require_approval: 0, item_kind: kind || 'task',
        form_fields: kind === 'form' ? JSON.stringify(FORM_STEP.fields) : null, created_at: t, updated_at: t,
      });
    });
  }
}

module.exports = { seedTemplates, FORM_STEP };
