<template>
  <div :data-mid="m.id" :class="['msg-row', { flash }]">
    <div v-if="showDay" class="day"><span>{{ dayLabel(m.created_at) }}</span></div>

    <div v-if="m.kind === 'system'" class="system">{{ m.body }} · {{ clock(m.created_at) }}</div>

    <div v-else :class="['msg', { cont: cont && !m.urgent, urgent: m.urgent }]">
      <span v-if="cont && !m.urgent" class="spacer" />
      <ChatAvatar v-else :name="m.user_name || m.bot_name" :color="m.avatar_color" :size="30" />
      <div class="body">
        <div v-if="!cont || m.urgent" class="head">
          <b :class="{ mine: m.user_id === meId }">{{ m.user_name }}</b>
          <StatusChip v-if="m.kind === 'bot'" tone="info">Ứng dụng</StatusChip>
          <StatusChip v-if="m.urgent" tone="danger">Khẩn</StatusChip>
          <span class="time" :title="fmtDateTime(m.created_at)">{{ clock(m.created_at) }}</span>
        </div>

        <div v-if="m.recalled" class="recalled">Tin nhắn đã được thu hồi</div>

        <div v-else-if="m.kind === 'poll' && m.poll" class="poll">
          <div class="poll-q"><AppIcon name="chart" :size="14" /><span>{{ m.body }}</span></div>
          <label v-for="o in m.poll.options" :key="o.id" :class="['opt', { mine: myVotes.includes(o.id) }]" :title="voterNames(o)">
            <input
              :type="m.poll.multi ? 'checkbox' : 'radio'"
              :name="`poll-${m.id}`"
              :checked="picked.includes(o.id)"
              :disabled="m.poll.closed"
              @change="pick(o.id, $event.target.checked)"
            />
            <span class="opt-main">
              <span>{{ o.label }}</span>
              <span class="bar"><i :style="{ width: `${pct(o)}%` }" /></span>
            </span>
            <span class="cnt tabular">{{ o.count }} phiếu</span>
          </label>
          <div class="poll-foot">
            <span>{{ pollNote }}</span>
            <BaseButton v-if="!m.poll.closed" size="sm" :disabled="!picked.length" @click="$emit('vote', m, picked)">Gửi bình chọn</BaseButton>
            <BaseButton v-if="!m.poll.closed && canClosePoll" size="sm" variant="ghost" @click="$emit('close-poll', m)">Đóng bình chọn</BaseButton>
          </div>
        </div>

        <template v-else>
          <div v-if="m.forwarded" class="fwd"><AppIcon name="arrowRight" :size="12" /> Chuyển tiếp từ {{ m.forwarded_from_name }}</div>
          <button v-if="m.reply_to" type="button" class="quote" @click="$emit('jump', m.reply_to.id)">
            <b>{{ m.reply_to.user_name }}</b>
            <span>{{ m.reply_to.recalled ? 'Tin nhắn đã được thu hồi' : m.reply_to.body || (m.reply_to.has_files ? '[Tệp đính kèm]' : '') }}</span>
          </button>
          <!-- Hai loại thẻ khác nhau, không gộp: `meta.card` là thẻ đề xuất / cuộc họp (gói 1),
               còn `meta.type === 'card'` là thẻ do máy phát kèm nút xác nhận đã đọc (gói 8). -->
          <CardMessage v-if="m.meta?.card" :card="m.meta.card" @navigate="(to) => $emit('navigate', to)" />
          <div v-else-if="m.body" class="text"><MessageText :body="digest ? m.body.split('\n')[0] : m.body" /></div>
          <div v-if="card" class="card-acts">
            <BaseButton v-if="card.link" size="sm" variant="secondary" @click="$emit('navigate', card.link)">Mở phiếu</BaseButton>
            <BaseButton v-if="card.confirm" size="sm" :disabled="card.confirmed.includes(meId)" @click="$emit('card-confirm', m)">{{ card.confirmed.includes(meId) ? 'Bạn đã xác nhận' : 'Xác nhận' }}</BaseButton>
            <span v-if="card.confirm" class="meta-line">{{ card.confirmed.length }} người đã xác nhận</span>
          </div>
          <div v-if="digest" class="digest">
            <div v-for="sec in digest" :key="sec.key" class="dg-sec">
              <button type="button" class="dg-title" @click="$emit('navigate', sec.link)">
                <b>{{ sec.title }}</b>
                <StatusChip :tone="!sec.count ? 'todo' : sec.tone === 'red' ? 'danger' : 'accent'">{{ sec.count }}</StatusChip>
              </button>
              <div v-if="sec.note" class="dg-note">{{ sec.note }}</div>
              <ul v-if="sec.items?.length">
                <li v-for="(it, i) in sec.items" :key="i">
                  <button type="button" class="dg-link" @click="$emit('navigate', it.link)">{{ it.text }}</button>
                  <span class="faint">{{ it.sub }}</span>
                </li>
              </ul>
            </div>
          </div>
          <MessageFiles :files="m.files" />
        </template>

        <div v-if="m.links?.length" class="links">
          <button v-for="l in m.links" :key="`${l.kind}${l.target_id}`" type="button" class="link-chip" @click="$emit('navigate', `/${l.kind === 'task' ? 'tasks' : 'requests'}/${l.target_id}`)">
            <AppIcon :name="l.kind === 'task' ? 'tasks' : 'send'" :size="12" /> {{ l.label }}
          </button>
        </div>

        <button v-if="m.thread_count && !inThread" type="button" class="thread-chip" @click="$emit('thread', m.id)">
          <AppIcon name="comment" :size="12" /> {{ m.thread_count }} trả lời trong luồng<span v-if="m.thread_last_at">, gần nhất {{ shortTime(m.thread_last_at) }}</span>
        </button>

        <div v-if="meta" class="meta-line">{{ meta }}</div>

        <div v-if="m.reactions?.length" class="reacts">
          <button
            v-for="r in m.reactions"
            :key="r.emoji"
            type="button"
            :class="['react', { on: r.user_ids.includes(meId) }]"
            :title="r.user_ids.map((id) => dir.userName(id)).join(', ')"
            @click="$emit('react', m, r.emoji)"
          >{{ reactionLabel(r.emoji) }} {{ r.count }}</button>
        </div>
      </div>

      <NDropdown v-if="!m.recalled && menu.length" trigger="click" :options="menu" @select="(key) => $emit('action', key, m)">
        <button type="button" class="more" aria-label="Thao tác với tin nhắn"><AppIcon name="more" :size="16" /></button>
      </NDropdown>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NDropdown } from 'naive-ui';
