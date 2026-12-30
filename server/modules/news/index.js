'use strict';
/**
 * Module BẢNG TIN & DIỄN ĐÀN (tương đương Base Inside + Base Square):
 *  chuyên mục, bài viết (thông báo / tin / hỏi – đáp / sáng kiến – góp ý), đối tượng nhận (toàn cơ quan hoặc phòng),
 *  ghim, bài quan trọng yêu cầu xác nhận đã đọc, thống kê đã đọc/chưa đọc, thích, bình luận (entity 'news_post'),
 *  hẹn giờ đăng, nháp/ẩn, câu trả lời được chấp nhận (hỏi – đáp), quy trình xét sáng kiến
 *  (Mới → Đang xem xét → Được áp dụng / Không áp dụng) — dùng cho tiêu chí "Sáng tạo, cải tiến" của module Đánh giá KPI.
 *  Bổ sung (inside.js): bài bình chọn, bài sự kiện (đăng ký tham dự, nhắc trước), "Đã xem bởi n người",
 *  khối sinh nhật sắp tới / thành viên mới, kênh thành viên riêng (chỉ thành viên kênh xem được bài).
 *  Đợt 3 (extra.js): duyệt bài trước khi đăng theo chuyên mục/kênh; đối tượng nhận gồm cá nhân, vai trò; trang Đơn vị;
 *  bài đã lưu; báo cáo tương tác, xuất Excel; hỏi – đáp nâng cấp (chủ đề, chuyên gia, bình chọn câu trả lời, đánh dấu sao,
 *  theo dõi, điểm thưởng, đánh dấu tri thức); Kho tri thức và Thư viện tài liệu; bảng xếp hạng đóng góp; thùng rác 30 ngày.
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, paging, now, unaccent } = require('../../core/http');
const { makeInside } = require('./inside');
const { makeExtra, PAGE_KEYS, PAGE_SEED } = require('./extra');

const PERM = { post: 'news.post', manage: 'news.manage', pages: 'news.pages', report: 'news.report', kb: 'news.kb' };
const TYPES = {
  announcement: 'Thông báo', post: 'Tin', poll: 'Bình chọn', event: 'Sự kiện', question: 'Hỏi – đáp', idea: 'Sáng kiến – Góp ý',
};
/** Loại bài mọi người đều được đăng (không cần quyền news.post). */
const OPEN_TYPES = ['question', 'idea', 'poll'];
/** Loại bài được đăng trong kênh thành viên riêng (thành viên kênh được đăng, trừ thông báo cần quyền). */
const CHANNEL_TYPES = ['post', 'announcement', 'poll', 'event', 'question'];
/** Loại bài được đánh dấu "quan trọng – yêu cầu xác nhận đã đọc". */
const IMPORTANT_TYPES = ['announcement', 'post'];
const IDEA_STATUS = { new: 'Mới', reviewing: 'Đang xem xét', applied: 'Được áp dụng', rejected: 'Không áp dụng' };
const TAB_TYPES = {
  feed: ['announcement', 'post', 'poll', 'event'], announce: ['announcement'], events: ['event'], polls: ['poll'], qa: ['question'], ideas: ['idea'],
};
const CATEGORY_SEED = [
  ['Thông báo', '#dc2626'], ['Tin hoạt động', '#2563eb'], ['Văn bản mới – Quy chế', '#7c3aed'],
  ['Thi đua – Khen thưởng', '#d97706'], ['Chuyển đổi số', '#0891b2'], ['Đời sống – Văn hóa', '#059669'],
];
const ph = (arr) => arr.map(() => '?').join(',');

/**
 * Hàm liên module (module Đánh giá KPI — tiêu chí "Sáng tạo, cải tiến"):
 * danh sách sáng kiến của một người được áp dụng trong kỳ [from, to] (YYYY-MM-DD).
 */
function appliedIdeas(ctx, userId, from, to) {
  return ctx.db.all(`SELECT id, title, applied_at, idea_status AS status FROM news_posts
                     WHERE deleted_at IS NULL AND type = 'idea' AND author_id = ? AND idea_status = 'applied'
                     AND applied_at IS NOT NULL AND substr(applied_at, 1, 10) BETWEEN ? AND ?
                     ORDER BY applied_at, id`, userId, String(from).slice(0, 10), String(to).slice(0, 10));
}

