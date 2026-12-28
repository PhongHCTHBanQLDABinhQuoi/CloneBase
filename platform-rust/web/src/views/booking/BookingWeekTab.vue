<template>
  <div>
    <div class="wk-bar">
      <div class="wk-group">
        <button v-for="k in kinds" :key="k.value" type="button" :class="['wk-chip', { active: kind === k.value }]" @click="kind = k.value">{{ k.label }}</button>
      </div>
      <div class="wk-group">
        <BaseButton variant="secondary" size="sm" :disabled="!data" @click="shift(-7)"><AppIcon name="chevronLeft" :size="14" /><span>Tuần trước</span></BaseButton>
        <BaseButton variant="secondary" size="sm" @click="date = ''">Tuần này</BaseButton>
        <BaseButton variant="secondary" size="sm" :disabled="!data" @click="shift(7)"><span>Tuần sau</span><AppIcon name="chevronRight" :size="14" /></BaseButton>
      </div>
      <div class="wk-group" role="group" aria-label="Kiểu xem">
        <button type="button" :class="['wk-chip', { active: !day }]" :aria-pressed="!day" @click="day = ''">Theo ngày</button>
        <button type="button" :class="['wk-chip', { active: !!day }]" :aria-pressed="!!day" :disabled="!data" @click="day = data.days.includes(data.today) ? data.today : data.days[0]">Theo giờ</button>
      </div>
      <select v-if="day && data" v-model="day" class="wk-day" aria-label="Ngày xem theo giờ">
        <option v-for="(d, i) in data.days" :key="d" :value="d">{{ DAY_NAMES[i] }} {{ fmtDate(d) }}</option>
      </select>
      <b v-if="data">Tuần từ {{ fmtDate(data.start) }} đến {{ fmtDate(data.end) }}</b>
    </div>

    <StateView
      :state="state"
      :message="errorMsg"
      :title="state === 'empty' ? (kind === 'room' ? 'Chưa có phòng họp nào. Thêm phòng họp tại mục Cuộc họp.' : 'Chưa có tài nguyên loại này') : ''"
      icon="calendar"
      @retry="load"
    >
      <BookingDayGrid
        v-if="data && day && data.days.includes(day)" :data="data" :day="day" @open="openItem"
        @create="(r, h) => emit('create', { resource_kind: r.kind, resource_id: r.id, start_at: `${day} ${String(h).padStart(2, '0')}:00:00`, end_at: `${day} ${String(h + 1).padStart(2, '0')}:00:00` })"
      />
      <div v-else-if="data" class="wk-wrap">
        <table class="wk-table">
          <thead>
            <tr>
              <th class="wk-res">{{ KIND_LABELS[data.kind] }}</th>
              <th v-for="(d, i) in data.days" :key="d" :class="{ today: d === data.today }">
                {{ DAY_NAMES[i] }}<div class="faint">{{ fmtDate(d).slice(0, 5) }}</div>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in data.resources" :key="r.id">
              <td class="wk-res">
                <b>{{ r.name }}</b>
                <div class="faint">{{ [r.plate_no, r.seats ? `${r.seats} ${data.kind === 'room' ? 'người' : 'chỗ'}` : '', r.category, r.location].filter(Boolean).join(', ') }}</div>
              </td>
              <td v-for="d in data.days" :key="d" :class="{ today: d === data.today, past: d < data.today }">
                <div class="wk-cell">
                  <button
                    v-for="x in dayItems(r.id, d)"
                    :key="`${x.source}-${x.id}`"
                    type="button"
                    :class="['wk-ev', x.status]"
                    :disabled="!x.link"
                    :title="`${statusMeta(BK_STATUS, x.status).label}: ${x.title}`"
                    @click="openItem(x)"
                  >
                    <b>{{ timeText(x, d) }}<span v-if="x.mine"> · Của tôi</span></b>
                    <span class="wk-ell">{{ x.title }}</span>
                    <span v-if="x.requester_name" class="wk-ell faint">{{ x.requester_name }}<template v-if="x.destination">, {{ x.destination }}</template></span>
                  </button>
                  <button v-if="d >= data.today" type="button" class="wk-add" :aria-label="`Đặt ${r.name} ngày ${fmtDate(d)}`" @click="newAt(r, d)">
                    <AppIcon name="plus" :size="13" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </StateView>

    <div class="wk-legend">
      <span v-for="s in legend" :key="s" :class="['wk-ev', 'wk-key', s]">{{ BK_STATUS[s].label }}</span>
      <span v-if="kind === 'room'" class="faint">Lịch phòng gồm cả cuộc họp đã đặt phòng ở mục Cuộc họp.</span>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { bookingApi } from '@/api/booking';
import { useUrlState } from '@/composables/useUrlState';
import { fmtDate } from '@/utils/format';
import { statusMeta } from '@/utils/status';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import { BK_STATUS, KIND_LABELS, addDaysIso, hm } from './bookingShared';
import BookingDayGrid from './BookingDayGrid.vue';

