import { onBeforeUnmount, onMounted } from 'vue';
import { fmtDate, normText, todayIso, pad2, WEEKDAYS_VI } from '@/utils/format';

// Bốn mã cuối là cảm xúc công việc chuẩn hóa: lưu bằng mã, hiển thị bằng chữ.
export const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '✅', 'agree', 'understood', 'working', 'done'];
const REACTION_LABELS = { agree: 'Đồng ý', understood: 'Đã rõ', working: 'Đang làm', done: 'Đã xong' };
export const reactionLabel = (code) => REACTION_LABELS[code] || code;
export const COLORS = ['#1d64d8', '#0891b2', '#059669', '#65a30d', '#d97706', '#dc2626', '#db2777', '#7c3aed', '#4f46e5', '#0d9488'];
export const SCOPE_LABELS = { org: 'Toàn cơ quan', dept: 'Theo phòng ban', roles: 'Theo vai trò' };
export const ROLE_OPTIONS = [
  { value: 'director', label: 'Ban Giám đốc' },
  { value: 'manager', label: 'Trưởng/Phó phòng' },
  { value: 'hr', label: 'Tổ chức – Nhân sự' },
  { value: 'clerk', label: 'Văn thư' },
  { value: 'staff', label: 'Viên chức – Người lao động' }
];

export const isImage = (f) => /^image\/(png|jpe?g|gif|webp|bmp)$/i.test(f?.mime || '');
const dayKey = (s) => String(s || '').slice(0, 10);
export const clock = (s) => String(s || '').slice(11, 16);

function yesterdayIso() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export function dayLabel(s) {
  const k = dayKey(s);
  if (k === todayIso()) return 'Hôm nay';
  if (k === yesterdayIso()) return 'Hôm qua';
  const d = new Date(`${k}T00:00:00`);
  return Number.isNaN(d.getTime()) ? k : `${WEEKDAYS_VI[d.getDay()]}, ${fmtDate(k)}`;
}
export function shortTime(s) {
  if (!s) return '';
  const k = dayKey(s);
  if (k === todayIso()) return clock(s);
  if (k.slice(0, 4) === todayIso().slice(0, 4)) return `${k.slice(8, 10)}/${k.slice(5, 7)}`;
  return fmtDate(s);
}
export const msOf = (s) => new Date(String(s || '').replace(' ', 'T')).getTime();

export function shortName(name) {
  const p = String(name || '').trim().split(/\s+/);
  return p.slice(-2).join(' ');
}
export function matchText(haystack, q) {
  const n = normText(q).trim();
  return !n || normText(haystack).includes(n);
}

export function lastPreview(c, meId) {
  const lm = c.last_message;
  if (!lm) return c.description || 'Chưa có tin nhắn';
  if (lm.kind === 'system') return lm.body || '';
  const who = lm.user_id === meId ? 'Bạn: ' : c.kind === 'group' && lm.user_name ? `${shortName(lm.user_name)}: ` : '';
  if (lm.recalled) return `${who}Tin nhắn đã được thu hồi`;
  return who + (lm.body ? lm.body.replace(/\s+/g, ' ') : lm.has_files ? '[Tệp đính kèm]' : '');
}

/** Tách nội dung thành đoạn chữ / liên kết / @nhắc để hiển thị bằng template (không dùng v-html). */
export function textParts(body) {
  const parts = [];
  const re = /(https?:\/\/[^\s<>"]+)|((?<![^\s])@[a-z0-9_.]*[a-z0-9_])/gi;
  const s = String(body || '');
  let last = 0;
  for (const m of s.matchAll(re)) {
    if (m.index > last) parts.push({ t: 'text', v: s.slice(last, m.index) });
    parts.push({ t: m[1] ? 'link' : 'mention', v: m[0] });
    last = m.index + m[0].length;
  }
  if (last < s.length) parts.push({ t: 'text', v: s.slice(last) });
  return parts;
}

/** Bản cập nhật từ máy chủ có thể thiếu trường riêng của người xem (saved, my_votes) → giữ giá trị cũ. */
export function mergeMessage(old, next) {
  const out = { ...next };
  if (out.saved === undefined && old?.saved !== undefined) out.saved = old.saved;
  if (out.poll && !out.poll.my_votes && old?.poll?.my_votes) out.poll = { ...out.poll, my_votes: old.poll.my_votes };
  return out;
}

/** Sự kiện thời gian thực: AppShell nhận SSE /api/events và phát lại thành window event `qtdh:chat`. */
export function useChatEvents(handler) {
  const listener = (e) => handler(e.detail?.type, e.detail?.data || {});
  onMounted(() => window.addEventListener('qtdh:chat', listener));
  onBeforeUnmount(() => window.removeEventListener('qtdh:chat', listener));
}
