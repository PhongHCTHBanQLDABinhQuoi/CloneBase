<template>
  <div class="mt-stack">
    <div class="mt-row">
      <StatusChip :tone="isLive ? 'doing' : 'info'">{{ isLive ? 'Đang điều hành' : extras.live?.state === 'ended' ? 'Đã kết thúc' : 'Chưa bắt đầu' }}</StatusChip>
      <template v-if="canRun">
        <BaseButton v-if="!isLive" size="sm" :loading="busy" @click="act({ action: 'start' }, 'Đã bắt đầu cuộc họp')">Bắt đầu họp</BaseButton>
        <BaseButton v-else size="sm" variant="warn" :loading="busy" @click="act({ action: 'end' }, 'Đã kết thúc cuộc họp')">Kết thúc họp</BaseButton>
      </template>
      <BaseButton variant="ghost" size="sm" @click="$emit('tab', 'members')">Điểm danh</BaseButton>
      <BaseButton variant="ghost" size="sm" @click="$emit('tab', 'polls')">Biểu quyết ({{ m.polls?.length || 0 }})</BaseButton>
      <BaseButton variant="ghost" size="sm" @click="$emit('tab', 'concl')">Biên bản chung</BaseButton>
    </div>

    <div class="lv-cols">
      <ol class="lv-list">
        <li v-if="!m.agenda?.length" class="faint">Cuộc họp chưa có mục chương trình.</li>
        <li v-for="(a, i) in m.agenda" :key="a.id" :class="['mt-card', { 'lv-on': a.id === current }]">
          <div class="mt-row lv-item">
            <div>
              <b>{{ i + 1 }}. {{ a.title }}</b>
              <div class="faint">{{ a.presenter_name || a.presenter_text || '' }}<template v-if="a.duration_min"> · {{ a.duration_min }} phút</template></div>
            </div>
            <BaseButton v-if="canRun && isLive && a.id !== current" size="sm" variant="secondary" :loading="busy" @click="act({ action: 'agenda', agenda_id: a.id })">Chuyển sang mục này</BaseButton>
          </div>
          <div v-if="a.id === current" :class="['lv-clock', { over: a.duration_min && elapsed > a.duration_min * 60 }]" role="timer">
            {{ clock }}<template v-if="a.duration_min"> / {{ a.duration_min }}:00</template>
            <span v-if="a.duration_min && elapsed > a.duration_min * 60"> · quá giờ</span>
          </div>
        </li>
      </ol>
      <div><NotesPanel :m="m" @reload="$emit('reload')" /></div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { meetingsApi } from '@/api/meetings';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import NotesPanel from './NotesPanel.vue';
import { useAct } from '../util';

const props = defineProps({ m: { type: Object, required: true }, extras: { type: Object, required: true } });
const emit = defineEmits(['tab', 'reload', 'extras']);
const { busy, run } = useAct();

const isLive = computed(() => props.extras.live?.state === 'live');
const canRun = computed(() => props.m.perm?.manage && props.m.status === 'scheduled');
const current = computed(() => (isLive.value ? props.extras.live.agenda_id : null));

// Đồng hồ tính theo giờ máy chủ lúc tải, không phụ thuộc giờ máy người xem.
const loadedAt = Date.now();
const tick = ref(Date.now());
let timer = null;
let poll = null;
const parse = (s) => new Date(String(s).replace(' ', 'T')).getTime();
const elapsed = computed(() => {
  const l = props.extras.live;
  if (!l?.agenda_started_at) return 0;
  const sinceLoad = tick.value - (props.extras.loadedAt || loadedAt);
  return Math.max(0, Math.floor((parse(props.extras.now) - parse(l.agenda_started_at) + sinceLoad) / 1000));
});
const clock = computed(() => `${Math.floor(elapsed.value / 60)}:${String(elapsed.value % 60).padStart(2, '0')}`);

async function act(body, message) {
  if (await run(() => meetingsApi.live(props.m.id, body), message)) emit('extras');
}
onMounted(() => {
  timer = setInterval(() => { tick.value = Date.now(); }, 1000);
  poll = setInterval(() => { if (isLive.value && !document.hidden) emit('extras'); }, 15000);
});
onBeforeUnmount(() => { clearInterval(timer); clearInterval(poll); });
</script>

<style scoped>
.lv-cols { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: 14px; align-items: start; }
.lv-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.lv-item { justify-content: space-between; }
.lv-on { border-color: var(--accent); background: var(--accent-soft); }
.lv-clock { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; margin-top: 4px; }
.lv-clock.over { color: var(--danger); }
@media (max-width: 800px) { .lv-cols { grid-template-columns: minmax(0, 1fr); } }
</style>