import { useDirectoryStore } from '@/stores/directory';
import { fmtDateTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import ChatAvatar from './ChatAvatar.vue';
import MessageText from './MessageText.vue';
import MessageFiles from './MessageFiles.vue';
import CardMessage from './CardMessage.vue';
import { clock, dayLabel, reactionLabel, shortTime } from './chatUtils';

const props = defineProps({
  m: { type: Object, required: true },
  meId: { type: Number, default: 0 },
  showDay: { type: Boolean, default: false },
  cont: { type: Boolean, default: false },
  flash: { type: Boolean, default: false },
  inThread: { type: Boolean, default: false },
  canClosePoll: { type: Boolean, default: false },
  menu: { type: Array, default: () => [] }
});
const emit = defineEmits(['action', 'react', 'vote', 'close-poll', 'jump', 'thread', 'navigate', 'card-confirm']);

const dir = useDirectoryStore();
const myVotes = computed(() => props.m.poll?.my_votes || []);
const picked = ref([]);
watch(myVotes, (v) => { picked.value = [...v]; }, { immediate: true });
function pick(id, on) {
  if (!props.m.poll.multi) picked.value = [id];
  else picked.value = on ? [...picked.value, id] : picked.value.filter((x) => x !== id);
}
const pct = (o) => (props.m.poll.voter_count ? Math.round((o.count / props.m.poll.voter_count) * 100) : 0);
const voterNames = (o) => (o.voter_ids ? o.voter_ids.map((id) => dir.userName(id)).join(', ') : 'Ẩn danh');
const pollNote = computed(() => {
  const p = props.m.poll;
  if (!p) return '';
  return [
    `${p.voter_count} người đã bình chọn`,
    p.multi && 'chọn nhiều',
    p.anonymous && 'ẩn danh',
    p.deadline && `hạn ${fmtDateTime(p.deadline)}`,
    p.closed && 'đã kết thúc'
  ].filter(Boolean).join(' · ');
});
const card = computed(() => {
  const d = props.m.meta;
  return !props.m.recalled && props.m.kind === 'bot' && d?.type === 'card' ? { ...d, confirmed: d.confirmed || [] } : null;
});
const digest = computed(() => {
  const d = props.m.meta;
  return props.m.kind === 'bot' && d?.type === 'digest' && Array.isArray(d.sections) ? d.sections : null;
});
const meta = computed(() => {
  if (props.m.recalled) return '';
  return [props.m.edited && 'đã sửa', props.m.pinned && 'đã ghim', props.m.saved && 'đã lưu'].filter(Boolean).join(' · ');
});
</script>

<style scoped>
.msg.urgent { border-left: 3px solid var(--danger); background: var(--warn-soft); padding-left: 6px; }
.day { text-align: center; margin: 14px 0 8px; font-size: 12px; color: var(--ink-faint); }
.day span { background: var(--surface-3); padding: 3px 10px; border-radius: var(--r-pill); }
.system { text-align: center; font-size: 12px; color: var(--ink-faint); padding: 4px 0; }
.msg-row { border-radius: var(--r-sm); transition: background 0.8s; }
.msg-row.flash { background: var(--warn-soft); }
.msg { display: flex; gap: 10px; padding: 8px 4px 1px; }
.msg.cont { padding-top: 1px; }
.spacer { width: 30px; flex-shrink: 0; }
.body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; align-items: flex-start; }
.head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.head b { font-size: 13px; }
.head b.mine { color: var(--accent-strong); }
.time, .meta-line, .fwd { font-size: 11.5px; color: var(--ink-faint); }
.fwd { display: flex; align-items: center; gap: 4px; }
.recalled { font-style: italic; color: var(--ink-faint); font-size: 13px; }
.text { font-size: 13.5px; max-width: 100%; }
.quote { display: flex; flex-direction: column; text-align: left; border: 0; border-left: 3px solid var(--accent); background: var(--surface-2); padding: 4px 10px; border-radius: 4px; max-width: min(520px, 100%); font-size: 12px; }
.quote span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; color: var(--ink-soft); }
.links, .reacts { display: flex; gap: 4px; flex-wrap: wrap; }
.link-chip, .react, .thread-chip { display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--border); background: var(--surface); border-radius: var(--r-pill); padding: 2px 9px; font-size: 12px; }
.link-chip, .thread-chip { color: var(--accent-strong); }
.react.on { border-color: var(--accent); background: var(--accent-soft); }
.more { border: 0; background: transparent; color: var(--ink-faint); width: 30px; height: 28px; border-radius: var(--r-xs); display: grid; place-items: center; align-self: flex-start; }
.more:hover { background: var(--surface-3); color: var(--ink); }
.poll { border: 1px solid var(--border); border-radius: var(--r); padding: 10px 12px; width: min(460px, 100%); background: var(--surface-2); }
.poll-q { display: flex; gap: 6px; align-items: center; font-weight: 700; margin-bottom: 8px; }
.opt { display: flex; gap: 8px; align-items: center; padding: 4px 0; }
.opt-main { flex: 1; min-width: 0; }
.opt.mine .opt-main { font-weight: 700; }
.bar { display: block; height: 5px; border-radius: 3px; background: var(--surface-3); overflow: hidden; margin-top: 3px; }
.bar i { display: block; height: 100%; background: var(--accent); }
.cnt { font-size: 12px; color: var(--ink-faint); white-space: nowrap; }
.poll-foot { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--ink-faint); margin-top: 6px; }
.card-acts { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; border-left: 3px solid var(--accent); padding-left: 10px; }
.digest { width: min(480px, 100%); border: 1px solid var(--border); border-radius: var(--r); padding: 8px 12px; }
.dg-sec { padding: 4px 0; }
.dg-title, .dg-link { border: 0; background: transparent; padding: 0; text-align: left; }
.dg-title { display: flex; gap: 8px; align-items: center; }
.dg-link { color: var(--accent-strong); margin-right: 6px; }
.dg-note { color: var(--danger); font-size: 12px; }
.dg-sec ul { margin: 4px 0; padding-left: 18px; font-size: 13px; }
</style>
