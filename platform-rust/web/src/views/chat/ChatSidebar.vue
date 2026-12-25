<template>
  <div class="side">
    <div class="side-top">
      <NInput v-model:value="q" clearable placeholder="Tìm hội thoại, đồng nghiệp..." :input-props="{ 'aria-label': 'Tìm hội thoại' }">
        <template #prefix><AppIcon name="search" :size="14" /></template>
      </NInput>
      <div class="chips" role="tablist">
        <button v-for="f in allFilters" :key="f.key" type="button" role="tab" :aria-selected="filter === f.key" :class="['chip-btn', { active: filter === f.key }]" @click="filter = f.key">
          {{ f.label }}
        </button>
      </div>
    </div>

    <div class="side-list">
      <StateView :state="state" :rows="5" :row-height="52" :message="error" @retry="$emit('reload')">
        <template v-for="(c, i) in list" :key="c.id">
        <div v-if="categoryOf(c) !== categoryOf(list[i - 1]) && (categoryOf(c) || i > 0)" class="sec">{{ categoryOf(c) || 'Chưa xếp danh mục' }}</div>
        <button type="button" :class="['item', { active: c.id === activeId }]" @click="$emit('open', c.id)">
          <ChatAvatar
            :name="c.name"
            :color="c.kind === 'direct' ? c.partner?.avatar_color : c.color"
            :online="c.kind === 'direct' && online.has(c.partner?.id)"
          />
          <span class="meta">
            <span class="row1">
              <b :class="{ read: !c.unread }">{{ c.name }}</b>
              <span v-for="l in org.labels[c.id] || []" :key="l" class="lbl">{{ l }}</span>
              <AppIcon v-if="c.pinned" name="pin" :size="12" title="Đã ghim" />
              <AppIcon v-if="c.muted" name="bell" :size="12" class="muted-ic" title="Đã tắt thông báo" />
              <span class="time">{{ shortTime(c.last_message_at) }}</span>
            </span>
            <span class="row2">
              <span :class="['preview', { bold: c.unread }]">{{ lastPreview(c, meId) }}</span>
              <span v-if="c.mention" class="badge red" title="Bạn được nhắc tên">@</span>
              <span v-if="c.unread" :class="['badge', c.muted ? 'gray' : 'red']">{{ c.unread > 99 ? '99+' : c.unread }}</span>
              <span v-if="c.muted" class="muted-tag">tắt báo</span>
            </span>
          </span>
        </button>
        </template>

        <div v-if="!list.length && !people.length" class="none">
          {{ q ? 'Không tìm thấy hội thoại' : filter === 'unread' ? 'Không có tin nhắn chưa đọc' : 'Chưa có hội thoại nào' }}
        </div>

        <template v-if="people.length">
          <div class="sec">Nhắn tin mới với</div>
          <button v-for="u in people" :key="`u${u.id}`" type="button" class="item" @click="startWith(u)">
            <ChatAvatar :name="u.full_name" :color="u.avatar_color" />
            <span class="meta">
              <b class="read">{{ u.full_name }}</b>
              <span class="preview">{{ [u.title || u.position_name, u.department_name].filter(Boolean).join(' · ') }}</span>
            </span>
          </button>
        </template>
      </StateView>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { chatApi } from '@/api/chat';
import { NInput } from 'naive-ui';
import { useDirectoryStore } from '@/stores/directory';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import ChatAvatar from './ChatAvatar.vue';
import { lastPreview, matchText, shortTime } from './chatUtils';

const props = defineProps({
  conversations: { type: Array, required: true },
  activeId: { type: Number, default: null },
  meId: { type: Number, default: 0 },
  online: { type: Set, required: true },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' }
});
const emit = defineEmits(['open', 'reload', 'start-direct']);

