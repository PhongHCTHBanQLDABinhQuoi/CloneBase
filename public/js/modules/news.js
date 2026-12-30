// Giao diện module BẢNG TIN & DIỄN ĐÀN: bảng tin, thông báo, sự kiện, bình chọn, diễn đàn hỏi – đáp, sáng kiến – góp ý,
// chi tiết bài viết, thống kê đã đọc, đã xem bởi n người, thích, bình luận, xét sáng kiến, quản lý chuyên mục,
// kênh thành viên riêng, khối bên phải (kênh, sự kiện sắp tới, bình chọn chờ bạn, sinh nhật sắp tới, thành viên mới).
// Đợt 3: duyệt bài (hàng chờ duyệt, duyệt/trả lại), đối tượng cá nhân và vai trò, bài đã lưu, hỏi – đáp nâng cấp
// (chủ đề, chuyên gia, bình chọn câu trả lời, đánh dấu sao, theo dõi, điểm thưởng, đánh dấu tri thức), Kho tri thức,
// Thư viện tài liệu, bảng xếp hạng, báo cáo tương tác (xuất Excel), trang Đơn vị, thùng rác 30 ngày.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, $, $$, on, icon, avatar, avatars, userCell, badge, statusBadge, fmtDateTime, fmtDate, fmtTime, relTime, pageHead, tabs, raw,
  empty, loading, modal, formModal, confirmDialog, promptDialog, toast, toastError, textToHtml, qs, dropdownMenu, pager, todayStr, progressBar,
  loadCss, renderFields, download,
} from '../core/ui.js';
import { richView } from './drive.js';
import { mountComments, fileLink, historyTimeline } from '../core/components.js';

export const TYPES = {
  announcement: ['Thông báo', 'red'], post: ['Tin', 'blue'], poll: ['Bình chọn', 'cyan'], event: ['Sự kiện', 'orange'],
  question: ['Hỏi – đáp', 'violet'], idea: ['Sáng kiến – Góp ý', 'green'],
};
export const IDEA_STATUS = {
  new: ['Mới', 'gray'], reviewing: ['Đang xem xét', 'orange'], applied: ['Được áp dụng', 'green'], rejected: ['Không áp dụng', 'red'],
};
const RSVP = { going: ['Tham gia', 'green'], maybe: ['Có thể', 'orange'], not_going: ['Không tham gia', 'gray'] };
const EVENT_STATE = { upcoming: ['Sắp diễn ra', 'blue'], ongoing: ['Đang diễn ra', 'green'], ended: ['Đã kết thúc', 'gray'], cancelled: ['Đã hủy', 'red'] };
const POLL_STATE = { open: ['Đang mở', 'green'], ended: ['Đã hết hạn', 'gray'], closed: ['Đã đóng', 'gray'] };
const POLL_RESULTS = { always: 'Luôn hiện kết quả', voted: 'Hiện sau khi đã bình chọn', closed: 'Hiện khi bình chọn kết thúc' };
const REMIND = [[0, 'Không nhắc'], [15, 'Trước 15 phút'], [30, 'Trước 30 phút'], [60, 'Trước 1 giờ'], [120, 'Trước 2 giờ'], [1440, 'Trước 1 ngày'], [2880, 'Trước 2 ngày']];
const TABS = [
  { key: 'feed', label: 'Bảng tin', icon: 'rss', newType: 'post', newLabel: 'Đăng bài' },
  { key: 'announce', label: 'Thông báo', icon: 'bell', newType: 'announcement', newLabel: 'Đăng thông báo' },
  { key: 'events', label: 'Sự kiện', icon: 'calendar', newType: 'event', newLabel: 'Tạo sự kiện' },
  { key: 'polls', label: 'Bình chọn', icon: 'bar-chart', newType: 'poll', newLabel: 'Tạo bình chọn' },
  { key: 'qa', label: 'Diễn đàn hỏi – đáp', icon: 'help', newType: 'question', newLabel: 'Đặt câu hỏi' },
  { key: 'ideas', label: 'Sáng kiến – Góp ý', icon: 'star', newType: 'idea', newLabel: 'Gửi sáng kiến – góp ý' },
];
const IMPORTANT_TYPES = ['announcement', 'post'];
const CHANNEL_TYPES = ['post', 'announcement', 'poll', 'event', 'question'];
const tabOfType = (type) => ({ question: 'qa', idea: 'ideas', announcement: 'announce', event: 'events', poll: 'polls' }[type] || 'feed');
const canOfficial = () => store.can('news.post') || store.can('news.manage');
/** Quyền đăng theo loại (máy chủ kiểm tra lại); trong kênh: thành viên đăng được, thông báo cần quyền đăng hoặc quản lý kênh. */
const canPostType = (type, channel = null) => {
  if (channel) {
    if (!CHANNEL_TYPES.includes(type) || !channel.is_member) return false;
    return type !== 'announcement' || canOfficial() || channel.my_role === 'owner';
  }
  return ['question', 'idea', 'poll'].includes(type) || canOfficial();
};
const isImage = (f) => /^image\/(png|jpe?g|gif|webp|bmp)$/i.test(f.mime || '');
const safeColor = (c) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '#64748b');
const catBadge = (name, color) => (name ? html`<span class="badge" style="background:${safeColor(color)}1a;color:${safeColor(color)}">${name}</span>` : '');
const chanBadge = (name) => (name ? html`<span class="badge violet">${icon('lock', 'sm')} Kênh ${name}</span>` : '');
const pad2 = (n) => String(n).padStart(2, '0');
/** Khoảng thời gian sự kiện; cùng ngày: "08:00 - 11:00 ngày 07/12/2026". */
function fmtRange(start, end) {
  if (!start) return '';
  if (!end) return fmtDateTime(start);
  if (String(start).slice(0, 10) === String(end).slice(0, 10)) return `${fmtTime(start)} - ${fmtTime(end)} ngày ${fmtDate(start)}`;
  return `${fmtDateTime(start)} đến ${fmtDateTime(end)}`;
}
const remindText = (m) => (REMIND.find(([v]) => v === Number(m)) || [0, m ? `Trước ${m} phút` : 'Không nhắc'])[1];

function postBadges(p, { detail = false } = {}) {
  const me = store.me.id;
  const live = p.status === 'published' && !p.scheduled;
  return html`${p.pinned ? html`<span class="badge orange">${icon('pin', 'sm')} Đã ghim</span>` : ''}
    ${statusBadge(TYPES, p.type)} ${catBadge(p.category_name, p.category_color)} ${chanBadge(p.channel_name)}
    ${p.important ? badge('Quan trọng', 'red') : ''}
    ${p.type === 'idea' ? statusBadge(IDEA_STATUS, p.idea_status || 'new') : ''}
    ${p.type === 'question' ? (p.resolved ? badge('Đã giải đáp', 'green') : badge('Chưa giải đáp', 'gray')) : ''}
    ${p.type === 'poll' && p.poll ? statusBadge(POLL_STATE, p.poll.state) : ''}
    ${p.type === 'event' && p.event ? statusBadge(EVENT_STATE, p.event.state) : ''}
    ${p.status === 'draft' ? badge(p.review_status === 'returned' ? 'Bị trả lại, cần sửa' : 'Nháp', p.review_status === 'returned' ? 'red' : 'gray') : ''}${p.status === 'hidden' ? badge('Đã ẩn', 'gray') : ''}
    ${p.status === 'review' ? badge('Chờ duyệt', 'orange') : ''}${p.topic_name ? badge(p.topic_name, 'violet') : ''}
    ${p.bounty ? badge(`Treo ${p.bounty} điểm`, 'orange') : ''}${p.saved ? html`<span class="badge blue">${icon('flag', 'sm')} Đã lưu</span>` : ''}
    ${p.scheduled ? badge(`Hẹn giờ ${fmtDateTime(p.publish_at)}`, 'cyan') : ''}
    ${live && p.important && p.author_id !== me ? (p.confirmed_at ? badge('Đã xác nhận', 'green') : badge('Chưa xác nhận đã đọc', 'red'))
    : (!detail && p.unread ? badge('Mới', 'blue') : '')}`;
}

// ------------------------------------------------------------------ Biểu mẫu bài viết
/**
 * Hộp thoại đăng / sửa bài. Dùng được từ module khác: import { openPostForm } from './news.js'
 * channels: các kênh người dùng là thành viên (để chọn nơi đăng); channel: kênh mặc định.
 */
export async function openPostForm({ post = null, type = 'post', cats = null, channels = null, channel = null } = {}) {
  if (!cats) cats = await api.get('/news/categories');
  if (!channels) { try { channels = (await api.get('/news/channels')).filter((c) => c.is_member); } catch (_) { channels = []; } }
  const [roles, topics, pts] = await Promise.all([api.get('/news/roles').catch(() => []), api.get('/news/qa/topics').catch(() => []), api.get('/news/points/me').catch(() => null)]);
  const reviewCats = new Set(cats.filter((c) => c.review_required).map((c) => String(c.id)));
  const reviewChans = new Set(channels.filter((c) => c.review_required).map((c) => String(c.id)));
  const t = post ? post.type : type;
  const official = canOfficial();
  const chanOf = (id) => channels.find((c) => String(c.id) === String(id)) || null;
  const typeOpts = Object.entries(TYPES).filter(([k]) => canPostType(k) || channels.some((c) => canPostType(k, c))).map(([value, [label]]) => ({ value, label }));
  const poll = post && post.poll ? post.poll : null;
  const ev = post && post.event ? post.event : null;
  const pollLocked = !!(poll && poll.voter_count);
  const values = post
    ? {
      ...post, publish_at: post.scheduled || post.status === 'draft' ? post.publish_at : '', channel_id: post.channel_id || '',
      poll_options: poll ? poll.options.map((o) => o.label).join('\n') : '', poll_multi: poll ? poll.multi : false, poll_max: poll ? poll.max_choices : null,
      poll_anonymous: poll ? poll.anonymous : false, poll_allow_change: poll ? poll.allow_change : true, poll_results: poll ? poll.results : 'always',
      poll_deadline: poll ? poll.deadline : '',
      ev_start: ev ? ev.start_at : '', ev_end: ev ? ev.end_at : '', ev_location: ev ? ev.location : '', ev_organizer: ev ? ev.organizer : '',
      ev_organizer_user: ev ? ev.organizer_user_id : null, ev_rsvp: ev ? ev.rsvp_enabled : true, ev_rsvp_deadline: ev ? ev.rsvp_deadline : '',
      ev_capacity: ev ? ev.capacity : null, ev_remind: ev ? String(ev.remind_minutes) : '60',
      user_ids: post.user_ids || [], role_codes: post.role_codes || [], qa_topic_id: post.qa_topic_id || '',
      status: post.status === 'review' ? 'published' : post.status,
    }
    : {
      type: t, audience: 'all', allow_comments: true, status: 'published', pinned: false, important: false, channel_id: channel ? channel.id : '',
      poll_allow_change: true, poll_results: 'always', ev_rsvp: true, ev_remind: '60', ev_organizer_user: store.me.id,
    };
  const titleLabel = { question: 'Câu hỏi (tiêu đề)', idea: 'Tên sáng kiến / nội dung góp ý', poll: 'Câu hỏi bình chọn', event: 'Tên sự kiện' }[t] || 'Tiêu đề';
  const bodyHint = {
    question: 'Mô tả cụ thể vướng mắc cần hỏi…',
    idea: 'Thực trạng – giải pháp đề xuất – hiệu quả dự kiến (tiết kiệm thời gian, chi phí; nâng cao chất lượng…)',
    poll: 'Mô tả thêm (không bắt buộc)', event: 'Nội dung, chương trình sự kiện…',
  }[t] || 'Nội dung bài viết…';
  const fields = [
    !post && typeOpts.length > 1 ? { name: 'type', label: 'Loại bài', type: 'select', options: typeOpts, required: true } : { name: 'type', type: 'hidden', value: t },
    channels.length ? { name: 'channel_id', label: 'Nơi đăng', type: 'select', options: channels.map((c) => ({ value: c.id, label: `Kênh ${c.name} (chỉ thành viên)` })), placeholder: 'Bảng tin chung' } : null,
    { name: 'category_id', label: 'Chuyên mục', type: 'select', numeric: true, options: cats.map((c) => ({ value: c.id, label: c.review_required ? `${c.name} (duyệt trước khi đăng)` : c.name })), placeholder: '— Không chọn —' },
    { name: 'qa_topic_id', label: 'Chủ đề hỏi – đáp', type: 'select', numeric: true, options: topics.map((x) => ({ value: x.id, label: x.expert_ids.length ? `${x.name} (có chuyên gia)` : x.name })), placeholder: '— Không chọn —' },
    !post && pts ? { name: 'bounty', label: `Treo điểm thưởng (bạn còn ${pts.balance} điểm, tối đa ${pts.max_bounty})`, type: 'number', min: 0, max: Math.min(pts.balance, pts.max_bounty), help: 'Người có câu trả lời được chấp nhận nhận số điểm này' } : null,
    { name: 'title', label: titleLabel, required: true, full: true, maxlength: 300 },
    { name: 'body', label: 'Nội dung', type: 'textarea', rows: t === 'poll' ? 3 : 8, full: true, placeholder: bodyHint, help: 'Văn bản thuần; liên kết http(s) được tự nhận dạng; gõ @tên đăng nhập để nhắc đồng nghiệp' },
    // ---- Bình chọn
    { name: 'sec_poll', type: 'section', label: 'Bình chọn' },
    { name: 'poll_options', label: 'Các lựa chọn (mỗi dòng một lựa chọn)', type: 'textarea', rows: 5, full: true, disabled: pollLocked,
      help: pollLocked ? 'Bình chọn đã có phiếu: không sửa được các lựa chọn và cách chọn' : 'Tối thiểu 2, tối đa 30 lựa chọn',
      validate: (v, all) => (all.type === 'poll' && String(v || '').split('\n').map((s) => s.trim()).filter(Boolean).length < 2 ? 'Nhập ít nhất 2 lựa chọn' : '') },
    { name: 'poll_multi', label: 'Cách chọn', type: 'checkbox', checkLabel: 'Cho phép chọn nhiều lựa chọn', disabled: pollLocked },
    { name: 'poll_max', label: 'Số lựa chọn tối đa (để trống = không giới hạn)', type: 'number', min: 2, disabled: pollLocked },
    { name: 'poll_anonymous', label: 'Người chọn', type: 'checkbox', checkLabel: 'Ẩn danh (không ai xem được ai đã chọn gì)', disabled: !!(pollLocked && poll.anonymous) },
    { name: 'poll_allow_change', label: 'Đổi lựa chọn', type: 'checkbox', checkLabel: 'Cho phép đổi hoặc rút lại lựa chọn trước hạn' },
    { name: 'poll_results', label: 'Hiển thị kết quả', type: 'select', required: true, options: Object.entries(POLL_RESULTS).map(([value, label]) => ({ value, label })) },
    { name: 'poll_deadline', label: 'Hạn bình chọn (không bắt buộc)', type: 'datetime', help: 'Để trống: mở đến khi người tạo đóng bình chọn' },
    // ---- Sự kiện
    { name: 'sec_event', type: 'section', label: 'Sự kiện' },
    { name: 'ev_start', label: 'Bắt đầu', type: 'datetime', required: false, validate: (v, all) => (all.type === 'event' && !v ? 'Nhập thời gian bắt đầu' : '') },
    { name: 'ev_end', label: 'Kết thúc', type: 'datetime' },
    { name: 'ev_location', label: 'Địa điểm', full: true, maxlength: 300, placeholder: 'VD: Hội trường tầng 3' },
    { name: 'ev_organizer', label: 'Đơn vị tổ chức', maxlength: 200, placeholder: 'VD: Công đoàn cơ sở' },
    { name: 'ev_organizer_user', label: 'Người tổ chức', type: 'user' },
    { name: 'ev_rsvp', label: 'Đăng ký tham dự', type: 'checkbox', checkLabel: 'Cho phép đăng ký tham gia / có thể / không tham gia' },
    { name: 'ev_rsvp_deadline', label: 'Hạn đăng ký (không bắt buộc)', type: 'datetime' },
    { name: 'ev_capacity', label: 'Số người tối đa (không bắt buộc)', type: 'number', min: 1 },
    { name: 'ev_remind', label: 'Nhắc người tham gia', type: 'select', required: true, options: REMIND.map(([v, l]) => ({ value: String(v), label: l })) },
    // ---- Đối tượng, tùy chọn
    { name: 'sec_opt', type: 'section', label: 'Đối tượng và tùy chọn' },
    { name: 'audience', label: 'Đối tượng nhận', type: 'radio', required: true, options: [{ value: 'all', label: 'Toàn cơ quan' }, { value: 'depts', label: 'Chọn phòng, cá nhân, vai trò' }] },
    { name: 'dept_ids', label: 'Phòng nhận (gồm tổ, phòng trực thuộc)', type: 'checks', options: store.depts.map((d) => ({ value: d.id, label: d.name })),
      validate: (v, all) => (all.audience === 'depts' && !all.channel_id && !(v || []).length && !(all.user_ids || []).length && !(all.role_codes || []).length ? 'Chọn ít nhất một phòng, cá nhân hoặc vai trò' : '') },
    { name: 'user_ids', label: 'Cá nhân nhận', type: 'users' },
    { name: 'role_codes', label: 'Vai trò nhận', type: 'checks', options: roles.map((r) => ({ value: r.code, label: r.name })) },
    official ? { name: 'pinned', label: 'Ghim', type: 'checkbox', checkLabel: 'Ghim lên đầu danh sách' } : null,
    official ? { name: 'important', label: 'Quan trọng', type: 'checkbox', checkLabel: 'Yêu cầu người nhận xác nhận đã đọc' } : null,
    { name: 'allow_comments', label: 'Bình luận', type: 'checkbox', checkLabel: 'Cho phép bình luận' },
    { name: 'status', label: 'Trạng thái', type: 'select', required: true,
      options: [{ value: 'published', label: 'Đăng' }, { value: 'draft', label: 'Lưu nháp' }, post ? { value: 'hidden', label: 'Ẩn bài' } : null].filter(Boolean) },
    { name: 'publish_at', label: 'Hẹn giờ đăng (không bắt buộc)', type: 'datetime', help: 'Để trống: đăng ngay khi lưu' },
    { name: 'file_ids', label: post ? 'Thêm tệp, ảnh đính kèm' : 'Tệp, ảnh đính kèm', type: 'files' },
  ].filter(Boolean);
  const label = TYPES[t] ? TYPES[t][0].toLowerCase() : 'bài';
  const POLL_F = ['sec_poll', 'poll_options', 'poll_multi', 'poll_max', 'poll_anonymous', 'poll_allow_change', 'poll_results', 'poll_deadline'];
  const EV_F = ['sec_event', 'ev_start', 'ev_end', 'ev_location', 'ev_organizer', 'ev_organizer_user', 'ev_rsvp', 'ev_rsvp_deadline', 'ev_capacity', 'ev_remind'];
  return formModal({
    title: post ? `Sửa ${label}` : ({ question: 'Đặt câu hỏi', idea: 'Gửi sáng kiến – góp ý', announcement: 'Đăng thông báo', poll: 'Tạo bình chọn', event: 'Tạo sự kiện' }[t] || 'Đăng bài'),
    size: 'lg', fields, values, submitText: post ? 'Lưu' : 'Đăng',
    intro: html`${channel && !post ? html`<div class="small muted">${icon('lock', 'sm')} Bài đăng trong kênh <b>${channel.name}</b> chỉ thành viên kênh xem được.</div>` : ''}
      <div class="small nws-reviewnote" data-reviewnote style="display:none">${icon('clock', 'sm')} Chuyên mục, kênh này bật duyệt trước khi đăng: bài sẽ chuyển tới người duyệt, chỉ hiển thị khi được duyệt.</div>
      ${post && post.status === 'review' ? html`<div class="small nws-reviewnote">${icon('clock', 'sm')} Bài đang chờ duyệt; sửa xong bài vẫn ở trạng thái chờ duyệt.</div>` : ''}`,
    onChange: (v, form) => {
      const inChan = !!v.channel_id;
      form.show('audience', !inChan);
      form.show('dept_ids', !inChan && v.audience === 'depts');
      form.show('user_ids', !inChan && v.audience === 'depts');
      form.show('role_codes', !inChan && v.audience === 'depts');
      form.show('qa_topic_id', v.type === 'question');
      form.show('bounty', v.type === 'question');
      const rv = !(post && post.notified_at) && (inChan ? reviewChans.has(String(v.channel_id)) : reviewCats.has(String(v.category_id || '')));
      const note = $('[data-reviewnote]', form.container.closest('.modal') || document);
      if (note) note.style.display = rv && v.status === 'published' ? '' : 'none';
      form.show('important', IMPORTANT_TYPES.includes(v.type));
      form.show('allow_comments', v.type !== 'question');
      form.show('publish_at', v.status !== 'hidden');
      form.show('category_id', v.type !== 'poll');
      POLL_F.forEach((n) => form.show(n, v.type === 'poll'));
      form.show('poll_max', v.type === 'poll' && !!v.poll_multi);
      EV_F.forEach((n) => form.show(n, v.type === 'event'));
      // Tiêu đề nhóm (section) không có data-field: ẩn/hiện theo nội dung chữ
      $$('.section-title', form.container).forEach((s) => {
        if (s.textContent === 'Bình chọn') s.style.display = v.type === 'poll' ? '' : 'none';
        if (s.textContent === 'Sự kiện') s.style.display = v.type === 'event' ? '' : 'none';
      });
      form.show('ev_rsvp_deadline', v.type === 'event' && !!v.ev_rsvp);
      form.show('ev_capacity', v.type === 'event' && !!v.ev_rsvp);
      const c = chanOf(v.channel_id);
      if (!post && c && !canPostType(v.type, c)) form.setValue('channel_id', '');
    },
    onSubmit: async (data) => {
      const body = { ...data };
      for (const k of Object.keys(body)) if (/^(poll_|ev_|sec_)/.test(k)) delete body[k];
      body.channel_id = data.channel_id ? Number(data.channel_id) : null;
      if (body.channel_id) { body.audience = 'all'; body.dept_ids = []; }
      if (body.audience !== 'depts') { body.dept_ids = []; body.user_ids = []; body.role_codes = []; }
      if (body.type !== 'question') { delete body.qa_topic_id; delete body.bounty; } else if (!body.bounty) delete body.bounty;
      if (!IMPORTANT_TYPES.includes(body.type)) body.important = false;
      if (body.type === 'poll') {
        body.poll = {
          multi: !!data.poll_multi, max_choices: data.poll_multi && data.poll_max ? Number(data.poll_max) : null, anonymous: !!data.poll_anonymous,
          allow_change: !!data.poll_allow_change, results: data.poll_results || 'always', deadline: data.poll_deadline || null,
        };
        if (!pollLocked) body.poll.options = String(data.poll_options || '').split('\n').map((s) => s.trim()).filter(Boolean);
        else { delete body.poll.multi; delete body.poll.max_choices; }
      }
      if (body.type === 'event') {
        body.event = {
          start_at: data.ev_start, end_at: data.ev_end || null, location: data.ev_location || null, organizer: data.ev_organizer || null,
          organizer_user_id: data.ev_organizer_user || null, rsvp_enabled: !!data.ev_rsvp, rsvp_deadline: data.ev_rsvp ? data.ev_rsvp_deadline || null : null,
          capacity: data.ev_rsvp && data.ev_capacity ? Number(data.ev_capacity) : null, remind_minutes: Number(data.ev_remind || 0),
        };
      }
      if (post) {
        delete body.type;
        if ((post.channel_id || null) === body.channel_id) delete body.channel_id;
        // Bài đã đăng: để trống giờ đăng nghĩa là giữ nguyên thời điểm đăng cũ
        if (!body.publish_at && !post.scheduled && post.status !== 'draft') delete body.publish_at;
        const rr = await api.put(`/news/${post.id}`, body);
        toast(rr.review ? 'Đã lưu và gửi duyệt' : 'Đã lưu', 'success');
        return { id: post.id };
      }
      const r = await api.post('/news', body);
      toast(r.review ? 'Đã gửi bài tới người duyệt' : r.status === 'draft' ? 'Đã lưu nháp' : r.scheduled ? 'Đã hẹn giờ đăng' : 'Đã đăng', 'success');
      return r;
    },
  });
}

