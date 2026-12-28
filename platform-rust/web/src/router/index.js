import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from '@/stores/auth';

const LoginView = () => import('@/views/LoginView.vue');
const HomeView = () => import('@/views/HomeView.vue');
const NotificationsView = () => import('@/views/NotificationsView.vue');
const ProfileView = () => import('@/views/ProfileView.vue');
const TimeoffView = () => import('@/views/TimeoffView.vue');
const AttendanceView = () => import('@/views/AttendanceView.vue');
const NewsView = () => import('@/views/NewsView.vue');
const TasksView = () => import('@/views/TasksView.vue');
const TaskDetailView = () => import('@/views/tasks/TaskDetailView.vue');
const TaskProjectsView = () => import('@/views/tasks/TaskProjectsView.vue');
const TaskProjectDetailView = () => import('@/views/tasks/TaskProjectDetailView.vue');
const TaskRecurringView = () => import('@/views/tasks/TaskRecurringView.vue');
const TaskTeamView = () => import('@/views/tasks/TaskTeamView.vue');
const TaskImportView = () => import('@/views/tasks/TaskImportView.vue');
const TaskReportView = () => import('@/views/tasks/TaskReportView.vue');
const RequestsView = () => import('@/views/RequestsView.vue');
const RequestDetailView = () => import('@/views/requests/RequestDetailView.vue');
const RequestTypesView = () => import('@/views/requests/RequestTypesView.vue');
const RequestTypeEditorView = () => import('@/views/requests/RequestTypeEditorView.vue');
const RequestReportView = () => import('@/views/requests/RequestReportView.vue');
const DocsView = () => import('@/views/DocsView.vue');
const DocsIncomingDetail = () => import('@/views/docs/DocsIncomingDetail.vue');
const DocsOutgoingDetail = () => import('@/views/docs/DocsOutgoingDetail.vue');
const DocsInternalDetail = () => import('@/views/docs/DocsInternalDetail.vue');
const DocsArchiveDetail = () => import('@/views/docs/DocsArchiveDetail.vue');
const DocsImportView = () => import('@/views/docs/DocsImportView.vue');
const ChatView = () => import('@/views/ChatView.vue');
const HrmView = () => import('@/views/HrmView.vue');
const DriveView = () => import('@/views/DriveView.vue');
const KpiView = () => import('@/views/KpiView.vue');
const DashboardView = () => import('@/views/DashboardView.vue');
const PortalView = () => import('@/views/PortalView.vue');
const EsignView = () => import('@/views/EsignView.vue');
const OnboardingView = () => import('@/views/OnboardingView.vue');
const TrainingView = () => import('@/views/TrainingView.vue');
const WorkflowView = () => import('@/views/WorkflowView.vue');
const AutomationView = () => import('@/views/AutomationView.vue');
const MeetingsView = () => import('@/views/MeetingsView.vue');
const BookingView = () => import('@/views/BookingView.vue');
const GoalsView = () => import('@/views/GoalsView.vue');
const AssetsView = () => import('@/views/AssetsView.vue');
const TablesView = () => import('@/views/TablesView.vue');
const DelegationView = () => import('@/views/DelegationView.vue');
const RecruitView = () => import('@/views/RecruitView.vue');
const PayrollView = () => import('@/views/PayrollView.vue');
const CitizenView = () => import('@/views/CitizenView.vue');
const GpmbView = () => import('@/views/GpmbView.vue');
const IpmView = () => import('@/views/IpmView.vue');
const AdminView = () => import('@/views/AdminView.vue');

// Đường dẫn cũ của phân hệ Tiếp công dân → `/citizen?tab=…`. Chỉ giữ tham số trong danh sách:
// từ khóa tìm kiếm (họ tên, số CCCD) và lý do, cơ quan gõ tay KHÔNG được mang theo lên địa chỉ.
function citizenTo(tab, to, keys, extra = {}) {
  const query = { tab, ...extra };
  for (const k of keys) if (to.query[k]) query[k] = to.query[k];
  return { path: '/citizen', query };
}

