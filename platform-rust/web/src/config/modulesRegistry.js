/**
 * Khai báo chuẩn hóa cho 22 phân hệ dùng chung ModuleWorkspaceView.
 * Dữ liệu mẫu chỉ dùng khi mở qua ?preview=sample và hoàn toàn phi-PII.
 * Các nút thao tác trong ngăn chi tiết chỉ hiển thị theo cờ quyền `perm.*` từ backend.
 */
export const WORKSPACE_MODULES = {
  news: {
    id: 'news',
    title: 'Bảng tin nội bộ',
    subtitle: 'Thông báo điều hành, tin tức cơ quan và xác nhận đã đọc',
    icon: 'newspaper',
    primaryLabel: 'Đăng bài mới',
    createEndpoint: '/api/news',
    createFields: [
      { key: 'title', label: 'Tiêu đề bản tin *', type: 'text', required: true, placeholder: 'Nhập tiêu đề thông báo...' },
      { key: 'content', label: 'Nội dung *', type: 'textarea', required: true, placeholder: 'Nội dung chi tiết...' },
      { key: 'is_pinned', label: 'Loại tin', type: 'select', default: 'normal', options: [{ label: 'Thông báo thường', value: 'normal' }, { label: 'Tin quan trọng / Ghim', value: 'pinned' }] }
    ],
    tabs: [
      { key: 'feed', label: 'Tất cả bản tin', endpoint: '/api/news', listKeys: ['posts', 'items'] },
      { key: 'cats', label: 'Chuyên mục', endpoint: '/api/news/categories', listKeys: ['categories', 'items'] },
      { key: 'trash', label: 'Thùng rác', endpoint: '/api/news/trash', listKeys: ['posts', 'items'] }
    ],
    columns: [
      { key: 'title', label: 'Tiêu đề bản tin', subKey: 'category_name' },
      { key: 'author_name', label: 'Người đăng' },
      { key: 'created_at', label: 'Ngày đăng', format: 'date' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailEndpoint: '/api/news/{id}',
    detailFields: [
      { key: 'title', label: 'Tiêu đề' },
      { key: 'author_name', label: 'Người đăng' },
      { key: 'category_name', label: 'Chuyên mục' },
      { key: 'content', label: 'Nội dung' },
      { key: 'created_at', label: 'Thời gian', format: 'date' }
    ],
    actions: [
      { label: 'Xác nhận đã đọc', perm: 'read_confirm', endpoint: '/api/news/{id}/read', body: { confirm: true }, tone: 'ok', icon: 'check' },
      { label: 'Ghim bản tin', perm: 'manage', endpoint: '/api/news/{id}/pin', tone: 'secondary', icon: 'pin' }
    ],
    sampleRows: {
      feed: [
        { id: 1, title: 'Thông báo lịch họp giao ban tuần (dữ liệu mẫu)', category_name: 'Thông báo chung', author_name: 'Văn phòng Ban', created_at: '2026-12-11', status: 'pinned', content: 'Nội dung minh họa bản tin nội bộ khi xem trước giao diện /ui.', perm: { read_confirm: true, manage: false } },
        { id: 2, title: 'Hướng dẫn chuẩn hóa văn bản điện tử theo NĐ 30', category_name: 'Hướng dẫn nghiệp vụ', author_name: 'Bộ phận Văn thư', created_at: '2026-12-10', status: 'published', content: 'Quy trình ban hành, ký số và lưu trữ văn bản điện tử.', perm: { read_confirm: true, manage: false } }
      ],
      cats: [{ id: 10, title: 'Thông báo chung', author_name: 'Hệ thống', created_at: '2026-01-01', status: 'active' }],
      trash: []
    }
  },

  dashboard: {
    id: 'dashboard',
    title: 'Bảng điều hành',
    subtitle: 'Tổng hợp chỉ số vận hành, bảng theo dõi và widget báo cáo',
    icon: 'chart',
    primaryLabel: 'Tạo bảng mới',
    createEndpoint: '/api/dashboard/boards',
    createFields: [
      { key: 'name', label: 'Tên bảng điều hành *', type: 'text', required: true, placeholder: 'VD: Tổng hợp tiến độ quý' },
      { key: 'description', label: 'Mô tả phạm vi', type: 'textarea', placeholder: 'Các chỉ số cần theo dõi...' }
    ],
    tabs: [
      { key: 'boards', label: 'Bảng tổng hợp', endpoint: '/api/dashboard/boards', listKeys: ['boards', 'items'] },
      { key: 'widgets', label: 'Chỉ số & Widget', endpoint: '/api/dashboard/widgets', listKeys: ['widgets', 'items'] }
    ],
    columns: [
      { key: 'name', label: 'Bảng / Chỉ số', subKey: 'description' },
      { key: 'owner_name', label: 'Phụ trách' },
      { key: 'metric_value', label: 'Giá trị', align: 'right' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailEndpoint: '/api/dashboard/boards/{id}',
    detailFields: [
      { key: 'name', label: 'Tên bảng' },
      { key: 'owner_name', label: 'Phụ trách' },
      { key: 'description', label: 'Mô tả' },
      { key: 'updated_at', label: 'Cập nhật', format: 'date' }
    ],
    actions: [],
    sampleRows: {
      boards: [
        { id: 1, name: 'Chỉ số xử lý công việc đúng hạn (mẫu)', description: 'Tổng hợp toàn Ban', owner_name: 'Ban Giám đốc', metric_value: '94%', status: 'active' },
        { id: 2, name: 'Tình hình giải quyết đề xuất nội bộ (mẫu)', description: 'Độ trễ duyệt trung bình 1.2 ngày', owner_name: 'Phòng HC-TH', metric_value: '18 phiếu', status: 'active' }
      ],
      widgets: [{ id: 11, name: 'Tổng đơn chờ duyệt tháng', description: 'Nghỉ phép + Đề xuất', owner_name: 'Hệ thống', metric_value: '5', status: 'active' }]
    }
  },

  portal: {
    id: 'portal',
    title: 'Cổng thông tin',
    subtitle: 'Lối tắt nghiệp vụ, lịch tuần cơ quan và nguồn lịch iCal',
    icon: 'grid',
    tabs: [
      { key: 'calendar', label: 'Lịch công tác & Sự kiện', endpoint: '/api/portal/calendar', listKeys: ['events', 'items'] },
      { key: 'overview', label: 'Liên kết cổng', endpoint: '/api/portal', listKeys: ['links', 'shortcuts', 'items'] }
    ],
    columns: [
      { key: 'title', label: 'Sự kiện / Mục', subKey: 'location' },
      { key: 'start_at', label: 'Thời gian', format: 'date' },
      { key: 'host_name', label: 'Chủ trì / Đơn vị' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailFields: [
      { key: 'title', label: 'Tiêu đề' },
      { key: 'start_at', label: 'Thời gian', format: 'date' },
      { key: 'location', label: 'Địa điểm' },
      { key: 'host_name', label: 'Chủ trì' }
    ],
    actions: [],
    sampleRows: {
      calendar: [
        { id: 1, title: 'Họp giao ban đầu tuần (dữ liệu mẫu)', location: 'Phòng họp 1', start_at: '2026-12-14', host_name: 'Lãnh đạo Ban', status: 'scheduled' },
        { id: 2, title: 'Rà soát hồ sơ giải ngân quý IV (mẫu)', location: 'Phòng KT-DA', start_at: '2026-12-16', host_name: 'Phòng KT-DA', status: 'scheduled' }
      ],
      overview: [{ id: 10, title: 'Kho biểu mẫu văn bản hành chính', location: 'Nội bộ /drive', start_at: '2026-12-01', host_name: 'Văn thư', status: 'active' }]
    }
  },

  onboarding: {
    id: 'onboarding',
    title: 'Hội nhập nhân sự',
    subtitle: 'Quy trình tiếp nhận nhân sự mới, danh mục bàn giao và theo dõi thử việc',
    icon: 'userCheck',
    primaryLabel: 'Tạo đợt hội nhập',
    createEndpoint: '/api/onboarding/processes',
    createFields: [
      { key: 'title', label: 'Tên quy trình hội nhập *', type: 'text', required: true, placeholder: 'VD: Hội nhập vị trí kỹ thuật' },
      { key: 'start_date', label: 'Ngày bắt đầu', type: 'date' },
      { key: 'note', label: 'Ghi chú', type: 'textarea' }
    ],
    tabs: [
      { key: 'processes', label: 'Đợt đang chạy', endpoint: '/api/onboarding/processes', listKeys: ['processes', 'items'] },
      { key: 'templates', label: 'Mẫu checklist', endpoint: '/api/onboarding/templates', listKeys: ['templates', 'items'] }
    ],
    columns: [
      { key: 'title', label: 'Quy trình hội nhập', subKey: 'user_name' },
      { key: 'start_date', label: 'Bắt đầu', format: 'date' },
      { key: 'progress', label: 'Tiến độ', align: 'right' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailEndpoint: '/api/onboarding/processes/{id}',
    detailFields: [
      { key: 'title', label: 'Tên quy trình' },
      { key: 'user_name', label: 'Nhân sự' },
      { key: 'start_date', label: 'Ngày bắt đầu', format: 'date' },
      { key: 'progress', label: 'Hoàn thành' }
    ],
    actions: [{ label: 'Hủy đợt hội nhập', perm: 'cancel', endpoint: '/api/onboarding/processes/{id}/cancel', tone: 'danger' }],
    sampleRows: {
      processes: [{ id: 1, title: 'Hội nhập cán bộ kỹ thuật mới (mẫu)', user_name: 'Nhân sự mẫu C', start_date: '2026-12-01', progress: '4/6 mục', status: 'doing' }],
      templates: [{ id: 10, title: 'Mẫu tiếp nhận khối chuyên môn (mẫu)', user_name: 'Phòng HC-TH', start_date: '2026-01-15', progress: '6 đầu việc', status: 'active' }]
    }
  },

  training: {
    id: 'training',
    title: 'Đào tạo & Bồi dưỡng',
    subtitle: 'Kế hoạch đào tạo năm, danh sách khóa học và ghi nhận kết quả cá nhân',
    icon: 'book',
    primaryLabel: 'Tạo khóa học',
    createEndpoint: '/api/training/courses',
    createFields: [
      { key: 'title', label: 'Tên khóa đào tạo *', type: 'text', required: true, placeholder: 'VD: Tập huấn quy trình đấu thầu điện tử' },
      { key: 'description', label: 'Mục tiêu & Nội dung', type: 'textarea' }
    ],
    tabs: [
      { key: 'courses', label: 'Khóa học', endpoint: '/api/training/courses', listKeys: ['courses', 'items'] },
      { key: 'my', label: 'Khóa của tôi', endpoint: '/api/training/my', listKeys: ['enrollments', 'courses', 'items'] },
      { key: 'plans', label: 'Kế hoạch năm', endpoint: '/api/training/plans', listKeys: ['plans', 'items'] }
    ],
    columns: [
      { key: 'title', label: 'Khóa học / Kế hoạch', subKey: 'instructor_name' },
      { key: 'start_date', label: 'Thời gian', format: 'date' },
      { key: 'hours', label: 'Thời lượng', align: 'right' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailEndpoint: '/api/training/courses/{id}',
    detailFields: [
      { key: 'title', label: 'Tên khóa học' },
      { key: 'instructor_name', label: 'Giảng viên / Đơn vị' },
      { key: 'start_date', label: 'Ngày khai giảng', format: 'date' },
      { key: 'description', label: 'Mô tả' }
    ],
    actions: [{ label: 'Đăng ký tham gia', perm: 'self_enroll', endpoint: '/api/training/courses/{id}/self-enroll', tone: 'ok', icon: 'check' }],
    sampleRows: {
      courses: [{ id: 1, title: 'Tập huấn Luật Đấu thầu sửa đổi (dữ liệu mẫu)', instructor_name: 'Chuyên gia mời', start_date: '2026-12-18', hours: '8 giờ', status: 'active', perm: { self_enroll: true } }],
      my: [{ id: 2, title: 'An toàn thông tin cơ quan nhà nước (mẫu)', instructor_name: 'Nội bộ', start_date: '2026-11-25', hours: '4 giờ', status: 'done' }],
      plans: []
    }
  },

  recruit: {
    id: 'recruit',
    title: 'Tuyển dụng',
    subtitle: 'Đề xuất nhu cầu tuyển dụng, tin đăng và theo dõi vòng phỏng vấn (phi-PII)',
    icon: 'briefcase',
    plannedApi: true,
    primaryLabel: 'Tạo yêu cầu tuyển dụng',
    createEndpoint: '/api/recruit/jobs',
    createFields: [
      { key: 'title', label: 'Vị trí cần tuyển *', type: 'text', required: true, placeholder: 'VD: Chuyên viên quản lý dự án' },
      { key: 'department_name', label: 'Phòng / Bộ phận', type: 'text' },
      { key: 'reason', label: 'Mô tả yêu cầu', type: 'textarea' }
    ],
    tabs: [
      { key: 'jobs', label: 'Vị trí đang mở', endpoint: '/api/recruit/jobs', listKeys: ['jobs', 'items'] },
      { key: 'rounds', label: 'Lịch phỏng vấn', endpoint: '/api/recruit/interviews', listKeys: ['interviews', 'items'] }
    ],
    columns: [
      { key: 'title', label: 'Vị trí / Đợt tuyển', subKey: 'department_name' },
      { key: 'target_count', label: 'Chỉ tiêu', align: 'right' },
      { key: 'deadline', label: 'Hạn nộp', format: 'date' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailFields: [
      { key: 'title', label: 'Vị trí' },
      { key: 'department_name', label: 'Phòng đề xuất' },
      { key: 'target_count', label: 'Chỉ tiêu' },
      { key: 'deadline', label: 'Hạn tiếp nhận', format: 'date' }
    ],
    actions: [],
    sampleRows: {
      jobs: [{ id: 1, title: 'Kỹ sư giám sát công trình dân dụng (mẫu)', department_name: 'Phòng KT-DA', target_count: '02 người', deadline: '2026-12-30', status: 'doing' }],
      rounds: []
    }
  },

  kpi: {
    id: 'kpi',
    title: 'Đánh giá KPI (QĐ 09)',
    subtitle: 'Quản lý kỳ đánh giá hàng tháng, phiếu tự chấm, thẩm định và ghi nhận vi phạm',
    icon: 'target',
    primaryLabel: 'Tạo kỳ đánh giá',
    createEndpoint: '/api/kpi/periods',
    createFields: [
      { key: 'name', label: 'Tên kỳ đánh giá *', type: 'text', required: true, placeholder: 'VD: Tháng 12/2026' },
      { key: 'note', label: 'Ghi chú kỳ', type: 'textarea' }
    ],
    tabs: [
      { key: 'periods', label: 'Kỳ đánh giá', endpoint: '/api/kpi/periods', listKeys: ['periods', 'items'] },
      { key: 'violations', label: 'Ghi nhận vi phạm', endpoint: '/api/kpi/violations', listKeys: ['violations', 'items'] }
    ],
    columns: [
      { key: 'name', label: 'Kỳ / Nội dung', subKey: 'note' },
      { key: 'period_month', label: 'Tháng kỳ' },
      { key: 'score', label: 'Điểm chuẩn', align: 'right' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailEndpoint: '/api/kpi/periods/{id}',
    detailFields: [
      { key: 'name', label: 'Tên kỳ' },
      { key: 'period_month', label: 'Tháng áp dụng' },
      { key: 'note', label: 'Ghi chú' }
    ],
    actions: [
      { label: 'Khóa kỳ đánh giá', perm: 'lock', endpoint: '/api/kpi/periods/{id}/lock', tone: 'warn' },
      { label: 'Mở khóa kỳ', perm: 'unlock', endpoint: '/api/kpi/periods/{id}/unlock', tone: 'secondary' }
    ],
    sampleRows: {
      periods: [{ id: 1, name: 'Đánh giá công vụ tháng 12/2026 (mẫu)', period_month: '2026-12', score: '100 điểm', note: 'Theo khung QĐ 09', status: 'doing', perm: { lock: true } }],
      violations: []
    }
  },

  payroll: {
    id: 'payroll',
    title: 'Tiền lương & Phụ cấp',
    subtitle: 'Vỏ giao diện bảng lương kỳ, phụ cấp trách nhiệm và đối soát công (phi-PII)',
    icon: 'banknote',
    plannedApi: true,
    tabs: [
      { key: 'runs', label: 'Kỳ chi trả lương', endpoint: '/api/payroll/runs', listKeys: ['runs', 'items'] },
      { key: 'components', label: 'Khoản mục lương', endpoint: '/api/payroll/components', listKeys: ['components', 'items'] }
    ],
    columns: [
      { key: 'title', label: 'Kỳ lương / Khoản mục', subKey: 'scope_label' },
      { key: 'period', label: 'Kỳ áp dụng' },
      { key: 'headcount', label: 'Số đối tượng', align: 'right' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailFields: [
      { key: 'title', label: 'Tên kỳ lương' },
      { key: 'period', label: 'Tháng áp dụng' },
      { key: 'scope_label', label: 'Ghi chú tổng hợp' }
    ],
    actions: [],
    sampleRows: {
      runs: [{ id: 1, title: 'Bảng dự toán lương kỳ 12/2026 (vỏ mẫu phi-PII)', scope_label: 'Không chứa số liệu cá nhân thật', period: '2026-12', headcount: '—', status: 'review' }],
      components: [{ id: 10, title: 'Lương ngạch bậc + Phụ cấp chức vụ', scope_label: 'Cấu hình chung hệ thống', period: '2026', headcount: '—', status: 'active' }]
    }
  },

  drive: {
    id: 'drive',
    title: 'Kho tệp & Tài liệu',
    subtitle: 'Không gian lưu trữ hồ sơ dùng chung, thư mục đơn vị và phân quyền chia sẻ',
    icon: 'folder',
    primaryLabel: 'Tạo thư mục',
    createEndpoint: '/api/drive/folders',
    createFields: [
      { key: 'name', label: 'Tên thư mục *', type: 'text', required: true, placeholder: 'VD: Hồ sơ dự án 2026' }
    ],
    tabs: [
      { key: 'all', label: 'Tệp & Thư mục', endpoint: '/api/drive/list', listKeys: ['items', 'files', 'entries'] },
      { key: 'spaces', label: 'Không gian chung', endpoint: '/api/drive/spaces', listKeys: ['spaces', 'items'] },
      { key: 'shares', label: 'Được chia sẻ', endpoint: '/api/drive/shares', listKeys: ['shares', 'items'] }
    ],
    columns: [
      { key: 'name', label: 'Tên tệp / thư mục', subKey: 'mime_type' },
      { key: 'owner_name', label: 'Người tạo' },
      { key: 'updated_at', label: 'Cập nhật', format: 'date' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailFields: [
      { key: 'name', label: 'Tên tài liệu' },
      { key: 'owner_name', label: 'Chủ sở hữu' },
      { key: 'updated_at', label: 'Ngày cập nhật', format: 'date' }
    ],
    actions: [{ label: 'Khóa chỉnh sửa', perm: 'lock', endpoint: '/api/drive/files/{id}/lock', tone: 'warn' }],
    sampleRows: {
      all: [
        { id: 1, name: 'Biểu mẫu đề xuất hành chính 2026 (mẫu)', mime_type: 'Thư mục tài liệu', owner_name: 'Phòng HC-TH', updated_at: '2026-12-10', status: 'active' },
        { id: 2, name: 'Sổ tay quy trình vận hành hệ thống.docx', mime_type: 'Tài liệu Word', owner_name: 'Tổ CNTT', updated_at: '2026-12-09', status: 'active' }
      ],
      spaces: [{ id: 10, name: 'Kho tài liệu chung Ban QLDA', mime_type: 'Không gian toàn cơ quan', owner_name: 'Hệ thống', updated_at: '2026-12-01', status: 'active' }],
      shares: []
    }
  },

  esign: {
    id: 'esign',
    title: 'Ký số & Trình ký',
    subtitle: 'Hồ sơ trình ký điện tử, thứ tự ký duyệt và lưu vết chứng thư số',
    icon: 'pen',
    plannedApi: true,
    primaryLabel: 'Tạo gói trình ký',
    createEndpoint: '/api/esign/envelopes',
    createFields: [
      { key: 'title', label: 'Tên hồ sơ trình ký *', type: 'text', required: true, placeholder: 'VD: Tờ trình phê duyệt dự toán' },
      { key: 'note', label: 'Ghi chú trình ký', type: 'textarea' }
    ],
    tabs: [
      { key: 'inbox', label: 'Chờ tôi ký', endpoint: '/api/esign/envelopes?scope=inbox', listKeys: ['envelopes', 'items'] },
      { key: 'sent', label: 'Đã gửi đi', endpoint: '/api/esign/envelopes?scope=sent', listKeys: ['envelopes', 'items'] }
    ],
    columns: [
      { key: 'title', label: 'Hồ sơ trình ký', subKey: 'sender_name' },
      { key: 'created_at', label: 'Ngày trình', format: 'date' },
      { key: 'step_label', label: 'Bước ký' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailFields: [
      { key: 'title', label: 'Hồ sơ' },
      { key: 'sender_name', label: 'Người trình' },
      { key: 'step_label', label: 'Tiến độ ký' }
    ],
    actions: [],
    sampleRows: {
      inbox: [{ id: 1, title: 'Biên bản nghiệm thu giai đoạn (mẫu)', sender_name: 'Phòng KT-DA', created_at: '2026-12-11', step_label: 'Bước 1/2', status: 'review' }],
      sent: []
    }
  },

  meetings: {
    id: 'meetings',
    title: 'Cuộc họp & Kết luận',
    subtitle: 'Lịch họp, xác nhận tham dự, biên bản cuộc họp và giao việc từ kết luận',
    icon: 'video',
    primaryLabel: 'Tạo cuộc họp',
    createEndpoint: '/api/meetings',
    createFields: [
      { key: 'title', label: 'Chủ đề cuộc họp *', type: 'text', required: true, placeholder: 'VD: Họp giao ban tiến độ tuần' },
      { key: 'start_at', label: 'Ngày họp *', type: 'date', required: true },
      { key: 'location', label: 'Phòng họp / Liên kết', type: 'text', placeholder: 'Phòng họp 1' },
      { key: 'agenda', label: 'Nội dung dự kiến', type: 'textarea' }
    ],
    tabs: [
      { key: 'upcoming', label: 'Danh sách cuộc họp', endpoint: '/api/meetings', listKeys: ['meetings', 'items'] },
      { key: 'week', label: 'Lịch tuần', endpoint: '/api/meetings/week', listKeys: ['meetings', 'items'] },
      { key: 'rooms', label: 'Phòng họp', endpoint: '/api/meetings/rooms', listKeys: ['rooms', 'items'] }
    ],
    columns: [
      { key: 'title', label: 'Cuộc họp / Phòng', subKey: 'location' },
      { key: 'start_at', label: 'Thời gian', format: 'date' },
      { key: 'host_name', label: 'Chủ trì' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailEndpoint: '/api/meetings/{id}',
    detailFields: [
      { key: 'title', label: 'Chủ đề' },
      { key: 'start_at', label: 'Thời gian', format: 'date' },
      { key: 'location', label: 'Địa điểm' },
      { key: 'host_name', label: 'Chủ trì' },
      { key: 'agenda', label: 'Nội dung' }
    ],
    actions: [
      { label: 'Xác nhận tham dự', perm: 'respond', endpoint: '/api/meetings/{id}/respond', body: { status: 'accepted' }, tone: 'ok', icon: 'check' },
      { label: 'Hủy cuộc họp', perm: 'cancel', endpoint: '/api/meetings/{id}/cancel', tone: 'danger' }
    ],
    sampleRows: {
      upcoming: [{ id: 1, title: 'Họp rà soát thủ tục đầu tư tháng 12 (mẫu)', location: 'Phòng họp A', start_at: '2026-12-12', host_name: 'Phó Giám đốc', status: 'scheduled', perm: { respond: true } }],
      week: [],
      rooms: [{ id: 20, title: 'Phòng họp lớn tầng 2', location: 'Sức chứa 24 chỗ', start_at: '2026-12-11', host_name: 'Sẵn sàng', status: 'active' }]
    }
  },

  booking: {
    id: 'booking',
    title: 'Đặt phòng & Xe công tác',
    subtitle: 'Đăng ký sử dụng xe cơ quan, phòng họp và kiểm tra trùng lịch tự động',
    icon: 'pin',
    primaryLabel: 'Đặt lịch mới',
    createEndpoint: '/api/booking/bookings',
    createFields: [
      { key: 'title', label: 'Mục đích sử dụng *', type: 'text', required: true, placeholder: 'VD: Đi kiểm tra hiện trường công trình' },
      { key: 'start_date', label: 'Ngày sử dụng *', type: 'date', required: true },
      { key: 'note', label: 'Chi tiết tuyến / yêu cầu', type: 'textarea' }
    ],
    tabs: [
      { key: 'bookings', label: 'Phiếu đặt lịch', endpoint: '/api/booking/bookings', listKeys: ['bookings', 'items'] },
      { key: 'resources', label: 'Tài nguyên (Phòng / Xe)', endpoint: '/api/booking/resources', listKeys: ['resources', 'items'] }
    ],
    columns: [
      { key: 'title', label: 'Nội dung / Tài nguyên', subKey: 'resource_name' },
      { key: 'user_name', label: 'Người đặt' },
      { key: 'start_at', label: 'Thời gian', format: 'date' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailEndpoint: '/api/booking/bookings/{id}',
    detailFields: [
      { key: 'title', label: 'Mục đích' },
      { key: 'resource_name', label: 'Tài nguyên' },
      { key: 'user_name', label: 'Người đăng ký' },
      { key: 'start_at', label: 'Thời gian', format: 'date' }
    ],
    actions: [
      { label: 'Duyệt đặt lịch', perm: 'decide', endpoint: '/api/booking/bookings/{id}/approve', tone: 'ok', icon: 'check' },
      { label: 'Hủy phiếu', perm: 'cancel', endpoint: '/api/booking/bookings/{id}/cancel', tone: 'danger' }
    ],
    sampleRows: {
      bookings: [{ id: 1, title: 'Công tác kiểm tra tuyến hẻm khu phố (mẫu)', resource_name: 'Xe công tác 51A-000.xx', user_name: 'Nhân sự mẫu B', start_at: '2026-12-13', status: 'pending', perm: { decide: true } }],
      resources: [{ id: 10, title: 'Phòng họp trực tuyến', resource_name: 'Hệ thống hội nghị', user_name: 'Văn phòng Ban', start_at: '2026-12-11', status: 'active' }]
    }
  },

  goals: {
    id: 'goals',
    title: 'Mục tiêu OKR',
    subtitle: 'Mục tiêu chiến lược theo quý/năm, kết quả then chốt và check-in định kỳ',
    icon: 'flag',
    primaryLabel: 'Thêm mục tiêu',
    createEndpoint: '/api/goals',
    createFields: [
      { key: 'title', label: 'Mục tiêu (Objective) *', type: 'text', required: true, placeholder: 'VD: Hoàn thành 100% số hóa hồ sơ trình' },
      { key: 'description', label: 'Mô tả phạm vi', type: 'textarea' }
    ],
    tabs: [
      { key: 'list', label: 'Danh sách mục tiêu', endpoint: '/api/goals', listKeys: ['goals', 'items'] },
      { key: 'periods', label: 'Chu kỳ OKR', endpoint: '/api/goals/periods', listKeys: ['periods', 'items'] }
    ],
    columns: [
      { key: 'title', label: 'Mục tiêu / Chu kỳ', subKey: 'owner_name' },
      { key: 'progress', label: 'Tiến độ', align: 'right' },
      { key: 'due_date', label: 'Hạn mốc', format: 'date' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailEndpoint: '/api/goals/{id}',
    detailFields: [
      { key: 'title', label: 'Mục tiêu' },
      { key: 'owner_name', label: 'Người phụ trách' },
      { key: 'progress', label: 'Mức hoàn thành' },
      { key: 'description', label: 'Chi tiết' }
    ],
    actions: [{ label: 'Check-in nhanh', perm: 'checkin', endpoint: '/api/goals/{id}/checkins', tone: 'ok', icon: 'check' }],
    sampleRows: {
      list: [{ id: 1, title: 'Chuẩn hóa quy trình xử lý văn bản điện tử (mẫu)', owner_name: 'Phòng HC-TH', progress: '75%', due_date: '2026-12-31', status: 'doing', perm: { checkin: true } }],
      periods: [{ id: 10, title: 'Quý IV / 2026', owner_name: 'Toàn Ban', progress: 'Đang mở', due_date: '2026-12-31', status: 'active' }]
    }
  },

  assets: {
    id: 'assets',
    title: 'Quản lý tài sản',
    subtitle: 'Theo dõi tài sản công, trang thiết bị cấp phát, khấu hao và mã QR kiểm kê',
    icon: 'box',
    primaryLabel: 'Khai báo tài sản',
    createEndpoint: '/api/assets',
    createFields: [
      { key: 'name', label: 'Tên tài sản / Thiết bị *', type: 'text', required: true, placeholder: 'VD: Máy trạm văn phòng' },
      { key: 'code', label: 'Mã kiểm kê', type: 'text', placeholder: 'TS-2026-001' },
      { key: 'note', label: 'Thông số / Ghi chú', type: 'textarea' }
    ],
    tabs: [
      { key: 'all', label: 'Tất cả tài sản', endpoint: '/api/assets', listKeys: ['assets', 'items'] },
      { key: 'mine', label: 'Đang giao cho tôi', endpoint: '/api/assets/mine', listKeys: ['assets', 'items'] },
      { key: 'cats', label: 'Nhóm tài sản', endpoint: '/api/assets/categories', listKeys: ['categories', 'items'] }
    ],
    columns: [
      { key: 'name', label: 'Tài sản', subKey: 'code' },
      { key: 'holder_name', label: 'Người / Phòng giữ' },
      { key: 'location_name', label: 'Vị trí' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailEndpoint: '/api/assets/{id}',
    detailFields: [
      { key: 'name', label: 'Tên tài sản' },
      { key: 'code', label: 'Mã tài sản' },
      { key: 'holder_name', label: 'Đang quản lý' },
      { key: 'location_name', label: 'Vị trí đặt' }
    ],
    actions: [],
    sampleRows: {
      all: [{ id: 1, name: 'Máy in laser đa năng phòng HC-TH (mẫu)', code: 'TS-0012', holder_name: 'Phòng HC-TH', location_name: 'Tầng 1', status: 'active' }],
      mine: [{ id: 2, name: 'Máy tính xách tay công vụ (mẫu)', code: 'TS-0045', holder_name: 'Chế độ xem mẫu', location_name: 'Cá nhân', status: 'active' }],
      cats: [{ id: 10, name: 'Thiết bị công nghệ thông tin', code: 'NHOM-CNTT', holder_name: '—', location_name: 'Toàn Ban', status: 'active' }]
    }
  },

  tables: {
    id: 'tables',
    title: 'Bảng dữ liệu đa chiều',
    subtitle: 'Tạo bảng theo dõi công việc, cột công thức, bộ lọc tùy chỉnh và nhiều góc nhìn',
    icon: 'table',
    primaryLabel: 'Tạo bảng mới',
    createEndpoint: '/api/tables',
    createFields: [
      { key: 'name', label: 'Tên bảng dữ liệu *', type: 'text', required: true, placeholder: 'VD: Sổ theo dõi hợp đồng tư vấn' },
      { key: 'description', label: 'Mô tả cấu trúc', type: 'textarea' }
    ],
    tabs: [
      { key: 'list', label: 'Danh sách bảng', endpoint: '/api/tables', listKeys: ['tables', 'items'] }
    ],
    columns: [
      { key: 'name', label: 'Tên bảng', subKey: 'description' },
      { key: 'owner_name', label: 'Người tạo' },
      { key: 'record_count', label: 'Số bản ghi', align: 'right' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailEndpoint: '/api/tables/{id}',
    detailFields: [
      { key: 'name', label: 'Tên bảng' },
      { key: 'owner_name', label: 'Chủ quản' },
      { key: 'description', label: 'Mô tả' }
    ],
    actions: [],
    sampleRows: {
      list: [{ id: 1, name: 'Bảng theo dõi tiến độ gói thầu (mẫu)', description: '12 cột · 3 góc nhìn', owner_name: 'Phòng KT-DA', record_count: '24 dòng', status: 'active' }]
    }
  },

  delegation: {
    id: 'delegation',
    title: 'Ủy quyền xử lý',
    subtitle: 'Ủy quyền ký duyệt hoặc xử lý hồ sơ tạm thời trong thời gian đi công tác / nghỉ phép',
    icon: 'key',
    primaryLabel: 'Tạo ủy quyền',
    createEndpoint: '/api/delegation',
    createFields: [
      { key: 'reason', label: 'Phạm vi / Lý do ủy quyền *', type: 'textarea', required: true, placeholder: 'VD: Ủy quyền duyệt đề xuất phòng trong thời gian công tác...' },
      { key: 'from_date', label: 'Từ ngày *', type: 'date', required: true },
      { key: 'to_date', label: 'Đến ngày *', type: 'date', required: true }
    ],
    tabs: [
      { key: 'all', label: 'Lịch sử ủy quyền', endpoint: '/api/delegation', listKeys: ['delegations', 'items'] },
      { key: 'current', label: 'Đang hiệu lực', endpoint: '/api/delegation/current', listKeys: ['delegations', 'items'] }
    ],
    columns: [
      { key: 'delegatee_name', label: 'Người nhận ủy quyền', subKey: 'reason' },
      { key: 'from_date', label: 'Từ ngày', format: 'date' },
      { key: 'to_date', label: 'Đến ngày', format: 'date' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailEndpoint: '/api/delegation/{id}',
    detailFields: [
      { key: 'delegator_name', label: 'Người ủy quyền' },
      { key: 'delegatee_name', label: 'Người nhận' },
      { key: 'from_date', label: 'Hiệu lực từ', format: 'date' },
      { key: 'to_date', label: 'Đến ngày', format: 'date' },
      { key: 'reason', label: 'Phạm vi' }
    ],
    actions: [{ label: 'Thu hồi ủy quyền', perm: 'cancel', endpoint: '/api/delegation/{id}/cancel', tone: 'danger' }],
    sampleRows: {
      all: [{ id: 1, delegator_name: 'Trưởng phòng mẫu', delegatee_name: 'Phó phòng mẫu', reason: 'Ủy quyền duyệt nghỉ phép & đề xuất (mẫu)', from_date: '2026-12-12', to_date: '2026-12-14', status: 'active', perm: { cancel: true } }],
      current: []
    }
  },

  workflow: {
    id: 'workflow',
    title: 'Quy trình nghiệp vụ',
    subtitle: 'Điều phối luồng xử lý qua nhiều bước, chuyển tiếp, trả lại và giám sát SLA',
    icon: 'workflow',
    primaryLabel: 'Khởi tạo luồng việc',
    createEndpoint: '/api/workflow/jobs',
    createFields: [
      { key: 'title', label: 'Tên hồ sơ quy trình *', type: 'text', required: true, placeholder: 'VD: Thẩm định hồ sơ thanh toán đợt 1' },
      { key: 'note', label: 'Ghi chú khởi tạo', type: 'textarea' }
    ],
    tabs: [
      { key: 'jobs', label: 'Luồng đang chạy', endpoint: '/api/workflow/jobs', listKeys: ['jobs', 'items'] },
      { key: 'templates', label: 'Mẫu quy trình', endpoint: '/api/workflow/templates', listKeys: ['templates', 'items'] }
    ],
    columns: [
      { key: 'title', label: 'Hồ sơ quy trình', subKey: 'step_name' },
      { key: 'assignee_name', label: 'Đang xử lý' },
      { key: 'updated_at', label: 'Cập nhật', format: 'date' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailEndpoint: '/api/workflow/jobs/{id}',
    detailFields: [
      { key: 'title', label: 'Tên hồ sơ' },
      { key: 'step_name', label: 'Bước hiện tại' },
      { key: 'assignee_name', label: 'Người phụ trách' },
      { key: 'note', label: 'Nội dung' }
    ],
    actions: [
      { label: 'Chuyển bước kế', perm: 'forward', endpoint: '/api/workflow/jobs/{id}/forward', tone: 'ok', icon: 'check' },
      { label: 'Trả lại bước trước', perm: 'back', endpoint: '/api/workflow/jobs/{id}/back', tone: 'secondary' },
      { label: 'Hoàn tất quy trình', perm: 'complete', endpoint: '/api/workflow/jobs/{id}/complete', tone: 'ok' }
    ],
    sampleRows: {
      jobs: [{ id: 1, title: 'Thẩm định dự toán gói tư vấn khảo sát (mẫu)', step_name: 'Bước 2 · Kiểm tra kỹ thuật', assignee_name: 'Nhân sự mẫu B', updated_at: '2026-12-11', status: 'doing', perm: { forward: true, back: true } }],
      templates: [{ id: 10, title: 'Quy trình thanh quyết toán 4 bước', step_name: 'Mẫu chuẩn', assignee_name: 'Kế toán + Lãnh đạo', updated_at: '2026-11-20', status: 'active' }]
    }
  },

  automation: {
    id: 'automation',
    title: 'Tự động hóa',
    subtitle: 'Thiết lập luật kích hoạt sự kiện, webhook nội bộ và theo dõi nhật ký chạy',
    icon: 'zap',
    primaryLabel: 'Tạo luật tự động',
    createEndpoint: '/api/automation/rules',
    createFields: [
      { key: 'name', label: 'Tên luật tự động *', type: 'text', required: true, placeholder: 'VD: Cảnh báo việc quá hạn 24h' },
      { key: 'description', label: 'Điều kiện & Hành động', type: 'textarea' }
    ],
    tabs: [
      { key: 'rules', label: 'Luật tự động', endpoint: '/api/automation/rules', listKeys: ['rules', 'items'] },
      { key: 'runs', label: 'Nhật ký chạy', endpoint: '/api/automation/runs', listKeys: ['runs', 'items'] },
      { key: 'templates', label: 'Mẫu gợi ý', endpoint: '/api/automation/templates', listKeys: ['templates', 'items'] }
    ],
    columns: [
      { key: 'name', label: 'Tên luật / Lần chạy', subKey: 'trigger_event' },
      { key: 'last_run_at', label: 'Chạy gần nhất', format: 'date' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailEndpoint: '/api/automation/rules/{id}',
    detailFields: [
      { key: 'name', label: 'Tên luật' },
      { key: 'trigger_event', label: 'Sự kiện kích hoạt' },
      { key: 'description', label: 'Mô tả' }
    ],
    actions: [
      { label: 'Bật / Tắt luật', perm: 'manage', endpoint: '/api/automation/rules/{id}/toggle', tone: 'secondary' },
      { label: 'Chạy thử nghiệm', perm: 'manage', endpoint: '/api/automation/rules/{id}/test', tone: 'ok' }
    ],
    sampleRows: {
      rules: [{ id: 1, name: 'Nhắc lịch duyệt đơn nghỉ phép quá 24h (mẫu)', trigger_event: 'timeoff.created', last_run_at: '2026-12-11', status: 'active', perm: { manage: true } }],
      runs: [{ id: 11, name: 'Thực thi rule #1 — Gửi thông báo nội bộ', trigger_event: '200 OK · 14ms', last_run_at: '2026-12-11', status: 'done' }],
      templates: []
    }
  },

  citizen: {
    id: 'citizen',
    title: 'Một cửa công dân',
    subtitle: 'Vỏ giao diện tiếp nhận, trả kết quả hồ sơ hành chính công và phản ánh (phi-PII)',
    icon: 'landmark',
    plannedApi: true,
    tabs: [
      { key: 'tickets', label: 'Hồ sơ tiếp nhận', endpoint: '/api/citizen/tickets', listKeys: ['tickets', 'items'] },
      { key: 'sla', label: 'Cảnh báo hạn giải quyết', endpoint: '/api/citizen/sla', listKeys: ['items'] }
    ],
    columns: [
      { key: 'code', label: 'Mã hồ sơ' },
      { key: 'title', label: 'Thủ tục / Nội dung', subKey: 'channel' },
      { key: 'due_date', label: 'Hẹn trả', format: 'date' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailFields: [
      { key: 'code', label: 'Mã tiếp nhận' },
      { key: 'title', label: 'Thủ tục' },
      { key: 'channel', label: 'Kênh nộp' },
      { key: 'due_date', label: 'Hạn xử lý', format: 'date' }
    ],
    actions: [],
    sampleRows: {
      tickets: [{ id: 1, code: 'MC-2026-000', title: 'Kiểm tra hồ sơ đấu nối hạ tầng (vỏ mẫu phi-PII)', channel: 'Cổng dịch vụ', due_date: '2026-12-18', status: 'review' }],
      sla: []
    }
  },

  gpmb: {
    id: 'gpmb',
    title: 'Giải phóng mặt bằng',
    subtitle: 'Vỏ giao diện theo dõi dự án thu hồi đất, tiến độ chi trả và giải quyết kiến nghị (phi-PII)',
    icon: 'hardhat',
    plannedApi: true,
    tabs: [
      { key: 'projects', label: 'Dự án GPMB', endpoint: '/api/gpmb/projects', listKeys: ['projects', 'items'] },
      { key: 'parcels', label: 'Tiến độ bàn giao', endpoint: '/api/gpmb/parcels', listKeys: ['parcels', 'items'] }
    ],
    columns: [
      { key: 'code', label: 'Mã dự án' },
      { key: 'title', label: 'Hạng mục công trình', subKey: 'area_label' },
      { key: 'progress', label: 'Tỷ lệ bàn giao', align: 'right' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailFields: [
      { key: 'code', label: 'Mã hạng mục' },
      { key: 'title', label: 'Tên hạng mục' },
      { key: 'area_label', label: 'Khu vực' },
      { key: 'progress', label: 'Tiến độ' }
    ],
    actions: [],
    sampleRows: {
      projects: [{ id: 1, code: 'GPMB-01', title: 'Mở rộng tuyến hẻm dân sinh khu phố (vỏ mẫu phi-PII)', area_label: 'Khu vực A', progress: '82% mặt bằng', status: 'doing' }],
      parcels: []
    }
  },

  ipm: {
    id: 'ipm',
    title: 'Quản lý dự án đầu tư',
    subtitle: 'Vỏ giao diện theo dõi kế hoạch vốn, giải ngân và tiến độ các gói thầu xây lắp (phi-PII)',
    icon: 'kanban',
    plannedApi: true,
    tabs: [
      { key: 'projects', label: 'Danh mục dự án', endpoint: '/api/ipm/projects', listKeys: ['projects', 'items'] },
      { key: 'packages', label: 'Gói thầu & Giải ngân', endpoint: '/api/ipm/packages', listKeys: ['packages', 'items'] }
    ],
    columns: [
      { key: 'code', label: 'Mã dự án' },
      { key: 'title', label: 'Tên dự án đầu tư', subKey: 'stage' },
      { key: 'disbursement', label: 'Giải ngân', align: 'right' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailFields: [
      { key: 'code', label: 'Mã dự án' },
      { key: 'title', label: 'Tên dự án' },
      { key: 'stage', label: 'Giai đoạn' },
      { key: 'disbursement', label: 'Tiến độ giải ngân' }
    ],
    actions: [],
    sampleRows: {
      projects: [{ id: 1, code: 'DA-2026-01', title: 'Nâng cấp hạ tầng kỹ thuật khu dân cư (vỏ mẫu phi-PII)', stage: 'Thi công xây lắp', disbursement: '68%', status: 'doing' }],
      packages: []
    }
  },

  admin: {
    id: 'admin',
    title: 'Quản trị hệ thống',
    subtitle: 'Vỏ cấu hình người dùng nội bộ, vai trò RBAC và giám sát vận hành hệ thống',
    icon: 'settings',
    plannedApi: true,
    tabs: [
      { key: 'users', label: 'Tài khoản hệ thống', endpoint: '/api/_platform/users', listKeys: ['users', 'items'] },
      { key: 'health', label: 'Trạng thái dịch vụ', endpoint: '/health', listKeys: ['items'] }
    ],
    columns: [
      { key: 'full_name', label: 'Tên hiển thị / Dịch vụ', subKey: 'username' },
      { key: 'department_name', label: 'Đơn vị / Nhóm' },
      { key: 'role_name', label: 'Vai trò' },
      { key: 'status', label: 'Trạng thái', type: 'status' }
    ],
    detailFields: [
      { key: 'full_name', label: 'Tên hiển thị' },
      { key: 'username', label: 'Tài khoản' },
      { key: 'department_name', label: 'Đơn vị' },
      { key: 'role_name', label: 'Vai trò' }
    ],
    actions: [],
    sampleRows: {
      users: [{ id: 1, full_name: 'Tài khoản mẫu quản trị', username: 'admin_sample', department_name: 'Ban Quản lý', role_name: 'Quản trị hệ thống', status: 'active' }],
      health: [{ id: 10, full_name: 'platform-web (Axum)', username: '127.0.0.1:8080', department_name: 'Rust Runtime', role_name: 'Chạy nền', status: 'done' }]
    }
  }
};
