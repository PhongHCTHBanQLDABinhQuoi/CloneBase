'use strict';
/**
 * Mở rộng module BẢNG TIN (đợt 3):
 *  - Duyệt bài trước khi đăng theo chuyên mục / kênh (người duyệt, hàng chờ duyệt, duyệt hoặc trả lại kèm ý kiến).
 *  - Bài đã lưu (đánh dấu), đánh dấu sao, theo dõi câu hỏi / chủ đề.
 *  - Hỏi – đáp nâng cấp: chủ đề có chuyên gia, bình chọn câu trả lời, treo điểm thưởng nội bộ, "Đánh dấu tri thức".
 *  - Kho tri thức: bài tri thức (chuyên mục, nhãn, phiên bản, người theo dõi, đính kèm) và Thư viện tài liệu
 *    (PDF, Word, Excel, PowerPoint; ảnh bìa, loại, mô tả, lượt tải; tìm trong nội dung tệp).
 *  - Bảng xếp hạng đóng góp theo tháng, năm.
 *  - Báo cáo tương tác (lượt xem, thích, bình luận theo bài, chuyên mục, thời gian; bài nổi bật), xuất Excel;
 *    xuất kết quả bình chọn và danh sách đăng ký sự kiện.
 *  - Trang Đơn vị: Thư của lãnh đạo, Giá trị cốt lõi, Nguyên tắc làm việc, Giới thiệu đơn vị (soạn có định dạng).
 *  - Thùng rác 30 ngày cho bài viết, bài tri thức, tài liệu thư viện (khôi phục, xóa vĩnh viễn, tự dọn).
 */
const fs = require('fs');
const path = require('path');
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today, unaccent, paging } = require('../../core/http');
const { buildXlsx, readXlsx } = require('../../lib/xlsx');
const { readZip } = require('../../lib/zip');
const { docxText } = require('../../lib/docx-template');
const { sanitizeHtml, htmlToText, decodeEntities } = require('../drive/html-sanitize');

const TRASH_DAYS = 30;
const PAGE_KEYS = {
  leader_letter: 'Thư của lãnh đạo', core_values: 'Giá trị cốt lõi', principles: 'Nguyên tắc làm việc', about: 'Giới thiệu đơn vị',
};
const LIB_EXT = { '.pdf': 'PDF', '.doc': 'Word', '.docx': 'Word', '.xls': 'Excel', '.xlsx': 'Excel', '.ppt': 'PowerPoint', '.pptx': 'PowerPoint' };
const LIB_TYPES_DEF = ['Văn bản pháp luật', 'Quy chế, quy định nội bộ', 'Biểu mẫu', 'Hướng dẫn nghiệp vụ', 'Tài liệu tập huấn', 'Báo cáo', 'Khác'];
const POINT_DEF = { initial: 100, accepted: 10, vote: 2, kb: 15, max_bounty: 50 };
const ph = (arr) => arr.map(() => '?').join(',');
const uniqInts = (a) => [...new Set((Array.isArray(a) ? a : []).map(Number).filter((x) => Number.isInteger(x) && x > 0))];
const parseIds = (s) => { try { return uniqInts(JSON.parse(s || '[]')); } catch (_) { return []; } };
const extOf = (name) => { const i = String(name || '').lastIndexOf('.'); return i > 0 ? String(name).slice(i).toLowerCase() : ''; };
const normTags = (v) => {
  const list = (Array.isArray(v) ? v : String(v || '').split(/[,;]/)).map((s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase()).filter(Boolean);
  return [...new Set(list.map((s) => s.slice(0, 40)))].slice(0, 15);
};
const tagStr = (tags) => (tags.length ? `,${tags.join(',')},` : null);
const tagList = (s) => String(s || '').split(',').filter(Boolean);
const fmtVN = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');

/** Nội dung mặc định trang Đơn vị (HCTH cập nhật lại cho phù hợp). */
const PAGE_SEED = {
  about: `<h2>Ban Quản lý dự án đầu tư xây dựng phường Bình Quới</h2>
<p>Đơn vị sự nghiệp công lập trực thuộc Ủy ban nhân dân phường Bình Quới, Thành phố Hồ Chí Minh; có tư cách pháp nhân, con dấu và tài khoản riêng; hoạt động theo cơ chế tự chủ tài chính.</p>
<h3>Chức năng</h3>
<p>Thực hiện chức năng, nhiệm vụ của chủ đầu tư và trực tiếp tổ chức quản lý thực hiện các dự án sử dụng vốn đầu tư công, vốn nhà nước ngoài đầu tư công hoặc vốn khác được giao; cung ứng dịch vụ sự nghiệp công thuộc lĩnh vực xây dựng, phát triển quỹ đất, bồi thường và giải phóng mặt bằng; tư vấn quản lý dự án theo hợp đồng.</p>
<h3>Cơ cấu tổ chức</h3>
<ul><li>Ban Giám đốc: Giám đốc và các Phó Giám đốc.</li><li>Phòng Hành chính - Tổng hợp.</li><li>Phòng Kế hoạch - Tài chính.</li><li>Phòng Quản lý công trình xây dựng.</li><li>Phòng Bồi thường và Phát triển quỹ đất.</li></ul>
<h3>Thông tin liên hệ</h3>
<p>Địa chỉ: Cạnh Lô G, Cư xá Thanh Đa, phường Bình Quới, Thành phố Hồ Chí Minh.<br>Điện thoại: 028 222222 55.<br>Thư điện tử: <a href="mailto:bqlda.binhquoi@tphcm.gov.vn">bqlda.binhquoi@tphcm.gov.vn</a></p>`,
  principles: `<p>Theo Quy chế làm việc của Ban Quản lý dự án, mọi viên chức, người lao động thực hiện các nguyên tắc sau:</p>
<ol><li>Chịu sự chỉ đạo, quản lý, điều hành của Ủy ban nhân dân phường Bình Quới; sự chỉ đạo, kiểm tra, hướng dẫn chuyên môn của các Sở, ban, ngành Thành phố; sự giám sát của Nhân dân.</li>
<li>Làm việc theo chế độ thủ trưởng, bảo đảm nguyên tắc tập trung dân chủ.</li>
<li>Chịu trách nhiệm về công việc được phân công; tham mưu, giải quyết công việc đúng thẩm quyền, bảo đảm thời hạn.</li>
<li>Mỗi việc được giao cho một phòng, một người chủ trì và chịu trách nhiệm chính, xuyên suốt. Cấp trên không làm thay cấp dưới, tập thể không làm thay cá nhân và ngược lại, trừ trường hợp Giám đốc đồng ý.</li>
<li>Giải quyết công việc đúng phạm vi, trình tự, thủ tục, thời hạn.</li>
<li>Phát huy năng lực, sở trường; đề cao phối hợp công tác, trao đổi thông tin.</li>
<li>Bảo đảm dân chủ, rõ ràng, minh bạch và hiệu quả.</li></ol>`,
  core_values: `<p>Nội dung mẫu, đề nghị Phòng Hành chính - Tổng hợp trình Ban Giám đốc cho ý kiến trước khi công bố.</p>
<ul><li><b>Kỷ cương</b>: chấp hành nghiêm quy định của Đảng, pháp luật Nhà nước và quy chế cơ quan.</li>
<li><b>Trách nhiệm</b>: mỗi việc có một người chủ trì, làm đến cùng, đúng hạn.</li>
<li><b>Minh bạch</b>: công khai quy trình, thông tin theo quy định; chịu sự giám sát của Nhân dân.</li>
<li><b>Hiệu quả</b>: lấy kết quả công việc và sự hài lòng của Nhân dân làm thước đo.</li>
<li><b>Đoàn kết, đổi mới</b>: phối hợp chặt chẽ, chủ động chuyển đổi số, sáng tạo trong công việc.</li></ul>`,
  leader_letter: `<p>Nội dung mẫu, Giám đốc Ban cập nhật thư gửi toàn thể viên chức, người lao động.</p>
<p>Kính gửi toàn thể viên chức, người lao động Ban Quản lý dự án đầu tư xây dựng phường Bình Quới,</p>
<p>Hệ thống Quản trị – Điều hành nội bộ là công cụ để mỗi chúng ta làm việc minh bạch, đúng hạn và phối hợp tốt hơn. Đề nghị các phòng tích cực sử dụng, góp ý để hệ thống ngày càng hoàn thiện.</p>
<p>Trân trọng.</p>`,
};

// ------------------------------------------------------------------ Trích chữ từ tệp thư viện (tìm trong nội dung)
let pdfjsP = null;
async function pdfText(buf) {
  if (!pdfjsP) {
    const p = path.join(__dirname, '..', '..', '..', 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.mjs');
    pdfjsP = import(`file:///${p.replace(/\\/g, '/').replace(/^\//, '')}`);
  }
  const pdfjs = await pdfjsP;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), disableFontFace: true, isEvalSupported: false, verbosity: 0 }).promise;
  let out = '';
  for (let i = 1; i <= Math.min(doc.numPages, 80) && out.length < 400000; i++) {
    const pg = await doc.getPage(i);
    const c = await pg.getTextContent();
    out += `${c.items.map((x) => x.str).join(' ')}\n`;
  }
  try { await doc.destroy(); } catch (_) { /* bỏ qua */ }
  return out;
}
function pptxText(buf) {
  const z = readZip(buf);
  const slides = [...z.keys()].filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  return slides.map((k) => [...z.get(k).toString('utf8').matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => decodeEntities(m[1])).join(' ')).join('\n');
}
async function extractText(absPath, ext) {
  const buf = fs.readFileSync(absPath);
  if (ext === '.pdf') return pdfText(buf);
  if (ext === '.docx') return docxText(buf);
  if (ext === '.xlsx') return readXlsx(buf).map((s) => `${s.name}\n${s.rows.map((r) => r.filter((c) => c !== null && c !== undefined && c !== '').join(' ')).join('\n')}`).join('\n');
  if (ext === '.pptx') return pptxText(buf);
  return ''; // .doc, .xls, .ppt (định dạng cũ): chỉ tìm theo tiêu đề, mô tả
}