const routes = [
  { path: '/', redirect: '/home' },
  { path: '/login', name: 'login', component: LoginView, meta: { public: true } },
  {
    path: '/home',
    name: 'home',
    component: HomeView,
    meta: { title: 'Trang chủ', subtitle: 'Tổng hợp việc cần xử lý và lối tắt nhanh', icon: 'home' }
  },
  {
    path: '/notifications',
    name: 'notifications',
    component: NotificationsView,
    meta: { title: 'Thông báo', subtitle: 'Trung tâm thông báo hợp nhất', icon: 'bell' }
  },
  {
    path: '/profile',
    name: 'profile',
    component: ProfileView,
    meta: { title: 'Hồ sơ cá nhân', subtitle: 'Thông tin tài khoản, bảo mật 2 lớp & phiên đăng nhập', icon: 'user' }
  },
  {
    path: '/timeoff',
    name: 'timeoff',
    component: TimeoffView,
    meta: { title: 'Nghỉ phép', subtitle: 'Đơn nghỉ, quỹ phép năm & lịch phòng', icon: 'calendar' }
  },
  {
    path: '/attendance',
    name: 'attendance',
    component: AttendanceView,
    meta: { title: 'Chấm công', subtitle: 'Ca làm việc, chấm công & đề xuất bổ sung', icon: 'clock' }
  },
  {
    path: '/news',
    name: 'news',
    component: NewsView,
    meta: { title: 'Bảng tin', subtitle: 'Thông báo điều hành, tin tức cơ quan & xác nhận đọc', icon: 'newspaper' }
  },
  {
    path: '/tasks',
    name: 'tasks',
    component: TasksView,
    meta: { title: 'Công việc', subtitle: 'Giao việc, checklist nghiệm thu & tiến độ dự án', icon: 'tasks' }
  },
  {
    path: '/tasks/projects',
    name: 'tasks-projects',
    component: TaskProjectsView,
    meta: { title: 'Dự án', subtitle: 'Quản lý dự án và mẫu dự án công việc', icon: 'kanban' }
  },
  {
    path: '/tasks/projects/:id(\\d+)',
    name: 'tasks-project-detail',
    component: TaskProjectDetailView,
    meta: { title: 'Chi tiết dự án', subtitle: 'Công việc, tổng quan, tài liệu, tiến độ SPI & cấu hình', icon: 'kanban' }
  },
  {
    path: '/tasks/recurring',
    name: 'tasks-recurring',
    component: TaskRecurringView,
    meta: { title: 'Việc lặp lại', subtitle: 'Lịch tự sinh công việc định kỳ', icon: 'rotateCcw' }
  },
  {
    path: '/tasks/team',
    name: 'tasks-team',
    component: TaskTeamView,
    meta: { title: 'Nhân viên của tôi', subtitle: 'Khối lượng công việc của cấp dưới trực tiếp', icon: 'users' }
  },
  {
    path: '/tasks/import',
    name: 'tasks-import',
    component: TaskImportView,
    meta: { title: 'Nhập công việc', subtitle: 'Nhập hàng loạt từ tệp Excel', icon: 'upload' }
  },
  {
    path: '/tasks/report',
    name: 'tasks-report',
    component: TaskReportView,
    meta: { title: 'Thống kê công việc', subtitle: 'Kết quả KPI, thời lượng định mức và ma trận ưu tiên', icon: 'chart' }
  },
  {
    path: '/tasks/:id(\\d+)',
    name: 'tasks-detail',
    component: TaskDetailView,
    meta: { title: 'Chi tiết công việc', subtitle: 'Theo dõi tiến độ, báo cáo kết quả và trao đổi', icon: 'tasks' }
  },
  {
    path: '/requests',
    name: 'requests',
    component: RequestsView,
    meta: { title: 'Đề xuất', subtitle: 'Lập tờ trình theo mẫu & phê duyệt nhiều cấp', icon: 'send' }
  },
  {
    path: '/requests/types',
    name: 'requests-types',
    component: RequestTypesView,
    meta: { title: 'Loại đề xuất', subtitle: 'Quản lý danh mục, biểu mẫu, luồng duyệt & nhãn', icon: 'send' }
  },
  {
    path: '/requests/types/:id',
    name: 'requests-type-editor',
    component: RequestTypeEditorView,
    meta: { title: 'Thiết kế loại đề xuất', subtitle: 'Cấu hình biểu mẫu và luồng phê duyệt', icon: 'send' }
  },
  {
    path: '/requests/report',
    name: 'requests-report',
    component: RequestReportView,
    meta: { title: 'Thống kê đề xuất', subtitle: 'Tổng hợp số lượng và tuân thủ SLA', icon: 'chart' }
  },
  {
    path: '/requests/:id(\\d+)',
    name: 'requests-detail',
    component: RequestDetailView,
    meta: { title: 'Chi tiết đề xuất', subtitle: 'Xem nội dung, luồng duyệt và xử lý phiếu', icon: 'send' }
  },
  {
    path: '/docs',
    name: 'docs',
    component: DocsView,
    meta: { title: 'Văn thư', subtitle: 'Công văn đến/đi/nội bộ, lưu trữ chuẩn Nghị định 30', icon: 'file' }
  },
  {
    path: '/docs/import',
    name: 'docs-import',
    component: DocsImportView,
    meta: { title: 'Nhập văn bản Excel', subtitle: 'Nhập hàng loạt văn bản đến / đi', icon: 'upload' }
  },
  {
    path: '/docs/incoming/:id(\\d+)',
    name: 'docs-incoming-detail',
    component: DocsIncomingDetail,
    meta: { title: 'Chi tiết văn bản đến', subtitle: 'Vào sổ, trình chỉ đạo, bút phê & hoàn thành', icon: 'file' }
  },
  {
    path: '/docs/outgoing/:id(\\d+)',
    name: 'docs-outgoing-detail',
    component: DocsOutgoingDetail,
    meta: { title: 'Chi tiết văn bản đi', subtitle: 'Dự thảo, ký nháy, ký duyệt, cấp số & phát hành', icon: 'send' }
  },
  {
    path: '/docs/internal/:id(\\d+)',
    name: 'docs-internal-detail',
    component: DocsInternalDetail,
    meta: { title: 'Chi tiết văn bản nội bộ', subtitle: 'Ban hành nội bộ và theo dõi đọc', icon: 'file' }
  },
  {
    path: '/docs/archive/:id(\\d+)',
    name: 'docs-archive-detail',
    component: DocsArchiveDetail,
    meta: { title: 'Chi tiết hồ sơ lưu trữ', subtitle: 'Mục lục văn bản, mượn – trả & nộp lưu', icon: 'folder' }
  },
  {
    path: '/chat',
    name: 'chat',
    component: ChatView,
    meta: { title: 'Tin nhắn', subtitle: 'Trao đổi trực tiếp & kênh nhóm nội bộ', icon: 'comment' }
  },
  {
    path: '/hrm',
    name: 'hrm',
    component: HrmView,
    meta: { title: 'Hồ sơ nhân sự', subtitle: 'Quản trị hồ sơ cán bộ, hợp đồng & diễn biến', icon: 'users' }
  },
  {
    path: '/drive',
    name: 'drive',
    component: DriveView,
    meta: { title: 'Kho tệp', subtitle: 'Thư mục tài liệu dùng chung & chia sẻ quyền', icon: 'folder' }
  },
  {
    path: '/kpi',
    name: 'kpi',
    component: KpiView,
    meta: { title: 'KPI', subtitle: 'Kỳ đánh giá & ghi nhận vi phạm theo QĐ 09', icon: 'target' }
  },
  {
    path: '/dashboard',
    name: 'dashboard',
    component: DashboardView,
    meta: { title: 'Bảng điều hành', subtitle: 'Chỉ số tổng hợp & bảng theo dõi tùy chỉnh', icon: 'chart' }
  },
  {
    path: '/portal',
    name: 'portal',
    component: PortalView,
    meta: { title: 'Cổng thông tin', subtitle: 'Tổng hợp lối tắt, lịch công tác cá nhân & iCal', icon: 'grid' }
  },
  {
    path: '/esign',
    name: 'esign',
    component: EsignView,
    meta: { title: 'Ký số', subtitle: 'Hồ sơ trình ký điện tử & xác minh chứng thư', icon: 'pen' }
  },
  {
    path: '/onboarding',
    name: 'onboarding',
    component: OnboardingView,
    meta: { title: 'Hội nhập', subtitle: 'Quy trình tiếp nhận nhân sự & theo dõi thử việc', icon: 'userCheck' }
  },
  {
    path: '/training',
    name: 'training',
    component: TrainingView,
    meta: { title: 'Đào tạo', subtitle: 'Khóa học, quy chế & kế hoạch bồi dưỡng năm', icon: 'book' }
  },
  {
    path: '/workflow',
    name: 'workflow',
    component: WorkflowView,
    meta: { title: 'Quy trình', subtitle: 'Điều phối luồng việc nhiều bước & SLA', icon: 'workflow' }
  },
  {
    path: '/automation',
    name: 'automation',
    component: AutomationView,
    meta: { title: 'Tự động hóa', subtitle: 'Luật kích hoạt sự kiện & nhật ký chạy', icon: 'zap' }
  },
  {
    path: '/meetings',
    name: 'meetings',
    component: MeetingsView,
    meta: { title: 'Cuộc họp', subtitle: 'Lịch họp, phòng họp & kết luận giao việc', icon: 'video' }
  },
  {
    path: '/booking',
    name: 'booking',
    component: BookingView,
    meta: { title: 'Đặt phòng & xe', subtitle: 'Đăng ký xe công tác & thiết bị dùng chung', icon: 'pin' }
  },
  {
    path: '/goals',
    name: 'goals',
    component: GoalsView,
    meta: { title: 'Mục tiêu OKR', subtitle: 'Mục tiêu chiến lược, KR & check-in định kỳ', icon: 'flag' }
  },
  {
    path: '/assets',
    name: 'assets',
    component: AssetsView,
    meta: { title: 'Tài sản', subtitle: 'Quản lý tài sản công, điều chuyển & kiểm kê', icon: 'box' }
  },
  {
    path: '/tables',
    name: 'tables',
    component: TablesView,
    meta: { title: 'Bảng dữ liệu', subtitle: 'Sổ theo dõi đa chiều, cột công thức & biểu mẫu', icon: 'table' }
  },
  {
    path: '/delegation',
    name: 'delegation',
    component: DelegationView,
    meta: { title: 'Ủy quyền', subtitle: 'Ủy quyền ký duyệt & xử lý hồ sơ tạm thời', icon: 'key' }
  },
  {
    path: '/recruit',
    name: 'recruit',
    component: RecruitView,
    meta: { title: 'Tuyển dụng', subtitle: 'Đợt tuyển dụng, ứng viên, phỏng vấn và kết quả tuyển', icon: 'briefcase' }
  },
  {
    path: '/payroll',
    name: 'payroll',
    component: PayrollView,
    meta: { title: 'Tiền lương', subtitle: 'Kỳ lương, phiếu lương, ứng lương và quyết toán thuế', icon: 'banknote' }
  },
  // Liên kết trong thông báo của backend (/payroll/periods/{id}, /payroll/slips/{id}) → trang Tiền lương theo query.
  { path: '/payroll/periods/:id(\\d+)', redirect: (to) => ({ path: '/payroll', query: { tab: 'periods', period: to.params.id } }) },
  { path: '/recruit/scoring', redirect: { path: '/recruit', query: { tab: 'scoring' } } },
  { path: '/payroll/slips/:id(\\d+)', redirect: (to) => ({ path: '/payroll', query: { slip: to.params.id } }) },
  {
    path: '/citizen',
    name: 'citizen',
    component: CitizenView,
    meta: { title: 'Tiếp công dân – Đơn thư', subtitle: 'Tiếp nhận, phân loại và theo dõi xử lý đơn thư, phản ánh', icon: 'landmark' }
  },
  {
    path: '/gpmb',
    name: 'gpmb',
    component: GpmbView,
    meta: { title: 'Giải phóng mặt bằng', subtitle: 'Hồ sơ bồi thường, phương án, chi trả và bàn giao mặt bằng', icon: 'hardhat' }
  },
  {
    path: '/ipm',
    name: 'ipm',
    component: IpmView,
    meta: { title: 'Dự án đầu tư', subtitle: 'Dự án, gói thầu, hợp đồng, kế hoạch vốn và giải ngân', icon: 'kanban' }
  },
  {
    path: '/admin',
    name: 'admin',
    component: AdminView,
    meta: { title: 'Quản trị', subtitle: 'Tài khoản nền tảng & giám sát hệ thống', icon: 'settings' }
  },
  // ===== Liên kết sâu từ thông báo backend: đưa về trang module (giữ query) =====
  // HRM
  // Liên kết cũ tới trang "Tích hợp, API" nay là hai thẻ trong Quản trị.
  { path: '/integrations/:tab?', redirect: (to) => ({ path: '/admin', query: { tab: to.params.tab === 'webhooks' ? 'webhooks' : 'api' } }) },
  { path: '/hrm/:id(\\d+)', redirect: (to) => ({ path: '/hrm', query: { uid: to.params.id, ...(to.query.tab && to.query.tab !== 'general' ? { ptab: to.query.tab } : {}) } }) },
  { path: '/hrm/positions', redirect: (to) => ({ path: '/hrm', query: { tab: 'positions', ...(to.query.id ? { pos: to.query.id } : {}) } }) },
  { path: '/hrm/documents', redirect: { path: '/hrm', query: { tab: 'documents' } } },
  { path: '/hrm/leaves', redirect: { path: '/hrm', query: { tab: 'leaves' } } },
  { path: '/hrm/changes', redirect: { path: '/hrm', query: { tab: 'changes' } } },
  { path: '/hrm/templates', redirect: { path: '/hrm', query: { tab: 'catalog', cat: 'templates' } } },
  { path: '/hrm/settings', redirect: { path: '/hrm', query: { tab: 'catalog' } } },
  { path: '/hrm/reports', redirect: { path: '/hrm', query: { tab: 'reports' } } },
  { path: '/hrm/movement', redirect: { path: '/hrm', query: { tab: 'reports' } } },
  { path: '/hrm/changes/:id(\\d+)', redirect: (to) => ({ path: '/hrm', query: { tab: 'changes', change: to.params.id } }) },
  { path: '/hrm/decisions', redirect: { path: '/hrm', query: { tab: 'decisions' } } },
  // Chấm công (giữ nguyên query type/open/group_id/month/tab)
  { path: '/attendance/requests', redirect: (to) => ({ path: '/attendance', query: { ...to.query, tab: 'requests' } }) },
  { path: '/attendance/schedule', redirect: (to) => ({ path: '/attendance', query: { ...to.query, tab: 'schedule' } }) },
  // `tab=confirm` (ý kiến bảng công) cũng thuộc thẻ Bảng công tổng hợp.
  { path: '/attendance/timesheet', redirect: (to) => ({ path: '/attendance', query: { ...to.query, tab: 'timesheet' } }) },
  // Nghỉ phép
  { path: '/timeoff/:id(\\d+)', redirect: (to) => ({ path: '/timeoff', query: { ...to.query, id: to.params.id } }) },
  { path: '/timeoff/:tab(balances|calendar|templates)', redirect: (to) => ({ path: '/timeoff', query: { ...to.query, tab: to.params.tab } }) },
  // Bảng tin
  { path: '/news/:id(\\d+)', redirect: (to) => ({ path: '/news', query: { ...to.query, post: to.params.id } }) },
  { path: '/news/unit', redirect: (to) => ({ path: '/news', query: { ...to.query, tab: 'unit' } }) },
  { path: '/news/kb', redirect: (to) => ({ path: '/news', query: { ...to.query, tab: 'kb' } }) },
  { path: '/news/kb/:id(\\d+)', redirect: (to) => ({ path: '/news', query: { tab: 'kb', article: to.params.id } }) },
  // Văn thư: danh sách theo sổ (chi tiết từng văn bản đã có route riêng ở trên)
  { path: '/docs/:tab(incoming|outgoing|internal|archive|numbers|setup)', redirect: (to) => {
    const { tab: sec, ...rest } = to.query;
    return { path: '/docs', query: { ...rest, ...(sec ? { sec } : {}), tab: to.params.tab } };
  } },
  // Tuyển dụng
  { path: '/recruit/campaigns/:id(\\d+)', redirect: (to) => ({ path: '/recruit', query: { ...to.query, tab: 'campaigns', id: to.params.id } }) },
  { path: '/recruit/plans/:id(\\d+)', redirect: (to) => ({ path: '/recruit', query: { tab: 'plans', id: to.params.id } }) },
  { path: '/recruit/:tab(campaigns|plans)', redirect: (to) => ({ path: '/recruit', query: { ...to.query, tab: to.params.tab } }) },
  { path: '/recruit/candidates/:id(\\d+)', redirect: (to) => ({ path: '/recruit', query: { ...to.query, tab: 'candidates', candidate: to.params.id } }) },
  { path: '/recruit/requests', redirect: (to) => ({ path: '/recruit', query: { ...to.query, tab: 'requests' } }) },
  // Tiếp công dân – đơn thư
  { path: '/citizen/petitions/:id(\\d+)', redirect: (to) => ({ path: '/citizen', query: { tab: 'petitions', id: to.params.id } }) },
  { path: '/citizen/petitions/:id(\\d+)/print/:kind', redirect: (to) => citizenTo('petitions', to, ['doc_no', 'doc_date'], { id: to.params.id, doc: to.params.kind }) },
  { path: '/citizen/receptions/:id(\\d+)', redirect: (to) => ({ path: '/citizen', query: { tab: 'receptions', id: to.params.id } }) },
  { path: '/citizen/schedule', redirect: (to) => citizenTo('schedules', to, ['month', 'kind', 'mine']) },
  { path: '/citizen/schedule/print', redirect: (to) => citizenTo('schedules', to, ['month', 'kind'], { print: '1' }) },
  { path: '/citizen/receptions', redirect: (to) => citizenTo('receptions', to, ['category', 'kind', 'result', 'from', 'to', 'group']) },
  { path: '/citizen/receptions/print', redirect: (to) => citizenTo('receptions', to, ['category', 'kind', 'result', 'from', 'to', 'group'], { print: '1' }) },
  { path: '/citizen/petitions', redirect: (to) => citizenTo('petitions', to, ['status', 'category', 'source', 'from', 'to', 'due', 'scope', 'dup']) },
  { path: '/citizen/petitions/print', redirect: (to) => citizenTo('petitions', to, ['status', 'category', 'source', 'from', 'to', 'due', 'scope', 'dup'], { print: '1' }) },
  { path: '/citizen/reports', redirect: (to) => citizenTo('reports', to, ['period', 'year', 'n', 'from', 'to']) },
  { path: '/citizen/reports/print', redirect: (to) => citizenTo('reports', to, ['period', 'year', 'n', 'from', 'to'], { print: '1' }) },
  { path: '/citizen/settings', redirect: (to) => citizenTo(to.query.tab === 'templates' ? 'templates' : 'settings', to, []) },
  { path: '/citizen/:id(\\d+)', redirect: (to) => ({ path: '/citizen', query: { tab: 'petitions', id: to.params.id } }) },
  { path: '/gpmb/:id(\\d+)', redirect: (to) => ({ path: `/gpmb/cases/${to.params.id}` }) },
  // GPMB (GpmbView đọc route.params.id)
  { path: '/gpmb/cases/:id(\\d+)', component: GpmbView, meta: { title: 'Giải phóng mặt bằng', subtitle: 'Hồ sơ bồi thường, phương án, chi trả và bàn giao mặt bằng', icon: 'hardhat' } },
  { path: '/gpmb/report', component: GpmbView, meta: { title: 'Giải phóng mặt bằng', subtitle: 'Báo cáo tiến độ bồi thường, giải phóng mặt bằng', icon: 'hardhat' } },
  { path: '/gpmb/import', component: GpmbView, meta: { title: 'Giải phóng mặt bằng', subtitle: 'Nhập hồ sơ từ Excel', icon: 'hardhat' } },
  { path: '/gpmb/settings', component: GpmbView, meta: { title: 'Giải phóng mặt bằng', subtitle: 'Danh mục, tham số', icon: 'hardhat' } },
  // Dự án đầu tư
  { path: '/ipm/projects/:id(\\d+)', redirect: (to) => {
    // `?tab=` của bản cũ (thẻ con dự án) → `ptab`; `tab` trên /ipm là thẻ chính.
    const { tab, ...rest } = to.query;
    const ptab = { legal: 'legal', progress: 'legal', packages: 'procure', contracts: 'procure', finance: 'finance' }[tab];
    return { path: '/ipm', query: { ...rest, project: to.params.id, ...(ptab ? { ptab } : {}) } };
  } },
  { path: '/ipm/contracts/:id(\\d+)', redirect: (to) => ({ path: '/ipm', query: { tab: 'contracts', contract: to.params.id } }) },
  { path: '/ipm/contractors/:id(\\d+)', redirect: (to) => ({ path: '/ipm', query: { tab: 'contractors', contractor: to.params.id } }) },
  { path: '/ipm/:section(packages|contracts|contractors|reports|settings)', redirect: (to) => ({ path: '/ipm', query: { ...to.query, tab: to.params.section } }) },
  { path: '/ipm/capital', redirect: (to) => ({ path: '/ipm', query: { ...to.query, tab: 'finance' } }) },
  // Bảng dữ liệu
  { path: '/tables/:id(\\d+)', redirect: (to) => ({ path: '/tables', query: { ...to.query, table: to.params.id } }) },
  // Tài sản: tem QR dán trên tài sản trỏ tới /assets/code/<mã> → tra mã qua /api/assets/lookup rồi mở tài sản.
  { path: '/assets/code/:code', name: 'assets-code', component: AssetsView, meta: { title: 'Tra cứu tài sản theo mã QR', subtitle: 'Quét tem tài sản công và mở hồ sơ chi tiết', icon: 'box' } },
  // Tài sản (AssetsView tự đọc phần đường dẫn con)
  { path: '/assets/:pathMatch(.*)*', component: AssetsView, meta: { title: 'Tài sản', subtitle: 'Quản lý tài sản công, điều chuyển & kiểm kê', icon: 'box' } },
  // Tự động hóa
  { path: '/automation/runs/:id(\\d+)', redirect: (to) => ({ path: '/automation', query: { run: to.params.id } }) },
  { path: '/automation/rules/:id(\\d+)', redirect: (to) => ({ path: '/automation', query: { rule: to.params.id } }) },
  // Đặt phòng & xe
  { path: '/booking/:id(\\d+)', redirect: (to) => ({ path: '/booking', query: { id: to.params.id } }) },
  { path: '/booking/:tab(list|resources|report)', redirect: (to) => ({ path: '/booking', query: { ...to.query, tab: to.params.tab } }) },
  // Tin nhắn (ChatView đọc params.id)
  { path: '/chat/:id(\\d+)', component: ChatView, meta: { title: 'Tin nhắn', subtitle: 'Trao đổi trực tiếp & kênh nhóm nội bộ', icon: 'comment' } },
  { path: '/chat/msg/:mid(\\d+)', redirect: (to) => ({ path: '/chat', query: { msg: to.params.mid } }) },
  { path: '/chat/admin', redirect: { path: '/chat', query: { tab: 'admin' } } },
  // Cuộc họp
  { path: '/meetings/:id(\\d+)', component: () => import('@/views/MeetingDetailView.vue'), meta: { title: 'Cuộc họp', subtitle: 'Chi tiết cuộc họp', icon: 'video' } },
  { path: '/meetings/:id(\\d+)/print', component: () => import('@/views/MeetingPrintView.vue'), meta: { title: 'In văn bản cuộc họp', subtitle: 'Bản in khổ A4', icon: 'video' } },
  { path: '/meetings/series/:sid(\\d+)', component: () => import('@/views/MeetingSeriesView.vue'), meta: { title: 'Cuộc họp lặp lại', subtitle: 'Quy tắc và các lần họp', icon: 'video' } },
  // Quy trình
  { path: '/workflow/jobs/:id(\\d+)', redirect: (to) => ({ path: '/workflow', query: { job: to.params.id } }) },
  { path: '/workflow/jobs/:id(\\d+)/print', redirect: (to) => ({ path: '/workflow', query: { job: to.params.id, print: '1' } }) },
  { path: '/workflow/design/:id(\\d+)?', redirect: (to) => ({ path: '/workflow', query: { tab: 'templates', design: to.params.id || 'new' } }) },
  { path: '/workflow/stats', redirect: { path: '/workflow', query: { tab: 'handlers' } } },
  { path: '/workflow/import', redirect: (to) => ({ path: '/workflow', query: { tab: 'templates', import: to.query.template_id } }) },
  // Mục tiêu OKR
  { path: '/goals/:id(\\d+)', redirect: (to) => ({ path: '/goals', query: { id: to.params.id } }) },
  // Ký số
  { path: '/esign/:id(\\d+)', redirect: (to) => ({ path: '/esign', query: { id: to.params.id } }) },
  { path: '/esign/:tab(signatures|verify|report)', redirect: (to) => ({ path: '/esign', query: { ...to.query, tab: to.params.tab } }) },
  // Hội nhập
  { path: '/onboarding/templates/:id(\\d+)', redirect: (to) => ({ path: '/onboarding', query: { tab: 'templates', id: to.params.id } }) },
  { path: '/onboarding/templates', redirect: { path: '/onboarding', query: { tab: 'templates' } } },
  { path: '/onboarding/:id(\\d+)', redirect: (to) => ({ path: '/onboarding', query: { id: to.params.id } }) },
  // Đào tạo
  { path: '/training/plans/:id(\\d+)', redirect: (to) => ({ path: '/training', query: { tab: 'plans', id: to.params.id } }) },
  { path: '/training/learn/:id(\\d+)', redirect: (to) => ({ path: '/training', query: { learn: to.params.id } }) },
  { path: '/training/attempts/:id(\\d+)', redirect: (to) => ({ path: '/training', query: { attempt: to.params.id } }) },
  { path: '/training/grading/:id(\\d+)', redirect: (to) => ({ path: '/training', query: { tab: 'grading', attempt: to.params.id } }) },
  { path: '/training/courses/:id(\\d+)', redirect: (to) => ({ path: '/training', query: { tab: 'courses', id: to.params.id } }) },
  { path: '/training/:tab(courses|plans|grading)', redirect: (to) => ({ path: '/training', query: { ...to.query, tab: to.params.tab } }) },
  { path: '/workflow/templates/:id(\\d+)', redirect: (to) => ({ path: '/workflow', query: { tab: 'templates', wt: to.params.id } }) },
  // KPI
  { path: '/kpi/evaluations/:id(\\d+)', redirect: (to) => ({ path: '/kpi', query: { tab: 'eval', id: to.params.id } }) },
  { path: '/kpi/periods/:id(\\d+)', redirect: (to) => ({ path: '/kpi', query: { tab: 'periods', id: to.params.id } }) },
  { path: '/kpi/peer/:id(\\d+)', redirect: (to) => ({ path: '/kpi', query: { tab: 'peer', id: to.params.id } }) },
  { path: '/kpi/violations', redirect: { path: '/kpi', query: { tab: 'violations' } } },
  { path: '/kpi/quarter', redirect: { path: '/kpi', query: { tab: 'quarter' } } },
  { path: '/kpi/annual/:id(\\d+)', redirect: (to) => ({ path: '/kpi', query: { tab: 'annual', id: to.params.id } }) },
  { path: '/kpi/annual', redirect: { path: '/kpi', query: { tab: 'annual' } } },
  { path: '/kpi/products/:id(\\d+)', redirect: (to) => ({ path: '/kpi', query: { tab: 'products', id: to.params.id } }) },
  { path: '/:pathMatch(.*)*', redirect: '/home' },
  // Đặt lại mật khẩu bằng mã trong email — công khai, App.vue tự dựng màn này.
  { path: '/invite', name: 'invite', component: () => import('@/views/InviteView.vue'), meta: { public: true } },
  { path: '/reset-password', name: 'reset-password', component: () => import('@/views/ResetPasswordView.vue'), meta: { public: true } },
  // Bảng điều hành tùy chỉnh (router xếp hạng theo độ cụ thể nên đứng sau tuyến bắt-tất-cả vẫn khớp).
  { path: '/dashboard/boards', name: 'dashboard-boards', component: () => import('@/views/dashboard/DashboardBoardsView.vue'), meta: { title: 'Bảng điều hành', subtitle: 'Bảng theo dõi tùy chỉnh', icon: 'chart' } },
  { path: '/dashboard/boards/:id(\\d+)', name: 'dashboard-board', component: () => import('@/views/dashboard/DashboardBoardView.vue'), meta: { title: 'Bảng điều hành', subtitle: 'Bảng theo dõi tùy chỉnh', icon: 'chart' } },
  // Đích của các liên kết máy chủ trả trên bảng điều hành.
  { path: '/docs/incoming', redirect: (to) => ({ path: '/docs', query: to.query }) },
  { path: '/timeoff/calendar', redirect: { path: '/timeoff', query: { tab: 'calendar' } } },
];

