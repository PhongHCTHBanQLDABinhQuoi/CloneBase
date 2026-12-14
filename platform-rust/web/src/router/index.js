import { createRouter, createWebHistory } from 'vue-router';
import { WORKSPACE_MODULES } from '@/config/modulesRegistry';
import { useAuthStore } from '@/stores/auth';

const LoginView = () => import('@/views/LoginView.vue');
const TimeoffView = () => import('@/views/TimeoffView.vue');
const AttendanceView = () => import('@/views/AttendanceView.vue');
const NewsView = () => import('@/views/NewsView.vue');
const TasksView = () => import('@/views/TasksView.vue');
const RequestsView = () => import('@/views/RequestsView.vue');
const DocsView = () => import('@/views/DocsView.vue');
const ChatView = () => import('@/views/ChatView.vue');
const HrmView = () => import('@/views/HrmView.vue');
const DriveView = () => import('@/views/DriveView.vue');
const KpiView = () => import('@/views/KpiView.vue');
const DashboardView = () => import('@/views/DashboardView.vue');
const ModuleWorkspaceView = () => import('@/views/ModuleWorkspaceView.vue');

const workspaceRoutes = Object.values(WORKSPACE_MODULES).map((m) => ({
  path: `/${m.id}`,
  name: m.id,
  component: ModuleWorkspaceView,
  meta: {
    moduleId: m.id,
    title: m.title,
    subtitle: m.subtitle,
    icon: m.icon
  }
}));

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
  {
    path: '/news',
    name: 'news',
    component: NewsView,
    meta: { title: 'Bảng tin', subtitle: 'Thông báo điều hành, tin tức cơ quan & xác nhận đọc' }
  },
  {
    path: '/tasks',
    name: 'tasks',
    component: TasksView,
    meta: { title: 'Công việc', subtitle: 'Giao việc, checklist nghiệm thu & tiến độ dự án' }
  },
  {
    path: '/requests',
    name: 'requests',
    component: RequestsView,
    meta: { title: 'Đề xuất', subtitle: 'Lập tờ trình theo mẫu & phê duyệt nhiều cấp' }
  },
  {
    path: '/docs',
    name: 'docs',
    component: DocsView,
    meta: { title: 'Văn thư', subtitle: 'Công văn đến/đi chuẩn Nghị định 30' }
  },
  {
    path: '/chat',
    name: 'chat',
    component: ChatView,
    meta: { title: 'Tin nhắn', subtitle: 'Trao đổi trực tiếp & kênh nhóm nội bộ' }
  },
  {
    path: '/hrm',
    name: 'hrm',
    component: HrmView,
    meta: { title: 'Hồ sơ nhân sự', subtitle: 'Quản trị hồ sơ cán bộ, hợp đồng & diễn biến' }
  },
  {
    path: '/drive',
    name: 'drive',
    component: DriveView,
    meta: { title: 'Kho tệp', subtitle: 'Thư mục tài liệu dùng chung & chia sẻ quyền' }
  },
  {
    path: '/kpi',
    name: 'kpi',
    component: KpiView,
    meta: { title: 'KPI', subtitle: 'Kỳ đánh giá & ghi nhận vi phạm theo QĐ 09' }
  },
  {
    path: '/dashboard',
    name: 'dashboard',
    component: DashboardView,
    meta: { title: 'Bảng điều hành', subtitle: 'Chỉ số tổng hợp & bảng theo dõi tùy chỉnh' }
  },
  ...workspaceRoutes,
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
