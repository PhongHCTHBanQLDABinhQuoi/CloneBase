<template>
  <section class="fb" aria-label="Lưới rảnh bận">
    <p v-if="error" class="mt-warn" role="alert">{{ error }}</p>
    <p v-else-if="!data" class="faint">Đang tải lịch bận…</p>
    <template v-else>
      <div class="fb-scroll">
        <div class="fb-row fb-head">
          <span class="fb-name faint">Chọn giờ bắt đầu</span>
          <div class="fb-track fb-hours">
            <button
              v-for="s in slots"
              :key="s"
              type="button"
              :class="['fb-slot', { picked: s >= startMin && s < endMin }]"
              :aria-label="`Bắt đầu lúc ${label(s)}${busyCount(s) ? `, ${busyCount(s)} dòng đang bận` : ', mọi người rảnh'}`"
              :aria-pressed="s === startMin"
              @click="$emit('pick', label(s))"
            >{{ s % 60 === 0 ? label(s).slice(0, 2) : '' }}</button>
          </div>
        </div>
        <div v-for="r in rows" :key="r.key" class="fb-row">
          <span class="fb-name" :title="r.name">{{ r.name }}</span>
          <div class="fb-track">
            <span v-for="(b, i) in r.busy" :key="i" :class="['fb-bar', b.status]" :style="pos(b)" :title="describe(b)">
              <span class="sr-only">{{ describe(b) }}</span>
            </span>
            <span class="fb-pick" :style="pos({ from: startMin, to: endMin })" aria-hidden="true" />
          </div>
        </div>
      </div>
      <div class="fb-legend faint">
        <span><i class="fb-key busy" /> Bận</span>
        <span><i class="fb-key timeoff" /> Nghỉ phép, công tác</span>
        <span :class="clash ? 'fb-bad' : 'fb-ok'">{{ clash ? `Khung đang chọn: ${clash} dòng bị bận` : 'Khung đang chọn: mọi người rảnh' }}</span>
      </div>
    </template>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { meetingsApi } from '@/api/meetings';

const props = defineProps({
  date: { type: String, required: true },
  userIds: { type: Array, default: () => [] },
  roomId: { type: Number, default: null },
  excludeId: { type: Number, default: null },
  start: { type: String, default: '08:00' },
  end: { type: String, default: '09:00' }
});
defineEmits(['pick']);

const data = ref(null);
const error = ref('');
const FROM = 7 * 60;
const TO = 18 * 60;
const slots = Array.from({ length: (TO - FROM) / 30 }, (_, i) => FROM + i * 30);
const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
const label = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const startMin = computed(() => toMin(props.start));
const endMin = computed(() => toMin(props.end));

/** Khoảng bận quy về phút trong ngày đang xem. */
function clip(b) {
  const from = b.start_at.slice(0, 10) < props.date ? 0 : toMin(b.start_at.slice(11, 16));
  const to = b.end_at.slice(0, 10) > props.date ? 24 * 60 : toMin(b.end_at.slice(11, 16));
  return { from, to, status: b.status };
}
const rows = computed(() => {
  if (!data.value) return [];
  const list = data.value.users.map((u) => ({ key: `u${u.user_id}`, name: u.name, busy: u.busy.map(clip) }));
  if (data.value.room) list.push({ key: 'room', name: 'Phòng họp', busy: data.value.room.map(clip) });
  return list;
});
const overlaps = (r, a, b) => r.busy.some((x) => x.from < b && x.to > a);
const busyCount = (s) => rows.value.filter((r) => overlaps(r, s, s + 30)).length;
const clash = computed(() => rows.value.filter((r) => overlaps(r, startMin.value, endMin.value)).length);
function pos(b) {
  const a = Math.max(FROM, b.from);
  const z = Math.min(TO, b.to);
  if (z <= a) return { display: 'none' };
  return { left: `${((a - FROM) / (TO - FROM)) * 100}%`, width: `${((z - a) / (TO - FROM)) * 100}%` };
}
const describe = (b) => `${b.status === 'timeoff' ? 'Nghỉ phép, công tác' : 'Bận'} ${label(b.from)}–${label(Math.min(b.to, 24 * 60 - 1))}`;

let seq = 0;
let timer = null;
async function load() {
  const my = ++seq;
  error.value = '';
  if (!props.date || (!props.userIds.length && !props.roomId)) { data.value = null; return; }
  try {
    const r = await meetingsApi.availability({
      date: props.date, user_ids: props.userIds.slice(0, 50).join(','), room_id: props.roomId || '', exclude_id: props.excludeId || ''
    });
    if (my === seq) data.value = r;
  } catch (e) {
    if (my === seq) { error.value = e.message; data.value = null; }
  }
}
watch(() => [props.date, props.userIds.join(','), props.roomId, props.excludeId], () => { clearTimeout(timer); timer = setTimeout(load, 250); }, { immediate: true });
onBeforeUnmount(() => clearTimeout(timer));
</script>

<style scoped>
.fb { margin-bottom: 12px; font-size: 12.5px; }
.fb-scroll { overflow-x: auto; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface); }
.fb-row { display: flex; min-width: 560px; border-top: 1px solid var(--border); }
.fb-head { border-top: 0; }
.fb-name { width: 120px; flex: none; padding: 4px 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; position: sticky; left: 0; background: var(--surface); z-index: 1; }
.fb-track { position: relative; flex: 1; min-height: 24px; }
.fb-hours { display: flex; }
.fb-slot { flex: 1; min-width: 0; padding: 0; border: 0; border-left: 1px solid var(--border); background: transparent; color: var(--ink-faint); font-size: 11px; cursor: pointer; }
.fb-slot.picked { background: var(--accent-soft); color: var(--accent-strong); font-weight: 700; }
.fb-slot:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.fb-bar { position: absolute; top: 4px; bottom: 4px; border-radius: 3px; }
.fb-bar.busy, .fb-key.busy { background: var(--info-border); }
.fb-bar.timeoff, .fb-key.timeoff { background: var(--warn-border); }
.fb-pick { position: absolute; top: 0; bottom: 0; border: 1px solid var(--accent); background: var(--accent-soft); opacity: 0.45; pointer-events: none; }
.fb-legend { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 4px; }
.fb-key { display: inline-block; width: 10px; height: 10px; border-radius: 2px; }
.fb-ok { color: var(--ok); font-weight: 600; }
.fb-bad { color: var(--danger); font-weight: 600; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
</style>
