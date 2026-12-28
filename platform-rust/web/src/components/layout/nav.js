/**
 * Cờ quyền của máy chủ cho từng mục menu, lấy đúng mã quyền mà bản Node gán cho mục đó
 * (`nav[].perm` trong server/modules/<phân hệ>/index.js). Mục không có trong bảng này là mục
 * bản Node cũng không chặn ở menu.
 *
 * `GET /api/auth/me` trả `nav` (các phân hệ người này được dùng): menu lọc theo cả `nav` lẫn `perms`.
 */
const NAV_PERM = {
  '/esign': ['esign.use'],
  '/training': ['training.view'],
  '/gpmb': ['gpmb.view'],
  '/ipm': ['ipm.view'],
  '/automation': ['automation.manage'],
  // Trang Quản trị gộp nhiều thẻ, mỗi thẻ một quyền riêng (xem danh sách `ALL` trong
  // src/views/AdminView.vue): còn một quyền là còn vào được, nên liệt kê đủ.
  '/admin': [
    'admin.users.view', 'admin.users.manage', 'admin.departments.manage', 'admin.settings.manage', 'admin.groups.manage',
    'admin.api.manage', 'admin.backup.manage', 'admin.handover.manage', 'admin.usage.view', 'admin.audit.view'
  ]
};

// Mục của `/ui` gắn với phân hệ nào trong `nav` máy chủ trả. Mục không có ở đây luôn hiện.
const ALWAYS = new Set(['/home', '/notifications', '/profile', '/admin']);

/** Chỉ đọc cờ máy chủ trả về, không tự suy diễn quyền ở trình duyệt. */
export function allowed(auth, path) {
  const nav = auth.user?.nav;
  // Máy chủ đã nói phân hệ nào được dùng (vd. tài khoản khách) thì ẩn phần còn lại.
  if (Array.isArray(nav) && nav.length && !ALWAYS.has(path) && !nav.some((n) => n.module === path.slice(1))) return false;
  const perms = NAV_PERM[path];
  if (!perms) return true;
  return !!auth.user?.is_admin || perms.some((p) => auth.hasPerm(p));
}

/** Danh mục phân hệ dùng chung cho thanh bên và bảng lệnh. */
export function navGroups(auth, badges = {}) {
  return [
    {
      title: 'Cốt lõi',
      items: [
        { to: '/home', label: 'Trang chủ', icon: 'home' },
        { to: '/notifications', label: 'Thông báo', icon: 'bell' },
        { to: '/news', label: 'Bảng tin', icon: 'newspaper' },
        { to: '/tasks', label: 'Công việc', icon: 'tasks', badge: badges.tasks || 0 },
        { to: '/requests', label: 'Đề xuất', icon: 'send', badge: badges.requests || 0 },
        { to: '/dashboard', label: 'Bảng điều hành', icon: 'chart' },
        { to: '/portal', label: 'Cổng thông tin', icon: 'grid' }
      ]
    },
    {
      title: 'Nhân sự',
      items: [
        { to: '/hrm', label: 'Hồ sơ nhân sự', icon: 'users' },
        { to: '/timeoff', label: 'Nghỉ phép', icon: 'calendar', badge: badges.timeoff || 0 },
        { to: '/attendance', label: 'Chấm công', icon: 'clock' },
        { to: '/onboarding', label: 'Hội nhập', icon: 'userCheck' },
        { to: '/training', label: 'Đào tạo', icon: 'book' },
        { to: '/recruit', label: 'Tuyển dụng', icon: 'briefcase' },
        { to: '/kpi', label: 'KPI', icon: 'target' },
        { to: '/payroll', label: 'Tiền lương', icon: 'banknote' }
      ]
    },
    {
      title: 'Văn phòng & Điều hành',
      items: [
        { to: '/docs', label: 'Văn thư', icon: 'file' },
        { to: '/drive', label: 'Kho tệp', icon: 'folder' },
        { to: '/esign', label: 'Ký số', icon: 'pen' },
        { to: '/chat', label: 'Tin nhắn', icon: 'comment', badge: badges.chat || 0 },
        { to: '/meetings', label: 'Cuộc họp', icon: 'video' },
        { to: '/booking', label: 'Đặt phòng & xe', icon: 'pin' },
        { to: '/goals', label: 'Mục tiêu OKR', icon: 'flag' },
        { to: '/assets', label: 'Tài sản', icon: 'box' },
        { to: '/tables', label: 'Bảng dữ liệu', icon: 'table' },
        { to: '/delegation', label: 'Ủy quyền', icon: 'key' }
      ]
    },
    {
      title: 'Nghiệp vụ & Tự động',
      items: [
        { to: '/workflow', label: 'Quy trình', icon: 'workflow' },
        { to: '/automation', label: 'Tự động hóa', icon: 'zap' },
        { to: '/citizen', label: 'Tiếp công dân', icon: 'landmark' },
        { to: '/gpmb', label: 'Giải phóng mặt bằng', icon: 'hardhat' },
        { to: '/ipm', label: 'Dự án đầu tư', icon: 'kanban' },
        { to: '/admin', label: 'Quản trị', icon: 'settings' },
        { to: '/profile', label: 'Hồ sơ cá nhân', icon: 'user' }
      ]
    }
  ]
    .map((g) => ({ title: g.title, items: g.items.filter((i) => allowed(auth, i.to)) }))
    .filter((g) => g.items.length > 0);
}