module.exports = {
  id: 'news',
  name: 'Bảng tin',
  icon: 'rss',
  order: 5,
  nav: [{ path: '/news', label: 'Bảng tin', icon: 'rss', order: 5 }],
  permissions: [
    { code: PERM.post, name: 'Đăng thông báo, tin trên Bảng tin (ghim, yêu cầu xác nhận đã đọc)' },
    { code: PERM.manage, name: 'Quản lý Bảng tin: chuyên mục, sửa/ẩn/xóa mọi bài, xét sáng kiến' },
    { code: PERM.pages, name: 'Sửa trang Đơn vị (Thư của lãnh đạo, Giá trị cốt lõi, Nguyên tắc làm việc, Giới thiệu đơn vị)' },
    { code: PERM.report, name: 'Xem báo cáo tương tác Bảng tin, xuất Excel (kể cả kết quả bình chọn, đăng ký sự kiện)' },
    { code: PERM.kb, name: 'Quản lý Kho tri thức: chuyên mục tri thức, Thư viện tài liệu, sửa/xóa mọi bài tri thức, chủ đề hỏi – đáp' },
  ],
  roleDefaults: {
    director: [PERM.post, PERM.manage, PERM.pages, PERM.report, PERM.kb],
    manager: [PERM.post],
    hr: [PERM.post, PERM.manage, PERM.pages, PERM.report, PERM.kb],
    clerk: [PERM.post, PERM.kb],
    staff: [],
  },
  appliedIdeas,
  TYPES,
  IDEA_STATUS,

  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS news_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT, color TEXT, sort_order INTEGER DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS news_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL DEFAULT 'post',               -- announcement | post | question | idea
  category_id INTEGER, title TEXT NOT NULL, body TEXT,
  audience TEXT NOT NULL DEFAULT 'all',            -- all | depts (danh sách ở news_post_depts)
  pinned INTEGER NOT NULL DEFAULT 0,
  important INTEGER NOT NULL DEFAULT 0,            -- yêu cầu xác nhận đã đọc
  allow_comments INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'published',        -- draft | published | hidden
  publish_at TEXT,                                 -- thời điểm hiển thị (hẹn giờ nếu ở tương lai)
  notified_at TEXT,                                -- đã gửi thông báo phát hành
  author_id INTEGER NOT NULL,
  idea_status TEXT, idea_note TEXT, idea_effect TEXT, idea_decided_by INTEGER, idea_decided_at TEXT, applied_at TEXT,
  resolved INTEGER NOT NULL DEFAULT 0, resolved_at TEXT, accepted_comment_id INTEGER,
  view_count INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_by INTEGER, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_news_posts_pub ON news_posts(status, publish_at);
CREATE INDEX IF NOT EXISTS idx_news_posts_type ON news_posts(type);
CREATE INDEX IF NOT EXISTS idx_news_posts_author ON news_posts(author_id);
CREATE TABLE IF NOT EXISTS news_post_depts (
  post_id INTEGER NOT NULL REFERENCES news_posts(id) ON DELETE CASCADE, department_id INTEGER NOT NULL,
  PRIMARY KEY (post_id, department_id));
CREATE TABLE IF NOT EXISTS news_reads (
  post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, read_at TEXT, confirmed_at TEXT,
  PRIMARY KEY (post_id, user_id));
CREATE INDEX IF NOT EXISTS idx_news_reads_user ON news_reads(user_id);
CREATE TABLE IF NOT EXISTS news_likes (
  post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at TEXT, PRIMARY KEY (post_id, user_id));
CREATE TABLE IF NOT EXISTS news_idea_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL, user_id INTEGER,
  from_status TEXT, to_status TEXT, note TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_news_idea_hist ON news_idea_history(post_id);
`,
  }, {
    // Base Inside: kênh thành viên riêng, bình chọn, sự kiện, lượt xem theo người, tùy chọn ẩn sinh nhật
    id: '002_inside',
    sql: `
ALTER TABLE news_posts ADD COLUMN channel_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_news_posts_channel ON news_posts(channel_id);
CREATE TABLE IF NOT EXISTS news_channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT, color TEXT,
  visibility TEXT NOT NULL DEFAULT 'private', owner_id INTEGER NOT NULL,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS news_channel_members (
  channel_id INTEGER NOT NULL, user_id INTEGER NOT NULL, role TEXT NOT NULL DEFAULT 'member', added_by INTEGER, added_at TEXT,
  PRIMARY KEY (channel_id, user_id));
CREATE INDEX IF NOT EXISTS idx_news_chmem_user ON news_channel_members(user_id);
CREATE TABLE IF NOT EXISTS news_polls (
  post_id INTEGER PRIMARY KEY, multi INTEGER NOT NULL DEFAULT 0, max_choices INTEGER, anonymous INTEGER NOT NULL DEFAULT 0,
  allow_change INTEGER NOT NULL DEFAULT 1, results TEXT NOT NULL DEFAULT 'always', deadline TEXT,
  closed_at TEXT, closed_by INTEGER, end_notified_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS news_poll_options (
  id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL, label TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_news_poll_opt ON news_poll_options(post_id);
CREATE TABLE IF NOT EXISTS news_poll_votes (
  post_id INTEGER NOT NULL, option_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at TEXT,
  PRIMARY KEY (post_id, option_id, user_id));
CREATE INDEX IF NOT EXISTS idx_news_poll_votes_user ON news_poll_votes(post_id, user_id);
CREATE TABLE IF NOT EXISTS news_events (
  post_id INTEGER PRIMARY KEY, start_at TEXT NOT NULL, end_at TEXT, location TEXT, organizer TEXT, organizer_user_id INTEGER,
  rsvp_enabled INTEGER NOT NULL DEFAULT 1, rsvp_deadline TEXT, capacity INTEGER, remind_minutes INTEGER NOT NULL DEFAULT 60,
  reminded_at TEXT, cancelled_at TEXT, cancelled_by INTEGER, cancel_reason TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_news_events_start ON news_events(start_at);
CREATE TABLE IF NOT EXISTS news_event_rsvps (
  post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, status TEXT NOT NULL, note TEXT, created_at TEXT, updated_at TEXT,
  PRIMARY KEY (post_id, user_id));
CREATE TABLE IF NOT EXISTS news_views (
  post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, first_at TEXT, last_at TEXT, view_count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (post_id, user_id));
CREATE TABLE IF NOT EXISTS news_user_prefs (
  user_id INTEGER PRIMARY KEY, hide_birthday INTEGER NOT NULL DEFAULT 0, created_at TEXT, updated_at TEXT);
`,
  }, {
    // Đợt 3: duyệt bài, đối tượng cá nhân/vai trò, trang Đơn vị, đã lưu, hỏi – đáp nâng cấp, kho tri thức, thư viện, thùng rác
    id: '003_dot3',
    up(db) {
      const addCols = (table, defs) => {
        const have = new Set(db.all(`PRAGMA table_info(${table})`).map((c) => c.name));
        for (const [col, def] of defs) if (!have.has(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
      };
      addCols('news_categories', [['review_required', 'INTEGER NOT NULL DEFAULT 0'], ['reviewer_ids', 'TEXT']]);
      addCols('news_channels', [['review_required', 'INTEGER NOT NULL DEFAULT 0'], ['reviewer_ids', 'TEXT']]);
      addCols('news_posts', [['review_status', 'TEXT'], ['review_note', 'TEXT'], ['reviewed_by', 'INTEGER'], ['reviewed_at', 'TEXT'], ['submitted_at', 'TEXT'],
        ['deleted_by', 'INTEGER'], ['qa_topic_id', 'INTEGER'], ['bounty', 'INTEGER NOT NULL DEFAULT 0'], ['bounty_awarded_to', 'INTEGER'],
        ['accepted_at', 'TEXT'], ['kb_article_id', 'INTEGER']]);
      db.exec(`
CREATE INDEX IF NOT EXISTS idx_news_posts_deleted ON news_posts(deleted_at);
CREATE INDEX IF NOT EXISTS idx_news_posts_topic ON news_posts(qa_topic_id);
CREATE TABLE IF NOT EXISTS news_review_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL, user_id INTEGER, action TEXT NOT NULL, note TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_news_review_hist ON news_review_history(post_id);
CREATE TABLE IF NOT EXISTS news_post_users (post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (post_id, user_id));
CREATE INDEX IF NOT EXISTS idx_news_post_users_user ON news_post_users(user_id);
CREATE TABLE IF NOT EXISTS news_post_roles (post_id INTEGER NOT NULL, role_code TEXT NOT NULL, PRIMARY KEY (post_id, role_code));
CREATE TABLE IF NOT EXISTS news_pages (
  key TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT, sort_order INTEGER NOT NULL DEFAULT 0, updated_by INTEGER, updated_at TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS news_saved (post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at TEXT, PRIMARY KEY (post_id, user_id));
CREATE INDEX IF NOT EXISTS idx_news_saved_user ON news_saved(user_id);
CREATE TABLE IF NOT EXISTS news_stars (post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at TEXT, PRIMARY KEY (post_id, user_id));
CREATE TABLE IF NOT EXISTS news_follows (
  target_type TEXT NOT NULL, target_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at TEXT, PRIMARY KEY (target_type, target_id, user_id));
CREATE INDEX IF NOT EXISTS idx_news_follows_user ON news_follows(user_id);
CREATE TABLE IF NOT EXISTS news_qa_topics (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT, expert_ids TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS news_answer_votes (
  comment_id INTEGER NOT NULL, user_id INTEGER NOT NULL, value INTEGER NOT NULL, created_at TEXT, PRIMARY KEY (comment_id, user_id));
CREATE TABLE IF NOT EXISTS news_points (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, post_id INTEGER, note TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_news_points_user ON news_points(user_id);
CREATE TABLE IF NOT EXISTS news_kb_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS news_kb_articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT, category_id INTEGER, title TEXT NOT NULL, body TEXT, body_text TEXT, tags TEXT,
  version INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'published', published_at TEXT, author_id INTEGER NOT NULL, source_post_id INTEGER,
  view_count INTEGER NOT NULL DEFAULT 0, created_by INTEGER, created_at TEXT, updated_by INTEGER, updated_at TEXT, deleted_at TEXT, deleted_by INTEGER);
CREATE INDEX IF NOT EXISTS idx_news_kb_cat ON news_kb_articles(category_id);
CREATE TABLE IF NOT EXISTS news_kb_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, article_id INTEGER NOT NULL, version INTEGER NOT NULL, title TEXT, body TEXT, tags TEXT, category_id INTEGER,
  note TEXT, created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_news_kb_ver ON news_kb_versions(article_id, version);
CREATE TABLE IF NOT EXISTS news_library (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT, doc_type TEXT, format TEXT, file_id INTEGER, cover_file_id INTEGER,
  size INTEGER, download_count INTEGER NOT NULL DEFAULT 0, issued_date TEXT, content_text TEXT, indexed_at TEXT,
  created_by INTEGER, created_at TEXT, updated_by INTEGER, updated_at TEXT, deleted_at TEXT, deleted_by INTEGER);
`);
      // Dữ liệu ban đầu (cả CSDL đang dùng): trang Đơn vị, chuyên mục tri thức, chủ đề hỏi – đáp, người hỏi theo dõi câu hỏi cũ
      const t = now();
      Object.entries(PAGE_KEYS).forEach(([key, title], i) => {
        db.run('INSERT OR IGNORE INTO news_pages (key, title, body, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', key, title, PAGE_SEED[key] || '', i, t, t);
      });
      if (!db.value('SELECT COUNT(*) FROM news_kb_categories')) {
        ['Quy trình nghiệp vụ', 'Đầu tư xây dựng', 'Bồi thường, giải phóng mặt bằng', 'Tài chính, kế toán', 'Hành chính, văn thư', 'Chuyển đổi số', 'Hỏi – đáp']
          .forEach((name, i) => db.run('INSERT INTO news_kb_categories (name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?)', name, i, t, t));
      }
      if (!db.value('SELECT COUNT(*) FROM news_qa_topics')) {
        ['Sử dụng hệ thống', 'Thủ tục hành chính, văn thư', 'Tài chính, thanh toán', 'Đầu tư xây dựng', 'Bồi thường, giải phóng mặt bằng', 'Chế độ, chính sách']
          .forEach((name, i) => db.run('INSERT INTO news_qa_topics (name, expert_ids, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', name, '[]', i, t, t));
      }
      db.run(`INSERT OR IGNORE INTO news_follows (target_type, target_id, user_id, created_at)
              SELECT 'post', id, author_id, ? FROM news_posts WHERE type = 'question' AND deleted_at IS NULL`, t);
    },
  }, {
    // Duyệt bài tri thức trước khi đăng. Cột đặt tên và kiểu giống news_posts.
    id: '004_kb_review',
    up(db) {
      const have = new Set(db.all('PRAGMA table_info(news_kb_articles)').map((c) => c.name));
      for (const col of ['review_status', 'review_note', 'submitted_at']) if (!have.has(col)) db.exec(`ALTER TABLE news_kb_articles ADD COLUMN ${col} TEXT`);
      db.exec(`
CREATE TABLE IF NOT EXISTS news_kb_review_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, article_id INTEGER NOT NULL, user_id INTEGER, action TEXT NOT NULL, note TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_news_kb_review_hist ON news_kb_review_history(article_id);
`);
    },
  }],

  seed(ctx) {
    const { db } = ctx;
    const t = now();
    const cat = {};
    CATEGORY_SEED.forEach(([name, color], i) => {
      cat[name] = db.insert('news_categories', { name, color, sort_order: i, created_at: t, updated_at: t });
    });
    const adminId = db.value(`SELECT id FROM users WHERE username = 'admin'`);
    if (!adminId) return;
    const posts = [
      {
        type: 'announcement', category_id: cat['Thông báo'], pinned: 1, important: 1,
        title: 'Chào mừng đến với Hệ thống Quản trị – Điều hành nội bộ Ban QLDA',
        body: [
          'Kính gửi toàn thể viên chức, người lao động Ban Quản lý dự án đầu tư xây dựng phường Bình Quới,',
          '',
          'Từ nay, Ban chính thức đưa vào sử dụng Hệ thống Quản trị – Điều hành nội bộ thay thế các ứng dụng Base.vn (Inside, Square, Drive...). Hệ thống được cài đặt trên máy chủ riêng của cơ quan, dữ liệu do Ban trực tiếp quản lý.',
          '',
          'Đề nghị mỗi cá nhân:',
          '1. Đăng nhập bằng tài khoản được Phòng Hành chính - Tổng hợp cấp và đổi mật khẩu ở lần đăng nhập đầu tiên (tối thiểu 8 ký tự, gồm chữ và số).',
          '2. Kiểm tra, cập nhật số điện thoại, email tại mục "Thông tin cá nhân" (bấm vào tên mình ở góc trên bên phải).',
          '3. Thường xuyên theo dõi Bảng tin và biểu tượng chuông thông báo để nắm thông tin chỉ đạo, điều hành.',
          '4. Bấm nút "Xác nhận đã đọc" đối với các thông báo được đánh dấu Quan trọng.',
          '',
          'Trong quá trình sử dụng, nếu có vướng mắc đề nghị liên hệ bộ phận Công nghệ thông tin – Phòng Hành chính - Tổng hợp hoặc đặt câu hỏi tại mục "Diễn đàn hỏi – đáp".',
          '',
          'Trân trọng.',
        ].join('\n'),
      },
      {
        type: 'announcement', category_id: cat['Chuyển đổi số'], pinned: 1, important: 0,
        title: 'Hướng dẫn sử dụng nhanh các chức năng chính',
        body: [
          'Một số chức năng chính của hệ thống (truy cập từ thanh menu bên trái):',
          '',
          '• Tổng quan: tóm tắt việc cần xử lý, thông báo quan trọng chưa đọc, tài liệu mới được chia sẻ.',
          '• Bảng tin: thông báo, tin hoạt động của cơ quan; Diễn đàn hỏi – đáp; gửi Sáng kiến – Góp ý (sáng kiến được áp dụng là căn cứ chấm tiêu chí "Sáng tạo, cải tiến").',
          '• Công việc: giao việc, cập nhật tiến độ, báo cáo kết quả, duyệt hoàn thành; mỗi việc rõ người chủ trì, thời hạn, sản phẩm đầu ra.',
          '• Tài liệu: lưu trữ tài liệu cá nhân, tài liệu phòng, tài liệu chung cơ quan (quy chế, biểu mẫu, văn bản pháp luật); chia sẻ cho đồng nghiệp hoặc phòng ban; giữ lịch sử phiên bản; khôi phục từ thùng rác trong 30 ngày.',
          '• Danh bạ & Tổ chức: tra cứu thông tin liên hệ, sơ đồ tổ chức của Ban.',
          '',
          'Mẹo: ô tìm kiếm ở đầu trang tìm nhanh công việc, bài viết, tài liệu, nhân sự. Trong ô bình luận, gõ @tên đăng nhập để nhắc đồng nghiệp.',
        ].join('\n'),
      },
    ];
    for (const p of posts) {
      db.insert('news_posts', {
        ...p, audience: 'all', allow_comments: 1, status: 'published', publish_at: t, notified_at: t,
        author_id: adminId, created_by: adminId, created_at: t, updated_at: t,
      });
    }
  },

  init(ctx) {
    const { entities, scheduler } = ctx;
    const svc = makeService(ctx);
    ctx.newsService = svc;
    svc.inside = makeInside(ctx, svc, { TYPES, PERM });
    svc.extra = makeExtra(ctx, svc, { TYPES, PERM });
    const ex = svc.extra;
    entities.register('news_kb', {
      canView: (user, id) => ex.canViewKb(user, ex.getKb(id)),
      canComment: (user, id) => { const a = ex.getKb(id); return !!a && a.status === 'published'; },
      canAttach: (user, id) => ex.canChangeKbFiles(user, ex.getKb(id)),
      canDeleteFile: (user, id) => ex.canChangeKbFiles(user, ex.getKb(id)),
      title: (id) => (ex.getKb(id) || {}).title,
      link: (id) => `/news/kb/${id}`,
      watchers: (id) => { const a = ex.getKb(id); return a ? [a.author_id, ...ex.followers('kb', id)] : []; },
    });
    entities.register('news_lib', {
      canView: (user, id) => !!ex.getLib(id),
      canComment: () => false,
      canAttach: (user) => ex.isKbManager(user),
      canDeleteFile: (user) => ex.isKbManager(user),
      title: (id) => (ex.getLib(id) || {}).title,
      link: () => '/news/kb?tab=library',
    });
    // Tự xóa vĩnh viễn bài, bài tri thức, tài liệu ở thùng rác quá 30 ngày
    scheduler.daily('news.purge_trash', '02:50', () => ex.purgeExpired());
    entities.register('news_post', {
      canView: (user, id) => svc.canView(user, svc.get(id)),
      canComment: (user, id) => svc.canComment(user, svc.get(id)),
      canAttach: (user, id) => svc.canEdit(user, svc.get(id)),
      canDeleteFile: (user, id) => svc.canEdit(user, svc.get(id)),
      title: (id) => (svc.get(id) || {}).title,
      link: (id) => `/news/${id}`,
      watchers: (id) => svc.watchers(id),
    });
    // Phát hành bài hẹn giờ: gửi thông báo khi tới giờ đăng
    scheduler.every('news.publish_scheduled', 60 * 1000, () => {
      const rows = ctx.db.all(`SELECT * FROM news_posts WHERE deleted_at IS NULL AND status = 'published'
                               AND notified_at IS NULL AND publish_at IS NOT NULL AND publish_at <= ?`, now());
      for (const p of rows) svc.dispatchPublish(p);
    });
    // Nhắc trước sự kiện, báo người tạo khi bình chọn hết hạn
    scheduler.every('news.inside_reminders', 60 * 1000, () => svc.inside.runReminders());
  },

  routes(r, ctx) { buildRoutes(r, ctx); },

  summary(ctx, user) {
    const { db } = ctx;
    const svc = ctx.newsService;
    const nowStr = now();
    const v = svc.visibleWhere(user, nowStr);
    const unconfirmed = db.value(`SELECT COUNT(*) FROM news_posts p LEFT JOIN news_reads r ON r.post_id = p.id AND r.user_id = ?
                                  WHERE p.deleted_at IS NULL AND ${v.where} AND p.important = 1 AND p.author_id <> ? AND r.confirmed_at IS NULL`,
    user.id, ...v.params, user.id);
    const latest = db.all(`SELECT p.id, p.title, p.type, p.important, p.publish_at, u.full_name AS author_name, r.read_at, r.confirmed_at
                           FROM news_posts p LEFT JOIN users u ON u.id = p.author_id LEFT JOIN news_reads r ON r.post_id = p.id AND r.user_id = ?
                           WHERE p.deleted_at IS NULL AND ${v.where} AND p.type IN ('announcement','post','poll','event')
                           ORDER BY p.publish_at DESC, p.id DESC LIMIT 5`, user.id, ...v.params);
    const fmt = (s) => (s ? `${s.slice(11, 16)} ${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
    const events = db.all(`SELECT p.id, p.title, e.start_at, e.location,
                             (SELECT status FROM news_event_rsvps r WHERE r.post_id = p.id AND r.user_id = ?) AS my_rsvp
                           FROM news_posts p JOIN news_events e ON e.post_id = p.id AND e.deleted_at IS NULL
                           WHERE p.deleted_at IS NULL AND ${v.where} AND p.type = 'event' AND e.cancelled_at IS NULL AND e.start_at >= ?
                           ORDER BY e.start_at LIMIT 5`, user.id, ...v.params, nowStr);
    const RS = { going: ['Tham gia', 'green'], maybe: ['Có thể', 'orange'], not_going: ['Không tham gia', 'gray'] };
    const lists = [];
    if (events.length) {
      lists.push({
        title: 'Sự kiện sắp diễn ra', link: '/news?tab=events', icon: 'calendar', emptyText: 'Không có sự kiện sắp diễn ra',
        items: events.map((e) => ({
          title: e.title, link: `/news/${e.id}`, subtitle: `${fmt(e.start_at)}${e.location ? `, ${e.location}` : ''}`,
          badge: e.my_rsvp ? RS[e.my_rsvp][0] : 'Chưa đăng ký', badgeColor: e.my_rsvp ? RS[e.my_rsvp][1] : 'blue',
        })),
      });
    }
    return {
      cards: [{
        label: 'Thông báo quan trọng chưa đọc', value: unconfirmed, link: '/news?tab=feed&unconfirmed=1',
        tone: unconfirmed ? 'red' : 'green', icon: 'bell',
      }],
      lists: [{
        title: 'Bảng tin mới', link: '/news', icon: 'rss', emptyText: 'Chưa có bài viết',
        items: latest.map((p) => {
          const needConfirm = p.important && !p.confirmed_at;
          const unread = !p.read_at;
          return {
            title: p.title, link: `/news/${p.id}`, subtitle: `${TYPES[p.type]}, ${p.author_name || ''}, ${fmt(p.publish_at)}`,
            badge: needConfirm ? 'Quan trọng – chưa xác nhận' : (unread ? 'Chưa đọc' : null),
            badgeColor: needConfirm ? 'red' : 'blue',
          };
        }),
      }, ...lists],
    };
  },

  search(ctx, user, q) {
    const svc = ctx.newsService;
    const v = svc.visibleWhere(user, now());
    const nq = unaccent(q);
    const rows = ctx.db.all(`SELECT p.id, p.title, p.body, p.type, p.publish_at FROM news_posts p
                             WHERE p.deleted_at IS NULL AND ${v.where} ORDER BY p.publish_at DESC, p.id DESC LIMIT 2000`, ...v.params);
    const out = rows.filter((p) => unaccent(`${p.title} ${p.body || ''}`).includes(nq)).slice(0, 8).map((p) => ({
      type: 'Bảng tin', title: p.title,
      subtitle: `${TYPES[p.type]}, ${p.publish_at ? `${p.publish_at.slice(8, 10)}/${p.publish_at.slice(5, 7)}/${p.publish_at.slice(0, 4)}` : ''}`,
      link: `/news/${p.id}`,
    }));
    for (const a of ctx.db.all(`SELECT id, title, tags, body_text FROM news_kb_articles WHERE deleted_at IS NULL AND status = 'published' ORDER BY updated_at DESC LIMIT 2000`)) {
      if (out.length >= 14) break;
      if (unaccent(`${a.title} ${a.tags || ''}`).includes(nq) || String(a.body_text || '').includes(nq)) out.push({ type: 'Kho tri thức', title: a.title, subtitle: 'Bài tri thức', link: `/news/kb/${a.id}` });
    }
    for (const l of ctx.db.all('SELECT id, title, description, doc_type, content_text FROM news_library WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 2000')) {
      if (out.length >= 18) break;
      if (unaccent(`${l.title} ${l.description || ''}`).includes(nq) || String(l.content_text || '').includes(nq)) out.push({ type: 'Thư viện tài liệu', title: l.title, subtitle: l.doc_type || 'Tài liệu', link: `/news/kb?tab=library&q=${encodeURIComponent(q)}` });
    }
    return out;
  },
};

// =====================================================================================================
function makeService(ctx) {
  const { db, rbac, notify } = ctx;
  const get = (id) => (id ? db.get('SELECT * FROM news_posts WHERE id = ? AND deleted_at IS NULL', id) : null);
  const postDepts = (id) => db.all('SELECT department_id FROM news_post_depts WHERE post_id = ?', id).map((r) => r.department_id);
  const isManager = (user) => rbac.can(user, PERM.manage);
  const canPublishOfficial = (user) => rbac.can(user, PERM.post) || isManager(user);

  // ---------------------------------------------------------------- Kênh thành viên riêng
  const getChannel = (id) => (id ? db.get('SELECT * FROM news_channels WHERE id = ? AND deleted_at IS NULL', id) : null);
  const isChannelMember = (cid, uid) => !!db.get(`SELECT 1 FROM news_channel_members m JOIN news_channels c ON c.id = m.channel_id AND c.deleted_at IS NULL
                                                  WHERE m.channel_id = ? AND m.user_id = ?`, cid, uid);
  const channelRole = (cid, uid) => db.value('SELECT role FROM news_channel_members WHERE channel_id = ? AND user_id = ?', cid, uid) || null;
  /** Quản lý kênh (sửa tên, thành viên, xóa): người tạo, người quản lý kênh, quản lý Bảng tin, quản trị. Không tự cho quyền xem bài. */
  const canManageChannel = (user, ch) => !!ch && (rbac.isAdmin(user) || isManager(user) || ch.owner_id === user.id || channelRole(ch.id, user.id) === 'owner');
  /** Điều kiện SQL (alias p): bài không thuộc kênh, hoặc người dùng là tác giả / thành viên kênh. */
  const CHAN_SQL = `(p.channel_id IS NULL OR p.author_id = ? OR EXISTS (SELECT 1 FROM news_channel_members cm JOIN news_channels ch2 ON ch2.id = cm.channel_id AND ch2.deleted_at IS NULL
                     WHERE cm.channel_id = p.channel_id AND cm.user_id = ?))`;
  const chanWhere = (user) => ({ where: CHAN_SQL, params: [user.id, user.id] });

  /** Quyền đăng theo loại bài; trong kênh: phải là thành viên, thông báo cần quyền đăng chính thức hoặc là người quản lý kênh. */
  const canPostType = (user, type, channel = null) => {
    if (channel) {
      if (!CHANNEL_TYPES.includes(type) || !isChannelMember(channel.id, user.id)) return false;
      if (type === 'announcement') return canPublishOfficial(user) || channel.owner_id === user.id || channelRole(channel.id, user.id) === 'owner';
      return true;
    }
    return OPEN_TYPES.includes(type) || rbac.can(user, PERM.post) || isManager(user);
  };
  const canReviewIdea = (user) => isManager(user) || (user.roles || []).includes('director');
  const isPublished = (p, nowStr = now()) => !!p && p.status === 'published' && !!p.publish_at && p.publish_at <= nowStr;

  /** Phòng của người dùng và các phòng cấp trên (bài gửi phòng cha thì phòng con cũng nhận). */
  function userDeptChain(user) {
    const out = []; const seen = new Set();
    let id = user.department_id;
    while (id && !seen.has(id)) {
      seen.add(id); out.push(id);
      const d = db.get('SELECT parent_id FROM departments WHERE id = ?', id);
      id = d ? d.parent_id : null;
    }
    return out;
  }
  /** Các phòng mà bài gửi tới thì người dùng xem được: phòng mình (và cấp trên) + phòng mình quản lý. */
  const audienceDepts = (user) => [...new Set([...userDeptChain(user), ...(user.managedDeptIds || [])])];

  function inAudience(user, p) {
    if (p.audience !== 'depts') return true;
    const mine = new Set(audienceDepts(user));
    if (postDepts(p.id).some((d) => mine.has(d))) return true;
    if (db.get('SELECT 1 FROM news_post_users WHERE post_id = ? AND user_id = ?', p.id, user.id)) return true;
    const roles = user.roles || [];
    return roles.length > 0 && !!db.get(`SELECT 1 FROM news_post_roles WHERE post_id = ? AND role_code IN (${ph(roles)})`, p.id, ...roles);
  }
  const postUsers = (id) => db.all('SELECT user_id FROM news_post_users WHERE post_id = ?', id).map((r) => r.user_id);
  const postRoles = (id) => db.all('SELECT role_code FROM news_post_roles WHERE post_id = ?', id).map((r) => r.role_code);
  function canView(user, p) {
    if (!p || p.deleted_at) return false;
    if (p.author_id === user.id) return true;
    // Bài chờ duyệt: người duyệt của chuyên mục / kênh xem được (người duyệt kênh phải là thành viên kênh)
    if (p.status === 'review') return !!out.extra && out.extra.isReviewerOf(user, p);
    // Bài trong kênh riêng: chỉ thành viên kênh (kể cả quản trị cũng phải là thành viên)
    if (p.channel_id) return isChannelMember(p.channel_id, user.id) && isPublished(p);
    if (rbac.isAdmin(user) || isManager(user)) return true;
    return isPublished(p) && inAudience(user, p);
  }
  const canEdit = (user, p) => !!p && !p.deleted_at && (p.author_id === user.id
    || ((isManager(user) || rbac.isAdmin(user)) && (!p.channel_id || isChannelMember(p.channel_id, user.id))));
  const canComment = (user, p) => !!p && canView(user, p) && isPublished(p) && !!p.allow_comments;

  /** Điều kiện SQL: bài đã phát hành mà người dùng xem được (alias p). */
  function visibleWhere(user, nowStr = now()) {
    const chanCond = `(p.channel_id IS NOT NULL AND (p.author_id = ? OR EXISTS (SELECT 1 FROM news_channel_members cm JOIN news_channels ch2
                       ON ch2.id = cm.channel_id AND ch2.deleted_at IS NULL WHERE cm.channel_id = p.channel_id AND cm.user_id = ?)))`;
    if (rbac.isAdmin(user) || isManager(user)) {
      return { where: `(p.status = 'published' AND p.publish_at <= ? AND (p.channel_id IS NULL OR ${chanCond}))`, params: [nowStr, user.id, user.id] };
    }
    const depts = audienceDepts(user);
    const roles = [...new Set(user.roles || [])];
    const deptCond = depts.length
      ? ` OR EXISTS (SELECT 1 FROM news_post_depts pd WHERE pd.post_id = p.id AND pd.department_id IN (${ph(depts)}))` : '';
    const userCond = ' OR EXISTS (SELECT 1 FROM news_post_users pu WHERE pu.post_id = p.id AND pu.user_id = ?)';
    const roleCond = roles.length ? ` OR EXISTS (SELECT 1 FROM news_post_roles pr WHERE pr.post_id = p.id AND pr.role_code IN (${ph(roles)}))` : '';
    return {
      where: `(p.status = 'published' AND p.publish_at <= ? AND ((p.channel_id IS NULL AND (p.audience = 'all' OR p.author_id = ?${deptCond}${userCond}${roleCond})) OR ${chanCond}))`,
      params: [nowStr, user.id, ...depts, user.id, ...roles, user.id, user.id],
    };
  }

  /** Người nhận của bài (đang hoạt động, trừ tài khoản admin hệ thống); bài trong kênh: thành viên kênh. */
  function recipients(p, { excludeAuthor = true } = {}) {
    const base = `SELECT u.id, u.full_name, u.title, u.department_id, d.name AS department_name, u.avatar_color
                  FROM users u LEFT JOIN departments d ON d.id = u.department_id
                  WHERE u.deleted_at IS NULL AND u.status = 'active' AND u.username <> 'admin'${excludeAuthor ? ' AND u.id <> ?' : ''}`;
    const order = ' ORDER BY d.sort_order, u.sort_order, u.full_name';
    const pre = excludeAuthor ? [p.author_id] : [];
    if (p.channel_id) {
      return db.all(`${base} AND u.id IN (SELECT user_id FROM news_channel_members WHERE channel_id = ?)${order}`, ...pre, p.channel_id);
    }
    if (p.audience !== 'depts') return db.all(base + order, ...pre);
    const ids = [...rbac.withDescendants(postDepts(p.id))];
    const uids = [...new Set([...postUsers(p.id), ...postRoles(p.id).flatMap((code) => rbac.usersWithRole(code))])];
    const conds = [];
    if (ids.length) conds.push(`u.department_id IN (${ph(ids)})`);
    if (uids.length) conds.push(`u.id IN (${ph(uids)})`);
    if (!conds.length) return [];
    return db.all(`${base} AND (${conds.join(' OR ')})${order}`, ...pre, ...ids, ...uids);
  }

  function watchers(id) {
    const p = get(id);
    if (!p) return [];
    const ids = [p.author_id];
    if (OPEN_TYPES.includes(p.type)) {
      db.all(`SELECT DISTINCT user_id FROM comments WHERE entity = 'news_post' AND entity_id = ? AND deleted_at IS NULL`, id)
        .forEach((r) => ids.push(r.user_id));
    }
    if (p.type === 'question' && out.extra) {
      // Câu hỏi: người theo dõi câu hỏi, chủ đề (tác giả đã bỏ theo dõi thì không báo); chỉ báo người xem được câu hỏi
      const fol = out.extra.questionWatchers(p);
      if (!fol.includes(p.author_id)) ids.splice(ids.indexOf(p.author_id), 1);
      for (const uid of new Set(fol)) {
        if (ids.includes(uid)) continue;
        const u = rbac.loadUser(uid);
        if (u && canView(u, p)) ids.push(uid);
      }
    }
    return ids;
  }

  function markRead(postId, userId, { confirm = false } = {}) {
    const t = now();
    db.run(`INSERT INTO news_reads (post_id, user_id, read_at, confirmed_at) VALUES (?, ?, ?, ?)
            ON CONFLICT(post_id, user_id) DO UPDATE SET read_at = COALESCE(news_reads.read_at, excluded.read_at),
            confirmed_at = COALESCE(news_reads.confirmed_at, excluded.confirmed_at)`, postId, userId, t, confirm ? t : null);
  }

  /** Gửi thông báo phát hành (một lần) — thông báo / bài quan trọng → đối tượng nhận; sáng kiến → người xét duyệt. */
  function dispatchPublish(p) {
    if (!p || p.notified_at || !isPublished(p)) return 0;
    let n = 0;
    const author = db.get('SELECT full_name FROM users WHERE id = ?', p.author_id) || {};
    const body = String(p.body || '').replace(/\s+/g, ' ').slice(0, 200);
    // Bình chọn của người có quyền đăng chính thức → báo toàn bộ người nhận; bình chọn cá nhân chỉ hiện trên bảng tin
    let officialAuthor = false;
    if (p.type === 'poll') { const au = rbac.loadUser(p.author_id); officialAuthor = !!au && canPublishOfficial(au); }
    const channel = p.channel_id ? getChannel(p.channel_id) : null;
    if (p.type === 'announcement' || p.important || p.type === 'event' || officialAuthor || channel) {
      n += notify.send(recipients(p).map((u) => u.id), {
        type: 'news',
        title: `${p.important ? '[Quan trọng] ' : ''}${channel ? `Kênh ${channel.name}, ` : ''}${TYPES[p.type]}: ${p.title}`.slice(0, 300),
        body: p.important ? `Yêu cầu xác nhận đã đọc. ${body}`.slice(0, 220) : body,
        link: `/news/${p.id}`, entity: 'news_post', entityId: p.id, actorId: p.author_id,
      });
    }
    if (p.type === 'idea') {
      const reviewers = [...new Set([...rbac.usersWithPerm(PERM.manage), ...rbac.usersWithRole('director')])];
      n += notify.send(reviewers, {
        type: 'news.idea', title: `Sáng kiến – góp ý mới của ${author.full_name || ''}: ${p.title}`, body,
        link: `/news/${p.id}`, entity: 'news_post', entityId: p.id, actorId: p.author_id,
      });
    }
    if (p.type === 'question' && p.qa_topic_id && out.extra) n += out.extra.notifyNewQuestion(p);
    db.run('UPDATE news_posts SET notified_at = ? WHERE id = ?', now(), p.id);
    return n;
  }

  const out = {
    get, postDepts, postUsers, postRoles, isManager, canPostType, canPublishOfficial, canReviewIdea, isPublished, userDeptChain,
    canView, canEdit, canComment, visibleWhere, recipients, watchers, markRead, dispatchPublish,
    getChannel, isChannelMember, channelRole, canManageChannel, chanWhere,
  };
  return out;
}

// =====================================================================================================
function buildRoutes(r, ctx) {
  const { db, rbac, audit, notify, files, auth } = ctx;
  const svc = ctx.newsService;
  const T = () => now();
  r.param('id', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  r.param('cid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  const inside = svc.inside;
  // Bình chọn, sự kiện, kênh, khối bên phải, người đã xem (inside.js) — đăng ký trước các route /:id
  inside.buildRoutes(r);
  // Duyệt bài, đã lưu, hỏi – đáp, kho tri thức, thư viện, báo cáo, trang Đơn vị, thùng rác (extra.js)
  const extra = svc.extra;
  extra.buildRoutes(r);

  const loadPost = (req) => {
    const p = svc.get(toInt(req.params.id));
    if (!p) throw notFound('Không tìm thấy bài viết');
    if (!svc.canView(req.user, p)) throw forbidden('Bạn không có quyền xem bài viết này');
    return p;
  };
  const loadEditable = (req) => {
    const p = loadPost(req);
    if (!svc.canEdit(req.user, p)) throw forbidden('Chỉ tác giả hoặc người quản lý Bảng tin được thực hiện thao tác này');
    return p;
  };
  const checkCategory = (id) => {
    if (!id) return null;
    if (!db.get('SELECT 1 FROM news_categories WHERE id = ? AND deleted_at IS NULL', id)) throw badRequest('Chuyên mục không tồn tại');
    return id;
  };
  /** Đối tượng nhận khi chọn "Chọn đối tượng": phòng (gồm phòng con), cá nhân, vai trò — cần ít nhất một. */
  const checkTargets = (data) => {
    const list = [...new Set((data.dept_ids || []).map(Number).filter(Number.isInteger))];
    const users = [...new Set((data.user_ids || []).map(Number).filter(Number.isInteger))];
    const roles = [...new Set((data.role_codes || []).map((x) => String(x).trim()).filter(Boolean))];
    if (!list.length && !users.length && !roles.length) throw badRequest('Cần chọn ít nhất một phòng, cá nhân hoặc vai trò nhận');
    const ok = list.length ? db.all(`SELECT id FROM departments WHERE deleted_at IS NULL AND id IN (${ph(list)})`, ...list).map((d) => d.id) : [];
    if (ok.length !== list.length) throw badRequest('Phòng nhận không hợp lệ');
    const okUsers = users.length ? db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND id IN (${ph(users)})`, ...users).map((u) => u.id) : [];
    if (okUsers.length !== users.length) throw badRequest('Người nhận không hợp lệ');
    const okRoles = roles.length ? db.all(`SELECT code FROM roles WHERE code IN (${ph(roles)})`, ...roles).map((x) => x.code) : [];
    if (okRoles.length !== roles.length) throw badRequest('Vai trò nhận không hợp lệ');
    return { depts: ok, users: okUsers, roles: okRoles };
  };
  const NO_TARGETS = { depts: [], users: [], roles: [] };
  const setTargets = (postId, tg) => {
    db.run('DELETE FROM news_post_depts WHERE post_id = ?', postId);
    db.run('DELETE FROM news_post_users WHERE post_id = ?', postId);
    db.run('DELETE FROM news_post_roles WHERE post_id = ?', postId);
    for (const d of tg.depts || []) db.run('INSERT OR IGNORE INTO news_post_depts (post_id, department_id) VALUES (?, ?)', postId, d);
    for (const u of tg.users || []) db.run('INSERT OR IGNORE INTO news_post_users (post_id, user_id) VALUES (?, ?)', postId, u);
    for (const x of tg.roles || []) db.run('INSERT OR IGNORE INTO news_post_roles (post_id, role_code) VALUES (?, ?)', postId, x);
  };
  const checkTopic = (id) => {
    if (!id) return null;
    if (!extra.getTopic(id)) throw badRequest('Chủ đề hỏi – đáp không tồn tại');
    return id;
  };

  // ------------------------------------------------------------ CHUYÊN MỤC
  r.get('/categories', (req, res) => {
    res.json(db.all(`SELECT c.*, (SELECT COUNT(*) FROM news_posts p WHERE p.category_id = c.id AND p.deleted_at IS NULL) AS post_count
                     FROM news_categories c WHERE c.deleted_at IS NULL ORDER BY c.sort_order, c.name`)
      .map((c) => { let ids = []; try { ids = JSON.parse(c.reviewer_ids || '[]'); } catch (_) { ids = []; } return { ...c, review_required: !!c.review_required, reviewer_ids: ids }; }));
  });
  const catSchema = {
    name: { type: 'string', required: true, max: 120, label: 'Tên chuyên mục' }, description: { type: 'string', max: 1000 },
    color: { type: 'string', max: 20, pattern: /^#[0-9a-fA-F]{3,8}$/ }, sort_order: { type: 'int' },
    review_required: { type: 'bool' }, reviewer_ids: { type: 'array', of: 'int', label: 'Người duyệt' },
  };
  const catRow = (data) => {
    const o = { ...data };
    if (o.reviewer_ids !== undefined) o.reviewer_ids = JSON.stringify([...new Set((o.reviewer_ids || []).filter((x) => x > 0))]);
    return o;
  };
  r.post('/categories', auth.requirePerm(PERM.manage), ah(async (req, res) => {
    const data = catRow(validate(req.body, catSchema));
    if (data.sort_order === undefined) data.sort_order = (db.value('SELECT COALESCE(MAX(sort_order), 0) FROM news_categories') || 0) + 1;
    const id = db.insert('news_categories', { ...data, created_by: req.user.id, created_at: T(), updated_at: T() });
    audit.log(req, 'news_category.create', 'news_category', id, `Thêm chuyên mục ${data.name}`);
    res.json({ id });
  }));
  r.put('/categories/:cid', auth.requirePerm(PERM.manage), ah(async (req, res) => {
    const c = db.get('SELECT * FROM news_categories WHERE id = ? AND deleted_at IS NULL', toInt(req.params.cid));
    if (!c) throw notFound('Không tìm thấy chuyên mục');
    const data = catRow(validate(req.body, catSchema, { partial: true }));
    db.update('news_categories', c.id, { ...data, updated_at: T() });
    audit.log(req, 'news_category.update', 'news_category', c.id, `Sửa chuyên mục ${c.name}`, data);
    res.json({ ok: true });
  }));
  r.delete('/categories/:cid', auth.requirePerm(PERM.manage), ah(async (req, res) => {
    const c = db.get('SELECT * FROM news_categories WHERE id = ? AND deleted_at IS NULL', toInt(req.params.cid));
    if (!c) throw notFound('Không tìm thấy chuyên mục');
    db.update('news_categories', c.id, { deleted_at: T() });
    audit.log(req, 'news_category.delete', 'news_category', c.id, `Xóa chuyên mục ${c.name}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ DANH SÁCH
  const SELECT_SQL = `SELECT p.*, u.full_name AS author_name, u.avatar_color AS author_color, u.title AS author_title,
      c.name AS category_name, c.color AS category_color, r.read_at, r.confirmed_at,
      (SELECT ch.name FROM news_channels ch WHERE ch.id = p.channel_id AND ch.deleted_at IS NULL) AS channel_name,
      (SELECT COUNT(*) FROM news_views vw WHERE vw.post_id = p.id AND vw.user_id <> p.author_id) AS viewer_count,
      (SELECT COUNT(*) FROM news_likes l WHERE l.post_id = p.id) AS like_count,
      EXISTS (SELECT 1 FROM news_likes l WHERE l.post_id = p.id AND l.user_id = ?) AS liked,
      EXISTS (SELECT 1 FROM news_saved sv WHERE sv.post_id = p.id AND sv.user_id = ?) AS saved,
      EXISTS (SELECT 1 FROM news_stars st WHERE st.post_id = p.id AND st.user_id = ?) AS starred,
      (SELECT COUNT(*) FROM news_stars st WHERE st.post_id = p.id) AS star_count,
      (SELECT t.name FROM news_qa_topics t WHERE t.id = p.qa_topic_id) AS topic_name,
      (SELECT COUNT(*) FROM comments cm WHERE cm.entity = 'news_post' AND cm.entity_id = p.id AND cm.deleted_at IS NULL) AS comment_count,
      (SELECT f.id FROM files f WHERE f.entity = 'news_post' AND f.entity_id = p.id AND f.deleted_at IS NULL AND f.mime LIKE 'image/%' ORDER BY f.id LIMIT 1) AS cover_file_id,
      (SELECT COUNT(*) FROM files f WHERE f.entity = 'news_post' AND f.entity_id = p.id AND f.deleted_at IS NULL) AS file_count`;
  const FROM_SQL = `FROM news_posts p LEFT JOIN users u ON u.id = p.author_id LEFT JOIN news_categories c ON c.id = p.category_id
      LEFT JOIN news_reads r ON r.post_id = p.id AND r.user_id = ?`;

  function listWhere(user, q, nowStr) {
    const where = ['p.deleted_at IS NULL']; const params = [];
    const manager = rbac.isAdmin(user) || svc.isManager(user);
    const st = String(q.status || '');
    // Bài trong kênh riêng chưa phát hành: chỉ tác giả (kể cả quản trị không xem được)
    const chanDraft = () => { where.push('(p.channel_id IS NULL OR p.author_id = ?)'); params.push(user.id); };
    if (st === 'draft') {
      where.push(`p.status = 'draft'`);
      if (!rbac.isAdmin(user)) { where.push('p.author_id = ?'); params.push(user.id); } else chanDraft();
    } else if (st === 'scheduled') {
      where.push(`p.status = 'published' AND p.publish_at > ?`); params.push(nowStr);
      if (!manager) { where.push('p.author_id = ?'); params.push(user.id); } else chanDraft();
    } else if (st === 'review') {
      where.push(`p.status = 'review' AND p.author_id = ?`); params.push(user.id);
    } else if (st === 'hidden') {
      where.push(`p.status = 'hidden'`);
      if (!manager) { where.push('p.author_id = ?'); params.push(user.id); } else chanDraft();
    } else {
      const v = svc.visibleWhere(user, nowStr);
      where.push(v.where); params.push(...v.params);
    }
    const types = q.type && TYPES[q.type] ? [String(q.type)] : (TAB_TYPES[q.tab] || null);
    if (types) { where.push(`p.type IN (${ph(types)})`); params.push(...types); }
    if (q.category_id) { where.push('p.category_id = ?'); params.push(toInt(q.category_id)); }
    if (q.channel_id) { where.push('p.channel_id = ?'); params.push(toInt(q.channel_id)); }
    if (q.mine === '1') { where.push('p.author_id = ?'); params.push(user.id); }
    if (q.important === '1') where.push('p.important = 1');
    if (q.unread === '1') { where.push('r.read_at IS NULL AND p.author_id <> ?'); params.push(user.id); }
    if (q.unconfirmed === '1') { where.push('p.important = 1 AND r.confirmed_at IS NULL AND p.author_id <> ?'); params.push(user.id); }
    if (q.idea_status && IDEA_STATUS[q.idea_status]) { where.push('p.idea_status = ?'); params.push(String(q.idea_status)); }
    if (q.saved === '1') { where.push('EXISTS (SELECT 1 FROM news_saved sv2 WHERE sv2.post_id = p.id AND sv2.user_id = ?)'); params.push(user.id); }
    if (q.starred === '1') { where.push('EXISTS (SELECT 1 FROM news_stars st2 WHERE st2.post_id = p.id AND st2.user_id = ?)'); params.push(user.id); }
    if (q.following === '1') { where.push(`EXISTS (SELECT 1 FROM news_follows fo WHERE fo.target_type = 'post' AND fo.target_id = p.id AND fo.user_id = ?)`); params.push(user.id); }
    if (q.topic_id) { where.push('p.qa_topic_id = ?'); params.push(toInt(q.topic_id)); }
    if (q.bounty === '1') where.push('p.bounty > 0');
    if (q.resolved === '1') where.push('p.resolved = 1');
    if (q.resolved === '0') where.push('p.resolved = 0');
    return { where: where.join(' AND '), params };
  }
  const decorate = (p, nowStr) => {
    p.excerpt = String(p.body || '').slice(0, 320);
    delete p.body;
    p.scheduled = p.status === 'published' && !!p.publish_at && p.publish_at > nowStr;
    p.liked = !!p.liked; p.saved = !!p.saved; p.starred = !!p.starred;
    return p;
  };

  r.get('/', (req, res) => {
    const nowStr = T();
    const { page, size, offset } = paging(req.query, 15, 100);
    const { where, params } = listWhere(req.user, req.query, nowStr);
    const order = 'ORDER BY p.pinned DESC, COALESCE(p.publish_at, p.created_at) DESC, p.id DESC';
    const pre = [req.user.id, req.user.id, req.user.id, req.user.id];
    let rows; let total;
    const q = String(req.query.q || '').trim();
    if (q) {
      const nq = unaccent(q);
      const all = db.all(`SELECT p.id, p.title, p.body ${FROM_SQL} WHERE ${where} ${order} LIMIT 5000`, req.user.id, ...params)
        .filter((p) => unaccent(`${p.title} ${p.body || ''}`).includes(nq)).map((p) => p.id);
      total = all.length;
      const ids = all.slice(offset, offset + size);
      rows = ids.length ? db.all(`${SELECT_SQL} ${FROM_SQL} WHERE p.id IN (${ph(ids)}) ${order}`, ...pre, ...ids) : [];
    } else {
      total = db.value(`SELECT COUNT(*) ${FROM_SQL} WHERE ${where}`, req.user.id, ...params);
      rows = db.all(`${SELECT_SQL} ${FROM_SQL} WHERE ${where} ${order} LIMIT ? OFFSET ?`, ...pre, ...params, size, offset);
    }
    rows.forEach((p) => {
      decorate(p, nowStr);
      p.unread = !p.read_at && p.author_id !== req.user.id;
      if (p.type === 'poll') p.poll = inside.pollView(p, req.user, { brief: true });
      if (p.type === 'event') p.event = inside.eventView(p, req.user, { brief: true });
    });
    res.json({ items: rows, total, page, size });
  });

  /** Số bài chưa đọc theo thẻ + số thông báo quan trọng chưa xác nhận. */
  r.get('/counts', (req, res) => {
    const nowStr = T();
    const out = {};
    for (const tab of Object.keys(TAB_TYPES)) {
      const { where, params } = listWhere(req.user, { tab, unread: '1' }, nowStr);
      out[tab] = db.value(`SELECT COUNT(*) ${FROM_SQL} WHERE ${where}`, req.user.id, ...params);
    }
    const u = listWhere(req.user, { unconfirmed: '1' }, nowStr);
    out.unconfirmed = db.value(`SELECT COUNT(*) ${FROM_SQL} WHERE ${u.where}`, req.user.id, ...u.params);
    res.json(out);
  });

  /** Đánh dấu đã đọc tất cả bài (theo thẻ) — không thay cho "Xác nhận đã đọc" bài quan trọng. */
  r.post('/read-all', ah(async (req, res) => {
    const { where, params } = listWhere(req.user, { tab: req.body.tab, unread: '1' }, T());
    const ids = db.all(`SELECT p.id ${FROM_SQL} WHERE ${where}`, req.user.id, ...params).map((x) => x.id);
    db.tx(() => ids.forEach((id) => svc.markRead(id, req.user.id)));
    res.json({ ok: true, count: ids.length });
  }));

  // ------------------------------------------------------------ TẠO / SỬA
  const postSchema = {
    type: { type: 'enum', values: Object.keys(TYPES), required: true, label: 'Loại bài' },
    title: { type: 'string', required: true, max: 300, label: 'Tiêu đề' },
    body: { type: 'string', max: 50000, label: 'Nội dung' },
    category_id: { type: 'int' },
    audience: { type: 'enum', values: ['all', 'depts'], label: 'Đối tượng nhận' },
    dept_ids: { type: 'array', of: 'int' }, user_ids: { type: 'array', of: 'int' }, role_codes: { type: 'array' },
    pinned: { type: 'bool' }, important: { type: 'bool' }, allow_comments: { type: 'bool' },
    status: { type: 'enum', values: ['draft', 'published', 'hidden'], label: 'Trạng thái' },
    qa_topic_id: { type: 'int', label: 'Chủ đề' }, bounty: { type: 'int', min: 0, max: 100000, label: 'Điểm thưởng treo' },
    publish_at: { type: 'datetime', label: 'Thời điểm đăng' },
    file_ids: { type: 'array', of: 'int' },
    channel_id: { type: 'int', label: 'Kênh' },
  };
  /** Kênh đích khi đăng/chuyển bài: phải tồn tại và người dùng là thành viên. */
  const checkChannel = (user, id) => {
    if (!id) return null;
    const ch = svc.getChannel(id);
    if (!ch) throw badRequest('Kênh không tồn tại');
    if (!svc.isChannelMember(ch.id, user.id)) throw forbidden('Bạn không phải thành viên kênh này');
    return ch;
  };

  r.post('/', ah(async (req, res) => {
    const data = validate(req.body, postSchema);
    const user = req.user;
    const channel = checkChannel(user, data.channel_id);
    if (!svc.canPostType(user, data.type, channel)) {
      throw forbidden(channel ? `Bạn không được đăng ${TYPES[data.type].toLowerCase()} trong kênh này` : `Bạn không có quyền đăng ${TYPES[data.type].toLowerCase()}`);
    }
    const official = svc.canPublishOfficial(user);
    const nowStr = T();
    const poll = data.type === 'poll' ? inside.normPoll(req.body.poll, { nowStr }) : null;
    const event = data.type === 'event' ? inside.normEvent(req.body.event, { nowStr }) : null;
    const status = data.status === 'draft' ? 'draft' : 'published';
    let publishAt = data.publish_at || null;
    if (status === 'published' && (!publishAt || publishAt < nowStr)) publishAt = nowStr;
    const audience = !channel && data.audience === 'depts' ? 'depts' : 'all';
    const targets = audience === 'depts' ? checkTargets(data) : NO_TARGETS;
    const depts = targets.depts;
    const topicId = data.type === 'question' ? checkTopic(data.qa_topic_id) : null;
    const bounty = data.type === 'question' ? (data.bounty || 0) : 0;
    if (bounty) {
      const pts = extra.points();
      if (bounty > pts.max_bounty) throw badRequest(`Điểm thưởng treo tối đa ${pts.max_bounty} điểm`);
      const bal = extra.balance(user.id);
      if (bounty > bal) throw badRequest(`Bạn chỉ còn ${bal} điểm thưởng, không đủ để treo ${bounty} điểm`);
    }
    const review = status === 'published' && extra.needsReview(user, { channel_id: channel ? channel.id : null, category_id: data.category_id || null });
    const id = db.tx(() => {
      const pid = db.insert('news_posts', {
        type: data.type, category_id: checkCategory(data.category_id), title: data.title, body: data.body || null,
        audience, pinned: official && data.pinned ? 1 : 0,
        important: official && data.important && IMPORTANT_TYPES.includes(data.type) ? 1 : 0,
        allow_comments: data.type === 'question' ? 1 : (data.allow_comments === 0 ? 0 : 1),
        status, publish_at: publishAt, author_id: user.id, channel_id: channel ? channel.id : null,
        idea_status: data.type === 'idea' ? 'new' : null, qa_topic_id: topicId, bounty,
        created_by: user.id, created_at: nowStr, updated_by: user.id, updated_at: nowStr,
      });
      setTargets(pid, targets);
      if (bounty) extra.ledger(user.id, -bounty, 'bounty_hold', pid, `Treo điểm thưởng cho câu hỏi: ${data.title}`.slice(0, 300));
      if (data.type === 'question') extra.setFollow('post', pid, user.id, true);
      if (poll) inside.savePoll(pid, poll, user);
      if (event) inside.saveEvent(pid, event, user);
      if (data.file_ids && data.file_ids.length) files.attach(user, data.file_ids, 'news_post', pid);
      svc.markRead(pid, user.id);
      if (data.type === 'idea') db.insert('news_idea_history', { post_id: pid, user_id: user.id, from_status: null, to_status: 'new', note: 'Gửi sáng kiến – góp ý', created_at: nowStr });
      return pid;
    });
    let p = svc.get(id);
    if (review) { extra.submitForReview(p, user); p = svc.get(id); } else if (status === 'published') svc.dispatchPublish(p);
    audit.log(req, 'news.create', 'news_post', id, `${status === 'draft' ? 'Lưu nháp' : review ? 'Gửi duyệt' : 'Đăng'} ${TYPES[data.type].toLowerCase()}: ${data.title}`,
      { type: data.type, audience, depts, user_ids: targets.users, role_codes: targets.roles, channel_id: channel ? channel.id : undefined, important: p.important, publish_at: publishAt, bounty: bounty || undefined, poll: poll || undefined, event: event || undefined });
    res.json({ id, status: p.status, review: !!review, scheduled: !review && status === 'published' && publishAt > nowStr });
  }));

  r.get('/:id', (req, res) => {
    const p0 = loadPost(req);
    const user = req.user;
    const nowStr = T();
    const published = svc.isPublished(p0, nowStr);
    if (published) {
      svc.markRead(p0.id, user.id);
      inside.recordView(p0.id, user.id);
      db.run('UPDATE news_posts SET view_count = view_count + 1 WHERE id = ?', p0.id);
    }
    const p = db.get(`${SELECT_SQL} ${FROM_SQL} WHERE p.id = ?`, user.id, user.id, user.id, user.id, p0.id);
    p.liked = !!p.liked; p.saved = !!p.saved; p.starred = !!p.starred;
    if (p.type === 'poll') p.poll = inside.pollView(p0, user);
    if (p.type === 'event') p.event = inside.eventView(p0, user);
    if (p.channel_id) {
      const ch = svc.getChannel(p.channel_id);
      p.channel = ch ? { id: ch.id, name: ch.name, color: ch.color } : null;
    }
    p.scheduled = p.status === 'published' && !!p.publish_at && p.publish_at > nowStr;
    p.dept_ids = svc.postDepts(p.id);
    p.dept_names = p.dept_ids.length
      ? db.all(`SELECT name FROM departments WHERE id IN (${ph(p.dept_ids)}) ORDER BY sort_order, name`, ...p.dept_ids).map((d) => d.name) : [];
    p.user_ids = svc.postUsers(p.id);
    p.user_names = p.user_ids.length ? db.all(`SELECT full_name FROM users WHERE id IN (${ph(p.user_ids)}) ORDER BY full_name`, ...p.user_ids).map((u) => u.full_name) : [];
    p.role_codes = svc.postRoles(p.id);
    p.role_names = p.role_codes.length ? db.all(`SELECT name FROM roles WHERE code IN (${ph(p.role_codes)})`, ...p.role_codes).map((x) => x.name) : [];
    const rcfg = extra.reviewConfig(p0);
    p.review = rcfg.required ? { required: true, source: rcfg.source, name: rcfg.name } : { required: false };
    p.reviewed_by_name = p.reviewed_by ? db.value('SELECT full_name FROM users WHERE id = ?', p.reviewed_by) : null;
    p.following = p.type === 'question' ? extra.isFollowing('post', p.id, user.id) : false;
    p.follower_count = p.type === 'question' ? extra.followers('post', p.id).length : 0;
    if (p.type === 'question' && p.qa_topic_id) {
      const tp = extra.getTopic(p.qa_topic_id);
      p.topic = tp ? { id: tp.id, name: tp.name, expert_ids: extra.topicExperts(tp), following: extra.isFollowing('topic', tp.id, user.id) } : null;
    }
    p.bounty_awarded_name = p.bounty_awarded_to ? db.value('SELECT full_name FROM users WHERE id = ?', p.bounty_awarded_to) : null;
    const kba = p.kb_article_id ? extra.getKb(p.kb_article_id) : null;
    p.kb_article = kba ? { id: kba.id, title: kba.title, status: kba.status } : null;
    p.files = files.listFor('news_post', p.id);
    p.idea_history = p.type === 'idea'
      ? db.all(`SELECT h.*, u.full_name AS user_name FROM news_idea_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.post_id = ? ORDER BY h.id DESC`, p.id) : [];
    p.idea_decided_by_name = p.idea_decided_by ? db.value('SELECT full_name FROM users WHERE id = ?', p.idea_decided_by) : null;
    p.accepted_comment = p.accepted_comment_id
      ? db.get(`SELECT c.id, c.body, c.created_at, c.user_id, u.full_name AS user_name, u.avatar_color FROM comments c JOIN users u ON u.id = c.user_id
                WHERE c.id = ? AND c.deleted_at IS NULL`, p.accepted_comment_id) || null : null;
    const canEdit = svc.canEdit(user, p0);
    p.perm = {
      edit: canEdit, delete: canEdit, stats: canEdit, viewers: canEdit,
      pin: canEdit && svc.canPublishOfficial(user),
      comment: svc.canComment(user, p0),
      like: published,
      confirm: published && !!p.important && p.author_id !== user.id,
      accept: p.type === 'question' && canEdit,
      review: p.type === 'idea' && svc.canReviewIdea(user),
      review_post: p0.status === 'review' && extra.isReviewerOf(user, p0),
      save: true,
      star: published,
      to_kb: p.type === 'question' && published && (canEdit || !!(p.topic && p.topic.expert_ids.includes(user.id)) || extra.isKbManager(user)),
      export: (p.type === 'poll' || p.type === 'event') && (canEdit || rbac.can(user, PERM.report) || svc.isManager(user)),
    };
    if (canEdit && published) {
      const rec = svc.recipients(p0);
      const ids = rec.map((u) => u.id);
      const reads = ids.length
        ? db.all(`SELECT user_id, read_at, confirmed_at FROM news_reads WHERE post_id = ? AND user_id IN (${ph(ids)})`, p.id, ...ids) : [];
      p.read_stats = { total: rec.length, read: reads.filter((x) => x.read_at).length, confirmed: reads.filter((x) => x.confirmed_at).length };
    }
    res.json(p);
  });

  r.put('/:id', ah(async (req, res) => {
    const p = loadEditable(req);
    const user = req.user;
    const data = validate(req.body, postSchema, { partial: true });
    const official = svc.canPublishOfficial(user);
    const nowStr = T();
    const upd = { updated_by: user.id, updated_at: nowStr };
    if (data.title !== undefined) upd.title = data.title;
    if (data.body !== undefined) upd.body = data.body || null;
    if (data.category_id !== undefined) upd.category_id = checkCategory(data.category_id);
    if (data.pinned !== undefined && official) upd.pinned = data.pinned ? 1 : 0;
    if (data.important !== undefined && official) upd.important = data.important && IMPORTANT_TYPES.includes(p.type) ? 1 : 0;
    if (data.allow_comments !== undefined && p.type !== 'question') upd.allow_comments = data.allow_comments ? 1 : 0;
    let depts = null;
    if (data.qa_topic_id !== undefined && p.type === 'question') upd.qa_topic_id = checkTopic(data.qa_topic_id);
    // Chuyển kênh: chỉ chuyển vào kênh mình là thành viên; null = đưa ra bảng tin chung (cần quyền đăng loại bài đó)
    let channel = p.channel_id ? svc.getChannel(p.channel_id) : null;
    if (data.channel_id !== undefined && (data.channel_id || null) !== (p.channel_id || null)) {
      channel = checkChannel(user, data.channel_id);
      if (!svc.canPostType(user, p.type, channel)) throw forbidden('Bạn không được chuyển bài này sang nơi đăng đã chọn');
      upd.channel_id = channel ? channel.id : null;
    }
    if (channel) {
      if (data.audience !== undefined || upd.channel_id) { upd.audience = 'all'; depts = NO_TARGETS; }
    } else if (data.audience !== undefined) {
      upd.audience = data.audience === 'depts' ? 'depts' : 'all';
      depts = upd.audience === 'depts' ? checkTargets(data) : NO_TARGETS;
    } else if ((data.dept_ids !== undefined || data.user_ids !== undefined || data.role_codes !== undefined) && p.audience === 'depts') {
      depts = checkTargets({
        dept_ids: data.dept_ids !== undefined ? data.dept_ids : svc.postDepts(p.id), user_ids: data.user_ids !== undefined ? data.user_ids : svc.postUsers(p.id),
        role_codes: data.role_codes !== undefined ? data.role_codes : svc.postRoles(p.id),
      });
    }
    if (data.status !== undefined) upd.status = data.status;
    // Bài đang chờ duyệt: tác giả sửa vẫn giữ trạng thái chờ duyệt (không tự đăng)
    if (p.status === 'review' && upd.status === 'published') delete upd.status;
    if (data.publish_at !== undefined) upd.publish_at = data.publish_at;
    const status = upd.status || p.status;
    if (status === 'published') {
      const pa = upd.publish_at !== undefined ? upd.publish_at : p.publish_at;
      // Đăng (lại) mà chưa phát hành: không có giờ hoặc giờ đã qua → đăng ngay
      if (!pa || (!p.notified_at && pa < nowStr)) upd.publish_at = nowStr;
    }
    let poll = null; let event = null;
    const body = req.body || {};
    if (p.type === 'poll' && body.poll !== undefined) {
      const ex = inside.getPoll(p.id);
      poll = inside.normPoll(body.poll, { existing: ex, hasVotes: !!ex && inside.pollVoteCount(p.id) > 0, nowStr });
    }
    if (p.type === 'event' && body.event !== undefined) event = inside.normEvent(body.event, { existing: inside.getEvent(p.id), nowStr });
    let evRes = null;
    const reviewNow = (upd.status || p.status) === 'published' && p.status !== 'published' && p.status !== 'review' && !p.notified_at
      && extra.needsReview(user, { ...p, ...upd });
    db.tx(() => {
      db.update('news_posts', p.id, upd);
      if (depts) setTargets(p.id, depts);
      if (poll) inside.savePoll(p.id, poll, user);
      if (event) evRes = inside.saveEvent(p.id, event, user);
      if (data.file_ids && data.file_ids.length) files.attach(user, data.file_ids, 'news_post', p.id);
    });
    let after = svc.get(p.id);
    if (reviewNow) { extra.submitForReview(after, user); after = svc.get(p.id); } else if (after.status === 'published') svc.dispatchPublish(after);
    if (evRes && evRes.moved && svc.isPublished(after)) inside.notifyEventChanged(after, user);
    audit.log(req, 'news.update', 'news_post', p.id, `${reviewNow ? 'Sửa và gửi duyệt' : 'Sửa'} bài: ${after.title}`,
      { ...upd, targets: depts || undefined, poll: poll || undefined, event: event || undefined });
    res.json({ ok: true, status: after.status, review: reviewNow });
  }));

  r.delete('/:id', ah(async (req, res) => {
    const p = loadEditable(req);
    db.tx(() => {
      db.update('news_posts', p.id, { deleted_at: T(), deleted_by: req.user.id, updated_by: req.user.id, updated_at: T() });
      extra.refundBounty(p, req.user.id);
    });
    audit.log(req, 'news.delete', 'news_post', p.id, `Xóa bài (vào thùng rác 30 ngày): ${p.title}`);
    res.json({ ok: true, trash_days: 30 });
  }));

  // Đăng / ẩn / chuyển về nháp
  r.post('/:id/status', ah(async (req, res) => {
    const p = loadEditable(req);
    const { status } = validate(req.body, { status: { type: 'enum', values: ['draft', 'published', 'hidden'], required: true, label: 'Trạng thái' } });
    const nowStr = T();
    if (p.status === 'review' && status === 'published') throw badRequest('Bài đang chờ duyệt, người duyệt sẽ đăng khi duyệt');
    const upd = { status, updated_by: req.user.id, updated_at: nowStr };
    if (status === 'published' && (!p.publish_at || (!p.notified_at && p.publish_at < nowStr))) upd.publish_at = nowStr;
    const reviewNow = status === 'published' && !p.notified_at && extra.needsReview(req.user, p);
    if (reviewNow) delete upd.status;
    db.update('news_posts', p.id, upd);
    if (reviewNow) extra.submitForReview(svc.get(p.id), req.user);
    else if (status === 'published') svc.dispatchPublish(svc.get(p.id));
    const label = reviewNow ? 'Gửi duyệt' : { draft: 'Chuyển về nháp', published: 'Đăng', hidden: 'Ẩn' }[status];
    audit.log(req, reviewNow ? 'news.submit_review' : `news.${status}`, 'news_post', p.id, `${label} bài: ${p.title}`);
    res.json({ ok: true, review: reviewNow });
  }));

  r.post('/:id/pin', ah(async (req, res) => {
    const p = loadEditable(req);
    if (!svc.canPublishOfficial(req.user)) throw forbidden('Bạn không có quyền ghim bài');
    const pinned = req.body.pinned ? 1 : 0;
    db.update('news_posts', p.id, { pinned, updated_by: req.user.id, updated_at: T() });
    audit.log(req, pinned ? 'news.pin' : 'news.unpin', 'news_post', p.id, `${pinned ? 'Ghim' : 'Bỏ ghim'} bài: ${p.title}`);
    res.json({ ok: true, pinned });
  }));

  // ------------------------------------------------------------ THÍCH
  r.post('/:id/like', ah(async (req, res) => {
    const p = loadPost(req);
    if (!svc.isPublished(p)) throw badRequest('Bài viết chưa được đăng');
    const had = db.get('SELECT 1 FROM news_likes WHERE post_id = ? AND user_id = ?', p.id, req.user.id);
    if (had) db.run('DELETE FROM news_likes WHERE post_id = ? AND user_id = ?', p.id, req.user.id);
    else db.run('INSERT INTO news_likes (post_id, user_id, created_at) VALUES (?, ?, ?)', p.id, req.user.id, T());
    audit.log(req, had ? 'news.unlike' : 'news.like', 'news_post', p.id, `${had ? 'Bỏ thích' : 'Thích'} bài: ${p.title}`);
    res.json({ liked: !had, like_count: db.value('SELECT COUNT(*) FROM news_likes WHERE post_id = ?', p.id) });
  }));
  r.get('/:id/likes', (req, res) => {
    const p = loadPost(req);
    res.json(db.all(`SELECT l.user_id, l.created_at, u.full_name, u.avatar_color, u.title, d.name AS department_name
                     FROM news_likes l JOIN users u ON u.id = l.user_id LEFT JOIN departments d ON d.id = u.department_id
                     WHERE l.post_id = ? ORDER BY l.created_at DESC`, p.id));
  });

  // ------------------------------------------------------------ ĐÃ ĐỌC / XÁC NHẬN
  r.post('/:id/confirm', ah(async (req, res) => {
    const p = loadPost(req);
    if (!svc.isPublished(p)) throw badRequest('Bài viết chưa được đăng');
    if (!p.important) throw badRequest('Bài viết không yêu cầu xác nhận đã đọc');
    svc.markRead(p.id, req.user.id, { confirm: true });
    audit.log(req, 'news.confirm', 'news_post', p.id, `Xác nhận đã đọc: ${p.title}`);
    res.json({ ok: true, confirmed_at: db.value('SELECT confirmed_at FROM news_reads WHERE post_id = ? AND user_id = ?', p.id, req.user.id) });
  }));

  r.get('/:id/reads', (req, res) => {
    const p = loadEditable(req);
    const rec = svc.recipients(p);
    const ids = rec.map((u) => u.id);
    const map = new Map((ids.length
      ? db.all(`SELECT user_id, read_at, confirmed_at FROM news_reads WHERE post_id = ? AND user_id IN (${ph(ids)})`, p.id, ...ids) : [])
      .map((x) => [x.user_id, x]));
    const items = rec.map((u) => ({ ...u, read_at: (map.get(u.id) || {}).read_at || null, confirmed_at: (map.get(u.id) || {}).confirmed_at || null }));
    res.json({
      important: !!p.important, total: items.length,
      read: items.filter((x) => x.read_at).length, confirmed: items.filter((x) => x.confirmed_at).length, items,
    });
  });

  r.post('/:id/remind', ah(async (req, res) => {
    const p = loadEditable(req);
    if (!svc.isPublished(p)) throw badRequest('Bài viết chưa được đăng');
    const rec = svc.recipients(p);
    const done = new Set(db.all(`SELECT user_id FROM news_reads WHERE post_id = ? AND ${p.important ? 'confirmed_at' : 'read_at'} IS NOT NULL`, p.id).map((x) => x.user_id));
    const targets = rec.map((u) => u.id).filter((id) => !done.has(id));
    const n = notify.send(targets, {
      type: 'news.remind', title: `Nhắc ${p.important ? 'xác nhận đã đọc' : 'đọc'}: ${p.title}`,
      body: p.important ? 'Đề nghị đọc và bấm "Xác nhận đã đọc".' : null,
      link: `/news/${p.id}`, entity: 'news_post', entityId: p.id, actorId: req.user.id,
    });
    audit.log(req, 'news.remind', 'news_post', p.id, `Nhắc ${n} người ${p.important ? 'xác nhận' : 'đọc'}: ${p.title}`);
    res.json({ ok: true, count: n });
  }));

  // ------------------------------------------------------------ HỎI – ĐÁP
  r.post('/:id/accept', ah(async (req, res) => {
    const p = loadEditable(req);
    if (p.type !== 'question') throw badRequest('Chỉ áp dụng cho câu hỏi trên diễn đàn');
    const cid = req.body.comment_id === null || req.body.comment_id === undefined || req.body.comment_id === '' ? null : toInt(req.body.comment_id);
    if (cid === null) {
      db.tx(() => {
        db.update('news_posts', p.id, { accepted_comment_id: null, accepted_at: null, resolved: 0, resolved_at: null, updated_at: T() });
        extra.settleBounty(p, null);
      });
      audit.log(req, 'news.unaccept', 'news_post', p.id, `Bỏ chọn câu trả lời: ${p.title}`);
      return res.json({ ok: true });
    }
    const c = db.get(`SELECT * FROM comments WHERE id = ? AND entity = 'news_post' AND entity_id = ? AND deleted_at IS NULL`, cid, p.id);
    if (!c) throw badRequest('Câu trả lời không thuộc câu hỏi này');
    db.tx(() => {
      db.update('news_posts', p.id, { accepted_comment_id: c.id, accepted_at: T(), resolved: 1, resolved_at: T(), updated_at: T() });
      extra.settleBounty(p, c.user_id);
    });
    const after = svc.get(p.id);
    notify.send([c.user_id], {
      type: 'news.accepted', title: `Câu trả lời của bạn được chấp nhận: ${p.title}`,
      body: `${after.bounty && after.bounty_awarded_to === c.user_id ? `Bạn nhận ${after.bounty} điểm thưởng. ` : ''}${String(c.body || '').slice(0, 200)}`,
      link: `/news/${p.id}`, entity: 'news_post', entityId: p.id, actorId: req.user.id,
    });
    audit.log(req, 'news.accept', 'news_post', p.id, `Chấp nhận câu trả lời #${c.id}: ${p.title}`);
    res.json({ ok: true });
  }));
  r.post('/:id/resolve', ah(async (req, res) => {
    const p = loadEditable(req);
    if (p.type !== 'question') throw badRequest('Chỉ áp dụng cho câu hỏi trên diễn đàn');
    const resolved = req.body.resolved ? 1 : 0;
    db.update('news_posts', p.id, { resolved, resolved_at: resolved ? T() : null, updated_at: T() });
    audit.log(req, resolved ? 'news.resolve' : 'news.unresolve', 'news_post', p.id, `${resolved ? 'Đánh dấu đã giải đáp' : 'Mở lại câu hỏi'}: ${p.title}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ SÁNG KIẾN – GÓP Ý
  r.post('/:id/idea-status', ah(async (req, res) => {
    const p = loadPost(req);
    if (p.type !== 'idea') throw badRequest('Bài viết không phải sáng kiến – góp ý');
    if (!svc.canReviewIdea(req.user)) throw forbidden('Chỉ Ban Giám đốc hoặc người quản lý Bảng tin được xét sáng kiến');
    const data = validate(req.body, {
      status: { type: 'enum', values: Object.keys(IDEA_STATUS), required: true, label: 'Trạng thái' },
      note: { type: 'string', max: 5000, label: 'Ý kiến' }, effect: { type: 'string', max: 5000, label: 'Hiệu quả' },
      applied_at: { type: 'date', label: 'Ngày áp dụng' },
    });
    const nowStr = T();
    const upd = { idea_status: data.status, idea_decided_by: req.user.id, idea_decided_at: nowStr, updated_at: nowStr };
    if (data.note !== undefined) upd.idea_note = data.note || null;
    if (data.effect !== undefined) upd.idea_effect = data.effect || null;
    if (data.status === 'applied') {
      upd.applied_at = data.applied_at ? `${data.applied_at} ${nowStr.slice(11)}` : (p.idea_status === 'applied' && p.applied_at ? p.applied_at : nowStr);
    } else upd.applied_at = null;
    db.tx(() => {
      db.update('news_posts', p.id, upd);
      db.insert('news_idea_history', {
        post_id: p.id, user_id: req.user.id, from_status: p.idea_status, to_status: data.status,
        note: [data.note, data.effect ? `Hiệu quả: ${data.effect}` : null].filter(Boolean).join('\n') || null, created_at: nowStr,
      });
    });
    if (p.idea_status !== data.status) {
      notify.send([p.author_id], {
        type: 'news.idea_status', title: `Sáng kiến "${p.title}": ${IDEA_STATUS[data.status]}`,
        body: data.note || data.effect || null, link: `/news/${p.id}`, entity: 'news_post', entityId: p.id, actorId: req.user.id,
      });
    }
    audit.log(req, 'news.idea_status', 'news_post', p.id, `Sáng kiến "${p.title}": ${IDEA_STATUS[p.idea_status] || '—'} → ${IDEA_STATUS[data.status]}`, data);
    res.json({ ok: true });
  }));

}

module.exports.appliedIdeas = appliedIdeas;