const router = createRouter({
  history: createWebHistory('/ui/'),
  routes
});

export const HOME_PATH = '/home';

/**
 * Lọc tham số `redirect` trước khi điều hướng: chỉ nhận đường dẫn nội bộ của chính ứng dụng,
 * để một liên kết bên ngoài không lái người vừa đăng nhập sang nơi khác.
 */
export function safeRedirect(raw) {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (typeof v !== 'string' || !v) return null;
  // Chặn `//máy-chủ-khác`, `http://…`, `javascript:…` và chính trang đăng nhập (tránh lặp vô hạn).
  if (!v.startsWith('/') || v.startsWith('//')) return null;
  if (v === '/login' || v.startsWith('/login?') || v.startsWith('/login#')) return null;
  return v;
}

router.beforeEach(async (to) => {
  const auth = useAuthStore();
  if (auth.booting) {
    await auth.checkSession();
  }
  if (!to.meta?.public && !auth.isAuthenticated) {
    // Nhớ trang người dùng định mở (liên kết sâu từ thông báo, thư) để quay lại sau khi đăng nhập.
    const back = safeRedirect(to.fullPath);
    return { path: '/login', query: back ? { ...to.query, redirect: back } : { ...to.query } };
  }
  // Tài khoản còn mật khẩu tạm: máy chủ chặn mọi chức năng (403 MUST_CHANGE_PASSWORD) cho tới khi đổi xong,
  // nên giữ người dùng ở màn đăng nhập — nơi có bước đổi mật khẩu.
  const mustChange = !auth.previewMode && !!auth.user?.must_change_password;
  if (mustChange && to.path !== '/login') {
    return { path: '/login' };
  }
  if (to.path === '/login' && auth.isAuthenticated && !mustChange) {
    const back = safeRedirect(to.query.redirect);
    if (back) return back;
    const { redirect: _unused, ...rest } = to.query;
    return { path: HOME_PATH, query: rest };
  }
  return true;
});

export default router;