const props = defineProps({
  kinds: { type: Array, required: true },
  version: { type: Number, default: 0 }
});
const emit = defineEmits(['open', 'create']);
const router = useRouter();

const DAY_NAMES = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
const validKinds = computed(() => props.kinds.map((k) => k.value));
const { state: urlState, sync } = useUrlState(
  { kind: 'vehicle', date: '' },
  {
    types: { kind: 'string', date: 'date' },
    validators: { kind: (v) => !validKinds.value.length || validKinds.value.includes(v) }
  }
);
const kind = computed({
  get: () => urlState.kind || 'vehicle',
  set: (v) => sync({ kind: v })
});
const date = computed({
  get: () => urlState.date || '',
  set: (v) => sync({ date: v || '' })
});
const data = ref(null);
const loading = ref(true);
const errorMsg = ref('');

const state = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : data.value && !data.value.resources.length ? 'empty' : 'ready'));
const legend = computed(() => (kind.value === 'room' ? ['pending', 'approved', 'completed', 'meeting'] : ['pending', 'approved', 'completed']));

let seq = 0;
async function load() {
  const my = ++seq;
  loading.value = true;
  errorMsg.value = '';
  try {
    const r = await bookingApi.calendar({ kind: kind.value, date: date.value });
    if (my === seq) data.value = r;
  } catch (e) {
    if (my === seq) { errorMsg.value = e.message; data.value = null; }
  } finally {
    if (my === seq) loading.value = false;
  }
}

function shift(n) {
  if (day.value) day.value = addDaysIso(day.value, n);
  date.value = addDaysIso(data.value.start, n);
}
const day = ref('');

function dayItems(rid, day) {
  return data.value.items.filter((x) => x.resource_id === rid
    && x.start_at.slice(0, 10) <= day && x.end_at.slice(0, 10) >= day
    && !(x.end_at.slice(0, 10) === day && hm(x.end_at) === '00:00'));
}

function timeText(x, day) {
  const s = x.start_at.slice(0, 10);
  const e = x.end_at.slice(0, 10);
  if (s === e) return `${hm(x.start_at)}–${hm(x.end_at)}`;
  if (s === day) return `Từ ${hm(x.start_at)}`;
  return e === day ? `Đến ${hm(x.end_at)}` : 'Cả ngày';
}

function openItem(x) {
  if (x.source !== 'meeting') { emit('open', x.id); return; }
  // Máy chủ trả sẵn `link` = /meetings/{id} (null khi người dùng không được xem cuộc họp đó).
  if (!x.link) return;
  const to = String(x.link).replace(/^#/, '');
  router.push(to.startsWith('/') ? to : `/${to}`);
}

function newAt(r, d) {
  emit('create', { resource_kind: r.kind, resource_id: r.id, start_at: `${d} 08:00:00`, end_at: `${d} 11:00:00` });
}

watch([kind, date, () => props.version], load);
onMounted(load);
</script>

<style scoped>
.wk-bar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; font-size: 13px; }
.wk-group { display: flex; gap: 6px; flex-wrap: wrap; }
.wk-chip { padding: 5px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 12.5px; font-weight: 600; cursor: pointer; }
.wk-day { padding: 4px 8px; border-radius: var(--r-sm); border: 1px solid var(--border); background: var(--surface); color: var(--ink); }
.wk-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
.wk-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: var(--r-lg); background: var(--surface); }
.wk-table { width: 100%; min-width: 1080px; table-layout: fixed; border-collapse: collapse; font-size: 12.5px; }
.wk-table th, .wk-table td { border: 1px solid var(--border); padding: 6px; vertical-align: top; text-align: left; }
.wk-res { width: 180px; }
.wk-table th.today { color: var(--accent-strong); }
.wk-table td.past { background: var(--surface-2); }
.wk-table td.today { background: var(--accent-soft); }
.wk-cell { display: flex; flex-direction: column; gap: 4px; }
.wk-ev { display: flex; flex-direction: column; text-align: left; width: 100%; min-width: 0; padding: 4px 6px; border-radius: var(--r-xs); border: 1px solid var(--border); background: var(--surface-3); color: var(--ink); font-size: 12px; cursor: pointer; }
.wk-ev:disabled { cursor: default; }
.wk-ev.pending { background: var(--warn-soft); border-color: var(--warn-border); }
.wk-ev.approved { background: var(--info-soft); border-color: var(--info-border); }
.wk-ev.completed { background: var(--ok-soft); border-color: var(--ok-border); }
.wk-ev.meeting { background: var(--accent-soft); border-color: var(--accent); }
.wk-ell { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wk-add { border: 1px dashed var(--border-strong); background: transparent; color: var(--ink-faint); border-radius: var(--r-xs); padding: 2px; cursor: pointer; }
.wk-legend { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; font-size: 12px; align-items: center; }
.wk-key { width: auto; cursor: default; }
</style>
