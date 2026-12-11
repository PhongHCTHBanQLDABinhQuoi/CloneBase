import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from '@/stores/auth';

const LoginView = () => import('@/views/LoginView.vue');
const TimeoffView = () => import('@/views/TimeoffView.vue');
const AttendanceView = () => import('@/views/AttendanceView.vue');
const ModuleShellView = () => import('@/views/ModuleShellView.vue');

const shellModules = [
  ['news', 'Bảng tin', 'Thông báo & trao đổi nội bộ', 'newspaper'],
  ['tasks', 'Công việc', 'Giao việc & theo dõi tiến độ', 'tasks'],
  ['requests', 'Đề xuất', 'Trình & duyệt đề xuất nhiều bước', 'send'],
  ['dashboard', 'Bảng điều hành', 'Số liệu & chỉ số tổng hợp', 'chart'],
  ['hrm', 'Hồ sơ nhân sự', 'Quản trị hồ sơ cán bộ', 'users'],
  ['onboarding', 'Hội nhập', 'Quy trình hội nhập & thử việc', 'box'],
  ['training', 'Đào tạo', 'Khóa học & kết quả đào tạo', 'book'],
  ['kpi', 'KPI', 'Kỳ đánh giá & xếp loại QĐ 09', 'target'],
  ['docs', 'Văn thư', 'Công văn đến/đi chuẩn NĐ 30', 'file'],
  ['drive', 'Tệp', 'Kho tài liệu dùng chung', 'folder'],
  ['chat', 'Tin nhắn', 'Trao đổi trực tiếp & nhóm', 'comment'],
  ['workflow', 'Quy trình', 'Luồng việc nhiều bước', 'workflow'],
  ['automation', 'Tự động hóa', 'Luật tự động & nhật ký chạy', 'zap'],
  ['portal', 'Cổng thông tin', 'Tổng hợp lối tắt & thông báo', 'grid']
];

const routes = [
  { path: '/', redirect: '/timeoff' },
  { path: '/login', name: 'login', component: LoginView, meta: { public: true } },
  {
    path: '/timeoff',
    name: 'timeoff',
    component: TimeoffView,
    meta: { title: 'Nghỉ phép', subtitle: 'Đơn nghỉ, quỹ phép năm & lịch phòng' }
  },
  {
    path: '/attendance',
    name: 'attendance',
    component: AttendanceView,
    meta: { title: 'Chấm công', subtitle: 'Ca làm việc, chấm công & đề xuất bổ sung' }
  },
  ...shellModules.map(([id, title, subtitle, icon]) => ({
    path: `/${id}`,
    name: id,
    component: ModuleShellView,
    meta: { moduleId: id, title, subtitle, icon }
  })),
  { path: '/:pathMatch(.*)*', redirect: '/timeoff' }
];

const router = createRouter({
  history: createWebHistory('/ui/'),
  routes
});

router.beforeEach(async (to) => {
  const auth = useAuthStore();
  if (auth.booting) {
    await auth.checkSession();
  }
  if (!to.meta?.public && !auth.isAuthenticated) {
    return { path: '/login', query: to.query };
  }
  if (to.path === '/login' && auth.isAuthenticated) {
    return { path: '/timeoff', query: to.query };
  }
  return true;
});

export default router;