function makeExtra(ctx, svc, { TYPES, PERM }) {
  const { db, rbac, notify, settings } = ctx;
  const isKbManager = (user) => rbac.can(user, PERM.kb) || svc.isManager(user);
  const points = () => ({ ...POINT_DEF, ...(settings.get('news.points', {}) || {}) });
  const libTypes = () => { const v = settings.get('news.library.types', null); return Array.isArray(v) && v.length ? v : LIB_TYPES_DEF; };
  const nameOf = (uid) => (uid ? db.value('SELECT full_name FROM users WHERE id = ?', uid) || '' : '');

  // ================================================================ DUYỆT BÀI
  const getCategory = (id) => (id ? db.get('SELECT * FROM news_categories WHERE id = ? AND deleted_at IS NULL', id) : null);
  /** Cấu hình duyệt áp dụng cho bài (theo kênh nếu bài thuộc kênh, ngược lại theo chuyên mục). */
  function reviewConfig(p) {
    if (p.channel_id) {
      const ch = svc.getChannel(p.channel_id);
      if (!ch || !ch.review_required) return { required: false };
      let ids = parseIds(ch.reviewer_ids).filter((uid) => svc.isChannelMember(ch.id, uid));
      if (!ids.length) ids = db.all(`SELECT user_id FROM news_channel_members WHERE channel_id = ? AND role = 'owner'`, ch.id).map((r) => r.user_id);
      return { required: true, reviewers: ids, source: 'channel', name: `kênh ${ch.name}` };
    }
    const cat = getCategory(p.category_id);
    if (!cat || !cat.review_required) return { required: false };
    let ids = parseIds(cat.reviewer_ids);
    if (!ids.length) ids = rbac.usersWithPerm(PERM.manage, { exact: true });
    return { required: true, reviewers: ids, source: 'category', name: `chuyên mục ${cat.name}`, managers: true };
  }
  /** Người duyệt bài: có tên trong danh sách người duyệt; bài không thuộc kênh thì người quản lý Bảng tin cũng duyệt được. */
  function isReviewerOf(user, p) {
    const cfg = reviewConfig(p);
    if (!cfg.required) return false;
    if (cfg.reviewers.includes(user.id)) return true;
    return !p.channel_id && rbac.can(user, PERM.manage);
  }
  /** Bài cần qua duyệt trước khi đăng (người duyệt tự đăng không cần duyệt). */
  const needsReview = (user, p) => reviewConfig(p).required && !isReviewerOf(user, p);
  function reviewHist(postId, userId, action, note) {
    db.insert('news_review_history', { post_id: postId, user_id: userId, action, note: note || null, created_at: now() });
  }
  /** Chuyển bài sang chờ duyệt, báo người duyệt. */
  function submitForReview(p, user) {
    const t = now();
    db.run(`UPDATE news_posts SET status = 'review', review_status = 'pending', submitted_at = ?, updated_at = ? WHERE id = ?`, t, t, p.id);
    reviewHist(p.id, user.id, 'submit', null);
    const cfg = reviewConfig(p);
    notify.send(cfg.reviewers, {
      type: 'news.review', title: `Bài chờ duyệt (${cfg.name}): ${p.title}`.slice(0, 300), body: `${user.full_name} gửi ${(TYPES[p.type] || 'bài').toLowerCase()} chờ duyệt trước khi đăng`,
      link: `/news/${p.id}`, entity: 'news_post', entityId: p.id, actorId: user.id,
    });
  }
  function reviewQueue(user) {
    const rows = db.all(`SELECT p.*, u.full_name AS author_name, c.name AS category_name, ch.name AS channel_name
                         FROM news_posts p LEFT JOIN users u ON u.id = p.author_id LEFT JOIN news_categories c ON c.id = p.category_id
                         LEFT JOIN news_channels ch ON ch.id = p.channel_id
                         WHERE p.deleted_at IS NULL AND p.status = 'review' ORDER BY p.submitted_at, p.id`);
    return rows.filter((p) => isReviewerOf(user, p)).map((p) => ({
      id: p.id, title: p.title, type: p.type, author_id: p.author_id, author_name: p.author_name, category_name: p.category_name,
      channel_name: p.channel_name, submitted_at: p.submitted_at, publish_at: p.publish_at, excerpt: String(p.body || '').slice(0, 240),
    }));
  }

  // ================================================================ ĐIỂM THƯỞNG NỘI BỘ
  const balance = (uid) => (Number(points().initial) || 0) + (db.value('SELECT COALESCE(SUM(delta), 0) FROM news_points WHERE user_id = ?', uid) || 0);
  function ledger(uid, delta, reason, postId, note) {
    if (!delta) return;
    db.insert('news_points', { user_id: uid, delta, reason, post_id: postId || null, note: note || null, created_at: now() });
  }
  /** Khi chọn / bỏ chọn câu trả lời được chấp nhận: chuyển điểm treo của câu hỏi. */
  function settleBounty(p, newCommentUserId) {
    const post = svc.get(p.id);
    if (!post || !post.bounty) return;
    const prev = post.bounty_awarded_to;
    if (prev && prev === newCommentUserId) return;
    if (prev) ledger(prev, -post.bounty, 'bounty_revoke', post.id, 'Câu trả lời không còn được chấp nhận');
    let to = null;
    if (newCommentUserId && newCommentUserId !== post.author_id) {
      ledger(newCommentUserId, post.bounty, 'bounty_award', post.id, `Câu trả lời được chấp nhận: ${post.title}`.slice(0, 300));
      to = newCommentUserId;
    }
    db.run('UPDATE news_posts SET bounty_awarded_to = ? WHERE id = ?', to, post.id);
  }
  /** Hoàn điểm treo cho người hỏi (xóa câu hỏi khi chưa trao). */
  function refundBounty(p) {
    if (!p.bounty || p.bounty_awarded_to) return;
    ledger(p.author_id, p.bounty, 'bounty_refund', p.id, 'Hoàn điểm treo do câu hỏi bị xóa');
    db.run('UPDATE news_posts SET bounty = 0 WHERE id = ?', p.id);
  }

  // ================================================================ THEO DÕI
  const isFollowing = (type, id, uid) => !!db.get('SELECT 1 FROM news_follows WHERE target_type = ? AND target_id = ? AND user_id = ?', type, id, uid);
  const followers = (type, id) => db.all('SELECT user_id FROM news_follows WHERE target_type = ? AND target_id = ?', type, id).map((r) => r.user_id);
  function setFollow(type, id, uid, on) {
    if (on) db.run('INSERT OR IGNORE INTO news_follows (target_type, target_id, user_id, created_at) VALUES (?, ?, ?, ?)', type, id, uid, now());
    else db.run('DELETE FROM news_follows WHERE target_type = ? AND target_id = ? AND user_id = ?', type, id, uid);
  }
  const getTopic = (id) => (id ? db.get('SELECT * FROM news_qa_topics WHERE id = ? AND deleted_at IS NULL', id) : null);
  const topicExperts = (t) => (t ? parseIds(t.expert_ids) : []);
  /** Người nhận thông báo khi câu hỏi có trả lời: người theo dõi câu hỏi và người theo dõi chủ đề. */
  function questionWatchers(p) {
    const ids = followers('post', p.id);
    if (p.qa_topic_id) ids.push(...followers('topic', p.qa_topic_id));
    return ids;
  }
  /** Câu hỏi mới trong chủ đề: báo chuyên gia và người theo dõi chủ đề. */
  function notifyNewQuestion(p) {
    const t = getTopic(p.qa_topic_id);
    if (!t) return 0;
    const author = nameOf(p.author_id);
    let n = notify.send(topicExperts(t), {
      type: 'news.qa', title: `Câu hỏi mới cần chuyên gia (${t.name}): ${p.title}`.slice(0, 300), body: `${author} đặt câu hỏi${p.bounty ? `, treo ${p.bounty} điểm thưởng` : ''}`,
      link: `/news/${p.id}`, entity: 'news_post', entityId: p.id, actorId: p.author_id,
    });
    n += notify.send(followers('topic', t.id).filter((u) => !topicExperts(t).includes(u)), {
      type: 'news.qa', title: `Câu hỏi mới trong chủ đề ${t.name}: ${p.title}`.slice(0, 300), body: `${author} đặt câu hỏi`,
      link: `/news/${p.id}`, entity: 'news_post', entityId: p.id, actorId: p.author_id,
    });
    return n;
  }

  // ================================================================ KHO TRI THỨC
  const getKb = (id) => (id ? db.get('SELECT * FROM news_kb_articles WHERE id = ? AND deleted_at IS NULL', id) : null);
  const canViewKb = (user, a) => !!a && !a.deleted_at && (a.status === 'published' || a.author_id === user.id || isKbManager(user));
  const canEditKb = (user, a) => !!a && !a.deleted_at && (a.author_id === user.id || isKbManager(user));
  // Thêm / xoá tệp là đổi nội dung: bài đã đăng thì chỉ người quản lý, khỏi lách bước duyệt.
  const canChangeKbFiles = (user, a) => canEditKb(user, a) && (a.status !== 'published' || isKbManager(user));
  const MSG_NO_PUBLISH = 'Chỉ người quản lý Kho tri thức được đăng bài tri thức, hãy gửi duyệt';
  const MSG_LIVE_EDIT = 'Bài đã đăng: muốn sửa nội dung thì gửi duyệt lại hoặc lưu nháp';
  const kbReviewHist = (articleId, userId, action, note) => {
    db.insert('news_kb_review_history', { article_id: articleId, user_id: userId, action, note: note || null, created_at: now() });
  };
  /** Chuyển bài tri thức sang chờ duyệt, báo người quản lý Kho tri thức. */
  function submitKbForReview(a, user) {
    const t = now();
    db.run(`UPDATE news_kb_articles SET status = 'review', review_status = 'pending', submitted_at = ?, updated_at = ? WHERE id = ?`, t, t, a.id);
    kbReviewHist(a.id, user.id, 'submit', null);
    notify.send([...new Set([...rbac.usersWithPerm(PERM.kb, { exact: true }), ...rbac.usersWithPerm(PERM.manage, { exact: true })])], {
      type: 'news.review', title: `Bài tri thức chờ duyệt: ${a.title}`.slice(0, 300), body: `${user.full_name} gửi bài tri thức chờ duyệt trước khi đăng`,
      link: `/news/kb/${a.id}`, entity: 'news_kb', entityId: a.id, actorId: user.id,
    });
  }
  /** Người không quản lý nhận hàng chờ rỗng. */
  function kbReviewQueue(user) {
    if (!isKbManager(user)) return [];
    return db.all(`SELECT a.id, a.title, a.body, a.author_id, a.submitted_at, u.full_name AS author_name, c.name AS category_name
                   FROM news_kb_articles a LEFT JOIN users u ON u.id = a.author_id LEFT JOIN news_kb_categories c ON c.id = a.category_id
                   WHERE a.deleted_at IS NULL AND a.status = 'review' ORDER BY a.submitted_at, a.id`)
      .map(({ body, ...a }) => ({ ...a, excerpt: htmlToText(body || '').replace(/\s+/g, ' ').trim().slice(0, 240) }));
  }
  const getLib = (id) => (id ? db.get('SELECT * FROM news_library WHERE id = ? AND deleted_at IS NULL', id) : null);
  function saveKbVersion(a, user, note) {
    const v = (db.value('SELECT COALESCE(MAX(version), 0) FROM news_kb_versions WHERE article_id = ?', a.id) || 0) + 1;
    db.insert('news_kb_versions', { article_id: a.id, version: v, title: a.title, body: a.body, tags: a.tags, category_id: a.category_id, note: note || null, created_by: user.id, created_at: now() });
    db.run('UPDATE news_kb_articles SET version = ? WHERE id = ?', v, a.id);
    return v;
  }
  async function indexLibrary(id) {
    const d = db.get('SELECT * FROM news_library WHERE id = ?', id);
    if (!d || !d.file_id) return;
    const f = db.get('SELECT * FROM files WHERE id = ?', d.file_id);
    if (!f) return;
    let text = '';
    try { text = await extractText(ctx.files.absPath(f), extOf(f.original_name)); } catch (e) { console.error('[news] Trích chữ tài liệu thư viện', id, e.message); }
    db.run('UPDATE news_library SET content_text = ?, indexed_at = ? WHERE id = ?', unaccent(String(text || '').replace(/\s+/g, ' ')).slice(0, 500000) || null, now(), id);
  }

  // ================================================================ THÙNG RÁC
  /** Xóa vĩnh viễn một bài viết và dữ liệu đi kèm. */
  function purgePost(id, userId) {
    const t = now();
    const p = db.get('SELECT * FROM news_posts WHERE id = ?', id);
    if (!p) return;
    db.tx(() => {
      for (const tb of ['news_post_depts', 'news_post_users', 'news_post_roles', 'news_reads', 'news_likes', 'news_views', 'news_saved', 'news_stars',
        'news_idea_history', 'news_review_history', 'news_poll_votes', 'news_poll_options', 'news_polls', 'news_event_rsvps', 'news_events']) {
        db.run(`DELETE FROM ${tb} WHERE post_id = ?`, id);
      }
      db.run(`DELETE FROM news_follows WHERE target_type = 'post' AND target_id = ?`, id);
      db.run(`DELETE FROM news_answer_votes WHERE comment_id IN (SELECT id FROM comments WHERE entity = 'news_post' AND entity_id = ?)`, id);
      db.run(`UPDATE comments SET deleted_at = COALESCE(deleted_at, ?) WHERE entity = 'news_post' AND entity_id = ?`, t, id);
      db.run(`UPDATE files SET deleted_at = ?, deleted_by = ? WHERE entity = 'news_post' AND entity_id = ? AND deleted_at IS NULL`, t, userId || null, id);
      db.run('DELETE FROM news_posts WHERE id = ?', id);
    });
  }
  function purgeKb(id, userId) {
    const t = now();
    db.tx(() => {
      db.run('DELETE FROM news_kb_versions WHERE article_id = ?', id);
      db.run('DELETE FROM news_kb_review_history WHERE article_id = ?', id);
      db.run(`DELETE FROM news_follows WHERE target_type = 'kb' AND target_id = ?`, id);
      db.run(`UPDATE files SET deleted_at = ?, deleted_by = ? WHERE entity = 'news_kb' AND entity_id = ? AND deleted_at IS NULL`, t, userId || null, id);
      db.run(`UPDATE comments SET deleted_at = COALESCE(deleted_at, ?) WHERE entity = 'news_kb' AND entity_id = ?`, t, id);
      db.run('UPDATE news_posts SET kb_article_id = NULL WHERE kb_article_id = ?', id);
      db.run('DELETE FROM news_kb_articles WHERE id = ?', id);
    });
  }
  function purgeLib(id, userId) {
    const t = now();
    db.tx(() => {
      db.run(`UPDATE files SET deleted_at = ?, deleted_by = ? WHERE entity = 'news_lib' AND entity_id = ? AND deleted_at IS NULL`, t, userId || null, id);
      db.run('DELETE FROM news_library WHERE id = ?', id);
    });
  }
  function purgeExpired() {
    const cutoff = now(new Date(Date.now() - TRASH_DAYS * 86400000));
    const posts = db.all('SELECT id FROM news_posts WHERE deleted_at IS NOT NULL AND deleted_at < ?', cutoff).map((r) => r.id);
    const kbs = db.all('SELECT id FROM news_kb_articles WHERE deleted_at IS NOT NULL AND deleted_at < ?', cutoff).map((r) => r.id);
    const libs = db.all('SELECT id FROM news_library WHERE deleted_at IS NOT NULL AND deleted_at < ?', cutoff).map((r) => r.id);
    posts.forEach((id) => purgePost(id, null)); kbs.forEach((id) => purgeKb(id, null)); libs.forEach((id) => purgeLib(id, null));
    const n = posts.length + kbs.length + libs.length;
    if (n) ctx.audit.log(null, 'news.auto_purge', 'news', null, `Tự động xóa vĩnh viễn ${n} mục quá ${TRASH_DAYS} ngày trong thùng rác Bảng tin`);
    return n;
  }

  // ================================================================ ROUTES
  function buildRoutes(r) {
    const { audit, files } = ctx;
    const T = () => now();
    for (const p of ['kid', 'lid', 'tid', 'vid', 'aid']) r.param(p, (req, res, next, v) => (/^\d+$/.test(v) ? next() : next('route')));
    const loadPost = (req) => {
      const p = svc.get(toInt(req.params.id));
      if (!p) throw notFound('Không tìm thấy bài viết');
      if (!svc.canView(req.user, p)) throw forbidden('Bạn không có quyền xem bài viết này');
      return p;
    };
    const requireKb = (user) => { if (!isKbManager(user)) throw forbidden('Chỉ người quản lý Kho tri thức được thực hiện thao tác này'); };

    // ------------------------------------------------------------ Danh mục dùng chung
    r.get('/roles', (req, res) => {
      res.json(db.all(`SELECT code, name FROM roles WHERE code <> 'admin' ORDER BY id`));
    });
    r.get('/settings', (req, res) => {
      res.json({ points: points(), library_types: libTypes(), can_manage: svc.isManager(req.user) });
    });
    r.put('/settings', ah(async (req, res) => {
      if (!svc.isManager(req.user)) throw forbidden('Chỉ người quản lý Bảng tin được đổi cấu hình');
      const v = validate(req.body || {}, {
        initial: { type: 'int', min: 0, max: 100000, label: 'Điểm khởi tạo' }, accepted: { type: 'int', min: 0, max: 1000, label: 'Điểm câu trả lời được chấp nhận' },
        vote: { type: 'int', min: 0, max: 1000, label: 'Điểm mỗi bình chọn' }, kb: { type: 'int', min: 0, max: 1000, label: 'Điểm mỗi bài tri thức' },
        max_bounty: { type: 'int', min: 0, max: 100000, label: 'Điểm treo tối đa' }, library_types: { type: 'array', label: 'Loại tài liệu' },
      }, { partial: true });
      const cur = points();
      for (const k of ['initial', 'accepted', 'vote', 'kb', 'max_bounty']) if (v[k] !== undefined && v[k] !== null) cur[k] = v[k];
      settings.set('news.points', cur, req.user.id);
      if (v.library_types) {
        const list = [...new Set(v.library_types.map((s) => String(s).trim()).filter(Boolean))].slice(0, 30);
        if (list.length) settings.set('news.library.types', list, req.user.id);
      }
      audit.log(req, 'news.settings', 'news', null, 'Cập nhật cấu hình điểm thưởng, loại tài liệu thư viện', { points: cur, library_types: v.library_types });
      res.json({ points: points(), library_types: libTypes() });
    }));

    // ------------------------------------------------------------ Duyệt bài
    r.get('/review/queue', (req, res) => res.json(reviewQueue(req.user)));
    r.get('/review/count', (req, res) => res.json({ count: reviewQueue(req.user).length }));
    r.post('/:id/review', ah(async (req, res) => {
      const p = svc.get(toInt(req.params.id));
      if (!p) throw notFound('Không tìm thấy bài viết');
      if (!isReviewerOf(req.user, p)) throw forbidden('Bạn không phải người duyệt của chuyên mục / kênh này');
      if (p.status !== 'review') throw badRequest('Bài viết không ở trạng thái chờ duyệt');
      const v = validate(req.body, {
        action: { type: 'enum', values: ['approve', 'return'], required: true, label: 'Thao tác' },
        note: { type: 'string', max: 3000, label: 'Ý kiến' },
      });
      if (v.action === 'return' && !v.note) throw badRequest('Nhập ý kiến khi trả lại bài để tác giả chỉnh sửa');
      const t = T();
      if (v.action === 'approve') {
        const publishAt = !p.publish_at || p.publish_at < t ? t : p.publish_at;
        db.tx(() => {
          db.update('news_posts', p.id, { status: 'published', review_status: 'approved', review_note: v.note || null, reviewed_by: req.user.id, reviewed_at: t, publish_at: publishAt, updated_at: t });
          reviewHist(p.id, req.user.id, 'approve', v.note);
        });
        svc.dispatchPublish(svc.get(p.id));
        notify.send([p.author_id], {
          type: 'news.review_result', title: `Bài đã được duyệt: ${p.title}`.slice(0, 300),
          body: `${req.user.full_name} đã duyệt${publishAt > t ? `, bài sẽ đăng lúc ${publishAt.slice(11, 16)} ${fmtVN(publishAt)}` : ', bài đã được đăng'}${v.note ? `. Ý kiến: ${v.note}` : ''}`.slice(0, 500),
          link: `/news/${p.id}`, entity: 'news_post', entityId: p.id, actorId: req.user.id,
        });
        if (ctx.events) ctx.events.emit('news.post.approved', { id: p.id, type: 'news_post', title: p.title, actor_id: req.user.id });
      } else {
        db.tx(() => {
          db.update('news_posts', p.id, { status: 'draft', review_status: 'returned', review_note: v.note, reviewed_by: req.user.id, reviewed_at: t, updated_at: t });
          reviewHist(p.id, req.user.id, 'return', v.note);
        });
        notify.send([p.author_id], {
          type: 'news.review_result', title: `Bài bị trả lại, cần chỉnh sửa: ${p.title}`.slice(0, 300), body: `Ý kiến của ${req.user.full_name}: ${v.note}`.slice(0, 500),
          link: `/news/${p.id}`, entity: 'news_post', entityId: p.id, actorId: req.user.id,
        });
      }
      audit.log(req, v.action === 'approve' ? 'news.review_approve' : 'news.review_return', 'news_post', p.id,
        `${v.action === 'approve' ? 'Duyệt' : 'Trả lại'} bài: ${p.title}`, { note: v.note });
      res.json({ ok: true });
    }));
    r.get('/:id/review-history', (req, res) => {
      const p = loadPost(req);
      res.json(db.all(`SELECT h.*, u.full_name AS user_name FROM news_review_history h LEFT JOIN users u ON u.id = h.user_id
                       WHERE h.post_id = ? ORDER BY h.id DESC`, p.id));
    });

    // ------------------------------------------------------------ Đã lưu, đánh dấu sao, theo dõi
    r.post('/:id/save', ah(async (req, res) => {
      const p = loadPost(req);
      const had = !!db.get('SELECT 1 FROM news_saved WHERE post_id = ? AND user_id = ?', p.id, req.user.id);
      const want = req.body && req.body.saved !== undefined ? !!req.body.saved : !had;
      if (want && !had) db.run('INSERT INTO news_saved (post_id, user_id, created_at) VALUES (?, ?, ?)', p.id, req.user.id, T());
      if (!want && had) db.run('DELETE FROM news_saved WHERE post_id = ? AND user_id = ?', p.id, req.user.id);
      res.json({ saved: want });
    }));
    r.post('/:id/star', ah(async (req, res) => {
      const p = loadPost(req);
      if (!svc.isPublished(p)) throw badRequest('Bài viết chưa được đăng');
      const had = !!db.get('SELECT 1 FROM news_stars WHERE post_id = ? AND user_id = ?', p.id, req.user.id);
      if (had) db.run('DELETE FROM news_stars WHERE post_id = ? AND user_id = ?', p.id, req.user.id);
      else db.run('INSERT INTO news_stars (post_id, user_id, created_at) VALUES (?, ?, ?)', p.id, req.user.id, T());
      res.json({ starred: !had, star_count: db.value('SELECT COUNT(*) FROM news_stars WHERE post_id = ?', p.id) });
    }));
    r.post('/:id/follow', ah(async (req, res) => {
      const p = loadPost(req);
      const want = req.body && req.body.follow !== undefined ? !!req.body.follow : !isFollowing('post', p.id, req.user.id);
      setFollow('post', p.id, req.user.id, want);
      res.json({ following: want, follower_count: followers('post', p.id).length });
    }));

    // ------------------------------------------------------------ Hỏi – đáp: câu trả lời, bình chọn
    r.get('/:id/answers', (req, res) => {
      const p = loadPost(req);
      if (p.type !== 'question') throw badRequest('Chỉ áp dụng cho câu hỏi');
      const experts = new Set(topicExperts(getTopic(p.qa_topic_id)));
      const rows = db.all(`SELECT c.id, c.user_id, c.body, c.created_at, c.updated_at, u.full_name AS user_name, u.avatar_color, u.title AS user_title,
                             COALESCE((SELECT SUM(v.value) FROM news_answer_votes v WHERE v.comment_id = c.id), 0) AS score,
                             (SELECT v.value FROM news_answer_votes v WHERE v.comment_id = c.id AND v.user_id = ?) AS my_vote
                           FROM comments c JOIN users u ON u.id = c.user_id
                           WHERE c.entity = 'news_post' AND c.entity_id = ? AND c.deleted_at IS NULL ORDER BY c.id`, req.user.id, p.id);
      const ids = rows.map((x) => x.id);
      const fl = ids.length ? db.all(`SELECT id, original_name, mime, size, entity_id FROM files WHERE entity = 'comment' AND deleted_at IS NULL AND entity_id IN (${ph(ids)})`, ...ids) : [];
      const out = rows.map((x) => ({
        ...x, my_vote: x.my_vote || 0, accepted: x.id === p.accepted_comment_id, expert: experts.has(x.user_id), mine: x.user_id === req.user.id,
        can_vote: x.user_id !== req.user.id && svc.isPublished(p), files: fl.filter((f) => f.entity_id === x.id),
      }));
      out.sort((a, b) => (b.accepted - a.accepted) || (b.score - a.score) || (a.id - b.id));
      res.json(out);
    });
    r.post('/:id/answers/:aid/vote', ah(async (req, res) => {
      const p = loadPost(req);
      if (p.type !== 'question') throw badRequest('Chỉ áp dụng cho câu hỏi');
      if (!svc.isPublished(p)) throw badRequest('Câu hỏi chưa được đăng');
      const c = db.get(`SELECT * FROM comments WHERE id = ? AND entity = 'news_post' AND entity_id = ? AND deleted_at IS NULL`, toInt(req.params.aid), p.id);
      if (!c) throw notFound('Không tìm thấy câu trả lời');
      if (c.user_id === req.user.id) throw badRequest('Không tự bình chọn cho câu trả lời của mình');
      const { value } = validate(req.body, { value: { type: 'int', min: -1, max: 1, required: true, label: 'Bình chọn' } });
      if (value === 0) db.run('DELETE FROM news_answer_votes WHERE comment_id = ? AND user_id = ?', c.id, req.user.id);
      else {
        db.run(`INSERT INTO news_answer_votes (comment_id, user_id, value, created_at) VALUES (?, ?, ?, ?)
                ON CONFLICT(comment_id, user_id) DO UPDATE SET value = excluded.value, created_at = excluded.created_at`, c.id, req.user.id, value, T());
      }
      res.json({ my_vote: value, score: db.value('SELECT COALESCE(SUM(value), 0) FROM news_answer_votes WHERE comment_id = ?', c.id) });
    }));

    // ------------------------------------------------------------ Chủ đề hỏi – đáp
    const topicSchema = {
      name: { type: 'string', required: true, max: 150, label: 'Tên chủ đề' }, description: { type: 'string', max: 1000, label: 'Mô tả' },
      expert_ids: { type: 'array', of: 'int', label: 'Chuyên gia' }, sort_order: { type: 'int' },
    };
    r.get('/qa/topics', (req, res) => {
      const rows = db.all(`SELECT t.*, (SELECT COUNT(*) FROM news_posts p WHERE p.qa_topic_id = t.id AND p.deleted_at IS NULL AND p.type = 'question' AND p.status = 'published') AS question_count,
                             (SELECT COUNT(*) FROM news_follows f WHERE f.target_type = 'topic' AND f.target_id = t.id) AS follower_count,
                             EXISTS (SELECT 1 FROM news_follows f WHERE f.target_type = 'topic' AND f.target_id = t.id AND f.user_id = ?) AS following
                           FROM news_qa_topics t WHERE t.deleted_at IS NULL ORDER BY t.sort_order, t.name`, req.user.id);
      res.json(rows.map((t) => ({ ...t, expert_ids: parseIds(t.expert_ids), following: !!t.following, is_expert: parseIds(t.expert_ids).includes(req.user.id) })));
    });
    r.post('/qa/topics', ah(async (req, res) => {
      if (!svc.isManager(req.user) && !isKbManager(req.user)) throw forbidden('Chỉ người quản lý Bảng tin hoặc Kho tri thức được thêm chủ đề');
      const v = validate(req.body, topicSchema);
      const t = T();
      const id = db.insert('news_qa_topics', { name: v.name, description: v.description || null, expert_ids: JSON.stringify(uniqInts(v.expert_ids)), sort_order: v.sort_order || 0, created_by: req.user.id, created_at: t, updated_at: t });
      audit.log(req, 'news.qa_topic.create', 'news_qa_topic', id, `Thêm chủ đề hỏi – đáp: ${v.name}`);
      res.json({ id });
    }));
    r.put('/qa/topics/:tid', ah(async (req, res) => {
      if (!svc.isManager(req.user) && !isKbManager(req.user)) throw forbidden('Chỉ người quản lý Bảng tin hoặc Kho tri thức được sửa chủ đề');
      const t0 = getTopic(toInt(req.params.tid));
      if (!t0) throw notFound('Không tìm thấy chủ đề');
      const v = validate(req.body, topicSchema, { partial: true });
      const upd = { updated_at: T() };
      if (v.name !== undefined) upd.name = v.name;
      if (v.description !== undefined) upd.description = v.description || null;
      if (v.expert_ids !== undefined) upd.expert_ids = JSON.stringify(uniqInts(v.expert_ids));
      if (v.sort_order !== undefined) upd.sort_order = v.sort_order || 0;
      db.update('news_qa_topics', t0.id, upd);
      audit.log(req, 'news.qa_topic.update', 'news_qa_topic', t0.id, `Sửa chủ đề hỏi – đáp: ${t0.name}`, upd);
      res.json({ ok: true });
    }));
    r.delete('/qa/topics/:tid', ah(async (req, res) => {
      if (!svc.isManager(req.user) && !isKbManager(req.user)) throw forbidden('Chỉ người quản lý Bảng tin hoặc Kho tri thức được xóa chủ đề');
      const t0 = getTopic(toInt(req.params.tid));
      if (!t0) throw notFound('Không tìm thấy chủ đề');
      db.update('news_qa_topics', t0.id, { deleted_at: T(), updated_at: T() });
      audit.log(req, 'news.qa_topic.delete', 'news_qa_topic', t0.id, `Xóa chủ đề hỏi – đáp: ${t0.name}`);
      res.json({ ok: true });
    }));
    r.post('/qa/topics/:tid/follow', ah(async (req, res) => {
      const t0 = getTopic(toInt(req.params.tid));
      if (!t0) throw notFound('Không tìm thấy chủ đề');
      const want = req.body && req.body.follow !== undefined ? !!req.body.follow : !isFollowing('topic', t0.id, req.user.id);
      setFollow('topic', t0.id, req.user.id, want);
      res.json({ following: want });
    }));

    // ------------------------------------------------------------ Điểm thưởng
    r.get('/points/me', (req, res) => {
      const rows = db.all(`SELECT pt.*, p.title AS post_title FROM news_points pt LEFT JOIN news_posts p ON p.id = pt.post_id
                           WHERE pt.user_id = ? ORDER BY pt.id DESC LIMIT 100`, req.user.id);
      res.json({ balance: balance(req.user.id), initial: points().initial, max_bounty: points().max_bounty, items: rows });
    });

    // ------------------------------------------------------------ Đánh dấu tri thức (câu hỏi → bài tri thức)
    r.post('/:id/to-kb', ah(async (req, res) => {
      const p = loadPost(req);
      if (p.type !== 'question') throw badRequest('Chỉ chuyển được câu hỏi trên diễn đàn thành bài tri thức');
      const experts = topicExperts(getTopic(p.qa_topic_id));
      if (!svc.canEdit(req.user, p) && !experts.includes(req.user.id) && !isKbManager(req.user)) throw forbidden('Chỉ tác giả câu hỏi, chuyên gia chủ đề hoặc người quản lý Kho tri thức được đánh dấu tri thức');
      if (p.kb_article_id && getKb(p.kb_article_id)) return res.json({ id: p.kb_article_id, existed: true });
      const answers = db.all(`SELECT c.id, c.body, u.full_name AS user_name, COALESCE((SELECT SUM(v.value) FROM news_answer_votes v WHERE v.comment_id = c.id), 0) AS score
                              FROM comments c JOIN users u ON u.id = c.user_id WHERE c.entity = 'news_post' AND c.entity_id = ? AND c.deleted_at IS NULL`, p.id);
      const accepted = answers.find((a) => a.id === p.accepted_comment_id);
      if (!accepted && !answers.length) throw badRequest('Câu hỏi chưa có câu trả lời để đúc kết thành tri thức');
      const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const para = (s) => String(s || '').split(/\n{2,}/).map((x) => x.trim()).filter(Boolean).map((x) => `<p>${esc(x).replace(/\n/g, '<br>')}</p>`).join('');
      const others = answers.filter((a) => a !== accepted && a.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
      const main = accepted || answers.slice().sort((a, b) => b.score - a.score)[0];
      const body = sanitizeHtml(`<h2>Câu hỏi</h2>${para(p.body) || `<p>${esc(p.title)}</p>`}<h2>Trả lời</h2>${para(main.body)}<p><i>Người trả lời: ${esc(main.user_name)}</i></p>${others.length ? `<h3>Ý kiến khác</h3>${others.map((a) => `${para(a.body)}<p><i>${esc(a.user_name)}</i></p>`).join('')}` : ''}<p>Nguồn: <a href="#/news/${p.id}">câu hỏi trên diễn đàn hỏi – đáp</a></p>`);
      const topic = getTopic(p.qa_topic_id);
      const cat = db.value(`SELECT id FROM news_kb_categories WHERE deleted_at IS NULL AND name = 'Hỏi – đáp' LIMIT 1`) || null;
      const t = T();
      const tags = normTags(topic ? [topic.name] : []);
      const id = db.tx(() => {
        const aid = db.insert('news_kb_articles', {
          category_id: cat, title: p.title, body, body_text: unaccent(htmlToText(body)).slice(0, 200000), tags: tagStr(tags), version: 0, status: 'draft',
          author_id: req.user.id, source_post_id: p.id, view_count: 0, created_by: req.user.id, created_at: t, updated_by: req.user.id, updated_at: t,
        });
        saveKbVersion(getKb(aid), req.user, 'Đúc kết từ câu hỏi diễn đàn');
        db.run('UPDATE news_posts SET kb_article_id = ? WHERE id = ?', aid, p.id);
        setFollow('kb', aid, req.user.id, true);
        return aid;
      });
      audit.log(req, 'news.to_kb', 'news_post', p.id, `Đánh dấu tri thức (bài tri thức nháp #${id}): ${p.title}`);
      res.json({ id });
    }));

    // ------------------------------------------------------------ Kho tri thức: chuyên mục
    r.get('/kb/categories', (req, res) => {
      res.json(db.all(`SELECT c.*, (SELECT COUNT(*) FROM news_kb_articles a WHERE a.category_id = c.id AND a.deleted_at IS NULL AND a.status = 'published') AS article_count
                       FROM news_kb_categories c WHERE c.deleted_at IS NULL ORDER BY c.sort_order, c.name`));
    });
    const kbCatSchema = { name: { type: 'string', required: true, max: 150, label: 'Tên chuyên mục' }, description: { type: 'string', max: 1000 }, sort_order: { type: 'int' } };
    r.post('/kb/categories', ah(async (req, res) => {
      requireKb(req.user);
      const v = validate(req.body, kbCatSchema);
      const id = db.insert('news_kb_categories', { name: v.name, description: v.description || null, sort_order: v.sort_order || 0, created_by: req.user.id, created_at: T(), updated_at: T() });
      audit.log(req, 'news.kb_category.create', 'news_kb_category', id, `Thêm chuyên mục tri thức: ${v.name}`);
      res.json({ id });
    }));
    r.put('/kb/categories/:tid', ah(async (req, res) => {
      requireKb(req.user);
      const c = db.get('SELECT * FROM news_kb_categories WHERE id = ? AND deleted_at IS NULL', toInt(req.params.tid));
      if (!c) throw notFound('Không tìm thấy chuyên mục');
      const v = validate(req.body, kbCatSchema, { partial: true });
      db.update('news_kb_categories', c.id, { ...v, description: v.description === undefined ? undefined : (v.description || null), updated_at: T() });
      audit.log(req, 'news.kb_category.update', 'news_kb_category', c.id, `Sửa chuyên mục tri thức: ${c.name}`, v);
      res.json({ ok: true });
    }));
    r.delete('/kb/categories/:tid', ah(async (req, res) => {
      requireKb(req.user);
      const c = db.get('SELECT * FROM news_kb_categories WHERE id = ? AND deleted_at IS NULL', toInt(req.params.tid));
      if (!c) throw notFound('Không tìm thấy chuyên mục');
      db.update('news_kb_categories', c.id, { deleted_at: T(), updated_at: T() });
      audit.log(req, 'news.kb_category.delete', 'news_kb_category', c.id, `Xóa chuyên mục tri thức: ${c.name}`);
      res.json({ ok: true });
    }));

    // ------------------------------------------------------------ Kho tri thức: bài
    r.get('/kb/tags', (req, res) => {
      const cnt = new Map();
      for (const a of db.all(`SELECT tags FROM news_kb_articles WHERE deleted_at IS NULL AND status = 'published' AND tags IS NOT NULL`)) {
        for (const t of tagList(a.tags)) cnt.set(t, (cnt.get(t) || 0) + 1);
      }
      res.json([...cnt.entries()].map(([tag, n]) => ({ tag, count: n })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'vi')).slice(0, 60));
    });
    r.get('/kb', (req, res) => {
      const user = req.user;
      const { page, size, offset } = paging(req.query, 20, 100);
      const where = ['a.deleted_at IS NULL']; const params = [];
      if (req.query.status === 'draft' || req.query.status === 'review') { where.push(`a.status = '${req.query.status === 'draft' ? 'draft' : 'review'}'`); if (!isKbManager(user)) { where.push('a.author_id = ?'); params.push(user.id); } } else {
        where.push(`(a.status = 'published' OR a.author_id = ?)`); params.push(user.id);
      }
      if (req.query.category_id) { where.push('a.category_id = ?'); params.push(toInt(req.query.category_id)); }
      if (req.query.tag) { where.push('a.tags LIKE ?'); params.push(`%,${String(req.query.tag).toLowerCase().replace(/[%_]/g, '')},%`); }
      if (req.query.mine === '1') { where.push('a.author_id = ?'); params.push(user.id); }
      if (req.query.following === '1') { where.push(`EXISTS (SELECT 1 FROM news_follows f WHERE f.target_type = 'kb' AND f.target_id = a.id AND f.user_id = ?)`); params.push(user.id); }
      const q = unaccent(String(req.query.q || '').trim());
      let rows = db.all(`SELECT a.id, a.title, a.category_id, a.tags, a.version, a.status, a.author_id, a.view_count, a.updated_at, a.published_at, a.source_post_id,
                           a.body_text, c.name AS category_name, u.full_name AS author_name,
                           (SELECT COUNT(*) FROM news_follows f WHERE f.target_type = 'kb' AND f.target_id = a.id) AS follower_count,
                           (SELECT COUNT(*) FROM files fl WHERE fl.entity = 'news_kb' AND fl.entity_id = a.id AND fl.deleted_at IS NULL) AS file_count
                         FROM news_kb_articles a LEFT JOIN news_kb_categories c ON c.id = a.category_id
                         LEFT JOIN users u ON u.id = a.author_id WHERE ${where.join(' AND ')} ORDER BY a.updated_at DESC, a.id DESC`, ...params);
      // Tìm không dấu trong tiêu đề, nhãn và toàn văn nội dung (body_text đã lưu dạng không dấu)
      if (q) rows = rows.filter((a) => unaccent(`${a.title} ${a.tags || ''}`).includes(q) || String(a.body_text || '').includes(q));
      const total = rows.length;
      const items = rows.slice(offset, offset + size).map(({ body_text, ...a }) => {
        const out = { ...a, tags: tagList(a.tags) };
        if (q) { const i = String(body_text || '').indexOf(q); out.match = i >= 0 ? body_text.slice(Math.max(0, i - 60), i + q.length + 80) : null; }
        out.excerpt = htmlToText(db.value('SELECT body FROM news_kb_articles WHERE id = ?', a.id) || '').replace(/\s+/g, ' ').slice(0, 280);
        return out;
      });
      res.json({ items, total, page, size, can_manage: isKbManager(user) });
    });
    const kbSchema = {
      title: { type: 'string', required: true, max: 300, label: 'Tiêu đề' }, body: { type: 'string', max: 2000000, trim: false, label: 'Nội dung' },
      category_id: { type: 'int', label: 'Chuyên mục' }, tags: { type: 'array', label: 'Nhãn' }, status: { type: 'enum', values: ['draft', 'review', 'published'], label: 'Trạng thái' },
      note: { type: 'string', max: 500, label: 'Ghi chú phiên bản' }, file_ids: { type: 'array', of: 'int' },
    };
    const checkKbCat = (id) => {
      if (!id) return null;
      if (!db.get('SELECT 1 FROM news_kb_categories WHERE id = ? AND deleted_at IS NULL', id)) throw badRequest('Chuyên mục tri thức không tồn tại');
      return id;
    };
    r.post('/kb', ah(async (req, res) => {
      const v = validate(req.body, kbSchema);
      const body = sanitizeHtml(v.body || '');
      const tags = normTags(v.tags || []);
      const t = T();
      const manager = isKbManager(req.user);
      const status = v.status || (manager ? 'published' : 'review');
      if (!manager && status === 'published') throw forbidden(MSG_NO_PUBLISH);
      const id = db.tx(() => {
        const aid = db.insert('news_kb_articles', {
          category_id: checkKbCat(v.category_id), title: v.title, body, body_text: unaccent(htmlToText(body)).slice(0, 200000), tags: tagStr(tags),
          version: 0, status, published_at: status === 'published' ? t : null, author_id: req.user.id, view_count: 0,
          created_by: req.user.id, created_at: t, updated_by: req.user.id, updated_at: t,
        });
        saveKbVersion(getKb(aid), req.user, v.note || 'Tạo bài');
        if (v.file_ids && v.file_ids.length) files.attach(req.user, v.file_ids, 'news_kb', aid);
        setFollow('kb', aid, req.user.id, true);
        if (status === 'review') submitKbForReview(getKb(aid), req.user);
        return aid;
      });
      audit.log(req, 'news.kb.create', 'news_kb', id, `${status === 'draft' ? 'Lưu nháp' : status === 'review' ? 'Gửi duyệt' : 'Đăng'} bài tri thức: ${v.title}`);
      res.json({ id });
    }));
    const loadKb = (req, edit = false) => {
      const a = getKb(toInt(req.params.kid));
      if (!a) throw notFound('Không tìm thấy bài tri thức');
      if (!canViewKb(req.user, a)) throw forbidden('Bài tri thức đang ở dạng nháp');
      if (edit && !canEditKb(req.user, a)) throw forbidden('Chỉ tác giả hoặc người quản lý Kho tri thức được sửa bài này');
      return a;
    };
    // ------------------------------------------------------------ Kho tri thức: duyệt bài
    r.get('/kb/review/queue', (req, res) => res.json(kbReviewQueue(req.user)));
    r.get('/kb/review/count', (req, res) => res.json({ count: kbReviewQueue(req.user).length }));
    r.post('/kb/:kid/review', ah(async (req, res) => {
      const a = getKb(toInt(req.params.kid));
      if (!a) throw notFound('Không tìm thấy bài tri thức');
      requireKb(req.user);
      if (a.status !== 'review') throw badRequest('Bài tri thức không ở trạng thái chờ duyệt');
      const action = String((req.body || {}).action || '');
      if (action !== 'approve' && action !== 'return') throw badRequest('Thao tác không hợp lệ');
      const note = String((req.body || {}).note || '').trim();
      if (note.length > 3000) throw badRequest('Ý kiến tối đa 3000 ký tự');
      const approve = action === 'approve';
      if (!approve && !note) throw badRequest('Nhập ý kiến khi trả lại bài để tác giả chỉnh sửa');
      const t = T();
      const first = approve && !a.published_at;
      const upd = { status: approve ? 'published' : 'draft', review_status: approve ? 'approved' : 'returned', review_note: note || null, updated_at: t };
      if (first) upd.published_at = t;
      let version = a.version;
      db.tx(() => {
        db.update('news_kb_articles', a.id, upd);
        if (first) version = saveKbVersion(getKb(a.id), req.user, 'Đăng bài');
        kbReviewHist(a.id, req.user.id, action, note);
      });
      const link = `/news/kb/${a.id}`;
      notify.send([a.author_id], {
        type: 'news.review_result', title: `${approve ? 'Bài tri thức đã được duyệt' : 'Bài tri thức bị trả lại, cần chỉnh sửa'}: ${a.title}`.slice(0, 300),
        body: (approve ? `${req.user.full_name} đã duyệt, bài đã được đăng${note ? `. Ý kiến: ${note}` : ''}` : `Ý kiến của ${req.user.full_name}: ${note}`).slice(0, 500),
        link, entity: 'news_kb', entityId: a.id, actorId: req.user.id,
      });
      if (approve) {
        notify.send(followers('kb', a.id), {
          type: 'news.kb', title: `${first ? 'Bài tri thức mới' : 'Bài tri thức được cập nhật'} (phiên bản ${version}): ${a.title}`.slice(0, 300),
          link, entity: 'news_kb', entityId: a.id, actorId: req.user.id,
        });
      }
      audit.log(req, `news.kb.review_${action}`, 'news_kb', a.id, `${approve ? 'Duyệt' : 'Trả lại'} bài tri thức: ${a.title}`, { note });
      res.json({ ok: true });
    }));
    r.get('/kb/:kid/review-history', (req, res) => {
      const a = loadKb(req);
      if (!canEditKb(req.user, a)) throw forbidden('Chỉ tác giả hoặc người quản lý Kho tri thức được xem lịch sử duyệt');
      res.json(db.all(`SELECT h.*, u.full_name AS user_name FROM news_kb_review_history h LEFT JOIN users u ON u.id = h.user_id
                       WHERE h.article_id = ? ORDER BY h.id DESC`, a.id));
    });
    r.get('/kb/:kid', (req, res) => {
      const a = loadKb(req);
      db.run('UPDATE news_kb_articles SET view_count = view_count + 1 WHERE id = ?', a.id);
      const cat = a.category_id ? db.get('SELECT id, name FROM news_kb_categories WHERE id = ?', a.category_id) : null;
      res.json({
        ...a, review_note: canEditKb(req.user, a) ? a.review_note : null, body: sanitizeHtml(a.body), body_text: undefined, tags: tagList(a.tags), category_name: cat ? cat.name : null, author_name: nameOf(a.author_id),
        updated_by_name: nameOf(a.updated_by), view_count: a.view_count + 1, files: files.listFor('news_kb', a.id),
        follower_count: followers('kb', a.id).length, following: isFollowing('kb', a.id, req.user.id),
        source_post: a.source_post_id ? db.get('SELECT id, title FROM news_posts WHERE id = ? AND deleted_at IS NULL', a.source_post_id) || null : null,
        versions: db.all(`SELECT v.id, v.version, v.title, v.note, v.created_at, u.full_name AS created_by_name FROM news_kb_versions v
                          LEFT JOIN users u ON u.id = v.created_by WHERE v.article_id = ? ORDER BY v.version DESC`, a.id),
        perm: { edit: canEditKb(req.user, a), delete: canEditKb(req.user, a), manage: isKbManager(req.user) },
      });
    });
    r.put('/kb/:kid', ah(async (req, res) => {
      const a = loadKb(req, true);
      const v = validate(req.body, kbSchema, { partial: true });
      const upd = { updated_by: req.user.id, updated_at: T() };
      if (v.title !== undefined) upd.title = v.title;
      if (v.body !== undefined) { upd.body = sanitizeHtml(v.body || ''); upd.body_text = unaccent(htmlToText(upd.body)).slice(0, 200000); }
      if (v.category_id !== undefined) upd.category_id = checkKbCat(v.category_id);
      if (v.tags !== undefined) upd.tags = tagStr(normTags(v.tags));
      const changed = ['title', 'body', 'tags', 'category_id'].some((k) => upd[k] !== undefined && upd[k] !== a[k]);
      const manager = isKbManager(req.user);
      if (!manager && v.status === 'published') throw forbidden(MSG_NO_PUBLISH);
      if (a.status === 'review' && v.status === 'published') throw badRequest('Bài đang chờ duyệt, người duyệt sẽ đăng khi duyệt');
      if (!manager && a.status === 'published' && (changed || (v.file_ids && v.file_ids.length)) && v.status !== 'draft' && v.status !== 'review') throw forbidden(MSG_LIVE_EDIT);
      if (a.status === 'review' && v.status === 'draft') upd.review_status = null;
      let published = false;
      if (v.status !== undefined) {
        upd.status = v.status;
        if (v.status === 'published' && !a.published_at) { upd.published_at = T(); published = true; }
      }
      let version = a.version;
      db.tx(() => {
        db.update('news_kb_articles', a.id, upd);
        if (changed || published) version = saveKbVersion(getKb(a.id), req.user, v.note || (published ? 'Đăng bài' : 'Cập nhật'));
        if (v.file_ids && v.file_ids.length) files.attach(req.user, v.file_ids, 'news_kb', a.id);
        if (v.status === 'review' && a.status !== 'review') submitKbForReview(getKb(a.id), req.user);
      });
      const after = getKb(a.id);
      if ((changed || published) && after.status === 'published') {
        notify.send(followers('kb', a.id), {
          type: 'news.kb', title: `${published ? 'Bài tri thức mới' : 'Bài tri thức được cập nhật'} (phiên bản ${version}): ${after.title}`.slice(0, 300),
          body: v.note || null, link: `/news/kb/${a.id}`, entity: 'news_kb', entityId: a.id, actorId: req.user.id,
        });
      }
      audit.log(req, 'news.kb.update', 'news_kb', a.id, `Cập nhật bài tri thức (phiên bản ${version}): ${after.title}`, { note: v.note, status: upd.status });
      res.json({ ok: true, version });
    }));
    r.delete('/kb/:kid', ah(async (req, res) => {
      const a = loadKb(req, true);
      db.update('news_kb_articles', a.id, { deleted_at: T(), deleted_by: req.user.id, updated_at: T() });
      audit.log(req, 'news.kb.delete', 'news_kb', a.id, `Xóa bài tri thức (vào thùng rác): ${a.title}`);
      res.json({ ok: true });
    }));
    r.get('/kb/:kid/versions/:vid', (req, res) => {
      const a = loadKb(req);
      const v = db.get('SELECT * FROM news_kb_versions WHERE id = ? AND article_id = ?', toInt(req.params.vid), a.id);
      if (!v) throw notFound('Không tìm thấy phiên bản');
      res.json({ ...v, body: sanitizeHtml(v.body), tags: tagList(v.tags), created_by_name: nameOf(v.created_by) });
    });
    r.post('/kb/:kid/versions/:vid/restore', ah(async (req, res) => {
      const a = loadKb(req, true);
      if (a.status === 'published' && !isKbManager(req.user)) throw forbidden(MSG_LIVE_EDIT);
      const v = db.get('SELECT * FROM news_kb_versions WHERE id = ? AND article_id = ?', toInt(req.params.vid), a.id);
      if (!v) throw notFound('Không tìm thấy phiên bản');
      const body = sanitizeHtml(v.body);
      const version = db.tx(() => {
        db.update('news_kb_articles', a.id, { title: v.title, body, body_text: unaccent(htmlToText(body)).slice(0, 200000), tags: v.tags, updated_by: req.user.id, updated_at: T() });
        return saveKbVersion(getKb(a.id), req.user, `Khôi phục từ phiên bản ${v.version}`);
      });
      audit.log(req, 'news.kb.restore_version', 'news_kb', a.id, `Khôi phục phiên bản ${v.version} bài tri thức: ${a.title}`);
      res.json({ ok: true, version });
    }));
    r.post('/kb/:kid/follow', ah(async (req, res) => {
      const a = loadKb(req);
      const want = req.body && req.body.follow !== undefined ? !!req.body.follow : !isFollowing('kb', a.id, req.user.id);
      setFollow('kb', a.id, req.user.id, want);
      res.json({ following: want, follower_count: followers('kb', a.id).length });
    }));

    // ------------------------------------------------------------ Thư viện tài liệu
    r.get('/library', (req, res) => {
      const { page, size, offset } = paging(req.query, 24, 100);
      const where = ['l.deleted_at IS NULL']; const params = [];
      if (req.query.doc_type) { where.push('l.doc_type = ?'); params.push(String(req.query.doc_type)); }
      if (req.query.format) { where.push('l.format = ?'); params.push(String(req.query.format)); }
      let rows = db.all(`SELECT l.id, l.title, l.description, l.doc_type, l.format, l.file_id, l.cover_file_id, l.download_count, l.size, l.created_at, l.created_by,
                           l.issued_date, u.full_name AS created_by_name, (l.content_text IS NOT NULL) AS indexed, f.original_name
                         FROM news_library l LEFT JOIN users u ON u.id = l.created_by LEFT JOIN files f ON f.id = l.file_id
                         WHERE ${where.join(' AND ')} ORDER BY COALESCE(l.issued_date, substr(l.created_at, 1, 10)) DESC, l.id DESC`, ...params);
      const q = unaccent(String(req.query.q || '').trim());
      const hits = new Map();
      if (q) {
        rows = rows.filter((l) => {
          if (unaccent(`${l.title} ${l.description || ''} ${l.doc_type || ''} ${l.original_name || ''}`).includes(q)) { hits.set(l.id, 'title'); return true; }
          const c = db.value('SELECT content_text FROM news_library WHERE id = ?', l.id) || '';
          const i = c.indexOf(q);
          if (i >= 0) { hits.set(l.id, c.slice(Math.max(0, i - 60), i + q.length + 80)); return true; }
          return false;
        });
      }
      const total = rows.length;
      res.json({
        items: rows.slice(offset, offset + size).map((l) => ({ ...l, indexed: !!l.indexed, match: hits.get(l.id) && hits.get(l.id) !== 'title' ? hits.get(l.id) : null })),
        total, page, size, types: libTypes(), can_manage: isKbManager(req.user),
      });
    });
    const libSchema = {
      title: { type: 'string', required: true, max: 300, label: 'Tên tài liệu' }, description: { type: 'string', max: 3000, label: 'Mô tả' },
      doc_type: { type: 'string', max: 100, label: 'Loại tài liệu' }, file_id: { type: 'int', label: 'Tệp tài liệu' }, cover_file_id: { type: 'int', label: 'Ảnh bìa' },
      issued_date: { type: 'date', label: 'Ngày ban hành' },
    };
    const checkLibFile = (user, fid) => {
      const f = db.get('SELECT * FROM files WHERE id = ? AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL', fid, user.id);
      if (!f) throw badRequest('Tệp tài liệu không hợp lệ hoặc đã được sử dụng');
      const ext = extOf(f.original_name);
      if (!LIB_EXT[ext]) throw badRequest('Thư viện chỉ nhận tệp PDF, Word (.doc, .docx), Excel (.xls, .xlsx), PowerPoint (.ppt, .pptx)');
      return { f, ext };
    };
    const checkCover = (user, fid) => {
      const f = db.get('SELECT * FROM files WHERE id = ? AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL', fid, user.id);
      if (!f || !/^image\/(png|jpe?g|webp)$/i.test(f.mime || '')) throw badRequest('Ảnh bìa phải là ảnh JPG, PNG hoặc WebP vừa tải lên');
      return f;
    };
    r.post('/library', ah(async (req, res) => {
      requireKb(req.user);
      const v = validate(req.body, libSchema);
      if (!v.file_id) throw badRequest('Chọn tệp tài liệu');
      const { f, ext } = checkLibFile(req.user, v.file_id);
      if (v.cover_file_id) checkCover(req.user, v.cover_file_id);
      if (v.doc_type && !libTypes().includes(v.doc_type)) throw badRequest('Loại tài liệu không hợp lệ');
      const t = T();
      const id = db.tx(() => {
        const lid = db.insert('news_library', {
          title: v.title, description: v.description || null, doc_type: v.doc_type || null, format: LIB_EXT[ext], file_id: f.id, cover_file_id: v.cover_file_id || null,
          size: f.size, download_count: 0, issued_date: v.issued_date || null, created_by: req.user.id, created_at: t, updated_by: req.user.id, updated_at: t,
        });
        files.attach(req.user, [f.id, ...(v.cover_file_id ? [v.cover_file_id] : [])], 'news_lib', lid);
        return lid;
      });
      setImmediate(() => { indexLibrary(id).catch(() => {}); });
      audit.log(req, 'news.library.create', 'news_lib', id, `Thêm tài liệu thư viện: ${v.title}`);
      res.json({ id });
    }));
    const loadLib = (req) => { const l = getLib(toInt(req.params.lid)); if (!l) throw notFound('Không tìm thấy tài liệu'); return l; };
    r.get('/library/:lid', (req, res) => {
      const l = loadLib(req);
      const f = db.get('SELECT original_name, mime, size FROM files WHERE id = ?', l.file_id) || {};
      res.json({ ...l, content_text: undefined, original_name: f.original_name, mime: f.mime, created_by_name: nameOf(l.created_by), can_manage: isKbManager(req.user) });
    });
    r.put('/library/:lid', ah(async (req, res) => {
      requireKb(req.user);
      const l = loadLib(req);
      const v = validate(req.body, libSchema, { partial: true });
      const upd = { updated_by: req.user.id, updated_at: T() };
      for (const k of ['title', 'description', 'doc_type', 'issued_date']) if (v[k] !== undefined) upd[k] = v[k] || null;
      if (upd.title === null) throw badRequest('Tên tài liệu là bắt buộc');
      if (upd.doc_type && !libTypes().includes(upd.doc_type)) throw badRequest('Loại tài liệu không hợp lệ');
      let reindex = false;
      db.tx(() => {
        if (v.file_id && v.file_id !== l.file_id) {
          const { f, ext } = checkLibFile(req.user, v.file_id);
          upd.file_id = f.id; upd.format = LIB_EXT[ext]; upd.size = f.size; upd.content_text = null; reindex = true;
          files.attach(req.user, [f.id], 'news_lib', l.id);
        }
        if (v.cover_file_id !== undefined && v.cover_file_id !== l.cover_file_id) {
          if (v.cover_file_id) { checkCover(req.user, v.cover_file_id); files.attach(req.user, [v.cover_file_id], 'news_lib', l.id); }
          upd.cover_file_id = v.cover_file_id || null;
        }
        db.update('news_library', l.id, upd);
      });
      if (reindex) setImmediate(() => { indexLibrary(l.id).catch(() => {}); });
      audit.log(req, 'news.library.update', 'news_lib', l.id, `Sửa tài liệu thư viện: ${upd.title || l.title}`);
      res.json({ ok: true });
    }));
    r.delete('/library/:lid', ah(async (req, res) => {
      requireKb(req.user);
      const l = loadLib(req);
      db.update('news_library', l.id, { deleted_at: T(), deleted_by: req.user.id, updated_at: T() });
      audit.log(req, 'news.library.delete', 'news_lib', l.id, `Xóa tài liệu thư viện (vào thùng rác): ${l.title}`);
      res.json({ ok: true });
    }));
    r.get('/library/:lid/download', ah(async (req, res) => {
      const l = loadLib(req);
      if (req.query.inline !== '1') db.run('UPDATE news_library SET download_count = download_count + 1 WHERE id = ?', l.id);
      files.sendFile(req, res, l.file_id);
    }));
    r.post('/library/:lid/reindex', ah(async (req, res) => {
      requireKb(req.user);
      const l = loadLib(req);
      await indexLibrary(l.id);
      res.json({ ok: true, indexed: !!db.value('SELECT content_text IS NOT NULL FROM news_library WHERE id = ?', l.id) });
    }));

    // ------------------------------------------------------------ Bảng xếp hạng đóng góp
    r.get('/leaderboard', (req, res) => {
      const period = req.query.period === 'year' ? 'year' : 'month';
      const td = today();
      const key = period === 'year' ? (/^\d{4}$/.test(String(req.query.year || '')) ? String(req.query.year) : td.slice(0, 4))
        : (/^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? String(req.query.month) : td.slice(0, 7));
      const len = key.length;
      const pts = points();
      const acc = db.all(`SELECT c.user_id, COUNT(*) AS n FROM news_posts p JOIN comments c ON c.id = p.accepted_comment_id AND c.deleted_at IS NULL
                          WHERE p.type = 'question' AND p.deleted_at IS NULL AND c.user_id <> p.author_id AND substr(COALESCE(p.accepted_at, p.resolved_at), 1, ?) = ?
                          GROUP BY c.user_id`, len, key);
      const votes = db.all(`SELECT c.user_id, SUM(v.value) AS n FROM news_answer_votes v JOIN comments c ON c.id = v.comment_id AND c.deleted_at IS NULL
                            JOIN news_posts p ON p.id = c.entity_id AND c.entity = 'news_post' AND p.deleted_at IS NULL
                            WHERE v.user_id <> c.user_id AND substr(v.created_at, 1, ?) = ? GROUP BY c.user_id`, len, key);
      const kbs = db.all(`SELECT author_id AS user_id, COUNT(*) AS n FROM news_kb_articles WHERE deleted_at IS NULL AND status = 'published'
                          AND substr(published_at, 1, ?) = ? GROUP BY author_id`, len, key);
      const bounty = db.all(`SELECT user_id, SUM(delta) AS n FROM news_points WHERE reason IN ('bounty_award', 'bounty_revoke') AND substr(created_at, 1, ?) = ? GROUP BY user_id`, len, key);
      const m = new Map();
      const row = (uid) => { if (!m.has(uid)) m.set(uid, { user_id: uid, accepted: 0, votes: 0, kb: 0, bounty: 0 }); return m.get(uid); };
      acc.forEach((x) => { row(x.user_id).accepted = x.n; });
      votes.forEach((x) => { row(x.user_id).votes = x.n; });
      kbs.forEach((x) => { row(x.user_id).kb = x.n; });
      bounty.forEach((x) => { row(x.user_id).bounty = x.n; });
      const users = m.size ? new Map(db.all(`SELECT u.id, u.full_name, u.avatar_color, u.title, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id
                                            WHERE u.id IN (${ph([...m.keys()])})`, ...m.keys()).map((u) => [u.id, u])) : new Map();
      const items = [...m.values()].map((x) => ({
        ...x, ...(users.get(x.user_id) || {}), score: x.accepted * pts.accepted + Math.max(0, x.votes) * pts.vote + x.kb * pts.kb + Math.max(0, x.bounty),
      })).filter((x) => x.full_name && x.score > 0).sort((a, b) => b.score - a.score || b.accepted - a.accepted || a.full_name.localeCompare(b.full_name, 'vi'));
      items.forEach((x, i) => { x.rank = i + 1; });
      res.json({ period, key, weights: pts, items: items.slice(0, 100) });
    });

    // ------------------------------------------------------------ Báo cáo tương tác
    const canReport = (user) => rbac.can(user, PERM.report) || svc.isManager(user);
    function reportData(qy) {
      const from = /^\d{4}-\d{2}-\d{2}$/.test(String(qy.from || '')) ? qy.from : `${today().slice(0, 4)}-01-01`;
      const to = /^\d{4}-\d{2}-\d{2}$/.test(String(qy.to || '')) ? qy.to : today();
      const where = [`p.deleted_at IS NULL`, `p.status = 'published'`, `p.channel_id IS NULL`, `p.publish_at >= ?`, `p.publish_at <= ?`];
      const params = [`${from} 00:00:00`, `${to} 23:59:59`];
      if (qy.category_id) { where.push('p.category_id = ?'); params.push(toInt(qy.category_id)); }
      if (qy.type && TYPES[qy.type]) { where.push('p.type = ?'); params.push(String(qy.type)); }
      const rows = db.all(`SELECT p.id, p.title, p.type, p.publish_at, p.view_count, p.important, c.name AS category_name, u.full_name AS author_name, d.name AS department_name,
                             (SELECT COUNT(*) FROM news_views v WHERE v.post_id = p.id AND v.user_id <> p.author_id) AS viewers,
                             (SELECT COUNT(*) FROM news_likes l WHERE l.post_id = p.id) AS likes,
                             (SELECT COUNT(*) FROM comments cm WHERE cm.entity = 'news_post' AND cm.entity_id = p.id AND cm.deleted_at IS NULL) AS comments,
                             (SELECT COUNT(*) FROM news_saved s WHERE s.post_id = p.id) AS saves
                           FROM news_posts p LEFT JOIN news_categories c ON c.id = p.category_id LEFT JOIN users u ON u.id = p.author_id
                           LEFT JOIN departments d ON d.id = u.department_id WHERE ${where.join(' AND ')} ORDER BY p.publish_at DESC`, ...params);
      rows.forEach((x) => { x.score = x.viewers + 3 * x.likes + 5 * x.comments + 2 * x.saves; x.type_name = TYPES[x.type] || x.type; });
      const days = Math.round((new Date(to) - new Date(from)) / 86400000) + 1;
      const byDay = days <= 62;
      const agg = (keyFn) => {
        const m = new Map();
        for (const x of rows) {
          const k = keyFn(x);
          if (!m.has(k)) m.set(k, { key: k, posts: 0, views: 0, viewers: 0, likes: 0, comments: 0 });
          const a = m.get(k); a.posts++; a.views += x.view_count; a.viewers += x.viewers; a.likes += x.likes; a.comments += x.comments;
        }
        return [...m.values()];
      };
      const byCategory = agg((x) => x.category_name || '(Không chuyên mục)').sort((a, b) => b.views - a.views);
      const byTime = agg((x) => (byDay ? x.publish_at.slice(0, 10) : x.publish_at.slice(0, 7))).sort((a, b) => a.key.localeCompare(b.key));
      const byType = agg((x) => x.type_name).sort((a, b) => b.posts - a.posts);
      const totals = rows.reduce((s, x) => ({ posts: s.posts + 1, views: s.views + x.view_count, viewers: s.viewers + x.viewers, likes: s.likes + x.likes, comments: s.comments + x.comments }),
        { posts: 0, views: 0, viewers: 0, likes: 0, comments: 0 });
      const featured = [...rows].sort((a, b) => b.score - a.score).slice(0, 5);
      return { from, to, group: byDay ? 'day' : 'month', totals, byCategory, byTime, byType, featured, rows };
    }
    r.get('/report', (req, res) => {
      if (!canReport(req.user)) throw forbidden('Bạn không có quyền xem báo cáo tương tác Bảng tin');
      const d = reportData(req.query);
      const { page, size, offset } = paging(req.query, 20, 200);
      res.json({ ...d, rows: d.rows.slice(offset, offset + size), total: d.rows.length, page, size });
    });
    r.get('/report/export', (req, res) => {
      if (!canReport(req.user)) throw forbidden('Bạn không có quyền xuất báo cáo tương tác Bảng tin');
      const d = reportData(req.query);
      const num = (label, key) => ({ label, key, type: 'number', width: 12 });
      const buf = buildXlsx([
        { name: 'Theo bài viết', columns: [
          { label: 'Mã', key: 'id', type: 'number', width: 8 }, { label: 'Tiêu đề', key: 'title', width: 50 }, { label: 'Loại', key: 'type_name', width: 14 },
          { label: 'Chuyên mục', key: 'category_name', width: 22 }, { label: 'Người đăng', key: 'author_name', width: 24 }, { label: 'Phòng', key: 'department_name', width: 26 },
          { label: 'Ngày đăng', value: (x) => x.publish_at.slice(0, 10), type: 'date', width: 12 },
          num('Lượt mở', 'view_count'), num('Người xem', 'viewers'), num('Lượt thích', 'likes'), num('Bình luận', 'comments'), num('Lượt lưu', 'saves'), num('Điểm nổi bật', 'score'),
        ], rows: d.rows },
        { name: 'Theo chuyên mục', columns: [{ label: 'Chuyên mục', key: 'key', width: 30 }, num('Số bài', 'posts'), num('Lượt mở', 'views'), num('Người xem', 'viewers'), num('Lượt thích', 'likes'), num('Bình luận', 'comments')], rows: d.byCategory },
        { name: d.group === 'day' ? 'Theo ngày' : 'Theo tháng', columns: [{ label: d.group === 'day' ? 'Ngày' : 'Tháng', key: 'key', width: 14 }, num('Số bài', 'posts'), num('Lượt mở', 'views'), num('Người xem', 'viewers'), num('Lượt thích', 'likes'), num('Bình luận', 'comments')], rows: d.byTime },
        { name: 'Theo loại bài', columns: [{ label: 'Loại bài', key: 'key', width: 22 }, num('Số bài', 'posts'), num('Lượt mở', 'views'), num('Người xem', 'viewers'), num('Lượt thích', 'likes'), num('Bình luận', 'comments')], rows: d.byType },
        { name: 'Bài nổi bật', columns: [{ label: 'Tiêu đề', key: 'title', width: 50 }, { label: 'Chuyên mục', key: 'category_name', width: 22 }, num('Người xem', 'viewers'), num('Lượt thích', 'likes'), num('Bình luận', 'comments'), num('Điểm nổi bật', 'score')], rows: d.featured },
      ]);
      audit.log(req, 'news.report.export', 'news', null, `Xuất báo cáo tương tác Bảng tin từ ${d.from} đến ${d.to}`);
      sendXlsx(res, `bao-cao-tuong-tac-bang-tin_${d.from}_${d.to}.xlsx`, buf);
    });
    function sendXlsx(res, name, buf) {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
      res.send(buf);
    }
    const slug = (s) => unaccent(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'bai-viet';
    r.get('/:id/poll/export', (req, res) => {
      const p = loadPost(req);
      if (p.type !== 'poll') throw badRequest('Bài viết không phải bình chọn');
      if (!svc.canEdit(req.user, p) && !canReport(req.user)) throw forbidden('Chỉ người tạo bình chọn hoặc người có quyền báo cáo được xuất kết quả');
      const poll = svc.inside.getPoll(p.id);
      if (!poll) throw notFound('Không tìm thấy thông tin bình chọn');
      const opts = svc.inside.pollOptions(p.id);
      const voters = db.value('SELECT COUNT(DISTINCT user_id) FROM news_poll_votes WHERE post_id = ?', p.id) || 0;
      const counts = new Map(db.all('SELECT option_id, COUNT(*) AS n FROM news_poll_votes WHERE post_id = ? GROUP BY option_id', p.id).map((x) => [x.option_id, x.n]));
      const sheets = [{
        name: 'Kết quả', columns: [{ label: 'Lựa chọn', key: 'label', width: 50 }, { label: 'Số phiếu', key: 'n', type: 'number', width: 12 }, { label: 'Tỷ lệ (%)', key: 'pct', type: 'number', width: 12 }],
        rows: opts.map((o) => ({ label: o.label, n: counts.get(o.id) || 0, pct: voters ? Math.round(((counts.get(o.id) || 0) / voters) * 1000) / 10 : 0 })).concat([{ label: `Tổng số người bình chọn${poll.anonymous ? ' (ẩn danh)' : ''}`, n: voters, pct: null }]),
      }];
      if (!poll.anonymous) {
        const rows = db.all(`SELECT u.full_name, d.name AS department_name, GROUP_CONCAT(o.label, '; ') AS choices, MIN(v.created_at) AS voted_at
                             FROM news_poll_votes v JOIN users u ON u.id = v.user_id LEFT JOIN departments d ON d.id = u.department_id
                             JOIN news_poll_options o ON o.id = v.option_id WHERE v.post_id = ? GROUP BY v.user_id ORDER BY d.sort_order, u.full_name`, p.id);
        sheets.push({ name: 'Người bình chọn', columns: [{ label: 'Họ và tên', key: 'full_name', width: 28 }, { label: 'Phòng', key: 'department_name', width: 28 }, { label: 'Lựa chọn', key: 'choices', width: 50 }, { label: 'Thời điểm', key: 'voted_at', width: 20 }], rows });
      }
      audit.log(req, 'news.poll_export', 'news_post', p.id, `Xuất kết quả bình chọn: ${p.title}`);
      sendXlsx(res, `ket-qua-binh-chon-${slug(p.title)}.xlsx`, buildXlsx(sheets));
    });
    r.get('/:id/attendees/export', (req, res) => {
      const p = loadPost(req);
      if (p.type !== 'event') throw badRequest('Bài viết không phải sự kiện');
      if (!svc.canEdit(req.user, p) && !canReport(req.user)) throw forbidden('Chỉ người tạo sự kiện hoặc người có quyền báo cáo được xuất danh sách');
      const RS = { going: 'Tham gia', maybe: 'Có thể', not_going: 'Không tham gia' };
      const rows = db.all(`SELECT u.full_name, u.title, d.name AS department_name, r.status, r.note, r.updated_at FROM news_event_rsvps r JOIN users u ON u.id = r.user_id AND u.deleted_at IS NULL
                           LEFT JOIN departments d ON d.id = u.department_id WHERE r.post_id = ?
                           ORDER BY CASE r.status WHEN 'going' THEN 0 WHEN 'maybe' THEN 1 ELSE 2 END, d.sort_order, u.full_name`, p.id);
      audit.log(req, 'news.event_export', 'news_post', p.id, `Xuất danh sách đăng ký sự kiện: ${p.title}`);
      sendXlsx(res, `dang-ky-su-kien-${slug(p.title)}.xlsx`, buildXlsx([{
        name: 'Đăng ký tham dự', columns: [
          { label: 'STT', value: (x) => rows.indexOf(x) + 1, type: 'number', width: 6 }, { label: 'Họ và tên', key: 'full_name', width: 28 }, { label: 'Chức danh', key: 'title', width: 28 },
          { label: 'Phòng', key: 'department_name', width: 28 }, { label: 'Đăng ký', value: (x) => RS[x.status] || x.status, width: 16 }, { label: 'Ghi chú', key: 'note', width: 30 }, { label: 'Cập nhật lúc', key: 'updated_at', width: 20 },
        ], rows,
      }]));
    });

    // ------------------------------------------------------------ Trang Đơn vị
    r.get('/pages', (req, res) => {
      const rows = db.all('SELECT key, title, updated_at, updated_by, sort_order FROM news_pages ORDER BY sort_order, key');
      res.json({ items: rows.map((x) => ({ ...x, updated_by_name: nameOf(x.updated_by) })), can_edit: rbac.can(req.user, PERM.pages) });
    });
    r.get('/pages/:key', (req, res) => {
      if (!PAGE_KEYS[req.params.key]) throw notFound('Không tìm thấy trang');
      const pg = db.get('SELECT * FROM news_pages WHERE key = ?', req.params.key);
      if (!pg) throw notFound('Không tìm thấy trang');
      res.json({ ...pg, body: sanitizeHtml(pg.body), updated_by_name: nameOf(pg.updated_by), can_edit: rbac.can(req.user, PERM.pages) });
    });
    r.put('/pages/:key', ah(async (req, res) => {
      if (!PAGE_KEYS[req.params.key]) throw notFound('Không tìm thấy trang');
      if (!rbac.can(req.user, PERM.pages)) throw forbidden('Bạn không có quyền sửa trang Đơn vị');
      const v = validate(req.body, { title: { type: 'string', required: true, max: 200, label: 'Tiêu đề' }, body: { type: 'string', max: 2000000, trim: false, label: 'Nội dung' } });
      const t = T();
      db.run(`INSERT INTO news_pages (key, title, body, sort_order, updated_by, updated_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(key) DO UPDATE SET title = excluded.title, body = excluded.body, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      req.params.key, v.title, sanitizeHtml(v.body || ''), Object.keys(PAGE_KEYS).indexOf(req.params.key), req.user.id, t, t);
      audit.log(req, 'news.page.update', 'news_page', null, `Cập nhật trang Đơn vị: ${v.title}`);
      res.json({ ok: true });
    }));

    // ------------------------------------------------------------ Thùng rác
    const daysLeft = (s) => Math.max(0, TRASH_DAYS - Math.floor((Date.now() - Date.parse(String(s).replace(' ', 'T'))) / 86400000));
    function trashList(user) {
      const manager = svc.isManager(user) || rbac.isAdmin(user);
      const posts = db.all(`SELECT p.id, p.title, p.type, p.author_id, p.channel_id, p.deleted_at, p.deleted_by, u.full_name AS deleted_by_name, a.full_name AS author_name
                            FROM news_posts p LEFT JOIN users u ON u.id = p.deleted_by LEFT JOIN users a ON a.id = p.author_id
                            WHERE p.deleted_at IS NOT NULL ORDER BY p.deleted_at DESC`)
        .filter((p) => p.author_id === user.id || p.deleted_by === user.id || (manager && (!p.channel_id || svc.isChannelMember(p.channel_id, user.id))))
        .map((p) => ({ kind: 'post', id: p.id, title: p.title, type_name: TYPES[p.type] || p.type, author_name: p.author_name, deleted_at: p.deleted_at, deleted_by_name: p.deleted_by_name, days_left: daysLeft(p.deleted_at) }));
      const kbm = isKbManager(user);
      const kbs = db.all(`SELECT a.id, a.title, a.author_id, a.deleted_at, a.deleted_by, u.full_name AS deleted_by_name, au.full_name AS author_name FROM news_kb_articles a
                          LEFT JOIN users u ON u.id = a.deleted_by LEFT JOIN users au ON au.id = a.author_id WHERE a.deleted_at IS NOT NULL ORDER BY a.deleted_at DESC`)
        .filter((a) => kbm || a.author_id === user.id || a.deleted_by === user.id)
        .map((a) => ({ kind: 'kb', id: a.id, title: a.title, type_name: 'Bài tri thức', author_name: a.author_name, deleted_at: a.deleted_at, deleted_by_name: a.deleted_by_name, days_left: daysLeft(a.deleted_at) }));
      const libs = kbm ? db.all(`SELECT l.id, l.title, l.deleted_at, u.full_name AS deleted_by_name, c.full_name AS author_name FROM news_library l LEFT JOIN users u ON u.id = l.deleted_by
                                 LEFT JOIN users c ON c.id = l.created_by WHERE l.deleted_at IS NOT NULL ORDER BY l.deleted_at DESC`)
        .map((l) => ({ kind: 'lib', id: l.id, title: l.title, type_name: 'Tài liệu thư viện', author_name: l.author_name, deleted_at: l.deleted_at, deleted_by_name: l.deleted_by_name, days_left: daysLeft(l.deleted_at) })) : [];
      return [...posts, ...kbs, ...libs].sort((a, b) => String(b.deleted_at).localeCompare(String(a.deleted_at)));
    }
    r.get('/trash', (req, res) => res.json({ items: trashList(req.user), trash_days: TRASH_DAYS }));
    const findTrash = (req) => {
      const kind = req.params.kind;
      if (!['post', 'kb', 'lib'].includes(kind)) throw notFound('Không tìm thấy mục');
      const it = trashList(req.user).find((x) => x.kind === kind && x.id === toInt(req.params.id));
      if (!it) throw notFound('Không tìm thấy mục trong thùng rác hoặc bạn không có quyền');
      return it;
    };
    const TBL = { post: 'news_posts', kb: 'news_kb_articles', lib: 'news_library' };
    r.post('/trash/:kind/:id/restore', ah(async (req, res) => {
      const it = findTrash(req);
      db.run(`UPDATE ${TBL[it.kind]} SET deleted_at = NULL, deleted_by = NULL, updated_at = ? WHERE id = ?`, T(), it.id);
      audit.log(req, 'news.trash.restore', it.kind === 'post' ? 'news_post' : it.kind === 'kb' ? 'news_kb' : 'news_lib', it.id, `Khôi phục từ thùng rác: ${it.title}`);
      res.json({ ok: true });
    }));
    r.delete('/trash/:kind/:id', ah(async (req, res) => {
      const it = findTrash(req);
      if (it.kind === 'post') purgePost(it.id, req.user.id); else if (it.kind === 'kb') purgeKb(it.id, req.user.id); else purgeLib(it.id, req.user.id);
      audit.log(req, 'news.trash.purge', it.kind === 'post' ? 'news_post' : it.kind === 'kb' ? 'news_kb' : 'news_lib', it.id, `Xóa vĩnh viễn: ${it.title}`);
      res.json({ ok: true });
    }));
  }

  return {
    reviewConfig, isReviewerOf, needsReview, submitForReview, reviewQueue, balance, ledger, settleBounty, refundBounty, points,
    isFollowing, followers, setFollow, getTopic, topicExperts, questionWatchers, notifyNewQuestion,
    getKb, canViewKb, canEditKb, canChangeKbFiles, getLib, isKbManager, purgeExpired, buildRoutes, indexLibrary, PAGE_KEYS, PAGE_SEED, libTypes,
  };
}

module.exports = { makeExtra, PAGE_KEYS, PAGE_SEED, TRASH_DAYS, extractText };
