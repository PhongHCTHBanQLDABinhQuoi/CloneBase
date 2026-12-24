'use strict';
/**
 * Phần mở rộng Bảng tin (tương đương Base Inside):
 *  - Bài bình chọn: lựa chọn, chọn một/nhiều (giới hạn số lựa chọn), hạn bình chọn, ẩn danh/công khai người chọn,
 *    đổi lựa chọn trước hạn, kết quả (số phiếu, %), người tạo/quản trị đóng sớm, mở lại.
 *  - Bài sự kiện: thời gian, địa điểm, người tổ chức, đăng ký tham dự (tham gia / có thể / không tham gia),
 *    danh sách người tham dự, giới hạn số người, nhắc trước sự kiện, hủy sự kiện.
 *  - "Đã xem bởi n người" (mỗi người ghi một lần), danh sách người đã xem cho tác giả/quản trị.
 *  - Khối bên phải: sinh nhật sắp tới (chỉ ngày/tháng, người dùng có thể ẩn), thành viên mới, sự kiện sắp tới,
 *    bình chọn đang mở, kênh của tôi.
 *  - Kênh thành viên riêng: chỉ thành viên kênh xem được bài trong kênh.
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today } = require('../../core/http');

const RSVP = { going: 'Tham gia', maybe: 'Có thể', not_going: 'Không tham gia' };
const RESULTS = { always: 'Luôn hiện kết quả', voted: 'Hiện sau khi đã bình chọn', closed: 'Hiện khi bình chọn kết thúc' };
const MAX_OPTIONS = 30;
const ph = (arr) => arr.map(() => '?').join(',');
const uniqInts = (a) => [...new Set((Array.isArray(a) ? a : []).map(Number).filter((x) => Number.isInteger(x) && x > 0))];
const pad = (n) => String(n).padStart(2, '0');
/** Chuỗi thời gian địa phương 'YYYY-MM-DD HH:MM:SS' → Date. */
const toDate = (s) => (s ? new Date(String(s).replace(' ', 'T')) : null);
const fmtVN = (s) => (s ? `${String(s).slice(11, 16)} ${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');

function makeInside(ctx, svc, { TYPES, PERM }) {
  const { db, rbac, notify } = ctx;

  // ================================================================== BÌNH CHỌN
  const getPoll = (postId) => db.get('SELECT * FROM news_polls WHERE post_id = ? AND deleted_at IS NULL', postId);
  const pollOptions = (postId) => db.all('SELECT id, label, sort_order FROM news_poll_options WHERE post_id = ? AND deleted_at IS NULL ORDER BY sort_order, id', postId);
  const pollVoteCount = (postId) => db.value('SELECT COUNT(*) FROM news_poll_votes WHERE post_id = ?', postId) || 0;
  function pollState(poll, nowStr = now()) {
    if (!poll) return null;
    if (poll.closed_at) return 'closed';
    if (poll.deadline && poll.deadline <= nowStr) return 'ended';
    return 'open';
  }

  /** Chuẩn hóa dữ liệu bình chọn gửi lên. existing: bản ghi hiện có (khi sửa). */
  function normPoll(body, { existing = null, hasVotes = false, nowStr = now() } = {}) {
    if (body === undefined || body === null) {
      if (existing) return null;
      throw badRequest('Thiếu thông tin bình chọn');
    }
    if (typeof body !== 'object' || Array.isArray(body)) throw badRequest('Thông tin bình chọn không hợp lệ');
    const v = validate(body, {
      options: { type: 'array', label: 'Các lựa chọn' },
      multi: { type: 'bool' },
      max_choices: { type: 'int', min: 1, max: MAX_OPTIONS, label: 'Số lựa chọn tối đa' },
      anonymous: { type: 'bool' },
      allow_change: { type: 'bool' },
      results: { type: 'enum', values: Object.keys(RESULTS), label: 'Hiển thị kết quả' },
      deadline: { type: 'datetime', label: 'Hạn bình chọn' },
    }, { partial: !!existing });
    const out = {};
    if (v.options !== undefined) {
      const seen = new Set();
      const opts = [];
      for (const o of v.options) {
        const label = String(typeof o === 'object' && o ? o.label : o ?? '').replace(/\s+/g, ' ').trim();
        if (!label) continue;
        if (label.length > 200) throw badRequest('Mỗi lựa chọn tối đa 200 ký tự');
        const k = label.toLowerCase();
        if (seen.has(k)) throw badRequest(`Lựa chọn bị trùng: ${label}`);
        seen.add(k); opts.push(label);
      }
      if (opts.length < 2) throw badRequest('Bình chọn cần ít nhất 2 lựa chọn');
      if (opts.length > MAX_OPTIONS) throw badRequest(`Bình chọn tối đa ${MAX_OPTIONS} lựa chọn`);
      out.options = opts;
    } else if (!existing) throw badRequest('Bình chọn cần ít nhất 2 lựa chọn');
    if (v.multi !== undefined) out.multi = v.multi ? 1 : 0;
    if (v.max_choices !== undefined) out.max_choices = v.max_choices || null;
    if (v.anonymous !== undefined) out.anonymous = v.anonymous ? 1 : 0;
    if (v.allow_change !== undefined) out.allow_change = v.allow_change ? 1 : 0;
    if (v.results !== undefined) out.results = v.results || 'always';
    if (v.deadline !== undefined) {
      const dl = v.deadline || null;
      if (dl && (!existing || dl !== existing.deadline) && dl <= nowStr) throw badRequest('Hạn bình chọn phải sau thời điểm hiện tại');
      out.deadline = dl;
    }
    if (existing && hasVotes) {
      // Đã có phiếu: không đổi lựa chọn/cách chọn; chỉ được chuyển công khai sang ẩn danh (không được làm lộ người chọn)
      const changed = (k) => out[k] !== undefined && String(out[k] ?? '') !== String(existing[k] ?? '');
      if (out.options) {
        const cur = pollOptions(existing.post_id).map((o) => o.label);
        if (cur.join('\n') !== out.options.join('\n')) throw badRequest('Bình chọn đã có phiếu, không sửa được các lựa chọn');
        delete out.options;
      }
      if (changed('multi') || changed('max_choices')) throw badRequest('Bình chọn đã có phiếu, không đổi được cách chọn (một/nhiều)');
      if (out.anonymous !== undefined && existing.anonymous && !out.anonymous) throw badRequest('Bình chọn ẩn danh đã có phiếu, không chuyển sang công khai người chọn được');
    }
    const multi = out.multi !== undefined ? out.multi : existing ? existing.multi : 0;
    if (!multi) out.max_choices = null;
    const nOpts = out.options ? out.options.length : existing ? pollOptions(existing.post_id).length : 0;
    const mc = out.max_choices !== undefined ? out.max_choices : existing ? existing.max_choices : null;
    if (multi && mc && mc > nOpts) out.max_choices = null;
    if (multi && mc === 1) throw badRequest('Chọn nhiều thì số lựa chọn tối đa phải từ 2 trở lên');
    return out;
  }

  function savePoll(postId, data, user) {
    if (!data) return;
    const t = now();
    const ex = db.get('SELECT * FROM news_polls WHERE post_id = ?', postId);
    const row = { ...data };
    delete row.options;
    if (!ex) {
      db.insert('news_polls', {
        post_id: postId, multi: row.multi || 0, max_choices: row.max_choices || null, anonymous: row.anonymous || 0,
        allow_change: row.allow_change === undefined ? 1 : row.allow_change, results: row.results || 'always',
        deadline: row.deadline || null, created_by: user.id, created_at: t, updated_at: t,
      });
    } else if (Object.keys(row).length) {
      if (row.deadline !== undefined && row.deadline !== ex.deadline) row.end_notified_at = null;
      const keys = Object.keys(row);
      db.run(`UPDATE news_polls SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE post_id = ?`, ...keys.map((k) => row[k]), t, postId);
    }
    if (data.options) {
      db.run('UPDATE news_poll_options SET deleted_at = ?, updated_at = ? WHERE post_id = ? AND deleted_at IS NULL', t, t, postId);
      data.options.forEach((label, i) => db.insert('news_poll_options', { post_id: postId, label, sort_order: i, created_by: user.id, created_at: t, updated_at: t }));
    }
  }

  /** Dữ liệu bình chọn trả về cho người xem — KHÔNG lộ người chọn khi ẩn danh. */
  function pollView(p, user, { brief = false } = {}) {
    const poll = getPoll(p.id);
    if (!poll) return null;
    const nowStr = now();
    const state = pollState(poll, nowStr);
    const options = pollOptions(p.id);
    const counts = new Map(db.all('SELECT option_id, COUNT(*) AS n FROM news_poll_votes WHERE post_id = ? GROUP BY option_id', p.id).map((r) => [r.option_id, r.n]));
    const voters = db.value('SELECT COUNT(DISTINCT user_id) FROM news_poll_votes WHERE post_id = ?', p.id) || 0;
    const mine = db.all('SELECT option_id FROM news_poll_votes WHERE post_id = ? AND user_id = ?', p.id, user.id).map((r) => r.option_id);
    const owner = svc.canEdit(user, p);
    const showResults = owner || state !== 'open' || poll.results === 'always' || (poll.results === 'voted' && mine.length > 0);
    let voterMap = null;
    if (showResults && !poll.anonymous && !brief) {
      voterMap = new Map();
      for (const r of db.all(`SELECT v.option_id, v.user_id FROM news_poll_votes v JOIN users u ON u.id = v.user_id
                              WHERE v.post_id = ? ORDER BY v.created_at, v.user_id`, p.id)) {
        if (!voterMap.has(r.option_id)) voterMap.set(r.option_id, []);
        voterMap.get(r.option_id).push(r.user_id);
      }
    }
    const published = svc.isPublished(p, nowStr);
    return {
      multi: !!poll.multi, max_choices: poll.max_choices, anonymous: !!poll.anonymous, allow_change: !!poll.allow_change,
      results: poll.results, deadline: poll.deadline, closed_at: poll.closed_at,
      closed_by_name: poll.closed_by ? db.value('SELECT full_name FROM users WHERE id = ?', poll.closed_by) : null,
      state, open: state === 'open', show_results: showResults, voter_count: voters,
      options: options.map((o) => {
        const n = counts.get(o.id) || 0;
        const item = { id: o.id, label: o.label, mine: mine.includes(o.id) };
        if (showResults) { item.count = n; item.pct = voters ? Math.round((n / voters) * 1000) / 10 : 0; }
        if (voterMap) item.voter_ids = voterMap.get(o.id) || [];
        return item;
      }),
      my_votes: mine, voted: mine.length > 0,
      can_vote: published && state === 'open' && (!mine.length || !!poll.allow_change),
      can_close: owner && published && state === 'open',
      can_reopen: owner && state !== 'open',
    };
  }

  // ================================================================== SỰ KIỆN
  const getEvent = (postId) => db.get('SELECT * FROM news_events WHERE post_id = ? AND deleted_at IS NULL', postId);
  function eventState(e, nowStr = now()) {
    if (!e) return null;
    if (e.cancelled_at) return 'cancelled';
    if (e.start_at > nowStr) return 'upcoming';
    if ((e.end_at || e.start_at) >= nowStr || (!e.end_at && e.start_at.slice(0, 10) === nowStr.slice(0, 10))) return 'ongoing';
    return 'ended';
  }
  function normEvent(body, { existing = null, nowStr = now() } = {}) {
    if (body === undefined || body === null) {
      if (existing) return null;
      throw badRequest('Thiếu thông tin sự kiện');
    }
    if (typeof body !== 'object' || Array.isArray(body)) throw badRequest('Thông tin sự kiện không hợp lệ');
    const v = validate(body, {
      start_at: { type: 'datetime', required: true, label: 'Thời gian bắt đầu' },
      end_at: { type: 'datetime', label: 'Thời gian kết thúc' },
      location: { type: 'string', max: 300, label: 'Địa điểm' },
      organizer: { type: 'string', max: 200, label: 'Đơn vị tổ chức' },
      organizer_user_id: { type: 'int', label: 'Người tổ chức' },
      rsvp_enabled: { type: 'bool' },
      rsvp_deadline: { type: 'datetime', label: 'Hạn đăng ký' },
      capacity: { type: 'int', min: 1, max: 100000, label: 'Số người tối đa' },
      remind_minutes: { type: 'int', min: 0, max: 20160, label: 'Nhắc trước' },
    }, { partial: !!existing });
    const m = { ...(existing || {}), ...v };
    if (!m.start_at) throw badRequest('Thời gian bắt đầu là bắt buộc');
    if (m.start_at.length === 10) { m.start_at = `${m.start_at} 08:00:00`; if (v.start_at) v.start_at = m.start_at; }
    if (m.end_at && m.end_at.length === 10) { m.end_at = `${m.end_at} 17:00:00`; if (v.end_at) v.end_at = m.end_at; }
    if (m.end_at && m.end_at < m.start_at) throw badRequest('Thời gian kết thúc phải sau thời gian bắt đầu');
    if (m.rsvp_deadline && m.rsvp_deadline > m.start_at) throw badRequest('Hạn đăng ký tham dự không được sau thời gian bắt đầu');
    if (!existing && m.start_at < nowStr.slice(0, 10)) throw badRequest('Không tạo sự kiện đã diễn ra trước hôm nay');
    if (v.organizer_user_id && !db.get(`SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'`, v.organizer_user_id)) throw badRequest('Người tổ chức không hợp lệ');
    if (v.location !== undefined) v.location = v.location || null;
    if (v.organizer !== undefined) v.organizer = v.organizer || null;
    if (v.rsvp_enabled !== undefined) v.rsvp_enabled = v.rsvp_enabled ? 1 : 0;
    return v;
  }
  function saveEvent(postId, data, user) {
    if (!data) return null;
    const t = now();
    const ex = db.get('SELECT * FROM news_events WHERE post_id = ?', postId);
    if (!ex) {
      db.insert('news_events', {
        post_id: postId, start_at: data.start_at, end_at: data.end_at || null, location: data.location || null, organizer: data.organizer || null,
        organizer_user_id: data.organizer_user_id || user.id, rsvp_enabled: data.rsvp_enabled === undefined ? 1 : data.rsvp_enabled,
        rsvp_deadline: data.rsvp_deadline || null, capacity: data.capacity || null,
        remind_minutes: data.remind_minutes === undefined || data.remind_minutes === null ? 60 : data.remind_minutes,
        created_by: user.id, created_at: t, updated_at: t,
      });
      return { created: true };
    }
    const row = { ...data };
    const moved = (row.start_at !== undefined && row.start_at !== ex.start_at) || (row.end_at !== undefined && row.end_at !== ex.end_at)
      || (row.location !== undefined && (row.location || null) !== (ex.location || null));
    if ((row.start_at !== undefined && row.start_at !== ex.start_at) || (row.remind_minutes !== undefined && row.remind_minutes !== ex.remind_minutes)) row.reminded_at = null;
    const keys = Object.keys(row).filter((k) => row[k] !== undefined);
    if (keys.length) db.run(`UPDATE news_events SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE post_id = ?`, ...keys.map((k) => row[k]), t, postId);
    return { moved, before: ex };
  }
  const rsvpCounts = (postId) => {
    const out = { going: 0, maybe: 0, not_going: 0 };
    for (const r of db.all(`SELECT r.status, COUNT(*) AS n FROM news_event_rsvps r JOIN users u ON u.id = r.user_id AND u.deleted_at IS NULL
                            WHERE r.post_id = ? GROUP BY r.status`, postId)) out[r.status] = r.n;
    return out;
  };
  const rsvpUsers = (postId, statuses) => db.all(`SELECT user_id FROM news_event_rsvps WHERE post_id = ? AND status IN (${ph(statuses)})`, postId, ...statuses).map((r) => r.user_id);
  function eventView(p, user, { brief = false } = {}) {
    const e = getEvent(p.id);
    if (!e) return null;
    const nowStr = now();
    const state = eventState(e, nowStr);
    const counts = rsvpCounts(p.id);
    const mine = db.get('SELECT status, note, updated_at FROM news_event_rsvps WHERE post_id = ? AND user_id = ?', p.id, user.id);
    const limit = e.rsvp_deadline || e.start_at;
    const published = svc.isPublished(p, nowStr);
    const owner = svc.canEdit(user, p);
    const out = {
      start_at: e.start_at, end_at: e.end_at, location: e.location, organizer: e.organizer, organizer_user_id: e.organizer_user_id,
      organizer_name: e.organizer_user_id ? db.value('SELECT full_name FROM users WHERE id = ?', e.organizer_user_id) : null,
      rsvp_enabled: !!e.rsvp_enabled, rsvp_deadline: e.rsvp_deadline, capacity: e.capacity, remind_minutes: e.remind_minutes,
      cancelled_at: e.cancelled_at, cancel_reason: e.cancel_reason, state, counts,
      my_rsvp: mine ? mine.status : null, my_note: mine ? mine.note : null,
      can_rsvp: published && !!e.rsvp_enabled && state === 'upcoming' && nowStr < limit,
      full: !!e.capacity && counts.going >= e.capacity,
      can_cancel: owner && published && ['upcoming', 'ongoing'].includes(state),
    };
    if (!brief) out.going_ids = db.all(`SELECT r.user_id FROM news_event_rsvps r JOIN users u ON u.id = r.user_id AND u.deleted_at IS NULL
                                        WHERE r.post_id = ? AND r.status = 'going' ORDER BY r.updated_at LIMIT 12`, p.id).map((r) => r.user_id);
    return out;
  }

  // ================================================================== LƯỢT XEM
  function recordView(postId, userId) {
    const t = now();
    db.run(`INSERT INTO news_views (post_id, user_id, first_at, last_at, view_count) VALUES (?, ?, ?, ?, 1)
            ON CONFLICT(post_id, user_id) DO UPDATE SET last_at = excluded.last_at, view_count = news_views.view_count + 1`, postId, userId, t, t);
  }
  const viewerCount = (p) => db.value('SELECT COUNT(*) FROM news_views WHERE post_id = ? AND user_id <> ?', p.id, p.author_id) || 0;

  // ================================================================== SINH NHẬT (chỉ ngày/tháng)
  let srcCache = null; let srcAt = 0;
  /** Xác định nguồn ngày sinh: cột ngày sinh trong hồ sơ nhân sự (module hrm) nếu có, ngược lại users.birth_date. */
  function birthdaySource() {
    if (srcCache && Date.now() - srcAt < 5 * 60 * 1000) return srcCache;
    const hasTable = (t) => !!db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`, t);
    // Tên bảng cố định (không lấy từ người dùng) — PRAGMA không nhận tham số
    const cols = (t) => db.all(`PRAGMA table_info(${t})`).map((c) => c.name);
    let hrmCol = null;
    if (hasTable('hrm_profiles')) hrmCol = ['birth_date', 'date_of_birth', 'dob', 'birthday'].find((c) => cols('hrm_profiles').includes(c)) || null;
    const userCol = cols('users').includes('birth_date') ? 'birth_date' : null;
    srcCache = { hrmCol, userCol }; srcAt = Date.now();
    return srcCache;
  }
  /** Tách ngày/tháng từ chuỗi ngày sinh (YYYY-MM-DD hoặc DD/MM/YYYY) — bỏ năm. */
  function monthDay(s) {
    const str = String(s || '').trim();
    let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str);
    if (m) return { month: Number(m[2]), day: Number(m[3]) };
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(str);
    if (m) return { month: Number(m[2]), day: Number(m[1]) };
    return null;
  }
  function upcomingBirthdays(days = 30) {
    const { hrmCol, userCol } = birthdaySource();
    if (!hrmCol && !userCol) return [];
    const expr = hrmCol && userCol ? `COALESCE(NULLIF(h.${hrmCol}, ''), u.${userCol})` : hrmCol ? `h.${hrmCol}` : `u.${userCol}`;
    const join = hrmCol ? 'LEFT JOIN hrm_profiles h ON h.user_id = u.id' : '';
    const rows = db.all(`SELECT u.id, u.full_name, u.avatar_color, u.title, d.name AS department_name, ${expr} AS bd
                         FROM users u LEFT JOIN departments d ON d.id = u.department_id ${join}
                         LEFT JOIN news_user_prefs np ON np.user_id = u.id
                         WHERE u.deleted_at IS NULL AND u.status = 'active' AND u.username <> 'admin'
                           AND COALESCE(np.hide_birthday, 0) = 0 AND COALESCE(u.hide_birth_date, 0) = 0 AND ${expr} IS NOT NULL`);
    const td = toDate(`${today()} 00:00:00`);
    const out = [];
    for (const r of rows) {
      const md = monthDay(r.bd);
      delete r.bd; // không giữ ngày sinh đầy đủ
      if (!md || md.month < 1 || md.month > 12 || md.day < 1 || md.day > 31) continue;
      let next = null;
      for (const y of [td.getFullYear(), td.getFullYear() + 1]) {
        const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
        const day = md.month === 2 && md.day === 29 && !leap ? 28 : md.day;
        const dt = new Date(y, md.month - 1, day);
        if (dt >= td) { next = dt; break; }
      }
      if (!next) continue;
      const left = Math.round((next - td) / 86400000);
      if (left > days) continue;
      out.push({ user_id: r.id, full_name: r.full_name, avatar_color: r.avatar_color, title: r.title, department_name: r.department_name,
        day: md.day, month: md.month, days_left: left, is_today: left === 0 });
    }
    return out.sort((a, b) => a.days_left - b.days_left || a.full_name.localeCompare(b.full_name, 'vi'));
  }
  function newMembers(days = 30) {
    const since = now(new Date(Date.now() - days * 86400000));
    return db.all(`SELECT u.id AS user_id, u.full_name, u.avatar_color, u.title, d.name AS department_name, substr(u.created_at, 1, 10) AS joined_on
                   FROM users u LEFT JOIN departments d ON d.id = u.department_id
                   WHERE u.deleted_at IS NULL AND u.status = 'active' AND u.username <> 'admin' AND u.created_at >= ?
                   ORDER BY u.created_at DESC, u.id DESC`, since);
  }

  // ================================================================== KÊNH
  function channelRow(ch, user) {
    const memberCount = db.value(`SELECT COUNT(*) FROM news_channel_members m JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.status = 'active'
                                  WHERE m.channel_id = ?`, ch.id) || 0;
    const isMember = svc.isChannelMember(ch.id, user.id);
    const out = {
      id: ch.id, name: ch.name, description: ch.description, color: ch.color, owner_id: ch.owner_id, created_at: ch.created_at,
      member_count: memberCount, is_member: isMember, my_role: isMember ? svc.channelRole(ch.id, user.id) : null,
      can_manage: svc.canManageChannel(user, ch), review_required: !!ch.review_required,
      reviewer_ids: (() => { try { return JSON.parse(ch.reviewer_ids || '[]'); } catch (_) { return []; } })(),
    };
    if (isMember) {
      const nowStr = now();
      out.post_count = db.value(`SELECT COUNT(*) FROM news_posts p WHERE p.deleted_at IS NULL AND p.channel_id = ? AND p.status = 'published' AND p.publish_at <= ?`, ch.id, nowStr) || 0;
      out.unread = db.value(`SELECT COUNT(*) FROM news_posts p LEFT JOIN news_reads r ON r.post_id = p.id AND r.user_id = ?
                             WHERE p.deleted_at IS NULL AND p.channel_id = ? AND p.status = 'published' AND p.publish_at <= ? AND p.author_id <> ? AND r.read_at IS NULL`,
      user.id, ch.id, nowStr, user.id) || 0;
    }
    return out;
  }

  // ================================================================== TÁC VỤ ĐỊNH KỲ
  function runReminders() {
    const nowStr = now();
    // Nhắc trước sự kiện
    const evs = db.all(`SELECT e.*, p.title, p.author_id FROM news_events e JOIN news_posts p ON p.id = e.post_id
                        WHERE e.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status = 'published' AND p.publish_at <= ?
                          AND e.cancelled_at IS NULL AND e.reminded_at IS NULL AND e.remind_minutes > 0 AND e.start_at > ?`, nowStr, nowStr);
    for (const e of evs) {
      const start = toDate(e.start_at);
      if (!start || Date.now() < start.getTime() - e.remind_minutes * 60000) continue;
      const p = svc.get(e.post_id);
      if (!p) continue;
      const to = e.rsvp_enabled ? [...rsvpUsers(p.id, ['going', 'maybe']), e.organizer_user_id] : [...svc.recipients(p, { excludeAuthor: false }).map((u) => u.id), e.organizer_user_id];
      notify.send(to, {
        type: 'news.event_remind', title: `Sắp diễn ra: ${p.title}`.slice(0, 300),
        body: `Bắt đầu lúc ${fmtVN(e.start_at)}${e.location ? `, tại ${e.location}` : ''}`,
        link: `/news/${p.id}`, entity: 'news_post', entityId: p.id,
      });
      db.run('UPDATE news_events SET reminded_at = ? WHERE post_id = ?', nowStr, e.post_id);
    }
    // Bình chọn hết hạn → báo người tạo
    const polls = db.all(`SELECT b.*, p.title, p.author_id FROM news_polls b JOIN news_posts p ON p.id = b.post_id
                          WHERE b.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status = 'published' AND b.closed_at IS NULL
                            AND b.end_notified_at IS NULL AND b.deadline IS NOT NULL AND b.deadline <= ?`, nowStr);
    for (const b of polls) {
      const n = db.value('SELECT COUNT(DISTINCT user_id) FROM news_poll_votes WHERE post_id = ?', b.post_id) || 0;
      notify.send([b.author_id], {
        type: 'news.poll_end', title: `Bình chọn đã kết thúc: ${b.title}`.slice(0, 300), body: `${n} người đã tham gia bình chọn`,
        link: `/news/${b.post_id}`, entity: 'news_post', entityId: b.post_id,
      });
      db.run('UPDATE news_polls SET end_notified_at = ? WHERE post_id = ?', nowStr, b.post_id);
    }
  }

  // ================================================================== ROUTES
  function buildRoutes(r) {
    const { audit } = ctx;
    const T = () => now();
    const loadPost = (req) => {
      const p = svc.get(toInt(req.params.id));
      if (!p) throw notFound('Không tìm thấy bài viết');
      if (!svc.canView(req.user, p)) throw forbidden('Bạn không có quyền xem bài viết này');
      return p;
    };
    const loadEditable = (req) => {
      const p = loadPost(req);
      if (!svc.canEdit(req.user, p)) throw forbidden('Chỉ người tạo bài hoặc người quản lý Bảng tin được thực hiện thao tác này');
      return p;
    };

    // ---------------------------------------------------------- Khối bên phải
    r.get('/sidebar', (req, res) => {
      const user = req.user;
      const days = Math.min(60, Math.max(1, toInt(req.query.days) || 30));
      const nowStr = T();
      const v = svc.visibleWhere(user, nowStr);
      const events = db.all(`SELECT p.id, p.title, e.start_at, e.end_at, e.location,
                               (SELECT status FROM news_event_rsvps r WHERE r.post_id = p.id AND r.user_id = ?) AS my_rsvp
                             FROM news_posts p JOIN news_events e ON e.post_id = p.id AND e.deleted_at IS NULL
                             WHERE p.deleted_at IS NULL AND ${v.where} AND p.type = 'event' AND e.cancelled_at IS NULL
                               AND COALESCE(e.end_at, e.start_at) >= ? AND e.start_at <= ?
                             ORDER BY e.start_at LIMIT 5`, user.id, ...v.params, nowStr.slice(0, 10), `${today(new Date(Date.now() + days * 86400000))} 23:59:59`);
      const polls = db.all(`SELECT p.id, p.title, b.deadline FROM news_posts p JOIN news_polls b ON b.post_id = p.id AND b.deleted_at IS NULL
                            WHERE p.deleted_at IS NULL AND ${v.where} AND p.type = 'poll' AND b.closed_at IS NULL
                              AND (b.deadline IS NULL OR b.deadline > ?)
                              AND NOT EXISTS (SELECT 1 FROM news_poll_votes x WHERE x.post_id = p.id AND x.user_id = ?)
                            ORDER BY COALESCE(b.deadline, '9999') , p.publish_at DESC LIMIT 5`, ...v.params, nowStr, user.id);
      const members = newMembers(30);
      const chans = db.all(`SELECT c.* FROM news_channels c JOIN news_channel_members m ON m.channel_id = c.id AND m.user_id = ?
                            WHERE c.deleted_at IS NULL ORDER BY c.name`, user.id).map((c) => channelRow(c, user));
      const pref = db.get('SELECT hide_birthday FROM news_user_prefs WHERE user_id = ?', user.id);
      res.json({
        birthdays: upcomingBirthdays(days).slice(0, 20), birthday_days: days,
        new_members: members.slice(0, 12), new_member_count: members.length,
        events, polls, channels: chans,
        prefs: { hide_birthday: !!(pref && pref.hide_birthday) },
        can_create_channel: rbac.can(user, PERM.post) || rbac.can(user, PERM.manage),
      });
    });

    r.get('/prefs', (req, res) => {
      const pref = db.get('SELECT hide_birthday FROM news_user_prefs WHERE user_id = ?', req.user.id);
      res.json({ hide_birthday: !!(pref && pref.hide_birthday) });
    });
    r.put('/prefs', ah(async (req, res) => {
      const v = validate(req.body, { hide_birthday: { type: 'bool', required: true, label: 'Ẩn sinh nhật' } });
      const t = T();
      db.run(`INSERT INTO news_user_prefs (user_id, hide_birthday, created_at, updated_at) VALUES (?, ?, ?, ?)
              ON CONFLICT(user_id) DO UPDATE SET hide_birthday = excluded.hide_birthday, updated_at = excluded.updated_at`, req.user.id, v.hide_birthday, t, t);
      audit.log(req, 'news.prefs', 'user', req.user.id, v.hide_birthday ? 'Ẩn sinh nhật trên Bảng tin' : 'Hiện sinh nhật trên Bảng tin');
      res.json({ hide_birthday: !!v.hide_birthday });
    }));

    // ---------------------------------------------------------- Kênh thành viên riêng
    const loadChannel = (req) => {
      const ch = svc.getChannel(toInt(req.params.cid));
      if (!ch) throw notFound('Không tìm thấy kênh');
      return ch;
    };
    const chanSchema = {
      name: { type: 'string', required: true, max: 120, label: 'Tên kênh' },
      description: { type: 'string', max: 1000, label: 'Mô tả' },
      color: { type: 'string', max: 20, pattern: /^#[0-9a-fA-F]{3,8}$/, label: 'Màu' },
      member_ids: { type: 'array', of: 'int', label: 'Thành viên' },
      owner_ids: { type: 'array', of: 'int', label: 'Người quản lý kênh' },
      review_required: { type: 'bool', label: 'Duyệt bài trước khi đăng' },
      reviewer_ids: { type: 'array', of: 'int', label: 'Người duyệt' },
    };
    const reviewerJson = (ids) => JSON.stringify(uniqInts(ids));
    const activeUsers = (ids) => {
      const list = uniqInts(ids);
      if (!list.length) return [];
      return db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND id IN (${ph(list)})`, ...list).map((u) => u.id);
    };
    /** Đặt lại thành viên kênh; trả về danh sách người mới được thêm. */
    function setMembers(ch, memberIds, ownerIds, actor) {
      const t = T();
      const owners = new Set(activeUsers(ownerIds));
      owners.add(ch.owner_id);
      const members = new Set([...activeUsers(memberIds), ...owners]);
      const before = new Set(db.all('SELECT user_id FROM news_channel_members WHERE channel_id = ?', ch.id).map((x) => x.user_id));
      for (const uid of before) if (!members.has(uid)) db.run('DELETE FROM news_channel_members WHERE channel_id = ? AND user_id = ?', ch.id, uid);
      for (const uid of members) {
        const role = owners.has(uid) ? 'owner' : 'member';
        if (before.has(uid)) db.run('UPDATE news_channel_members SET role = ? WHERE channel_id = ? AND user_id = ?', role, ch.id, uid);
        else db.run('INSERT INTO news_channel_members (channel_id, user_id, role, added_by, added_at) VALUES (?, ?, ?, ?, ?)', ch.id, uid, role, actor.id, t);
      }
      return { added: [...members].filter((u) => !before.has(u)), removed: [...before].filter((u) => !members.has(u)), total: members.size };
    }

    r.get('/channels', (req, res) => {
      const user = req.user;
      const all = rbac.isAdmin(user) || svc.isManager(user);
      const rows = all
        ? db.all('SELECT * FROM news_channels WHERE deleted_at IS NULL ORDER BY name')
        : db.all(`SELECT c.* FROM news_channels c JOIN news_channel_members m ON m.channel_id = c.id AND m.user_id = ?
                  WHERE c.deleted_at IS NULL ORDER BY c.name`, user.id);
      res.json(rows.map((c) => channelRow(c, user)));
    });
    r.post('/channels', ah(async (req, res) => {
      if (!rbac.can(req.user, PERM.post) && !rbac.can(req.user, PERM.manage)) throw forbidden('Bạn không có quyền tạo kênh');
      const data = validate(req.body, chanSchema);
      const t = T();
      const out = db.tx(() => {
        const id = db.insert('news_channels', {
          name: data.name, description: data.description || null, color: data.color || null, visibility: 'private',
          review_required: data.review_required ? 1 : 0, reviewer_ids: reviewerJson(data.reviewer_ids),
          owner_id: req.user.id, created_by: req.user.id, created_at: t, updated_at: t,
        });
        const s = setMembers(svc.getChannel(id), data.member_ids || [], data.owner_ids || [], req.user);
        return { id, ...s };
      });
      notify.send(out.added, {
        type: 'news.channel', title: `Bạn được thêm vào kênh “${data.name}”`, body: `${req.user.full_name} đã thêm bạn vào kênh thành viên riêng trên Bảng tin`,
        link: `/news?channel=${out.id}`, actorId: req.user.id,
      });
      audit.log(req, 'news_channel.create', 'news_channel', out.id, `Tạo kênh ${data.name} (${out.total} thành viên)`);
      res.json({ id: out.id });
    }));
    r.get('/channels/:cid', (req, res) => {
      const ch = loadChannel(req);
      const user = req.user;
      if (!svc.isChannelMember(ch.id, user.id) && !svc.canManageChannel(user, ch)) throw forbidden('Bạn không phải thành viên kênh này');
      const out = channelRow(ch, user);
      out.members = db.all(`SELECT m.user_id, m.role, m.added_at, u.full_name, u.title, u.avatar_color, d.name AS department_name
                            FROM news_channel_members m JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
                            LEFT JOIN departments d ON d.id = u.department_id WHERE m.channel_id = ?
                            ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END, u.full_name`, ch.id);
      res.json(out);
    });
    r.put('/channels/:cid', ah(async (req, res) => {
      const ch = loadChannel(req);
      if (!svc.canManageChannel(req.user, ch)) throw forbidden('Chỉ người quản lý kênh được sửa kênh');
      const data = validate(req.body, chanSchema, { partial: true });
      const upd = { updated_at: T() };
      if (data.name !== undefined) upd.name = data.name;
      if (data.description !== undefined) upd.description = data.description || null;
      if (data.color !== undefined) upd.color = data.color || null;
      if (data.review_required !== undefined) upd.review_required = data.review_required ? 1 : 0;
      if (data.reviewer_ids !== undefined) upd.reviewer_ids = reviewerJson(data.reviewer_ids);
      let s = null;
      db.tx(() => {
        db.update('news_channels', ch.id, upd);
        if (data.member_ids !== undefined || data.owner_ids !== undefined) {
          const cur = db.all('SELECT user_id, role FROM news_channel_members WHERE channel_id = ?', ch.id);
          s = setMembers(ch, data.member_ids !== undefined ? data.member_ids : cur.map((x) => x.user_id),
            data.owner_ids !== undefined ? data.owner_ids : cur.filter((x) => x.role === 'owner').map((x) => x.user_id), req.user);
        }
      });
      const name = upd.name || ch.name;
      if (s && s.added.length) {
        notify.send(s.added, {
          type: 'news.channel', title: `Bạn được thêm vào kênh “${name}”`, body: `${req.user.full_name} đã thêm bạn vào kênh thành viên riêng trên Bảng tin`,
          link: `/news?channel=${ch.id}`, actorId: req.user.id,
        });
      }
      audit.log(req, 'news_channel.update', 'news_channel', ch.id, `Sửa kênh ${name}${s ? ` (thêm ${s.added.length}, bớt ${s.removed.length} thành viên)` : ''}`,
        { ...upd, added: s ? s.added : undefined, removed: s ? s.removed : undefined });
      res.json({ ok: true });
    }));
    r.delete('/channels/:cid', ah(async (req, res) => {
      const ch = loadChannel(req);
      if (!svc.canManageChannel(req.user, ch)) throw forbidden('Chỉ người quản lý kênh được xóa kênh');
      db.update('news_channels', ch.id, { deleted_at: T(), updated_at: T() });
      audit.log(req, 'news_channel.delete', 'news_channel', ch.id, `Xóa kênh ${ch.name}`);
      res.json({ ok: true });
    }));
    r.post('/channels/:cid/leave', ah(async (req, res) => {
      const ch = loadChannel(req);
      if (!svc.isChannelMember(ch.id, req.user.id)) throw badRequest('Bạn không phải thành viên kênh này');
      if (ch.owner_id === req.user.id) throw badRequest('Người tạo kênh không rời kênh được (có thể xóa kênh)');
      db.run('DELETE FROM news_channel_members WHERE channel_id = ? AND user_id = ?', ch.id, req.user.id);
      audit.log(req, 'news_channel.leave', 'news_channel', ch.id, `Rời kênh ${ch.name}`);
      res.json({ ok: true });
    }));

    // ---------------------------------------------------------- Bình chọn
    const loadPoll = (req, editable = false) => {
      const p = editable ? loadEditable(req) : loadPost(req);
      if (p.type !== 'poll') throw badRequest('Bài viết không phải bình chọn');
      const poll = getPoll(p.id);
      if (!poll) throw notFound('Không tìm thấy thông tin bình chọn');
      return { p, poll };
    };
    r.get('/:id/poll', (req, res) => {
      const { p } = loadPoll(req);
      res.json(pollView(p, req.user));
    });
    r.post('/:id/poll/vote', ah(async (req, res) => {
      const { p, poll } = loadPoll(req);
      if (!svc.isPublished(p)) throw badRequest('Bài bình chọn chưa được đăng');
      const state = pollState(poll);
      if (state === 'closed') throw badRequest('Bình chọn đã được đóng');
      if (state === 'ended') throw badRequest('Đã hết hạn bình chọn');
      const body = req.body || {};
      const ids = uniqInts(body.option_ids !== undefined ? body.option_ids : [body.option_id]);
      if (!ids.length) throw badRequest('Chọn ít nhất một lựa chọn');
      const valid = new Set(pollOptions(p.id).map((o) => o.id));
      if (ids.some((x) => !valid.has(x))) throw badRequest('Lựa chọn không thuộc bình chọn này');
      if (!poll.multi && ids.length > 1) throw badRequest('Bình chọn này chỉ được chọn một lựa chọn');
      if (poll.multi && poll.max_choices && ids.length > poll.max_choices) throw badRequest(`Chỉ được chọn tối đa ${poll.max_choices} lựa chọn`);
      const t = T();
      let had = 0;
      db.tx(() => {
        had = db.value('SELECT COUNT(*) FROM news_poll_votes WHERE post_id = ? AND user_id = ?', p.id, req.user.id) || 0;
        if (had && !poll.allow_change) throw badRequest('Bạn đã bình chọn; bình chọn này không cho phép đổi lựa chọn');
        db.run('DELETE FROM news_poll_votes WHERE post_id = ? AND user_id = ?', p.id, req.user.id);
        for (const oid of ids) db.run('INSERT INTO news_poll_votes (post_id, option_id, user_id, created_at) VALUES (?, ?, ?, ?)', p.id, oid, req.user.id, t);
      });
      svc.markRead(p.id, req.user.id);
      // Bình chọn ẩn danh: nhật ký KHÔNG ghi lựa chọn
      audit.log(req, had ? 'news.poll_change' : 'news.poll_vote', 'news_post', p.id, `${had ? 'Đổi lựa chọn bình chọn' : 'Bình chọn'}: ${p.title}`,
        poll.anonymous ? null : { option_ids: ids });
      res.json(pollView(p, req.user));
    }));
    r.delete('/:id/poll/vote', ah(async (req, res) => {
      const { p, poll } = loadPoll(req);
      if (pollState(poll) !== 'open') throw badRequest('Bình chọn đã kết thúc');
      if (!poll.allow_change) throw badRequest('Bình chọn này không cho phép rút lại lựa chọn');
      const n = db.run('DELETE FROM news_poll_votes WHERE post_id = ? AND user_id = ?', p.id, req.user.id).changes;
      if (n) audit.log(req, 'news.poll_unvote', 'news_post', p.id, `Rút lại bình chọn: ${p.title}`);
      res.json(pollView(p, req.user));
    }));
    r.post('/:id/poll/close', ah(async (req, res) => {
      const { p, poll } = loadPoll(req, true);
      if (pollState(poll) !== 'open') throw badRequest('Bình chọn đã kết thúc');
      const t = T();
      db.run('UPDATE news_polls SET closed_at = ?, closed_by = ?, end_notified_at = ?, updated_at = ? WHERE post_id = ?', t, req.user.id, t, t, p.id);
      const voters = db.all('SELECT DISTINCT user_id FROM news_poll_votes WHERE post_id = ?', p.id).map((x) => x.user_id);
      notify.send([...voters, p.author_id], {
        type: 'news.poll_end', title: `Bình chọn đã đóng: ${p.title}`.slice(0, 300), body: `${req.user.full_name} đã đóng bình chọn, xem kết quả`,
        link: `/news/${p.id}`, entity: 'news_post', entityId: p.id, actorId: req.user.id,
      });
      audit.log(req, 'news.poll_close', 'news_post', p.id, `Đóng bình chọn: ${p.title}`);
      res.json(pollView(svc.get(p.id), req.user));
    }));
    r.post('/:id/poll/reopen', ah(async (req, res) => {
      const { p, poll } = loadPoll(req, true);
      const { deadline } = validate(req.body, { deadline: { type: 'datetime', label: 'Hạn bình chọn mới' } });
      const t = T();
      const dl = deadline === undefined ? poll.deadline : deadline;
      if (dl && dl <= t) throw badRequest('Hạn bình chọn mới phải sau thời điểm hiện tại');
      db.run('UPDATE news_polls SET closed_at = NULL, closed_by = NULL, end_notified_at = NULL, deadline = ?, updated_at = ? WHERE post_id = ?', dl || null, t, p.id);
      audit.log(req, 'news.poll_reopen', 'news_post', p.id, `Mở lại bình chọn: ${p.title}`, { deadline: dl || null });
      res.json(pollView(svc.get(p.id), req.user));
    }));

    // ---------------------------------------------------------- Sự kiện
    const loadEvent = (req, editable = false) => {
      const p = editable ? loadEditable(req) : loadPost(req);
      if (p.type !== 'event') throw badRequest('Bài viết không phải sự kiện');
      const e = getEvent(p.id);
      if (!e) throw notFound('Không tìm thấy thông tin sự kiện');
      return { p, e };
    };
    r.post('/:id/event/rsvp', ah(async (req, res) => {
      const { p, e } = loadEvent(req);
      if (!svc.isPublished(p)) throw badRequest('Sự kiện chưa được đăng');
      const v = validate(req.body, {
        status: { type: 'enum', values: Object.keys(RSVP), required: true, label: 'Trạng thái tham dự' },
        note: { type: 'string', max: 500, label: 'Ghi chú' },
      });
      if (!e.rsvp_enabled) throw badRequest('Sự kiện không yêu cầu đăng ký tham dự');
      const nowStr = T();
      if (eventState(e, nowStr) !== 'upcoming') throw badRequest(e.cancelled_at ? 'Sự kiện đã bị hủy' : 'Sự kiện đã bắt đầu hoặc đã kết thúc');
      if (nowStr >= (e.rsvp_deadline || e.start_at)) throw badRequest('Đã hết hạn đăng ký tham dự');
      db.tx(() => {
        const cur = db.get('SELECT status FROM news_event_rsvps WHERE post_id = ? AND user_id = ?', p.id, req.user.id);
        if (v.status === 'going' && e.capacity && (!cur || cur.status !== 'going')) {
          const n = rsvpCounts(p.id).going;
          if (n >= e.capacity) throw badRequest(`Sự kiện đã đủ ${e.capacity} người tham gia`);
        }
        db.run(`INSERT INTO news_event_rsvps (post_id, user_id, status, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(post_id, user_id) DO UPDATE SET status = excluded.status, note = excluded.note, updated_at = excluded.updated_at`,
        p.id, req.user.id, v.status, v.note || null, nowStr, nowStr);
      });
      svc.markRead(p.id, req.user.id);
      audit.log(req, 'news.event_rsvp', 'news_post', p.id, `Đăng ký tham dự (${RSVP[v.status]}): ${p.title}`, { status: v.status });
      res.json(eventView(p, req.user));
    }));
    r.get('/:id/attendees', (req, res) => {
      const { p } = loadEvent(req);
      const rows = db.all(`SELECT r.user_id, r.status, r.note, r.updated_at, u.full_name, u.title, u.avatar_color, d.name AS department_name
                           FROM news_event_rsvps r JOIN users u ON u.id = r.user_id AND u.deleted_at IS NULL
                           LEFT JOIN departments d ON d.id = u.department_id WHERE r.post_id = ?
                           ORDER BY CASE r.status WHEN 'going' THEN 0 WHEN 'maybe' THEN 1 ELSE 2 END, r.updated_at`, p.id);
      const canNote = svc.canEdit(req.user, p);
      res.json({ counts: rsvpCounts(p.id), items: rows.map((x) => ({ ...x, note: canNote || x.user_id === req.user.id ? x.note : undefined })) });
    });
    r.post('/:id/event/cancel', ah(async (req, res) => {
      const { p, e } = loadEvent(req, true);
      if (e.cancelled_at) throw badRequest('Sự kiện đã bị hủy');
      if (eventState(e) === 'ended') throw badRequest('Sự kiện đã kết thúc');
      const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 1000, label: 'Lý do hủy' } });
      const t = T();
      db.run('UPDATE news_events SET cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, updated_at = ? WHERE post_id = ?', t, req.user.id, reason, t, p.id);
      notify.send(rsvpUsers(p.id, ['going', 'maybe']), {
        type: 'news.event_cancel', title: `Hủy sự kiện: ${p.title}`.slice(0, 300), body: reason,
        link: `/news/${p.id}`, entity: 'news_post', entityId: p.id, actorId: req.user.id,
      });
      audit.log(req, 'news.event_cancel', 'news_post', p.id, `Hủy sự kiện: ${p.title}`, { reason });
      res.json(eventView(svc.get(p.id), req.user));
    }));

    // ---------------------------------------------------------- Người đã xem
    r.get('/:id/viewers', (req, res) => {
      const p = loadEditable(req);
      const items = db.all(`SELECT v.user_id, v.first_at, v.last_at, v.view_count, u.full_name, u.title, u.avatar_color, d.name AS department_name
                            FROM news_views v JOIN users u ON u.id = v.user_id LEFT JOIN departments d ON d.id = u.department_id
                            WHERE v.post_id = ? AND v.user_id <> ? ORDER BY v.first_at DESC`, p.id, p.author_id);
      res.json({ total: items.length, items });
    });
  }

  /** Thông báo người đã đăng ký khi sự kiện đổi thời gian/địa điểm. */
  function notifyEventChanged(p, actor) {
    const e = getEvent(p.id);
    if (!e) return;
    notify.send(rsvpUsers(p.id, ['going', 'maybe']), {
      type: 'news.event_change', title: `Sự kiện thay đổi: ${p.title}`.slice(0, 300),
      body: `Thời gian ${fmtVN(e.start_at)}${e.location ? `, địa điểm ${e.location}` : ''}`,
      link: `/news/${p.id}`, entity: 'news_post', entityId: p.id, actorId: actor.id,
    });
  }

  return {
    RSVP, RESULTS, getPoll, pollOptions, pollVoteCount, pollState, normPoll, savePoll, pollView,
    getEvent, eventState, normEvent, saveEvent, eventView, notifyEventChanged, rsvpCounts,
    recordView, viewerCount, upcomingBirthdays, newMembers, birthdaySource, runReminders, buildRoutes,
  };
}

module.exports = { makeInside, RSVP, RESULTS, pad };