// ------------------------------------------------------------------ Chuyên mục
async function openCategories(onChanged) {
  const m = modal({
    title: 'Chuyên mục Bảng tin', size: 'lg', body: loading(),
    footer: html`<button class="btn left" data-add>${icon('plus', 'sm')} Thêm chuyên mục</button><button class="btn primary" data-close>Đóng</button>`,
    onClose: () => { if (onChanged) onChanged(); },
  });
  let cats = [];
  async function load() {
    cats = await api.get('/news/categories');
    m.body.innerHTML = String(cats.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Chuyên mục</th><th>Mô tả</th><th class="num">Thứ tự</th><th class="num">Số bài</th><th></th></tr></thead>
      <tbody>${cats.map((c) => html`<tr><td>${catBadge(c.name, c.color)}${c.review_required ? html` ${badge(`Duyệt trước khi đăng${c.reviewer_ids.length ? `, ${c.reviewer_ids.length} người duyệt` : ''}`, 'orange')}` : ''}</td><td class="small">${c.description || ''}</td><td class="num">${c.sort_order ?? ''}</td><td class="num">${c.post_count}</td>
        <td class="nowrap"><button class="btn xs ghost" data-edit="${c.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-delcat="${c.id}" title="Xóa">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>`
      : empty('Chưa có chuyên mục'));
  }
  const edit = async (c) => {
    const r = await formModal({
      title: c ? 'Sửa chuyên mục' : 'Thêm chuyên mục', size: 'sm', values: c || { color: '#2563eb' },
      fields: [
        { name: 'name', label: 'Tên chuyên mục', required: true, full: true, maxlength: 120 },
        { name: 'description', label: 'Mô tả', type: 'textarea', rows: 2 },
        { name: 'color', label: 'Màu', type: 'color' }, { name: 'sort_order', label: 'Thứ tự', type: 'number', min: 0 },
        { name: 'review_required', label: 'Duyệt bài', type: 'checkbox', checkLabel: 'Bài đăng vào chuyên mục phải được duyệt trước khi hiển thị' },
        { name: 'reviewer_ids', label: 'Người duyệt (để trống: người quản lý Bảng tin)', type: 'users' },
      ],
      onSubmit: (v) => (c ? api.put(`/news/categories/${c.id}`, v) : api.post('/news/categories', v)),
    });
    if (r) { toast('Đã lưu chuyên mục', 'success'); await load(); }
  };
  on(m.el, 'click', '[data-add]', () => edit(null));
  on(m.body, 'click', '[data-edit]', (e, t) => edit(cats.find((c) => String(c.id) === t.dataset.edit)));
  on(m.body, 'click', '[data-delcat]', async (e, t) => {
    const c = cats.find((x) => String(x.id) === t.dataset.delcat);
    if (!(await confirmDialog(`Xóa chuyên mục “${c.name}”? Các bài viết thuộc chuyên mục vẫn được giữ.`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/news/categories/${c.id}`); toast('Đã xóa', 'success'); await load(); } catch (err) { toastError(err); }
  });
  await load();
}

// ------------------------------------------------------------------ Kênh thành viên riêng
async function openChannelForm(ch = null) {
  let detail = null;
  if (ch) detail = await api.get(`/news/channels/${ch.id}`);
  const members = detail ? detail.members.map((x) => x.user_id) : [];
  const owners = detail ? detail.members.filter((x) => x.role === 'owner').map((x) => x.user_id) : [];
  const r = await formModal({
    title: ch ? `Sửa kênh ${ch.name}` : 'Tạo kênh thành viên riêng', size: 'lg',
    intro: html`<div class="small muted">Bài đăng trong kênh chỉ thành viên kênh xem được (kể cả quản trị hệ thống cũng phải là thành viên). Người tạo kênh luôn là người quản lý kênh.</div>`,
    values: detail ? { name: detail.name, description: detail.description, member_ids: members, owner_ids: owners, review_required: detail.review_required, reviewer_ids: detail.reviewer_ids || [] } : { member_ids: [], owner_ids: [] },
    fields: [
      { name: 'name', label: 'Tên kênh', required: true, full: true, maxlength: 120, placeholder: 'VD: Tổ công tác dự án Metro số 2' },
      { name: 'description', label: 'Mô tả', type: 'textarea', rows: 2 },
      { name: 'member_ids', label: 'Thành viên', type: 'users' },
      { name: 'owner_ids', label: 'Người quản lý kênh (thêm, bớt thành viên)', type: 'users' },
      { name: 'review_required', label: 'Duyệt bài', type: 'checkbox', checkLabel: 'Bài đăng trong kênh phải được duyệt trước khi hiển thị' },
      { name: 'reviewer_ids', label: 'Người duyệt (thành viên kênh; để trống: người quản lý kênh)', type: 'users' },
    ],
    submitText: ch ? 'Lưu' : 'Tạo kênh',
    onSubmit: (v) => (ch ? api.put(`/news/channels/${ch.id}`, v).then(() => ({ id: ch.id })) : api.post('/news/channels', v)),
  });
  if (r) toast(ch ? 'Đã lưu kênh' : 'Đã tạo kênh', 'success');
  return r;
}
async function openChannelsAdmin(onChanged) {
  const m = modal({
    title: 'Kênh thành viên riêng', size: 'lg', body: loading(),
    footer: html`<button class="btn left" data-add>${icon('plus', 'sm')} Tạo kênh</button><button class="btn primary" data-close>Đóng</button>`,
    onClose: () => { if (onChanged) onChanged(); },
  });
  let rows = [];
  async function load() {
    rows = await api.get('/news/channels');
    m.body.innerHTML = String(rows.length ? html`<div class="small muted mb">Người quản lý Bảng tin quản lý được tên kênh, thành viên nhưng chỉ xem được bài trong kênh khi là thành viên.</div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Kênh</th><th class="num">Thành viên</th><th>Bạn</th><th></th></tr></thead>
      <tbody>${rows.map((c) => html`<tr><td><div class="bold">${c.name}</div><div class="small muted">${c.description || ''}</div></td><td class="num">${c.member_count}</td>
        <td class="small">${c.is_member ? (c.my_role === 'owner' ? 'Quản lý kênh' : 'Thành viên') : html`<span class="muted">Không là thành viên</span>`}</td>
        <td class="nowrap">${c.is_member ? html`<a class="btn xs ghost" href="#/news?channel=${c.id}" data-close>${icon('eye', 'sm')}</a>` : ''}
          ${c.can_manage ? html`<button class="btn xs ghost" data-edit="${c.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-delch="${c.id}" title="Xóa">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>`
      : empty('Chưa có kênh nào', 'lock'));
  }
  on(m.el, 'click', '[data-add]', async () => { if (await openChannelForm(null)) load(); });
  on(m.body, 'click', '[data-edit]', async (e, t) => { if (await openChannelForm(rows.find((c) => String(c.id) === t.dataset.edit))) load(); });
  on(m.body, 'click', '[data-delch]', async (e, t) => {
    const c = rows.find((x) => String(x.id) === t.dataset.delch);
    if (!(await confirmDialog(`Xóa kênh “${c.name}”? Bài trong kênh sẽ không còn hiển thị với thành viên (tác giả vẫn xem được bài của mình).`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/news/channels/${c.id}`); toast('Đã xóa kênh', 'success'); load(); } catch (err) { toastError(err); }
  });
  await load();
}

// ------------------------------------------------------------------ Danh sách
function pollBrief(p) {
  const v = p.poll;
  if (!v) return '';
  const lines = v.show_results ? v.options.slice(0, 4).map((o) => html`<div class="row small" style="gap:8px">
      <span class="ellipsis" style="width:42%">${o.mine ? html`<b>${o.label}</b>` : o.label}</span><div style="flex:1">${progressBar(o.pct, o.mine ? 'green' : '')}</div>
      <span class="nowrap muted" style="width:92px;text-align:right">${o.count} phiếu, ${o.pct}%</span></div>`) : '';
  return html`<div class="mt" style="padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-ctl);background:var(--surface-2)">
    ${lines}${v.show_results && v.options.length > 4 ? html`<div class="small muted">và ${v.options.length - 4} lựa chọn khác</div>` : ''}
    <div class="row wrap small muted ${v.show_results ? 'mt' : ''}">${icon('bar-chart', 'sm')}<span>${v.options.length} lựa chọn, ${v.voter_count} người đã bình chọn${v.multi ? ', chọn nhiều' : ''}${v.anonymous ? ', ẩn danh' : ''}${v.deadline ? `, hạn ${fmtDateTime(v.deadline)}` : ''}</span>
      ${v.voted ? badge('Bạn đã bình chọn', 'green') : v.open ? badge('Chưa bình chọn', 'blue') : ''}</div></div>`;
}
function eventBrief(p) {
  const e = p.event;
  if (!e) return '';
  return html`<div class="mt row wrap small" style="padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-ctl);background:var(--surface-2);gap:14px">
    <span>${icon('calendar', 'sm')} ${fmtRange(e.start_at, e.end_at)}</span>${e.location ? html`<span>${icon('map-pin', 'sm')} ${e.location}</span>` : ''}
    ${e.rsvp_enabled ? html`<span class="muted">${e.counts.going} người tham gia</span>` : ''}
    ${e.my_rsvp ? statusBadge(RSVP, e.my_rsvp) : (e.can_rsvp ? badge('Chưa đăng ký', 'blue') : '')}</div>`;
}
function postCard(p) {
  const author = { full_name: p.author_name, avatar_color: p.author_color };
  return html`<div class="card card-body mb" style="${p.unread ? 'border-left:4px solid var(--primary)' : ''}">
    <div class="row wrap mb">${postBadges(p)}</div>
    <div class="row" style="align-items:flex-start;gap:14px">
      ${p.cover_file_id ? html`<a href="#/news/${p.id}"><img src="/api/files/${p.cover_file_id}?inline=1" alt="" loading="lazy" style="width:132px;height:88px;object-fit:cover;border-radius:8px;border:1px solid var(--border)"></a>` : ''}
      <div style="flex:1;min-width:0"><a href="#/news/${p.id}" class="${p.unread ? 'bold' : ''}" style="font-size:16px;font-weight:600;color:var(--text)">${p.title}</a>
        ${p.excerpt ? html`<div class="muted pre" style="margin-top:4px;max-height:4.4em;overflow:hidden">${p.excerpt}</div>` : ''}
        ${p.type === 'poll' ? pollBrief(p) : ''}${p.type === 'event' ? eventBrief(p) : ''}</div>
    </div>
    <div class="row wrap small muted mt">${avatar(author, 'sm')}<span>${p.author_name || ''}, ${relTime(p.publish_at || p.created_at)}</span>
      <span class="ml-auto row"><span class="${p.liked ? 'text-success' : ''}" title="Lượt thích">${icon('thumbs-up', 'sm')} ${p.like_count}</span><span title="Bình luận">${icon('message', 'sm')} ${p.comment_count}</span>
      ${p.file_count ? html`<span title="Tệp đính kèm">${icon('paperclip', 'sm')} ${p.file_count}</span>` : ''}<span title="Đã xem bởi ${p.viewer_count || 0} người">${icon('eye', 'sm')} ${p.viewer_count || 0}</span></span></div>
  </div>`;
}

/** Khối bên phải trang Bảng tin. */
function sidebarHtml(sb, currentChannel, unitPages = []) {
  const today = todayStr();
  const bdLabel = (b) => (b.is_today ? 'Hôm nay' : b.days_left === 1 ? 'Ngày mai' : `${pad2(b.day)}/${pad2(b.month)}`);
  const recent = (s) => s && (Date.now() - new Date(String(s).replace(' ', 'T')).getTime()) < 7 * 86400000;
  return html`<div class="stack">
    ${unitPages.length ? html`<div class="card"><div class="card-head">${icon('home', 'sm')}<h3>Về đơn vị</h3></div><div class="card-body tight"><div class="list">
      ${unitPages.map((x) => html`<a class="list-item" href="#/news/unit?key=${x.key}" style="padding:8px 14px"><span class="grow">${x.title}</span>${recent(x.updated_at) && x.updated_by ? badge('Mới cập nhật', 'blue') : ''}</a>`)}</div></div></div>` : ''}
    <div class="card"><div class="card-head">${icon('lock', 'sm')}<h3>Kênh của tôi</h3><div class="actions">
      ${sb.can_create_channel ? html`<button class="btn xs" data-act="newchan" title="Tạo kênh">${icon('plus', 'sm')}</button>` : ''}
      ${store.can('news.manage') ? html`<button class="btn xs ghost" data-act="chans" title="Quản lý kênh">${icon('settings', 'sm')}</button>` : ''}</div></div>
      <div class="card-body tight"><div class="list">
        <a class="list-item" href="#/news" style="padding:8px 14px;${!currentChannel ? 'background:var(--accent-50);font-weight:600' : ''}">${icon('rss', 'sm')}<span class="grow">Bảng tin chung</span></a>
        ${sb.channels.map((c) => html`<a class="list-item" href="#/news?channel=${c.id}" style="padding:8px 14px;${currentChannel && currentChannel.id === c.id ? 'background:var(--accent-50);font-weight:600' : ''}">
          ${icon('users', 'sm')}<span class="grow ellipsis">${c.name}</span>${c.unread ? html`<span class="badge blue">${c.unread}</span>` : html`<span class="small muted">${c.member_count}</span>`}</a>`)}
        ${!sb.channels.length ? html`<div class="small muted" style="padding:8px 14px">Bạn chưa thuộc kênh nào</div>` : ''}</div></div></div>
    ${sb.events.length ? html`<div class="card"><div class="card-head">${icon('calendar', 'sm')}<h3>Sự kiện sắp tới</h3><div class="actions"><a class="btn xs ghost" href="#/news?tab=events">Tất cả</a></div></div>
      <div class="card-body tight"><div class="list">${sb.events.map((e) => html`<a class="list-item" href="#/news/${e.id}" style="padding:9px 14px;align-items:flex-start">
        <div style="min-width:46px;text-align:center;border:1px solid var(--line);border-radius:var(--r-ctl);padding:2px 0"><div class="small muted">Th${String(e.start_at).slice(5, 7)}</div><b style="font-family:var(--font-head);font-size:17px">${String(e.start_at).slice(8, 10)}</b></div>
        <div class="grow"><div class="title" style="white-space:normal">${e.title}</div><div class="small muted">${fmtTime(e.start_at)}${e.location ? `, ${e.location}` : ''}</div>
          ${e.my_rsvp ? statusBadge(RSVP, e.my_rsvp) : ''}</div></a>`)}</div></div></div>` : ''}
    ${sb.polls.length ? html`<div class="card"><div class="card-head">${icon('bar-chart', 'sm')}<h3>Bình chọn chờ bạn</h3></div>
      <div class="card-body tight"><div class="list">${sb.polls.map((p) => html`<a class="list-item" href="#/news/${p.id}" style="padding:9px 14px">
        <div class="grow"><div class="title" style="white-space:normal">${p.title}</div>${p.deadline ? html`<div class="small muted">Hạn ${fmtDateTime(p.deadline)}</div>` : ''}</div></a>`)}</div></div></div>` : ''}
    <div class="card"><div class="card-head">${icon('award', 'sm')}<h3>Sinh nhật sắp tới</h3></div>
      <div class="card-body tight"><div class="list">${sb.birthdays.length ? sb.birthdays.map((b) => html`<div class="list-item" style="padding:8px 14px">
        ${avatar({ full_name: b.full_name, avatar_color: b.avatar_color }, 'sm')}<div class="grow"><div class="${b.is_today ? 'bold' : ''}">${b.full_name}</div><div class="small muted ellipsis">${b.department_name || b.title || ''}</div></div>
        ${b.is_today ? badge('Hôm nay', 'orange') : html`<span class="small nowrap">${bdLabel(b)}</span>`}</div>`)
    : html`<div class="small muted" style="padding:10px 14px">Không có sinh nhật trong ${sb.birthday_days} ngày tới</div>`}</div>
      <div style="padding:8px 14px;border-top:1px solid var(--line)"><label class="check small"><input type="checkbox" data-act="hidebd" ${sb.prefs.hide_birthday ? raw('checked') : ''}> Không hiện sinh nhật của tôi</label>
        <div class="small muted">Chỉ hiện ngày và tháng, không hiện năm sinh.</div></div></div></div>
    <div class="card"><div class="card-head">${icon('user-check', 'sm')}<h3>Thành viên mới</h3>${sb.new_member_count ? html`<div class="actions"><span class="small muted">${sb.new_member_count} người trong 30 ngày</span></div>` : ''}</div>
      <div class="card-body tight"><div class="list">${sb.new_members.length ? sb.new_members.map((u) => html`<div class="list-item" style="padding:8px 14px">
        ${avatar({ full_name: u.full_name, avatar_color: u.avatar_color }, 'sm')}<div class="grow"><div>${u.full_name}</div><div class="small muted ellipsis">${[u.title, u.department_name].filter(Boolean).join(', ')}</div></div>
        <span class="small muted nowrap">${u.joined_on === today ? 'Hôm nay' : fmtDate(u.joined_on)}</span></div>`)
    : html`<div class="small muted" style="padding:10px 14px">Không có thành viên mới trong 30 ngày qua</div>`}</div></div></div>
  </div>`;
}

async function listPage(el, ctx) {
  ctx.setTitle('Bảng tin');
  loadCss('/css/m-news.css');
  const q = ctx.query;
  const channelId = Number(q.channel) || null;
  const tab = TABS.find((t) => t.key === q.tab) || TABS[0];
  const page = Math.max(1, Number(q.page) || 1);
  const filter = {
    tab: channelId ? '' : tab.key, channel_id: channelId || '', page, size: 15, q: q.q, category_id: q.category_id, type: q.type, unread: q.unread,
    unconfirmed: q.unconfirmed, status: q.status, mine: q.mine, idea_status: q.idea_status, resolved: q.resolved,
    saved: q.saved, starred: q.starred, following: q.following, topic_id: q.topic_id, bounty: q.bounty,
  };
  const [reviewCount, unitPages, topics] = await Promise.all([
    api.get('/news/review/count').catch(() => ({ count: 0 })), api.get('/news/pages').catch(() => ({ items: [] })),
    tab.key === 'qa' ? api.get('/news/qa/topics').catch(() => []) : Promise.resolve([]),
  ]);
  const [cats, counts, data, sb, chan] = await Promise.all([
    api.get('/news/categories'), api.get('/news/counts'), api.get('/news', filter),
    api.get('/news/sidebar').catch(() => ({ birthdays: [], new_members: [], events: [], polls: [], channels: [], prefs: {}, birthday_days: 30 })),
    channelId ? api.get(`/news/channels/${channelId}`).catch((e) => ({ error: e.message })) : Promise.resolve(null),
  ]);
  if (chan && chan.error) {
    el.innerHTML = String(html`${pageHead({ title: 'Kênh thành viên riêng', crumbs: html`<a href="#/news">Bảng tin</a>` })}
      <div class="card">${empty(chan.error, 'lock')}</div>`);
    return;
  }
  const myChannels = (sb.channels || []).filter((c) => c.is_member);
  if (chan) ctx.setTitle(`Kênh ${chan.name}`);
  const link = (patch) => `#/news${qs({ ...q, page: '', ...patch })}`;
  const sel = (a, b) => (String(a ?? '') === String(b ?? '') ? raw('selected') : '');
  const newType = chan ? 'post' : tab.newType;
  const canNew = chan ? canPostType('post', chan) : canPostType(newType);
  el.innerHTML = String(html`${pageHead({
    title: chan ? html`${icon('lock')} Kênh ${chan.name}` : 'Bảng tin',
    crumbs: chan ? html`<a href="#/news">Bảng tin</a>` : '',
    sub: chan ? (chan.description || `${chan.member_count} thành viên, chỉ thành viên kênh xem được bài`) : 'Thông báo nội bộ – Tin hoạt động – Sự kiện, bình chọn – Diễn đàn hỏi đáp – Sáng kiến, góp ý',
    actions: html`${reviewCount.count ? html`<a class="btn" href="#/news/review">${icon('clock', 'sm')} Chờ duyệt <span class="badge orange">${reviewCount.count}</span></a>` : ''}
      ${(store.can('news.report') || store.can('news.manage')) && !chan ? html`<a class="btn" href="#/news/report">${icon('bar-chart', 'sm')} Báo cáo</a>` : ''}
      <a class="btn ghost" href="#/news/trash" title="Thùng rác">${icon('trash', 'sm')}</a>
      ${store.can('news.manage') && !chan ? html`<button class="btn" data-act="cats">${icon('list', 'sm')} Chuyên mục</button>` : ''}
      ${tab.key === 'qa' && !chan ? html`<button class="btn" data-act="topics">${icon('help', 'sm')} Chủ đề</button><button class="btn" data-act="points">${icon('award', 'sm')} Điểm thưởng</button><a class="btn" href="#/news/kb?tab=leaderboard">Xếp hạng</a>` : ''}
      ${chan && chan.can_manage ? html`<button class="btn" data-act="editchan">${icon('users', 'sm')} Thành viên kênh</button>` : ''}
      ${chan && chan.is_member && chan.owner_id !== store.me.id ? html`<button class="btn ghost" data-act="leavechan">Rời kênh</button>` : ''}
      ${chan ? '' : html`<button class="btn" data-act="readall" title="Đánh dấu đã đọc tất cả bài trong thẻ này">${icon('check', 'sm')} Đã đọc hết</button>`}
      ${canNew ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} ${chan ? 'Đăng trong kênh' : tab.newLabel}</button>` : ''}`,
  })}
    ${chan ? '' : subNav('news')}${chan ? html`<div class="card card-body mb row wrap">${avatars(chan.members.map((x) => x.user_id), 12)}<span class="small muted">${chan.members.length} thành viên</span>
      ${chan.is_member ? '' : html`<span class="badge orange">Bạn không phải thành viên — chỉ quản lý được kênh</span>`}</div>`
    : tabs(TABS.map((t) => ({ key: t.key, label: t.label, icon: t.icon, href: `#/news?tab=${t.key}`, count: counts[t.key] || null })), tab.key)}
    <div class="grid side"><div>
    ${counts.unconfirmed && q.unconfirmed !== '1' && !chan ? html`<div class="card card-body mb row" style="border-left:4px solid var(--danger-600)">${icon('alert')}
      <div>Bạn có <b>${counts.unconfirmed}</b> thông báo quan trọng chưa xác nhận đã đọc.</div><a class="btn sm ml-auto" href="#/news?tab=feed&unconfirmed=1">Xem ngay</a></div>` : ''}
    <div class="filters">
      <input type="search" placeholder="Tìm theo tiêu đề, nội dung…" value="${q.q || ''}" data-f="q">
      <select data-f="category_id"><option value="">Mọi chuyên mục</option>${cats.map((c) => html`<option value="${c.id}" ${sel(c.id, q.category_id)}>${c.name}</option>`)}</select>
      ${tab.key === 'feed' || chan ? html`<select data-f="type"><option value="">Mọi loại bài</option>${(chan ? CHANNEL_TYPES : ['announcement', 'post', 'event', 'poll']).map((k) => html`<option value="${k}" ${sel(k, q.type)}>${TYPES[k][0]}</option>`)}</select>` : ''}
      ${tab.key === 'ideas' && !chan ? html`<select data-f="idea_status"><option value="">Mọi trạng thái xét</option>${Object.entries(IDEA_STATUS).map(([k, [l]]) => html`<option value="${k}" ${sel(k, q.idea_status)}>${l}</option>`)}</select>` : ''}
      ${tab.key === 'qa' && !chan ? html`<select data-f="topic_id"><option value="">Mọi chủ đề</option>${topics.map((t) => html`<option value="${t.id}" ${sel(t.id, q.topic_id)}>${t.name}</option>`)}</select>
        <label class="check"><input type="checkbox" data-f="following" ${q.following === '1' ? raw('checked') : ''}> Đang theo dõi</label>
        <label class="check"><input type="checkbox" data-f="starred" ${q.starred === '1' ? raw('checked') : ''}> Đã gắn sao</label>
        <label class="check"><input type="checkbox" data-f="bounty" ${q.bounty === '1' ? raw('checked') : ''}> Có điểm thưởng</label>` : ''}
      ${tab.key === 'qa' && !chan ? html`<select data-f="resolved"><option value="">Mọi câu hỏi</option><option value="0" ${sel('0', q.resolved)}>Chưa giải đáp</option><option value="1" ${sel('1', q.resolved)}>Đã giải đáp</option></select>` : ''}
      <select data-f="status"><option value="">Đã đăng</option><option value="draft" ${sel('draft', q.status)}>Nháp của tôi</option>
        <option value="review" ${sel('review', q.status)}>Chờ duyệt của tôi</option>
        <option value="scheduled" ${sel('scheduled', q.status)}>Hẹn giờ đăng</option><option value="hidden" ${sel('hidden', q.status)}>Đã ẩn</option></select>
      <label class="check"><input type="checkbox" data-f="unread" ${q.unread === '1' ? raw('checked') : ''}> Chưa đọc</label>
      ${['feed', 'announce'].includes(tab.key) && !chan ? html`<label class="check"><input type="checkbox" data-f="unconfirmed" ${q.unconfirmed === '1' ? raw('checked') : ''}> Quan trọng chưa xác nhận</label>` : ''}
      <label class="check"><input type="checkbox" data-f="mine" ${q.mine === '1' ? raw('checked') : ''}> Bài của tôi</label>
      <label class="check"><input type="checkbox" data-f="saved" ${q.saved === '1' ? raw('checked') : ''}> Đã lưu</label>
      <span class="ml-auto small muted">${data.total} bài viết</span>
    </div>
    <div>${data.items.length ? data.items.map(postCard) : html`<div class="card">${empty(q.q || q.unread || q.status ? 'Không có bài viết phù hợp' : chan ? 'Kênh chưa có bài viết' : 'Chưa có bài viết', chan ? 'lock' : tab.icon)}</div>`}</div>
    ${data.total > data.size ? pager({ page: data.page, size: data.size, total: data.total }) : ''}
    </div>${sidebarHtml(sb, chan, unitPages.items)}</div>`);

  const apply = () => {
    const patch = { page: '' };
    $$('[data-f]', el).forEach((i) => { patch[i.dataset.f] = i.type === 'checkbox' ? (i.checked ? '1' : '') : i.value; });
    ctx.setQuery(patch, { replace: true });
  };
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', apply));
  on(el, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }));
  on(el, 'click', '[data-act=cats]', () => openCategories(() => ctx.setQuery({}, { replace: true })));
  on(el, 'click', '[data-act=topics]', () => openTopics(() => ctx.setQuery({}, { replace: true })));
  on(el, 'click', '[data-act=points]', () => openPoints().catch(toastError));
  on(el, 'click', '[data-act=readall]', async () => {
    try { const r = await api.post('/news/read-all', { tab: chan ? '' : tab.key }); toast(`Đã đánh dấu ${r.count} bài là đã đọc`, 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); }
  });
  const openNew = async () => {
    const r = await openPostForm({ type: newType, cats, channels: myChannels, channel: chan && chan.is_member ? chan : null });
    if (r && r.id) ctx.navigate(`/news/${r.id}`);
  };
  on(el, 'click', '[data-act=new]', openNew);
  on(el, 'click', '[data-act=newchan]', async () => { const r = await openChannelForm(null); if (r && r.id) ctx.navigate(`/news?channel=${r.id}`); });
  on(el, 'click', '[data-act=chans]', () => openChannelsAdmin(() => ctx.setQuery({}, { replace: true })));
  on(el, 'click', '[data-act=editchan]', async () => { if (await openChannelForm(chan)) ctx.setQuery({}, { replace: true }); });
  on(el, 'click', '[data-act=leavechan]', async () => {
    if (!(await confirmDialog(`Rời kênh “${chan.name}”? Bạn sẽ không xem được bài trong kênh nữa.`, { okText: 'Rời kênh' }))) return;
    try { await api.post(`/news/channels/${chan.id}/leave`); toast('Đã rời kênh', 'success'); ctx.navigate('/news'); } catch (err) { toastError(err); }
  });
  on(el, 'change', '[data-act=hidebd]', async (e, t) => {
    try { await api.put('/news/prefs', { hide_birthday: t.checked }); toast(t.checked ? 'Sinh nhật của bạn sẽ không hiện trên Bảng tin' : 'Sinh nhật của bạn sẽ hiện trên Bảng tin (chỉ ngày, tháng)', 'success'); } catch (err) { toastError(err); t.checked = !t.checked; }
  });
  if (q.new === '1' && canNew) { history.replaceState(null, '', link({ new: '' })); openNew(); }
}

// ------------------------------------------------------------------ Chi tiết
async function openReads(p) {
  const s = await api.get(`/news/${p.id}/reads`);
  let filter = s.important ? 'unconfirmed' : 'unread';
  const m = modal({
    title: `Thống kê đã đọc — ${p.title}`, size: 'lg', body: '',
    footer: html`<button class="btn left" data-remind>${icon('bell', 'sm')} Nhắc người chưa ${s.important ? 'xác nhận' : 'đọc'}</button><button class="btn primary" data-close>Đóng</button>`,
  });
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const render = () => {
    const rows = s.items.filter((u) => ({
      all: true, read: !!u.read_at, unread: !u.read_at, confirmed: !!u.confirmed_at, unconfirmed: !u.confirmed_at,
    }[filter]));
    const opts = [['all', 'Tất cả', s.total], ['read', 'Đã đọc', s.read], ['unread', 'Chưa đọc', s.total - s.read],
      s.important ? ['confirmed', 'Đã xác nhận', s.confirmed] : null, s.important ? ['unconfirmed', 'Chưa xác nhận', s.total - s.confirmed] : null].filter(Boolean);
    m.body.innerHTML = String(html`<div class="grid c2 mb">
        <div class="card card-body"><div class="small muted">Đã đọc</div><div class="row"><b style="font-size:20px">${s.read}/${s.total}</b>${progressBar(pct(s.read, s.total), 'green')}<span class="small">${pct(s.read, s.total)}%</span></div></div>
        ${s.important ? html`<div class="card card-body"><div class="small muted">Đã xác nhận đã đọc</div><div class="row"><b style="font-size:20px">${s.confirmed}/${s.total}</b>${progressBar(pct(s.confirmed, s.total), 'green')}<span class="small">${pct(s.confirmed, s.total)}%</span></div></div>` : html`<div></div>`}</div>
      <div class="btn-group mb">${opts.map(([k, l, n]) => html`<button class="btn sm ${filter === k ? 'active' : ''}" data-filter="${k}">${l} (${n})</button>`)}</div>
      ${rows.length ? html`<div class="table-wrap" style="max-height:50vh"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng</th><th>Đọc lúc</th>${s.important ? html`<th>Xác nhận lúc</th>` : ''}</tr></thead>
        <tbody>${rows.map((u) => html`<tr><td>${userCell(u.id)}</td><td class="small">${u.department_name || ''}</td>
          <td class="small">${u.read_at ? fmtDateTime(u.read_at) : html`<span class="muted">Chưa đọc</span>`}</td>
          ${s.important ? html`<td class="small">${u.confirmed_at ? html`<span class="text-success">${fmtDateTime(u.confirmed_at)}</span>` : html`<span class="text-danger">Chưa xác nhận</span>`}</td>` : ''}</tr>`)}</tbody></table></div>`
    : empty('Không có người nào', 'users')}`);
  };
  on(m.body, 'click', '[data-filter]', (e, t) => { filter = t.dataset.filter; render(); });
  on(m.el, 'click', '[data-remind]', async (e, b) => {
    b.disabled = true;
    try { const r = await api.post(`/news/${p.id}/remind`); toast(r.count ? `Đã gửi nhắc tới ${r.count} người` : 'Không còn ai cần nhắc', 'success'); } catch (err) { toastError(err); b.disabled = false; }
  });
  render();
}

async function openViewers(p) {
  const s = await api.get(`/news/${p.id}/viewers`);
  modal({
    title: `Đã xem bởi ${s.total} người`, size: 'lg',
    body: s.items.length ? html`<div class="table-wrap" style="max-height:60vh"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng</th><th>Xem lần đầu</th><th>Xem gần nhất</th><th class="num">Số lần</th></tr></thead>
      <tbody>${s.items.map((u) => html`<tr><td>${userCell(u.user_id)}</td><td class="small">${u.department_name || ''}</td><td class="small">${fmtDateTime(u.first_at)}</td>
        <td class="small">${fmtDateTime(u.last_at)}</td><td class="num">${u.view_count}</td></tr>`)}</tbody></table></div>` : empty('Chưa có ai xem bài viết', 'eye'),
    footer: html`<button class="btn primary" data-close>Đóng</button>`,
  });
}

async function openLikes(p) {
  const rows = await api.get(`/news/${p.id}/likes`);
  modal({
    title: `Người thích (${rows.length})`, size: 'sm',
    body: rows.length ? html`<div class="list">${rows.map((u) => html`<div class="list-item">${avatar({ full_name: u.full_name, avatar_color: u.avatar_color })}
      <div class="grow"><div class="bold">${u.full_name}</div><div class="small muted">${u.title || ''}${u.department_name ? `, ${u.department_name}` : ''}</div></div>
      <span class="small muted nowrap">${relTime(u.created_at)}</span></div>`)}</div>` : empty('Chưa có lượt thích', 'thumbs-up'),
    footer: html`<button class="btn primary" data-close>Đóng</button>`,
  });
}

async function openAttendees(p) {
  const s = await api.get(`/news/${p.id}/attendees`);
  let filter = 'going';
  const m = modal({ title: `Người đăng ký tham dự — ${p.title}`, size: 'lg', body: '', footer: html`<button class="btn primary" data-close>Đóng</button>` });
  const render = () => {
    const rows = s.items.filter((x) => x.status === filter);
    m.body.innerHTML = String(html`<div class="btn-group mb">${Object.entries(RSVP).map(([k, [l]]) => html`<button class="btn sm ${filter === k ? 'active' : ''}" data-filter="${k}">${l} (${s.counts[k] || 0})</button>`)}</div>
      ${rows.length ? html`<div class="table-wrap" style="max-height:55vh"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng</th><th>Đăng ký lúc</th><th>Ghi chú</th></tr></thead>
        <tbody>${rows.map((u) => html`<tr><td>${userCell(u.user_id)}</td><td class="small">${u.department_name || ''}</td><td class="small">${fmtDateTime(u.updated_at)}</td><td class="small">${u.note || ''}</td></tr>`)}</tbody></table></div>`
    : empty('Chưa có người nào', 'users')}`);
  };
  on(m.body, 'click', '[data-filter]', (e, t) => { filter = t.dataset.filter; render(); });
  render();
}

function ideaSteps(p) {
  const st = p.idea_status || 'new';
  const order = ['new', 'reviewing', st === 'rejected' ? 'rejected' : 'applied'];
  const cur = order.indexOf(st);
  return html`<div class="steps">${order.map((k, i) => {
    let cls = '';
    if (i < cur) cls = 'done';
    else if (i === cur) cls = k === 'rejected' ? 'rejected' : (k === 'applied' ? 'done' : 'current');
    return html`<div class="step ${cls}"><span class="n">${i + 1}</span>${IDEA_STATUS[k][0]}</div>`;
  })}</div>`;
}

/** Thẻ bình chọn ở trang chi tiết: chọn, đổi, rút lại, kết quả dạng thanh. */
function pollCard(p) {
  const v = p.poll;
  if (!v) return '';
  const inputType = v.multi ? 'checkbox' : 'radio';
  const rule = [v.multi ? `Chọn nhiều${v.max_choices ? `, tối đa ${v.max_choices} lựa chọn` : ''}` : 'Chọn một lựa chọn',
    v.anonymous ? 'ẩn danh' : 'công khai người chọn', v.allow_change ? 'được đổi lựa chọn trước hạn' : 'không đổi được lựa chọn'].join(', ');
  return html`<div class="card card-body" data-poll>
    <div class="row wrap mb"><b>${icon('bar-chart', 'sm')} Bình chọn</b>${statusBadge(POLL_STATE, v.state)}<span class="small muted">${rule}</span></div>
    <div>${v.options.map((o) => html`<label class="check" style="display:flex;gap:10px;align-items:center;padding:9px 12px;border:1px solid ${o.mine ? 'var(--success)' : 'var(--line)'};border-radius:var(--r-ctl);margin-bottom:6px;cursor:${v.can_vote ? 'pointer' : 'default'}">
        <input type="${inputType}" name="pollopt" value="${o.id}" ${o.mine ? raw('checked') : ''} ${v.can_vote ? '' : raw('disabled')}>
        <div style="flex:1;min-width:0"><div class="row"><span>${o.label}</span>${o.mine ? badge('Bạn chọn', 'green') : ''}</div>
          ${v.show_results ? html`<div class="row" style="gap:8px;margin-top:4px"><div style="flex:1">${progressBar(o.pct, o.mine ? 'green' : '')}</div>
            <span class="small nowrap" style="min-width:110px;text-align:right"><b>${o.count}</b> phiếu, ${o.pct}%</span></div>` : ''}
          ${o.voter_ids && o.voter_ids.length ? html`<div class="row mt" style="gap:6px"><a href="#" data-voters="${o.id}" title="Xem người chọn">${avatars(o.voter_ids, 8)}</a></div>` : ''}</div></label>`)}</div>
    <div class="row wrap mt">
      ${v.can_vote ? html`<button class="btn primary sm" data-act="vote">${icon('check', 'sm')} ${v.voted ? 'Đổi lựa chọn' : 'Gửi bình chọn'}</button>` : ''}
      ${v.voted && v.allow_change && v.open ? html`<button class="btn ghost sm" data-act="unvote">Rút lại bình chọn</button>` : ''}
      <span class="small muted">${v.voter_count} người đã bình chọn${v.deadline ? `, hạn ${fmtDateTime(v.deadline)}` : ''}${v.closed_at ? `, đã đóng lúc ${fmtDateTime(v.closed_at)}${v.closed_by_name ? ` bởi ${v.closed_by_name}` : ''}` : ''}</span>
      ${!v.show_results ? html`<span class="small muted">${v.results === 'closed' ? 'Kết quả hiện khi bình chọn kết thúc.' : 'Kết quả hiện sau khi bạn bình chọn.'}</span>` : ''}
      <span class="ml-auto row">${v.can_close ? html`<button class="btn sm" data-act="pollclose">${icon('lock', 'sm')} Đóng bình chọn</button>` : ''}
        ${v.can_reopen ? html`<button class="btn sm ghost" data-act="pollreopen">${icon('unlock', 'sm')} Mở lại</button>` : ''}</span>
    </div></div>`;
}

/** Thẻ sự kiện ở trang chi tiết: thông tin, đăng ký tham dự, danh sách. */
function eventCard(p) {
  const e = p.event;
  if (!e) return '';
  return html`<div class="card card-body">
    <div class="row wrap mb"><b>${icon('calendar', 'sm')} Sự kiện</b>${statusBadge(EVENT_STATE, e.state)}</div>
    ${e.cancelled_at ? html`<div class="mb small text-danger">${icon('alert', 'sm')} Sự kiện đã hủy lúc ${fmtDateTime(e.cancelled_at)}${e.cancel_reason ? `: ${e.cancel_reason}` : ''}</div>` : ''}
    <div class="detail-grid">
      <div class="k">Thời gian</div><div class="bold">${fmtRange(e.start_at, e.end_at)}</div>
      ${e.location ? html`<div class="k">Địa điểm</div><div>${e.location}</div>` : ''}
      ${e.organizer ? html`<div class="k">Đơn vị tổ chức</div><div>${e.organizer}</div>` : ''}
      ${e.organizer_user_id ? html`<div class="k">Người tổ chức</div><div>${userCell(e.organizer_user_id)}</div>` : ''}
      ${e.rsvp_enabled && e.rsvp_deadline ? html`<div class="k">Hạn đăng ký</div><div>${fmtDateTime(e.rsvp_deadline)}</div>` : ''}
      ${e.capacity ? html`<div class="k">Số người tối đa</div><div>${e.capacity}${e.full ? html` ${badge('Đã đủ', 'red')}` : ''}</div>` : ''}
      <div class="k">Nhắc trước</div><div>${remindText(e.remind_minutes)}</div>
    </div>
    ${e.rsvp_enabled ? html`<hr><div class="row wrap">
      ${e.can_rsvp ? html`<span class="small muted">Bạn sẽ tham dự?</span><div class="btn-group">${Object.entries(RSVP).map(([k, [l]]) => html`<button class="btn sm ${e.my_rsvp === k ? 'active' : ''}" data-rsvp="${k}" ${k === 'going' && e.full && e.my_rsvp !== 'going' ? raw('disabled') : ''}>${l}</button>`)}</div>`
    : html`<span class="small muted">${e.my_rsvp ? html`Bạn đã đăng ký: ${statusBadge(RSVP, e.my_rsvp)}` : 'Đã hết thời gian đăng ký tham dự'}</span>`}
      <a href="#" class="ml-auto small" data-act="attendees">${e.counts.going} tham gia, ${e.counts.maybe} có thể, ${e.counts.not_going} không tham gia</a></div>
      ${e.going_ids && e.going_ids.length ? html`<div class="row mt">${avatars(e.going_ids, 12)}</div>` : ''}` : ''}
    ${e.can_cancel ? html`<div class="row mt"><button class="btn sm ghost ml-auto" data-act="evcancel">${icon('x', 'sm')} Hủy sự kiện</button></div>` : ''}
  </div>`;
}

async function detailPage(el, ctx) {
  loadCss('/css/m-news.css');
  const p = await api.get(`/news/${ctx.params.id}`);
  ctx.setTitle(p.title);
  const tabDef = TABS.find((t) => t.key === tabOfType(p.type));
  const reload = () => ctx.navigate(`/news/${p.id}`);
  const perm = p.perm;
  const live = p.status === 'published' && !p.scheduled;
  const images = p.files.filter(isImage);
  const listFiles = (perm.edit ? p.files : p.files.filter((f) => !isImage(f))).map((f) => ({ ...f, canDelete: perm.edit }));
  const statusText = p.status === 'review' ? 'Chờ duyệt' : p.status === 'draft' ? (p.review_status === 'returned' ? 'Bị trả lại, cần chỉnh sửa' : 'Nháp (chưa đăng)') : p.status === 'hidden' ? 'Đã ẩn' : p.scheduled ? `Hẹn giờ đăng ${fmtDateTime(p.publish_at)}` : 'Đã đăng';
  const audienceText = p.audience === 'depts' ? [p.dept_names.length ? `Phòng: ${p.dept_names.join('; ')}` : '', p.user_names.length ? `Cá nhân: ${p.user_names.join(', ')}` : '', p.role_names.length ? `Vai trò: ${p.role_names.join(', ')}` : ''].filter(Boolean).join('. ') : 'Toàn cơ quan';
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const crumbs = p.channel ? html`<a href="#/news">Bảng tin</a> › <a href="#/news?channel=${p.channel.id}">Kênh ${p.channel.name}</a>`
    : html`<a href="#/news">Bảng tin</a> › <a href="#/news?tab=${tabDef.key}">${tabDef.label}</a>`;

  el.innerHTML = String(html`${pageHead({
    crumbs, title: p.title,
    sub: html`${p.author_name}, ${p.publish_at ? fmtDateTime(p.publish_at) : relTime(p.created_at)}${p.category_name ? `, ${p.category_name}` : ''}`,
    actions: html`
      ${perm.review_post ? html`<button class="btn primary" data-act="approve">${icon('check', 'sm')} Duyệt</button><button class="btn" data-act="return">Trả lại</button>` : ''}
      <button class="btn ${p.saved ? 'primary' : ''}" data-act="save" title="${p.saved ? 'Bỏ lưu' : 'Lưu bài để xem lại'}">${icon('flag', 'sm')} ${p.saved ? 'Đã lưu' : 'Lưu'}</button>
      ${p.type === 'question' && perm.star ? html`<button class="btn ${p.starred ? 'primary' : ''}" data-act="star" title="Đánh dấu sao">${icon('star', 'sm')} ${p.star_count}</button>
        <button class="btn ${p.following ? 'primary' : ''}" data-act="follow">${icon('bell', 'sm')} ${p.following ? 'Đang theo dõi' : 'Theo dõi'}</button>` : ''}
      ${perm.to_kb ? (p.kb_article ? html`<a class="btn" href="#/news/kb/${p.kb_article.id}">${icon('book', 'sm')} Bài tri thức</a>` : html`<button class="btn" data-act="tokb">${icon('book', 'sm')} Đánh dấu tri thức</button>`) : ''}
      ${perm.export ? html`<button class="btn" data-act="export">${icon('download', 'sm')} Xuất Excel</button>` : ''}
      ${perm.like ? html`<button class="btn ${p.liked ? 'primary' : ''}" data-act="like">${icon('thumbs-up', 'sm')} ${p.liked ? 'Đã thích' : 'Thích'} (${p.like_count})</button>` : ''}
      ${perm.confirm && !p.confirmed_at ? html`<button class="btn success" data-act="confirm">${icon('check', 'sm')} Xác nhận đã đọc</button>` : ''}
      ${perm.stats && live ? html`<button class="btn" data-act="reads">${icon('eye', 'sm')} Thống kê đã đọc</button>` : ''}
      ${perm.review ? html`<button class="btn" data-act="review">${icon('award', 'sm')} Xét sáng kiến</button>` : ''}
      ${perm.edit ? html`<button class="btn ghost" data-act="more" title="Thao tác khác">${icon('more')}</button>` : ''}`,
  })}
  <div class="grid side"><div class="stack">
    ${p.status === 'review' ? html`<div class="card card-body nws-banner warn">${icon('clock', 'sm')} Bài đang chờ duyệt (${p.review.name || ''}), gửi lúc ${fmtDateTime(p.submitted_at)}. Bài chỉ hiển thị với người nhận sau khi được duyệt.</div>` : ''}
    ${p.review_status === 'returned' && p.status === 'draft' ? html`<div class="card card-body nws-banner danger">${icon('alert', 'sm')} <div>Bài bị trả lại bởi ${p.reviewed_by_name || ''} lúc ${fmtDateTime(p.reviewed_at)}. Ý kiến: <b class="pre">${p.review_note || ''}</b><div class="small muted">Sửa bài rồi chọn “Đăng” để gửi duyệt lại.</div></div></div>` : ''}
    ${p.review_status === 'approved' && p.reviewed_by_name ? html`<div class="small muted">Đã duyệt bởi ${p.reviewed_by_name}, ${fmtDateTime(p.reviewed_at)}${p.review_note ? `, ý kiến: ${p.review_note}` : ''}</div>` : ''}
    <div class="card card-body">
      <div class="row wrap mb">${postBadges(p, { detail: true })}</div>
      ${p.important && live ? html`<div class="mb row" style="padding:10px 12px;border-radius:8px;background:${p.confirmed_at ? 'var(--success-50)' : 'var(--danger-50)'};color:${p.confirmed_at ? 'var(--success)' : 'var(--danger-600)'}">
        ${icon(p.confirmed_at ? 'check' : 'alert', 'sm')}<span>${p.confirmed_at ? `Bạn đã xác nhận đã đọc lúc ${fmtDateTime(p.confirmed_at)}.`
  : perm.confirm ? 'Thông báo quan trọng — đề nghị đọc kỹ và bấm “Xác nhận đã đọc”.' : 'Thông báo quan trọng — người nhận được yêu cầu xác nhận đã đọc.'}</span>
        ${perm.confirm && !p.confirmed_at ? html`<button class="btn sm success ml-auto" data-act="confirm">Xác nhận đã đọc</button>` : ''}</div>` : ''}
      <div class="pre" style="font-size:14.5px;line-height:1.6">${p.body ? textToHtml(p.body) : html`<span class="muted">${p.type === 'poll' || p.type === 'event' ? 'Không có mô tả thêm' : 'Không có nội dung'}</span>`}</div>
      ${images.length ? html`<div class="row wrap mt" style="gap:10px">${images.map((f) => html`<a href="/api/files/${f.id}?inline=1" target="_blank" rel="noopener" title="${f.original_name}">
        <img src="/api/files/${f.id}?inline=1" alt="${f.original_name}" loading="lazy" style="${images.length === 1 ? 'max-width:100%;max-height:440px' : 'width:180px;height:130px;object-fit:cover'};border-radius:8px;border:1px solid var(--border)"></a>`)}</div>` : ''}
      ${listFiles.length ? html`<div class="mt"><div class="small muted bold mb">Tệp đính kèm (${listFiles.length})</div><div class="files-list" data-files>${listFiles.map(fileLink)}</div></div>` : ''}
      <hr><div class="row wrap small muted">${icon('thumbs-up', 'sm')}${p.like_count ? html`<a href="#" data-act="likes">${p.like_count} người thích</a>` : html`<span>Chưa có lượt thích</span>`}
        <span>${icon('eye', 'sm')} ${perm.viewers ? html`<a href="#" data-act="viewers">Đã xem bởi ${p.viewer_count || 0} người</a>` : `Đã xem bởi ${p.viewer_count || 0} người`}</span>
        <span>${p.view_count} lượt mở</span></div>
    </div>
    ${p.type === 'poll' ? pollCard(p) : ''}
    ${p.type === 'event' ? eventCard(p) : ''}
    ${p.type === 'question' && (p.bounty || p.topic) ? html`<div class="card card-body row wrap">${p.topic ? html`<span>Chủ đề: <a href="#/news?tab=qa&topic_id=${p.topic.id}">${p.topic.name}</a></span>${p.topic.expert_ids.length ? html`<span class="small muted">Chuyên gia: ${avatars(p.topic.expert_ids, 5)}</span>` : ''}` : ''}
      ${p.bounty ? html`<span class="ml-auto">${badge(`${p.bounty} điểm thưởng${p.bounty_awarded_name ? `, đã trao cho ${p.bounty_awarded_name}` : ', chờ câu trả lời được chấp nhận'}`, 'orange')}</span>` : ''}</div>` : ''}
    ${p.type === 'question' ? html`<div class="card card-body" style="border-left:4px solid ${p.accepted_comment || p.resolved ? 'var(--success)' : 'var(--border-strong)'}">
      <div class="row wrap mb"><b class="${p.accepted_comment || p.resolved ? 'text-success' : ''}">${icon('check', 'sm')} ${p.accepted_comment ? 'Câu trả lời được chấp nhận' : p.resolved ? 'Câu hỏi đã được giải đáp' : 'Chưa có câu trả lời được chấp nhận'}</b>
        ${perm.accept ? html`<div class="ml-auto row"><button class="btn sm" data-act="accept">${icon('check', 'sm')} Chọn câu trả lời</button>
          ${p.accepted_comment ? html`<button class="btn sm ghost" data-act="unaccept">Bỏ chọn</button>` : ''}
          <button class="btn sm ghost" data-act="resolve">${p.resolved ? 'Mở lại câu hỏi' : 'Đánh dấu đã giải đáp'}</button></div>` : ''}</div>
      ${p.accepted_comment ? html`<div class="row" style="align-items:flex-start">${avatar({ full_name: p.accepted_comment.user_name, avatar_color: p.accepted_comment.avatar_color })}
        <div style="flex:1;min-width:0"><b>${p.accepted_comment.user_name}</b> <span class="small muted">${relTime(p.accepted_comment.created_at)}</span>
        <div class="pre">${textToHtml(p.accepted_comment.body)}</div></div></div>`
    : html`<div class="small muted">Tác giả câu hỏi hoặc người quản lý Bảng tin chọn câu trả lời phù hợp nhất trong phần trao đổi bên dưới.</div>`}</div>` : ''}
    ${p.type === 'idea' ? html`<div class="card card-body"><div class="bold mb">${icon('award', 'sm')} Tiến trình xét sáng kiến – góp ý</div>${ideaSteps(p)}
      <div class="detail-grid mt">
        ${p.idea_decided_by_name ? html`<div class="k">Người xét</div><div>${p.idea_decided_by_name}, ${fmtDateTime(p.idea_decided_at)}</div>` : ''}
        ${p.idea_note ? html`<div class="k">Ý kiến, kết luận</div><div class="pre">${textToHtml(p.idea_note)}</div>` : ''}
        ${p.applied_at ? html`<div class="k">Ngày áp dụng</div><div>${fmtDateTime(p.applied_at.slice(0, 10))}</div>` : ''}
        ${p.idea_effect ? html`<div class="k">Hiệu quả áp dụng</div><div class="pre">${textToHtml(p.idea_effect)}</div>` : ''}
      </div>${!p.idea_decided_by_name ? html`<div class="small muted mt">Sáng kiến đang chờ Ban Giám đốc / người quản lý Bảng tin xem xét.</div>` : ''}</div>` : ''}
    ${p.type === 'question' && p.status === 'published' && !p.scheduled ? html`<div class="card card-body" data-answers></div>` : html`<div class="card card-body" data-comments>${p.allow_comments ? '' : html`<div class="muted small">Bài viết không mở bình luận.</div>`}</div>`}
  </div>
  <div class="stack">
    <div class="card card-body"><div class="detail-grid">
      <div class="k">Loại bài</div><div>${statusBadge(TYPES, p.type)}</div>
      ${p.channel ? html`<div class="k">Kênh</div><div><a href="#/news?channel=${p.channel.id}">${p.channel.name}</a><div class="small muted">Chỉ thành viên kênh xem được</div></div>` : ''}
      <div class="k">Chuyên mục</div><div>${p.category_name ? catBadge(p.category_name, p.category_color) : '—'}</div>
      <div class="k">Người đăng</div><div>${userCell(p.author_id)}</div>
      ${p.channel ? '' : html`<div class="k">Đối tượng nhận</div><div>${audienceText}</div>`}
      <div class="k">Trạng thái</div><div>${statusText}</div>
      <div class="k">Thời gian đăng</div><div>${p.publish_at ? fmtDateTime(p.publish_at) : '—'}</div>
      ${p.updated_at && p.updated_at !== p.created_at ? html`<div class="k">Cập nhật</div><div>${fmtDateTime(p.updated_at)}</div>` : ''}
      <div class="k">Bình luận</div><div>${p.allow_comments ? `${p.comment_count} bình luận` : 'Đã tắt'}</div>
      <div class="k">Đã xem</div><div>${p.viewer_count || 0} người</div>
    </div></div>
    ${p.read_stats ? html`<div class="card"><div class="card-head">${icon('eye', 'sm')}<h3>Tình hình đọc</h3><div class="actions"><button class="btn xs" data-act="reads">Chi tiết</button></div></div>
      <div class="card-body"><div class="small muted">Đã đọc ${p.read_stats.read}/${p.read_stats.total} người nhận</div>
        <div class="row mb">${progressBar(pct(p.read_stats.read, p.read_stats.total), 'green')}<b class="small">${pct(p.read_stats.read, p.read_stats.total)}%</b></div>
        ${p.important ? html`<div class="small muted">Đã xác nhận ${p.read_stats.confirmed}/${p.read_stats.total}</div>
        <div class="row">${progressBar(pct(p.read_stats.confirmed, p.read_stats.total), p.read_stats.confirmed < p.read_stats.total ? 'red' : 'green')}<b class="small">${pct(p.read_stats.confirmed, p.read_stats.total)}%</b></div>` : ''}
        <button class="btn sm mt" data-act="remind">${icon('bell', 'sm')} Nhắc người chưa ${p.important ? 'xác nhận' : 'đọc'}</button></div></div>` : ''}
    ${p.type === 'idea' && p.idea_history.length ? html`<div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử xét</h3></div>
      <div class="card-body">${historyTimeline(p.idea_history.map((h) => ({ ...h, text: `${h.from_status ? `từ ${(IDEA_STATUS[h.from_status] || [h.from_status])[0]} sang ` : ''}${(IDEA_STATUS[h.to_status] || [h.to_status])[0]}${h.note ? `, ${h.note}` : ''}` })))}</div></div>` : ''}
  </div></div>`);

  if ($('[data-answers]', el)) mountAnswers($('[data-answers]', el), p, reload).catch(toastError);
  else if (p.allow_comments || p.comment_count) {
    mountComments($('[data-comments]', el), { entity: 'news_post', entityId: p.id, canComment: perm.comment });
  }
  on(el, 'click', '[data-act=approve]', () => reviewAction(p, 'approve', reload));
  on(el, 'click', '[data-act=return]', () => reviewAction(p, 'return', reload));
  on(el, 'click', '[data-act=save]', () => act(() => api.post(`/news/${p.id}/save`, { saved: !p.saved }), p.saved ? 'Đã bỏ lưu' : 'Đã lưu bài, xem lại bằng bộ lọc “Đã lưu”'));
  on(el, 'click', '[data-act=star]', () => act(() => api.post(`/news/${p.id}/star`)));
  on(el, 'click', '[data-act=follow]', () => act(() => api.post(`/news/${p.id}/follow`, { follow: !p.following }), p.following ? 'Đã bỏ theo dõi' : 'Bạn sẽ nhận thông báo khi có câu trả lời mới'));
  on(el, 'click', '[data-act=export]', () => download(p.type === 'poll' ? `/api/news/${p.id}/poll/export` : `/api/news/${p.id}/attendees/export`));
  on(el, 'click', '[data-act=tokb]', async () => {
    if (!(await confirmDialog('Đúc kết câu hỏi và câu trả lời thành bài tri thức (bản nháp) để biên tập rồi đăng vào Kho tri thức?', { okText: 'Tạo bài tri thức' }))) return;
    try { const r = await api.post(`/news/${p.id}/to-kb`); toast('Đã tạo bài tri thức nháp', 'success'); ctx.navigate(`/news/kb/${r.id}`); } catch (err) { toastError(err); }
  });

  const act = async (fn, okMsg) => { try { await fn(); if (okMsg) toast(okMsg, 'success'); reload(); } catch (e) { toastError(e); } };
  on(el, 'click', '[data-act=like]', () => act(() => api.post(`/news/${p.id}/like`)));
  on(el, 'click', '[data-act=likes]', (e) => { e.preventDefault(); openLikes(p).catch(toastError); });
  on(el, 'click', '[data-act=viewers]', (e) => { e.preventDefault(); openViewers(p).catch(toastError); });
  on(el, 'click', '[data-act=confirm]', () => act(() => api.post(`/news/${p.id}/confirm`), 'Đã xác nhận đã đọc'));
  on(el, 'click', '[data-act=reads]', () => openReads(p).catch(toastError));
  on(el, 'click', '[data-act=remind]', async (e, b) => {
    b.disabled = true;
    try { const r = await api.post(`/news/${p.id}/remind`); toast(r.count ? `Đã gửi nhắc tới ${r.count} người` : 'Không còn ai cần nhắc', 'success'); } catch (err) { toastError(err); b.disabled = false; }
  });
  // ---- Bình chọn
  on(el, 'click', '[data-act=vote]', () => {
    const ids = $$('[data-poll] input[name=pollopt]:checked', el).map((i) => Number(i.value));
    if (!ids.length) { toast('Chọn ít nhất một lựa chọn', 'warning'); return; }
    if (p.poll.multi && p.poll.max_choices && ids.length > p.poll.max_choices) { toast(`Chỉ được chọn tối đa ${p.poll.max_choices} lựa chọn`, 'warning'); return; }
    act(() => api.post(`/news/${p.id}/poll/vote`, { option_ids: ids }), p.poll.voted ? 'Đã đổi lựa chọn' : 'Đã gửi bình chọn');
  });
  on(el, 'click', '[data-act=unvote]', async () => { if (await confirmDialog('Rút lại bình chọn của bạn?')) act(() => api.del(`/news/${p.id}/poll/vote`), 'Đã rút lại'); });
  on(el, 'click', '[data-act=pollclose]', async () => { if (await confirmDialog('Đóng bình chọn ngay? Sau khi đóng không ai bình chọn được nữa (có thể mở lại).', { okText: 'Đóng bình chọn' })) act(() => api.post(`/news/${p.id}/poll/close`), 'Đã đóng bình chọn'); });
  on(el, 'click', '[data-act=pollreopen]', async () => {
    const r = await formModal({ title: 'Mở lại bình chọn', size: 'sm', values: { deadline: '' }, fields: [{ name: 'deadline', label: 'Hạn bình chọn mới (để trống: không có hạn)', type: 'datetime', full: true }],
      submitText: 'Mở lại', onSubmit: (v) => api.post(`/news/${p.id}/poll/reopen`, { deadline: v.deadline || null }) });
    if (r) { toast('Đã mở lại bình chọn', 'success'); reload(); }
  });
  on(el, 'click', '[data-voters]', (e, a) => {
    e.preventDefault();
    const o = p.poll.options.find((x) => String(x.id) === a.dataset.voters);
    if (!o) return;
    modal({ title: `Người chọn “${o.label}” (${o.voter_ids.length})`, size: 'sm', body: html`<div class="list">${o.voter_ids.map((id) => html`<div class="list-item">${userCell(id)}</div>`)}</div>`, footer: html`<button class="btn primary" data-close>Đóng</button>` });
  });
  // ---- Sự kiện
  on(el, 'click', '[data-rsvp]', (e, b) => act(() => api.post(`/news/${p.id}/event/rsvp`, { status: b.dataset.rsvp }), `Đã đăng ký: ${RSVP[b.dataset.rsvp][0]}`));
  on(el, 'click', '[data-act=attendees]', (e) => { e.preventDefault(); openAttendees(p).catch(toastError); });
  on(el, 'click', '[data-act=evcancel]', async () => {
    const reason = await promptDialog({ title: 'Hủy sự kiện', label: 'Lý do hủy (gửi tới người đã đăng ký)', required: true, multiline: true, okText: 'Hủy sự kiện' });
    if (reason) act(() => api.post(`/news/${p.id}/event/cancel`, { reason }), 'Đã hủy sự kiện');
  });
  on(el, 'click', '[data-del-file]', async (e, b) => {
    if (!(await confirmDialog('Xóa tệp đính kèm này?', { danger: true, okText: 'Xóa' }))) return;
    act(() => api.del(`/files/${b.dataset.delFile}`), 'Đã xóa tệp');
  });
  on(el, 'click', '[data-act=accept]', async () => {
    let comments = [];
    try { comments = await api.get('/comments', { entity: 'news_post', entity_id: p.id }); } catch (err) { toastError(err); return; }
    if (!comments.length) { toast('Chưa có câu trả lời nào trong phần trao đổi', 'warning'); return; }
    const r = await formModal({
      title: 'Chọn câu trả lời được chấp nhận', size: 'lg', values: { comment_id: p.accepted_comment_id || '' },
      fields: [{ name: 'comment_id', label: 'Câu trả lời', type: 'radio', required: true, full: true,
        options: comments.map((c) => ({ value: c.id, label: `${c.user_name}: ${String(c.body || '(tệp đính kèm)').replace(/\s+/g, ' ').slice(0, 160)}` })) }],
      onSubmit: (v) => api.post(`/news/${p.id}/accept`, { comment_id: Number(v.comment_id) }),
    });
    if (r) { toast('Đã chấp nhận câu trả lời', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=unaccept]', () => act(() => api.post(`/news/${p.id}/accept`, { comment_id: null }), 'Đã bỏ chọn'));
  on(el, 'click', '[data-act=resolve]', () => act(() => api.post(`/news/${p.id}/resolve`, { resolved: !p.resolved }), p.resolved ? 'Đã mở lại câu hỏi' : 'Đã đánh dấu đã giải đáp'));
  on(el, 'click', '[data-act=review]', async () => {
    const r = await formModal({
      title: 'Xét sáng kiến – góp ý', size: 'lg',
      intro: html`<div class="small muted">Tác giả nhận thông báo khi trạng thái thay đổi. Sáng kiến “Được áp dụng” là căn cứ chấm tiêu chí “Sáng tạo, cải tiến” khi đánh giá xếp loại.</div>`,
      values: { status: p.idea_status || 'new', note: p.idea_note || '', effect: p.idea_effect || '', applied_at: p.applied_at ? p.applied_at.slice(0, 10) : todayStr() },
      fields: [
        { name: 'status', label: 'Trạng thái', type: 'radio', required: true, full: true, options: Object.entries(IDEA_STATUS).map(([value, [label]]) => ({ value, label })) },
        { name: 'applied_at', label: 'Ngày áp dụng', type: 'date' },
        { name: 'note', label: 'Ý kiến, kết luận', type: 'textarea', rows: 3 },
        { name: 'effect', label: 'Hiệu quả áp dụng (ghi nhận)', type: 'textarea', rows: 3, help: 'VD: rút ngắn thời gian xử lý hồ sơ từ 5 ngày còn 3 ngày; tiết kiệm chi phí in ấn…' },
      ],
      onChange: (v, form) => { form.show('applied_at', v.status === 'applied'); form.show('effect', v.status === 'applied'); },
      onSubmit: (v) => api.post(`/news/${p.id}/idea-status`, v),
    });
    if (r) { toast('Đã cập nhật kết quả xét', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    { label: 'Sửa bài viết', icon: 'edit', onClick: async () => { if (await openPostForm({ post: p })) reload(); } },
    perm.pin ? { label: p.pinned ? 'Bỏ ghim' : 'Ghim lên đầu', icon: 'pin', onClick: () => act(() => api.post(`/news/${p.id}/pin`, { pinned: !p.pinned }), p.pinned ? 'Đã bỏ ghim' : 'Đã ghim') } : null,
    p.status !== 'published' ? { label: 'Đăng ngay', icon: 'send', onClick: () => act(() => api.post(`/news/${p.id}/status`, { status: 'published' }), 'Đã đăng') } : null,
    p.status === 'published' ? { label: 'Ẩn bài viết', icon: 'lock', onClick: () => act(() => api.post(`/news/${p.id}/status`, { status: 'hidden' }), 'Đã ẩn bài') } : null,
    perm.stats && live ? { label: `Nhắc người chưa ${p.important ? 'xác nhận' : 'đọc'}`, icon: 'bell', onClick: async () => {
      try { const r = await api.post(`/news/${p.id}/remind`); toast(r.count ? `Đã gửi nhắc tới ${r.count} người` : 'Không còn ai cần nhắc', 'success'); } catch (err) { toastError(err); }
    } } : null,
    perm.viewers && live ? { label: 'Danh sách người đã xem', icon: 'eye', onClick: () => openViewers(p).catch(toastError) } : null,
    { label: 'Sao chép liên kết', icon: 'link', onClick: () => { navigator.clipboard.writeText(`${location.origin}/#/news/${p.id}`); toast('Đã sao chép liên kết', 'success'); } },
    { sep: true },
    { label: 'Xóa bài viết', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog(`Xóa bài viết này? Bài được giữ trong thùng rác 30 ngày.${p.bounty && !p.bounty_awarded_to ? ' Điểm thưởng treo sẽ được hoàn lại.' : ''}`, { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/news/${p.id}`); toast('Đã chuyển vào thùng rác (khôi phục được trong 30 ngày)', 'success'); ctx.navigate(p.channel ? `/news?channel=${p.channel.id}` : `/news?tab=${tabDef.key}`); } catch (err) { toastError(err); }
    } },
  ]));
}


// ================================================================== ĐỢT 3: các trang mới
const LB_KEY = { leader_letter: 'Thư của lãnh đạo', core_values: 'Giá trị cốt lõi', principles: 'Nguyên tắc làm việc', about: 'Giới thiệu đơn vị' };
const KB_TABS = [
  { key: 'articles', label: 'Bài tri thức', icon: 'book' }, { key: 'library', label: 'Thư viện tài liệu', icon: 'archive' },
  { key: 'leaderboard', label: 'Bảng xếp hạng đóng góp', icon: 'award' },
];
const subNav = (active) => html`<div class="nws-subnav">
  <a href="#/news" class="${active === 'news' ? 'active' : ''}">${icon('rss', 'sm')} Bảng tin</a>
  <a href="#/news/kb" class="${active === 'kb' ? 'active' : ''}">${icon('book', 'sm')} Kho tri thức</a>
  <a href="#/news/unit" class="${active === 'unit' ? 'active' : ''}">${icon('home', 'sm')} Đơn vị</a></div>`;
const fmtSz = (b) => { b = Number(b) || 0; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (b >= 1024 && i < 3) { b /= 1024; i++; } return `${b.toFixed(i ? 1 : 0)} ${u[i]}`; };

/** Trả lại / duyệt bài. */
async function reviewAction(p, action, after) {
  if (action === 'approve') {
    const r = await formModal({ title: `Duyệt bài: ${p.title}`, size: 'sm', submitText: 'Duyệt và đăng', fields: [{ name: 'note', label: 'Ý kiến (không bắt buộc)', type: 'textarea', rows: 3, full: true }],
      onSubmit: (v) => api.post(`/news/${p.id}/review`, { action: 'approve', note: v.note || '' }) });
    if (r) { toast('Đã duyệt bài', 'success'); if (after) after(); }
  } else {
    const r = await formModal({ title: `Trả lại bài: ${p.title}`, size: 'sm', submitText: 'Trả lại', fields: [{ name: 'note', label: 'Ý kiến để tác giả chỉnh sửa', type: 'textarea', rows: 4, required: true, full: true }],
      onSubmit: (v) => api.post(`/news/${p.id}/review`, { action: 'return', note: v.note }) });
    if (r) { toast('Đã trả lại bài cho tác giả', 'success'); if (after) after(); }
  }
}

// ------------------------------------------------------------------ Hàng chờ duyệt /news/review
async function reviewPage(el, ctx) {
  ctx.setTitle('Bài chờ duyệt'); loadCss('/css/m-news.css');
  const rows = await api.get('/news/review/queue');
  el.innerHTML = String(html`${pageHead({ title: 'Bài chờ duyệt', crumbs: html`<a href="#/news">Bảng tin</a>`, sub: 'Bài đăng vào chuyên mục, kênh có bật duyệt trước khi đăng mà bạn là người duyệt' })}
    <div class="card">${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Bài viết</th><th>Nơi đăng</th><th>Tác giả</th><th>Gửi lúc</th><th>Hẹn đăng</th><th></th></tr></thead>
      <tbody>${rows.map((p) => html`<tr><td><a href="#/news/${p.id}" class="bold">${p.title}</a> ${statusBadge(TYPES, p.type)}<div class="small muted ellipsis" style="max-width:420px">${p.excerpt}</div></td>
        <td class="small">${p.channel_name ? `Kênh ${p.channel_name}` : (p.category_name || '')}</td><td class="small">${p.author_name || ''}</td>
        <td class="small nowrap">${fmtDateTime(p.submitted_at)}</td><td class="small nowrap">${p.publish_at ? fmtDateTime(p.publish_at) : 'Đăng ngay khi duyệt'}</td>
        <td class="nowrap"><button class="btn xs primary" data-ok="${p.id}">${icon('check', 'sm')} Duyệt</button> <button class="btn xs" data-ret="${p.id}">Trả lại</button></td></tr>`)}</tbody></table></div>`
    : empty('Không có bài nào chờ bạn duyệt', 'check-square')}</div>`);
  const reload = () => ctx.setQuery({}, { replace: true });
  on(el, 'click', '[data-ok]', (e, b) => reviewAction(rows.find((x) => String(x.id) === b.dataset.ok), 'approve', reload));
  on(el, 'click', '[data-ret]', (e, b) => reviewAction(rows.find((x) => String(x.id) === b.dataset.ret), 'return', reload));
}

// ------------------------------------------------------------------ Thùng rác /news/trash
async function trashPage(el, ctx) {
  ctx.setTitle('Thùng rác Bảng tin'); loadCss('/css/m-news.css');
  const d = await api.get('/news/trash');
  el.innerHTML = String(html`${pageHead({ title: 'Thùng rác', crumbs: html`<a href="#/news">Bảng tin</a>`, sub: `Bài viết, bài tri thức, tài liệu thư viện đã xóa được giữ ${d.trash_days} ngày, sau đó tự xóa vĩnh viễn` })}
    <div class="card">${d.items.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Tên</th><th>Loại</th><th>Tác giả</th><th>Người xóa</th><th>Xóa lúc</th><th>Tự xóa sau</th><th></th></tr></thead>
      <tbody>${d.items.map((x) => html`<tr><td class="bold">${x.title}</td><td class="small">${x.type_name}</td><td class="small">${x.author_name || ''}</td><td class="small">${x.deleted_by_name || ''}</td>
        <td class="small nowrap">${fmtDateTime(x.deleted_at)}</td><td class="small ${x.days_left <= 3 ? 'text-danger' : ''}">${x.days_left} ngày</td>
        <td class="nowrap"><button class="btn xs" data-rs="${x.kind}:${x.id}">${icon('undo', 'sm')} Khôi phục</button> <button class="btn xs ghost" data-pg="${x.kind}:${x.id}" title="Xóa vĩnh viễn">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>`
    : empty('Thùng rác trống', 'trash')}</div>`);
  const reload = () => ctx.setQuery({}, { replace: true });
  on(el, 'click', '[data-rs]', async (e, b) => { const [k, id] = b.dataset.rs.split(':'); try { await api.post(`/news/trash/${k}/${id}/restore`); toast('Đã khôi phục', 'success'); reload(); } catch (err) { toastError(err); } });
  on(el, 'click', '[data-pg]', async (e, b) => {
    if (!(await confirmDialog('Xóa VĨNH VIỄN mục này? Không thể hoàn tác.', { danger: true, okText: 'Xóa vĩnh viễn' }))) return;
    const [k, id] = b.dataset.pg.split(':'); try { await api.del(`/news/trash/${k}/${id}`); toast('Đã xóa vĩnh viễn', 'success'); reload(); } catch (err) { toastError(err); }
  });
}

// ------------------------------------------------------------------ Báo cáo tương tác /news/report
async function reportPage(el, ctx) {
  ctx.setTitle('Báo cáo tương tác Bảng tin'); loadCss('/css/m-news.css');
  const q = ctx.query;
  const [cats, d] = await Promise.all([api.get('/news/categories'), api.get('/news/report', { from: q.from, to: q.to, category_id: q.category_id, type: q.type, page: q.page })]);
  const sel = (a, b) => (String(a ?? '') === String(b ?? '') ? raw('selected') : '');
  const maxT = Math.max(1, ...d.byTime.map((x) => x.views));
  const qsx = qs({ from: d.from, to: d.to, category_id: q.category_id, type: q.type });
  el.innerHTML = String(html`${pageHead({
    title: 'Báo cáo tương tác', crumbs: html`<a href="#/news">Bảng tin</a>`, sub: 'Lượt mở, người xem, lượt thích, bình luận theo bài, chuyên mục, thời gian (không tính bài trong kênh riêng)',
    actions: html`<button class="btn primary" data-export>${icon('download', 'sm')} Xuất Excel</button>`,
  })}
    <div class="filters"><label class="small">Từ ngày <input type="date" data-f="from" value="${d.from}"></label><label class="small">Đến ngày <input type="date" data-f="to" value="${d.to}"></label>
      <select data-f="category_id"><option value="">Mọi chuyên mục</option>${cats.map((c) => html`<option value="${c.id}" ${sel(c.id, q.category_id)}>${c.name}</option>`)}</select>
      <select data-f="type"><option value="">Mọi loại bài</option>${Object.entries(TYPES).map(([k, [l]]) => html`<option value="${k}" ${sel(k, q.type)}>${l}</option>`)}</select></div>
    <div class="grid c4 mb">${[['Bài viết', d.totals.posts], ['Lượt mở', d.totals.views], ['Lượt người xem', d.totals.viewers], ['Thích, bình luận', `${d.totals.likes}, ${d.totals.comments}`]]
    .map(([l, v]) => html`<div class="card card-body"><div class="small muted">${l}</div><div class="nws-kpi">${v}</div></div>`)}</div>
    <div class="grid c2 mb">
      <div class="card"><div class="card-head">${icon('bar-chart', 'sm')}<h3>Theo ${d.group === 'day' ? 'ngày' : 'tháng'}</h3></div><div class="card-body">${d.byTime.length ? html`<div class="nws-bars">${d.byTime.map((x) => html`<div class="nws-bar-row"><span class="small nowrap">${d.group === 'day' ? fmtDate(x.key) : `${x.key.slice(5)}/${x.key.slice(0, 4)}`}</span>${progressBar(Math.round((x.views / maxT) * 100))}<span class="small nowrap">${x.posts} bài, ${x.views} lượt mở</span></div>`)}</div>` : empty('Không có dữ liệu')}</div></div>
      <div class="card"><div class="card-head">${icon('star', 'sm')}<h3>Bài nổi bật</h3></div><div class="card-body tight"><div class="list">${d.featured.length ? d.featured.map((x, i) => html`<a class="list-item" href="#/news/${x.id}"><b>${i + 1}</b><div class="grow"><div class="title">${x.title}</div><div class="small muted">${x.viewers} người xem, ${x.likes} thích, ${x.comments} bình luận</div></div></a>`) : html`<div class="small muted" style="padding:12px">Chưa có bài</div>`}</div></div></div></div>
    <div class="card mb"><div class="card-head">${icon('list', 'sm')}<h3>Theo chuyên mục</h3></div><div class="table-wrap"><table class="table"><thead><tr><th>Chuyên mục</th><th class="num">Bài</th><th class="num">Lượt mở</th><th class="num">Người xem</th><th class="num">Thích</th><th class="num">Bình luận</th></tr></thead>
      <tbody>${d.byCategory.length ? d.byCategory.map((x) => html`<tr><td>${x.key}</td><td class="num">${x.posts}</td><td class="num">${x.views}</td><td class="num">${x.viewers}</td><td class="num">${x.likes}</td><td class="num">${x.comments}</td></tr>`) : html`<tr><td colspan="6">${empty('Không có dữ liệu')}</td></tr>`}</tbody></table></div></div>
    <div class="card"><div class="card-head">${icon('file-text', 'sm')}<h3>Theo bài viết (${d.total})</h3></div><div class="table-wrap"><table class="table"><thead><tr><th>Bài viết</th><th>Chuyên mục</th><th>Ngày đăng</th><th class="num">Lượt mở</th><th class="num">Người xem</th><th class="num">Thích</th><th class="num">Bình luận</th><th class="num">Lưu</th></tr></thead>
      <tbody>${d.rows.length ? d.rows.map((x) => html`<tr><td><a href="#/news/${x.id}">${x.title}</a> <span class="small muted">${x.type_name}</span></td><td class="small">${x.category_name || ''}</td><td class="small nowrap">${fmtDate(x.publish_at)}</td>
        <td class="num">${x.view_count}</td><td class="num">${x.viewers}</td><td class="num">${x.likes}</td><td class="num">${x.comments}</td><td class="num">${x.saves}</td></tr>`) : html`<tr><td colspan="8">${empty('Không có bài viết trong khoảng thời gian này')}</td></tr>`}</tbody></table></div>
      ${d.total > d.size ? pager({ page: d.page, size: d.size, total: d.total }) : ''}</div>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value, page: '' }, { replace: true })));
  on(el, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }));
  on(el, 'click', '[data-export]', () => download(`/api/news/report/export${qsx}`));
}

// ------------------------------------------------------------------ Trang Đơn vị /news/unit
async function unitPage(el, ctx) {
  ctx.setTitle('Đơn vị'); loadCss('/css/m-news.css');
  const list = await api.get('/news/pages');
  const key = LB_KEY[ctx.query.key] ? ctx.query.key : (list.items[0] ? list.items[0].key : 'about');
  const pg = await api.get(`/news/pages/${key}`);
  el.innerHTML = String(html`${subNav('unit')}${pageHead({ title: 'Đơn vị', sub: 'Thư của lãnh đạo, giá trị cốt lõi, nguyên tắc làm việc và giới thiệu Ban Quản lý dự án',
    actions: pg.can_edit ? html`<button class="btn primary" data-edit>${icon('edit', 'sm')} Sửa trang này</button>` : '' })}
    ${tabs(list.items.map((x) => ({ key: x.key, label: x.title, href: `#/news/unit?key=${x.key}` })), key)}
    <div class="card card-body nws-page"><h2>${pg.title}</h2>${pg.body ? richView(pg.body) : empty('Trang chưa có nội dung')}
      <div class="small muted mt">${pg.updated_by_name ? `Cập nhật bởi ${pg.updated_by_name}, ${fmtDateTime(pg.updated_at)}` : ''}</div></div>`);
  on(el, 'click', '[data-edit]', () => openRichForm({
    title: `Sửa trang: ${pg.title}`, values: { title: pg.title, body: pg.body }, submitText: 'Lưu trang',
    onSubmit: (v) => api.put(`/news/pages/${key}`, v), done: () => { toast('Đã lưu trang', 'success'); ctx.setQuery({}, { replace: true }); },
  }));
}

/** Hộp thoại soạn nội dung có định dạng (trình soạn dùng chung của module Tài liệu). extra: trường bổ sung. */
async function openRichForm({ title, values = {}, extra = [], submitText = 'Lưu', onSubmit, done }) {
  const { mountRichEditor } = await import('./drive.js');
  const m = modal({ title, size: 'xl', body: html`<div data-fx></div><div class="lbl mt">Nội dung</div><div data-rte></div>`,
    footer: html`<button class="btn" data-close>Hủy</button><button class="btn primary" data-save>${submitText}</button>` });
  const form = renderFields($('[data-fx]', m.body), [{ name: 'title', label: 'Tiêu đề', required: true, full: true, maxlength: 300 }, ...extra], values);
  const ed = mountRichEditor($('[data-rte]', m.body), { html: values.body || '', minHeight: 300 });
  on(m.el, 'click', '[data-save]', async (e, b) => {
    const v = form.validate();
    if (!v) return;
    b.disabled = true;
    try { const r = await onSubmit({ ...v, body: ed.getHtml() }); m.close(); if (done) done(r); } catch (err) { toastError(err); b.disabled = false; }
  });
}

// ------------------------------------------------------------------ Kho tri thức /news/kb
async function kbPage(el, ctx) {
  ctx.setTitle('Kho tri thức'); loadCss('/css/m-news.css');
  const q = ctx.query;
  const tab = KB_TABS.find((t) => t.key === q.tab) || KB_TABS[0];
  const head = (actions) => html`${subNav('kb')}${pageHead({ title: 'Kho tri thức', sub: 'Bài tri thức đúc kết kinh nghiệm, thư viện văn bản, biểu mẫu, tài liệu tập huấn', actions })}
    ${tabs(KB_TABS.map((t) => ({ key: t.key, label: t.label, icon: t.icon, href: `#/news/kb?tab=${t.key}` })), tab.key)}`;
  const sel = (a, b) => (String(a ?? '') === String(b ?? '') ? raw('selected') : '');
  const apply = () => { const patch = { page: '' }; $$('[data-f]', el).forEach((i) => { patch[i.dataset.f] = i.type === 'checkbox' ? (i.checked ? '1' : '') : i.value; }); ctx.setQuery(patch, { replace: true }); };

  if (tab.key === 'articles') {
    const [cats, tags, d] = await Promise.all([api.get('/news/kb/categories'), api.get('/news/kb/tags'), api.get('/news/kb', { q: q.q, category_id: q.category_id, tag: q.tag, mine: q.mine, following: q.following, status: q.status, page: q.page })]);
    el.innerHTML = String(html`${head(html`${d.can_manage ? html`<button class="btn" data-cats>${icon('list', 'sm')} Chuyên mục</button>` : ''}<button class="btn primary" data-new>${icon('plus', 'sm')} Viết bài tri thức</button>`)}
      <div class="grid side"><div>
      <div class="filters"><input type="search" data-f="q" value="${q.q || ''}" placeholder="Tìm trong tiêu đề, nhãn, toàn văn nội dung…">
        <select data-f="category_id"><option value="">Mọi chuyên mục</option>${cats.map((c) => html`<option value="${c.id}" ${sel(c.id, q.category_id)}>${c.name} (${c.article_count})</option>`)}</select>
        <select data-f="status"><option value="">Đã đăng</option><option value="draft" ${sel('draft', q.status)}>Bản nháp</option><option value="review" ${sel('review', q.status)}>Chờ duyệt</option></select>
        <label class="check"><input type="checkbox" data-f="mine" ${q.mine === '1' ? raw('checked') : ''}> Bài của tôi</label>
        <label class="check"><input type="checkbox" data-f="following" ${q.following === '1' ? raw('checked') : ''}> Đang theo dõi</label>
        ${q.tag ? html`<span class="badge blue">Nhãn: ${q.tag} <a href="#/news/kb${qs({ ...q, tag: '' })}">bỏ lọc</a></span>` : ''}<span class="ml-auto small muted">${d.total} bài</span></div>
      ${d.items.length ? d.items.map((a) => html`<div class="card card-body mb"><div class="row wrap mb">${a.category_name ? badge(a.category_name, 'violet') : ''}${a.status === 'draft' ? badge('Nháp', 'gray') : ''}${a.status === 'review' ? badge('Chờ duyệt', 'orange') : ''}${badge(`Phiên bản ${a.version}`, 'gray')}${a.tags.map((t) => html`<a class="badge blue" href="#/news/kb?tag=${encodeURIComponent(t)}">#${t}</a>`)}</div>
        <a href="#/news/kb/${a.id}" class="nws-title">${a.title}</a><div class="muted" style="margin-top:4px">${a.excerpt}</div>
        ${a.match ? html`<div class="small mt nws-match">Khớp nội dung: …${a.match}…</div>` : ''}
        <div class="row wrap small muted mt">${a.author_name || ''}, cập nhật ${relTime(a.updated_at)}<span class="ml-auto">${icon('eye', 'sm')} ${a.view_count}</span><span>${icon('users', 'sm')} ${a.follower_count} theo dõi</span>${a.file_count ? html`<span>${icon('paperclip', 'sm')} ${a.file_count}</span>` : ''}</div></div>`)
    : html`<div class="card">${empty(q.q ? 'Không tìm thấy bài tri thức phù hợp' : 'Chưa có bài tri thức', 'book')}</div>`}
      ${d.total > d.size ? pager({ page: d.page, size: d.size, total: d.total }) : ''}</div>
      <div class="stack"><div class="card"><div class="card-head">${icon('hash', 'sm')}<h3>Nhãn phổ biến</h3></div><div class="card-body">${tags.length ? html`<div class="row wrap" style="gap:4px">${tags.map((t) => html`<a class="badge ${t.tag === q.tag ? 'blue' : 'gray'}" href="#/news/kb?tag=${encodeURIComponent(t.tag)}">#${t.tag} (${t.count})</a>`)}</div>` : html`<div class="small muted">Chưa có nhãn</div>`}</div></div>
        <div class="card"><div class="card-head">${icon('help', 'sm')}<h3>Từ diễn đàn hỏi – đáp</h3></div><div class="card-body small">Câu hỏi đã có câu trả lời tốt có thể “Đánh dấu tri thức” để chuyển thành bài tri thức. <a href="#/news?tab=qa">Mở diễn đàn</a></div></div></div></div>`);
    $$('[data-f]', el).forEach((i) => i.addEventListener('change', apply));
    on(el, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }));
    on(el, 'click', '[data-new]', () => openKbForm(null, cats, (r) => ctx.navigate(`/news/kb/${r.id}`)));
    on(el, 'click', '[data-cats]', () => openKbCategories(() => ctx.setQuery({}, { replace: true })));
    return;
  }

  if (tab.key === 'library') {
    const d = await api.get('/news/library', { q: q.q, doc_type: q.doc_type, format: q.format, page: q.page });
    el.innerHTML = String(html`${head(d.can_manage ? html`<button class="btn primary" data-add>${icon('upload', 'sm')} Thêm tài liệu</button>` : '')}
      <div class="filters"><input type="search" data-f="q" value="${q.q || ''}" placeholder="Tìm theo tên, mô tả và nội dung tệp (PDF, Word, Excel, PowerPoint)…">
        <select data-f="doc_type"><option value="">Mọi loại tài liệu</option>${d.types.map((t) => html`<option value="${t}" ${sel(t, q.doc_type)}>${t}</option>`)}</select>
        <select data-f="format"><option value="">Mọi định dạng</option>${['PDF', 'Word', 'Excel', 'PowerPoint'].map((t) => html`<option value="${t}" ${sel(t, q.format)}>${t}</option>`)}</select>
        <span class="ml-auto small muted">${d.total} tài liệu</span></div>
      ${d.items.length ? html`<div class="nws-lib">${d.items.map((l) => html`<div class="card nws-lib-card">
        <div class="nws-cover">${l.cover_file_id ? html`<img src="/api/files/${l.cover_file_id}?inline=1" alt="" loading="lazy">` : html`<span class="nws-fmt">${l.format || 'Tệp'}</span>`}</div>
        <div class="card-body"><div class="row wrap mb">${l.doc_type ? badge(l.doc_type, 'violet') : ''}${badge(l.format || '', 'gray')}</div>
          <div class="bold">${l.title}</div>${l.description ? html`<div class="small muted nws-clamp">${l.description}</div>` : ''}
          ${l.match ? html`<div class="small nws-match mt">…${l.match}…</div>` : ''}
          <div class="small muted mt">${l.issued_date ? `Ban hành ${fmtDate(l.issued_date)}, ` : ''}${fmtSz(l.size)}, ${l.download_count} lượt tải</div>
          <div class="row mt"><a class="btn sm primary" href="/api/news/library/${l.id}/download">${icon('download', 'sm')} Tải xuống</a>
            ${l.format === 'PDF' ? html`<a class="btn sm" href="/api/news/library/${l.id}/download?inline=1" target="_blank" rel="noopener">${icon('eye', 'sm')} Xem</a>` : ''}
            ${d.can_manage ? html`<button class="btn sm ghost ml-auto" data-ledit="${l.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn sm ghost" data-ldel="${l.id}" title="Xóa">${icon('trash', 'sm')}</button>` : ''}</div></div></div>`)}</div>`
    : html`<div class="card">${empty(q.q ? 'Không tìm thấy tài liệu phù hợp' : 'Thư viện chưa có tài liệu', 'archive')}</div>`}
      ${d.total > d.size ? pager({ page: d.page, size: d.size, total: d.total }) : ''}`);
    $$('[data-f]', el).forEach((i) => i.addEventListener('change', apply));
    on(el, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }));
    const reload = () => ctx.setQuery({}, { replace: true });
    on(el, 'click', '[data-add]', () => openLibForm(null, d.types, reload));
    on(el, 'click', '[data-ledit]', async (e, b) => { try { openLibForm(await api.get(`/news/library/${b.dataset.ledit}`), d.types, reload); } catch (err) { toastError(err); } });
    on(el, 'click', '[data-ldel]', async (e, b) => {
      if (!(await confirmDialog('Xóa tài liệu này khỏi thư viện (vào thùng rác 30 ngày)?', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/news/library/${b.dataset.ldel}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
    });
    return;
  }

  // Bảng xếp hạng
  const period = q.period === 'year' ? 'year' : 'month';
  const d = await api.get('/news/leaderboard', { period, month: q.month, year: q.year });
  el.innerHTML = String(html`${head('')}
    <div class="filters"><div class="btn-group"><a class="btn sm ${period === 'month' ? 'active' : ''}" href="#/news/kb?tab=leaderboard&period=month">Theo tháng</a><a class="btn sm ${period === 'year' ? 'active' : ''}" href="#/news/kb?tab=leaderboard&period=year">Theo năm</a></div>
      ${period === 'month' ? html`<input type="month" data-lm value="${d.key}" style="width:auto">` : html`<input type="number" data-ly value="${d.key}" min="2020" max="2100" style="width:110px">`}
      <span class="small muted ml-auto">Điểm = ${d.weights.accepted} x câu trả lời được chấp nhận + ${d.weights.vote} x bình chọn ủng hộ + ${d.weights.kb} x bài tri thức + điểm thưởng nhận</span></div>
    <div class="card">${d.items.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th class="num">Hạng</th><th>Họ và tên</th><th>Phòng</th><th class="num">Trả lời được chấp nhận</th><th class="num">Bình chọn nhận</th><th class="num">Bài tri thức</th><th class="num">Điểm thưởng</th><th class="num">Tổng điểm</th></tr></thead>
      <tbody>${d.items.map((x) => html`<tr><td class="num"><b>${x.rank}</b></td><td>${userCell(x.user_id)}</td><td class="small">${x.department_name || ''}</td><td class="num">${x.accepted}</td><td class="num">${x.votes}</td><td class="num">${x.kb}</td><td class="num">${x.bounty}</td><td class="num"><b>${x.score}</b></td></tr>`)}</tbody></table></div>`
    : empty('Chưa có đóng góp trong kỳ này', 'award')}</div>`);
  const lm = $('[data-lm]', el); if (lm) lm.addEventListener('change', () => ctx.setQuery({ month: lm.value }, { replace: true }));
  const ly = $('[data-ly]', el); if (ly) ly.addEventListener('change', () => ctx.setQuery({ year: ly.value }, { replace: true }));
}

async function openKbCategories(onChanged) {
  const m = modal({ title: 'Chuyên mục tri thức', size: 'lg', body: loading(), footer: html`<button class="btn left" data-add>${icon('plus', 'sm')} Thêm</button><button class="btn primary" data-close>Đóng</button>`, onClose: onChanged });
  let cats = [];
  const load = async () => { cats = await api.get('/news/kb/categories'); m.body.innerHTML = String(cats.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Chuyên mục</th><th class="num">Số bài</th><th></th></tr></thead><tbody>${cats.map((c) => html`<tr><td>${c.name}<div class="small muted">${c.description || ''}</div></td><td class="num">${c.article_count}</td><td class="nowrap"><button class="btn xs ghost" data-e="${c.id}">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-d="${c.id}">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>` : empty('Chưa có chuyên mục')); };
  const edit = async (c) => { const r = await formModal({ title: c ? 'Sửa chuyên mục' : 'Thêm chuyên mục', size: 'sm', values: c || {}, fields: [{ name: 'name', label: 'Tên', required: true, full: true }, { name: 'description', label: 'Mô tả', type: 'textarea', rows: 2 }, { name: 'sort_order', label: 'Thứ tự', type: 'number' }], onSubmit: (v) => (c ? api.put(`/news/kb/categories/${c.id}`, v) : api.post('/news/kb/categories', v)) }); if (r) { toast('Đã lưu', 'success'); await load(); } };
  on(m.el, 'click', '[data-add]', () => edit(null));
  on(m.body, 'click', '[data-e]', (e, t) => edit(cats.find((c) => String(c.id) === t.dataset.e)));
  on(m.body, 'click', '[data-d]', async (e, t) => { if (!(await confirmDialog('Xóa chuyên mục này? Bài thuộc chuyên mục vẫn được giữ.', { danger: true, okText: 'Xóa' }))) return; try { await api.del(`/news/kb/categories/${t.dataset.d}`); await load(); } catch (err) { toastError(err); } });
  await load();
}
/** Viết / sửa bài tri thức. */
async function openKbForm(a, cats, done) {
  if (!cats) cats = await api.get('/news/kb/categories');
  // Người không quản lý Kho tri thức chỉ lưu nháp hoặc gửi duyệt. Bài đang chờ duyệt thì chờ người duyệt đăng.
  const manage = store.can('news.manage') || store.can('news.kb');
  const live = a && a.status === 'review' ? { value: 'review', label: 'Chờ duyệt' } : manage ? { value: 'published', label: 'Đăng' } : { value: 'review', label: 'Gửi duyệt' };
  return openRichForm({
    title: a ? `Sửa bài tri thức: ${a.title}` : 'Viết bài tri thức', submitText: a ? 'Lưu phiên bản mới' : manage ? 'Đăng bài' : 'Lưu',
    values: a ? { title: a.title, body: a.body, category_id: a.category_id, tags: (a.tags || []).join(', '), status: a.status === 'draft' ? 'draft' : live.value } : { status: live.value },
    extra: [
      { name: 'category_id', label: 'Chuyên mục', type: 'select', numeric: true, options: cats.map((c) => ({ value: c.id, label: c.name })), placeholder: '— Không chọn —' },
      { name: 'tags', label: 'Nhãn (cách nhau dấu phẩy)', placeholder: 'VD: thanh toán, tạm ứng, hồ sơ' },
      { name: 'status', label: 'Trạng thái', type: 'select', required: true, options: [live, { value: 'draft', label: 'Lưu nháp' }] },
      a ? { name: 'note', label: 'Ghi chú thay đổi (lưu vào lịch sử phiên bản)', full: true, maxlength: 500 } : null,
      { name: 'file_ids', label: 'Tệp đính kèm', type: 'files' },
    ].filter(Boolean),
    onSubmit: (v) => {
      const body = { ...v, tags: String(v.tags || '').split(',').map((x) => x.trim()).filter(Boolean) };
      return a ? api.put(`/news/kb/${a.id}`, body).then((r) => ({ ...r, id: a.id })) : api.post('/news/kb', body);
    },
    done: (r) => { toast(a ? `Đã lưu (phiên bản ${r.version})` : 'Đã lưu bài tri thức', 'success'); if (done) done(r); },
  });
}
/** Thêm / sửa tài liệu thư viện. */
async function openLibForm(l, types, done) {
  const r = await formModal({
    title: l ? 'Sửa tài liệu thư viện' : 'Thêm tài liệu vào thư viện', size: 'lg', submitText: 'Lưu',
    intro: html`<div class="small muted">Nhận tệp PDF, Word, Excel, PowerPoint. Nội dung tệp PDF, .docx, .xlsx, .pptx được trích chữ để tìm kiếm.</div>`,
    values: l ? { title: l.title, description: l.description, doc_type: l.doc_type, issued_date: l.issued_date } : {},
    fields: [
      { name: 'title', label: 'Tên tài liệu', required: true, full: true, maxlength: 300 },
      { name: 'doc_type', label: 'Loại tài liệu', type: 'select', options: types.map((t) => ({ value: t, label: t })), placeholder: '— Chọn —' },
      { name: 'issued_date', label: 'Ngày ban hành (nếu có)', type: 'date' },
      { name: 'description', label: 'Mô tả', type: 'textarea', rows: 3 },
      { name: 'file_ids', label: l ? `Thay tệp (đang là ${l.original_name || ''})` : 'Tệp tài liệu', type: 'files', required: !l },
      { name: 'cover_ids', label: 'Ảnh bìa (JPG, PNG, WebP; không bắt buộc)', type: 'files' },
    ],
    onSubmit: (v) => {
      if ((v.file_ids || []).length > 1 || (v.cover_ids || []).length > 1) throw new Error('Chỉ chọn một tệp tài liệu và một ảnh bìa');
      const body = { title: v.title, description: v.description || '', doc_type: v.doc_type || null, issued_date: v.issued_date || null };
      if ((v.file_ids || []).length) body.file_id = v.file_ids[0];
      if ((v.cover_ids || []).length) body.cover_file_id = v.cover_ids[0];
      return l ? api.put(`/news/library/${l.id}`, body) : api.post('/news/library', body);
    },
  });
  if (r) { toast('Đã lưu tài liệu', 'success'); if (done) done(); }
}

// ------------------------------------------------------------------ Bài tri thức /news/kb/:id
async function kbDetailPage(el, ctx) {
  loadCss('/css/m-news.css');
  const a = await api.get(`/news/kb/${ctx.params.id}`);
  ctx.setTitle(a.title);
  const reload = () => ctx.navigate(`/news/kb/${a.id}`);
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/news/kb">Kho tri thức</a>${a.category_name ? html` › <a href="#/news/kb?category_id=${a.category_id}">${a.category_name}</a>` : ''}`, title: a.title,
    sub: `${a.author_name}, phiên bản ${a.version}, cập nhật ${fmtDateTime(a.updated_at)}`,
    actions: html`<button class="btn ${a.following ? 'primary' : ''}" data-follow>${icon('bell', 'sm')} ${a.following ? 'Đang theo dõi' : 'Theo dõi'} (${a.follower_count})</button>
      ${a.perm.manage && a.status === 'review' ? html`<button class="btn primary" data-approve>${icon('check', 'sm')} Duyệt</button><button class="btn" data-return>Trả lại</button>` : ''}
      ${a.perm.edit ? html`<button class="btn" data-edit>${icon('edit', 'sm')} Sửa</button>${a.status === 'draft' ? html`<button class="btn primary" data-publish>${icon('send', 'sm')} ${a.perm.manage ? 'Đăng bài' : 'Gửi duyệt'}</button>` : ''}<button class="btn ghost" data-del title="Xóa">${icon('trash', 'sm')}</button>` : ''}`,
  })}
  <div class="grid side"><div class="stack"><div class="card card-body">
    <div class="row wrap mb">${a.status === 'draft' ? badge('Bản nháp, chỉ tác giả và người quản lý thấy', 'gray') : ''}${a.status === 'review' ? badge('Chờ duyệt, chỉ tác giả và người quản lý thấy', 'orange') : ''}${a.tags.map((t) => html`<a class="badge blue" href="#/news/kb?tag=${encodeURIComponent(t)}">#${t}</a>`)}</div>
    ${a.status === 'draft' && a.review_status === 'returned' && a.review_note ? html`<div class="card card-body nws-banner danger mb">${icon('alert', 'sm')} <div>Bài bị trả lại. Ý kiến: <b class="pre">${a.review_note}</b></div></div>` : ''}
    ${a.body ? richView(a.body) : empty('Chưa có nội dung')}
    ${a.source_post ? html`<div class="small muted mt">Đúc kết từ câu hỏi: <a href="#/news/${a.source_post.id}">${a.source_post.title}</a></div>` : ''}</div>
    <div class="card card-body" data-att></div>
    ${a.status === 'published' ? html`<div class="card card-body" data-comments></div>` : ''}</div>
  <div class="stack"><div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử phiên bản</h3></div><div class="card-body tight"><div class="list">
    ${a.versions.map((v) => html`<div class="list-item" style="padding:8px 12px"><div class="grow"><div>${badge(`v${v.version}`, v.version === a.version ? 'green' : 'gray')} <span class="small">${v.note || ''}</span></div><div class="small muted">${v.created_by_name || ''}, ${fmtDateTime(v.created_at)}</div></div>
      <button class="btn xs ghost" data-vv="${v.id}">${icon('eye', 'sm')}</button>${a.perm.edit && (a.status !== 'published' || a.perm.manage) && v.version !== a.version ? html`<button class="btn xs ghost" data-vr="${v.id}" title="Khôi phục">${icon('undo', 'sm')}</button>` : ''}</div>`)}</div></div></div>
    <div class="card card-body small"><div class="detail-grid"><div class="k">Lượt xem</div><div>${a.view_count}</div><div class="k">Người theo dõi</div><div>${a.follower_count}</div><div class="k">Tác giả</div><div>${userCell(a.author_id)}</div></div></div></div></div>`);
  const { mountAttachments } = await import('../core/components.js');
  mountAttachments($('[data-att]', el), { entity: 'news_kb', entityId: a.id, canUpload: a.perm.edit && (a.status !== 'published' || a.perm.manage) });
  if (a.status === 'published') mountComments($('[data-comments]', el), { entity: 'news_kb', entityId: a.id, canComment: true });
  on(el, 'click', '[data-follow]', async () => { try { await api.post(`/news/kb/${a.id}/follow`, { follow: !a.following }); reload(); } catch (e) { toastError(e); } });
  on(el, 'click', '[data-edit]', () => openKbForm(a, null, reload));
  on(el, 'click', '[data-publish]', async () => {
    const status = a.perm.manage ? 'published' : 'review';
    try { await api.put(`/news/kb/${a.id}`, { status, note: a.perm.manage ? 'Đăng bài' : 'Gửi duyệt' }); toast(a.perm.manage ? 'Đã đăng bài tri thức' : 'Đã gửi bài tới người duyệt', 'success'); reload(); } catch (e) { toastError(e); }
  });
  on(el, 'click', '[data-approve]', async () => { try { await api.post(`/news/kb/${a.id}/review`, { action: 'approve' }); toast('Đã duyệt bài', 'success'); reload(); } catch (e) { toastError(e); } });
  on(el, 'click', '[data-return]', async () => {
    const note = await promptDialog({ title: 'Trả lại bài tri thức', label: 'Ý kiến để tác giả chỉnh sửa', required: true, multiline: true, okText: 'Trả lại' });
    if (!note) return;
    try { await api.post(`/news/kb/${a.id}/review`, { action: 'return', note }); toast('Đã trả lại bài', 'success'); reload(); } catch (e) { toastError(e); }
  });
  on(el, 'click', '[data-del]', async () => {
    if (!(await confirmDialog('Xóa bài tri thức (vào thùng rác 30 ngày)?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/news/kb/${a.id}`); toast('Đã xóa', 'success'); ctx.navigate('/news/kb'); } catch (e) { toastError(e); }
  });
  on(el, 'click', '[data-vv]', async (e, b) => {
    try { const v = await api.get(`/news/kb/${a.id}/versions/${b.dataset.vv}`); modal({ title: `Phiên bản ${v.version}: ${v.title}`, size: 'xl', body: richView(v.body), footer: html`<button class="btn primary" data-close>Đóng</button>` }); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-vr]', async (e, b) => {
    if (!(await confirmDialog('Khôi phục phiên bản này thành nội dung hiện hành (tạo phiên bản mới)?', { okText: 'Khôi phục' }))) return;
    try { await api.post(`/news/kb/${a.id}/versions/${b.dataset.vr}/restore`); toast('Đã khôi phục', 'success'); reload(); } catch (err) { toastError(err); }
  });
}

// ------------------------------------------------------------------ Hỏi – đáp: câu trả lời, bình chọn, chủ đề
async function mountAnswers(host, p, reload) {
  const render = async () => {
    const rows = await api.get(`/news/${p.id}/answers`);
    host.innerHTML = String(html`<div class="row mb"><b>${icon('message', 'sm')} Câu trả lời (${rows.length})</b><span class="small muted ml-auto">Sắp xếp: được chấp nhận, nhiều bình chọn trước</span></div>
      ${rows.length ? rows.map((a) => html`<div class="nws-ans ${a.accepted ? 'accepted' : ''}">
        <div class="nws-vote">${a.can_vote ? html`<button class="btn xs ${a.my_vote === 1 ? 'primary' : 'ghost'}" data-vote="${a.id}:${a.my_vote === 1 ? 0 : 1}" title="Ủng hộ">${icon('arrow-up', 'sm')}</button>` : ''}
          <b>${a.score}</b>${a.can_vote ? html`<button class="btn xs ${a.my_vote === -1 ? 'danger' : 'ghost'}" data-vote="${a.id}:${a.my_vote === -1 ? 0 : -1}" title="Không ủng hộ">${icon('arrow-down', 'sm')}</button>` : ''}</div>
        <div class="grow"><div class="row wrap small">${avatar({ full_name: a.user_name, avatar_color: a.avatar_color }, 'sm')}<b>${a.user_name}</b>${a.expert ? badge('Chuyên gia', 'violet') : ''}${a.accepted ? badge('Được chấp nhận', 'green') : ''}<span class="muted">${relTime(a.created_at)}</span>
          ${p.perm.accept && !a.accepted ? html`<button class="btn xs ml-auto" data-acc="${a.id}">${icon('check', 'sm')} Chấp nhận</button>` : ''}</div>
          <div class="pre" style="margin-top:4px">${textToHtml(a.body)}</div>${a.files.length ? html`<div class="files-list">${a.files.map(fileLink)}</div>` : ''}</div></div>`) : html`<div class="small muted mb">Chưa có câu trả lời.</div>`}
      ${p.perm.comment ? html`<div class="mt"><textarea rows="3" data-ans placeholder="Viết câu trả lời… (gõ @tên đăng nhập để nhắc đồng nghiệp)"></textarea><div class="row mt"><button class="btn primary sm ml-auto" data-sendans>${icon('send', 'sm')} Gửi câu trả lời</button></div></div>` : ''}`);
  };
  on(host, 'click', '[data-vote]', async (e, b) => { const [cid, v] = b.dataset.vote.split(':'); try { await api.post(`/news/${p.id}/answers/${cid}/vote`, { value: Number(v) }); await render(); } catch (err) { toastError(err); } });
  on(host, 'click', '[data-acc]', async (e, b) => { try { await api.post(`/news/${p.id}/accept`, { comment_id: Number(b.dataset.acc) }); toast('Đã chấp nhận câu trả lời', 'success'); reload(); } catch (err) { toastError(err); } });
  on(host, 'click', '[data-sendans]', async () => {
    const ta = $('[data-ans]', host); if (!ta.value.trim()) return;
    try { await api.post('/comments', { entity: 'news_post', entity_id: p.id, body: ta.value }); toast('Đã gửi câu trả lời', 'success'); await render(); } catch (err) { toastError(err); }
  });
  await render();
}
async function openTopics(onChanged) {
  const m = modal({ title: 'Chủ đề hỏi – đáp', size: 'lg', body: loading(), footer: html`${store.can('news.manage') || store.can('news.kb') ? html`<button class="btn left" data-add>${icon('plus', 'sm')} Thêm chủ đề</button>` : ''}<button class="btn primary" data-close>Đóng</button>`, onClose: onChanged });
  let rows = [];
  const canEdit = store.can('news.manage') || store.can('news.kb');
  const load = async () => {
    rows = await api.get('/news/qa/topics');
    m.body.innerHTML = String(html`<div class="small muted mb">Theo dõi chủ đề để nhận thông báo khi có câu hỏi mới và câu trả lời. Chuyên gia của chủ đề được báo khi có câu hỏi mới.</div>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Chủ đề</th><th>Chuyên gia</th><th class="num">Câu hỏi</th><th></th></tr></thead><tbody>${rows.map((t) => html`<tr>
        <td><a href="#/news?tab=qa&topic_id=${t.id}" data-close>${t.name}</a><div class="small muted">${t.description || ''}</div></td><td>${t.expert_ids.length ? avatars(t.expert_ids, 5) : html`<span class="small muted">Chưa có</span>`}</td><td class="num">${t.question_count}</td>
        <td class="nowrap"><button class="btn xs ${t.following ? 'primary' : ''}" data-fol="${t.id}">${t.following ? 'Đang theo dõi' : 'Theo dõi'}</button>${canEdit ? html`<button class="btn xs ghost" data-e="${t.id}">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-d="${t.id}">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>` : empty('Chưa có chủ đề')}`);
  };
  const edit = async (t) => { const r = await formModal({ title: t ? 'Sửa chủ đề' : 'Thêm chủ đề', values: t || { expert_ids: [] }, fields: [{ name: 'name', label: 'Tên chủ đề', required: true, full: true }, { name: 'description', label: 'Mô tả', type: 'textarea', rows: 2 }, { name: 'expert_ids', label: 'Chuyên gia trả lời', type: 'users' }, { name: 'sort_order', label: 'Thứ tự', type: 'number' }], onSubmit: (v) => (t ? api.put(`/news/qa/topics/${t.id}`, v) : api.post('/news/qa/topics', v)) }); if (r) { toast('Đã lưu', 'success'); await load(); } };
  on(m.el, 'click', '[data-add]', () => edit(null));
  on(m.body, 'click', '[data-e]', (e, b) => edit(rows.find((x) => String(x.id) === b.dataset.e)));
  on(m.body, 'click', '[data-d]', async (e, b) => { if (!(await confirmDialog('Xóa chủ đề này?', { danger: true, okText: 'Xóa' }))) return; try { await api.del(`/news/qa/topics/${b.dataset.d}`); await load(); } catch (err) { toastError(err); } });
  on(m.body, 'click', '[data-fol]', async (e, b) => { const t = rows.find((x) => String(x.id) === b.dataset.fol); try { await api.post(`/news/qa/topics/${t.id}/follow`, { follow: !t.following }); await load(); } catch (err) { toastError(err); } });
  await load();
}
async function openPoints() {
  const d = await api.get('/news/points/me');
  const R = { bounty_hold: 'Treo điểm cho câu hỏi', bounty_award: 'Nhận điểm thưởng', bounty_revoke: 'Thu lại điểm thưởng', bounty_refund: 'Hoàn điểm treo' };
  modal({ title: `Điểm thưởng của tôi: ${d.balance} điểm`, size: 'lg', body: html`<div class="small muted mb">Mỗi người có ${d.initial} điểm ban đầu; treo điểm khi đặt câu hỏi (tối đa ${d.max_bounty} điểm), người có câu trả lời được chấp nhận nhận điểm. Xóa câu hỏi chưa trao điểm thì được hoàn.</div>
    ${d.items.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Thời gian</th><th>Nội dung</th><th>Câu hỏi</th><th class="num">Điểm</th></tr></thead><tbody>${d.items.map((x) => html`<tr><td class="small nowrap">${fmtDateTime(x.created_at)}</td><td class="small">${R[x.reason] || x.reason}</td><td class="small">${x.post_title ? html`<a href="#/news/${x.post_id}" data-close>${x.post_title}</a>` : ''}</td><td class="num ${x.delta < 0 ? 'text-danger' : 'text-success'}">${x.delta > 0 ? '+' : ''}${x.delta}</td></tr>`)}</tbody></table></div>` : empty('Chưa có biến động điểm', 'award')}`,
  footer: html`<button class="btn primary" data-close>Đóng</button>` });
}
export default {
  routes: [
    { path: '/news', render: listPage },
    { path: '/news/review', render: reviewPage },
    { path: '/news/report', render: reportPage },
    { path: '/news/trash', render: trashPage },
    { path: '/news/unit', render: unitPage },
    { path: '/news/kb', render: kbPage },
    { path: '/news/kb/:id', render: kbDetailPage },
    { path: '/news/:id', render: detailPage },
  ],
};