const dir = useDirectoryStore();
const q = ref('');
const filter = ref('all');
const filters = [
  { key: 'all', label: 'Tất cả' },
  { key: 'unread', label: 'Chưa đọc' },
  { key: 'group', label: 'Nhóm' },
  { key: 'direct', label: 'Cá nhân' },
  { key: 'mention', label: '@ Nhắc tôi' }
];
const org = ref({ categories: {}, labels: {}, mentioned: [] });
const allFilters = computed(() => [
  ...filters,
  ...[...new Set(Object.values(org.value.labels).flat())].sort().map((l) => ({ key: `label:${l}`, label: l }))
]);
const categoryOf = (c) => (c ? org.value.categories[c.id] || '' : '');
async function loadOrg() {
  try { org.value = await chatApi.organize(); } catch { /* không có: hiện danh sách như thường */ }
}
watch(() => props.conversations, loadOrg, { immediate: true });
const state = computed(() => {
  if (props.loading && !props.conversations.length) return 'loading';
  return props.error && !props.conversations.length ? 'error' : 'ready';
});
const list = computed(() => {
  const rows = props.conversations.filter((c) => {
    if (filter.value === 'mention' && !org.value.mentioned.includes(c.id)) return false;
    if (filter.value.startsWith('label:') && !(org.value.labels[c.id] || []).includes(filter.value.slice(6))) return false;
    if (filter.value === 'unread' && !c.unread) return false;
    if (filter.value === 'group' && c.kind !== 'group') return false;
    if (filter.value === 'direct' && c.kind !== 'direct') return false;
    return matchText(`${c.name} ${c.partner?.username || ''}`, q.value);
  });
  // Gom theo danh mục, giữ nguyên thứ tự máy chủ bên trong từng nhóm; chưa xếp danh mục đứng đầu.
  return rows.map((c, i) => [c, i]).sort((a, b) => categoryOf(a[0]).localeCompare(categoryOf(b[0]), 'vi') || a[1] - b[1]).map((x) => x[0]);
});
const people = computed(() => {
  if (!q.value.trim() || filter.value === 'group') return [];
  const have = new Set(props.conversations.filter((c) => c.partner).map((c) => c.partner.id));
  return dir.activeUsers
    .filter((u) => u.id !== props.meId && !have.has(u.id) && matchText(`${u.full_name} ${u.username}`, q.value))
    .slice(0, 8);
});
function startWith(u) {
  q.value = '';
  emit('start-direct', u.id);
}
</script>

<style scoped>
.lbl { font-size: 10.5px; padding: 0 5px; border-radius: var(--r-pill); background: var(--accent-soft); color: var(--accent-strong); white-space: nowrap; }
.chips { flex-wrap: wrap; }
.side { display: flex; flex-direction: column; min-height: 0; height: 100%; }
.side-top { padding: 10px; border-bottom: 1px solid var(--border); }
.chips { display: flex; gap: 4px; margin-top: 8px; flex-wrap: wrap; }
.chip-btn { border: 1px solid var(--border); background: var(--surface); border-radius: var(--r-pill); padding: 3px 10px; font-size: 12px; font-weight: 600; color: var(--ink-soft); }
.chip-btn.active { background: var(--accent-soft); color: var(--accent-strong); border-color: var(--accent); }
.side-list { flex: 1; overflow-y: auto; padding: 6px; min-height: 0; }
.item { width: 100%; display: flex; gap: 10px; align-items: center; text-align: left; padding: 9px; border: 0; border-radius: var(--r-sm); background: transparent; }
.item:hover { background: var(--surface-3); }
.item.active { background: var(--row-selected); }
.meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.row1, .row2 { display: flex; align-items: center; gap: 5px; min-width: 0; }
.row1 b, .preview { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.row1 b { font-size: 13.5px; color: var(--ink); }
b.read { font-weight: 500; }
.time, .muted-tag { font-size: 11px; color: var(--ink-faint); white-space: nowrap; }
.muted-ic { opacity: 0.45; }
.preview { font-size: 12px; color: var(--ink-faint); }
.preview.bold { font-weight: 700; color: var(--ink); }
.badge { min-width: 18px; height: 18px; padding: 0 5px; border-radius: var(--r-pill); font-size: 11px; font-weight: 700; display: grid; place-items: center; }
.badge.red { background: var(--danger); color: #fff; }
.badge.gray { background: var(--surface-3); color: var(--ink-soft); }
.sec { font-size: 12px; color: var(--ink-faint); padding: 10px 8px 4px; }
.none { padding: 24px 10px; text-align: center; color: var(--ink-faint); font-size: 13px; }
</style>
