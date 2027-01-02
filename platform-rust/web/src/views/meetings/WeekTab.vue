<template>
  <div class="mt-stack">
    <div class="mt-between">
      <div class="mt-row">
        <BaseButton variant="secondary" size="sm" :aria-label="`${NHAN[span].truoc}`" @click="shift(-1)"><AppIcon name="chevronLeft" :size="15" /></BaseButton>
        <input v-model="date" type="date" class="mt-input" :aria-label="NHAN[span].chon" @change="load" />
        <BaseButton variant="secondary" size="sm" :aria-label="`${NHAN[span].sau}`" @click="shift(1)"><AppIcon name="chevronRight" :size="15" /></BaseButton>
        <BaseButton variant="ghost" size="sm" @click="date = todayIso(); load()">{{ NHAN[span].nay }}</BaseButton>
        <!-- Dòng 607 — LỊCH HỢP NHẤT: cùng một chỗ xem theo ngày, tuần hoặc tháng. -->
        <div class="wk-span" role="group" aria-label="Khoảng hiển thị">
          <button
            v-for="s in SPANS"
            :key="s.key"
            type="button"
            :class="['wk-span-btn', { active: span === s.key }]"
            :aria-pressed="span === s.key"
            @click="doiSpan(s.key)"
          >{{ s.label }}</button>
        </div>
      </div>
      <div class="mt-row">
        <NSelect v-model:value="scope" :options="scopes" class="mt-sel" aria-label="Phạm vi lịch" @update:value="load" />
        <DeptSelect v-if="scope === 'dept'" v-model="deptId" class="mt-sel" placeholder="Phòng của tôi" @update:model-value="load" />
        <NCheckbox v-model:checked="cancelled" @update:checked="load">Cả lịch đã hủy</NCheckbox>
        <BaseButton
          variant="secondary"
          size="sm"
          :disabled="!data.days.length || span !== 'week'"
          :title="span === 'week' ? '' : 'Bản in theo khuôn lịch tuần — chuyển về chế độ Tuần để in'"
          @click="printOpen = true"
        ><AppIcon name="printer" :size="14" /><span>In lịch tuần</span></BaseButton>
        <BaseButton variant="secondary" size="sm" @click="exportCsv"><AppIcon name="download" :size="14" /><span>Xuất CSV</span></BaseButton>
      </div>
    </div>

    <StateView :state="state" :message="error" @retry="load">
      <div class="wk-sum faint tabular">Tổng cộng <b>{{ data.items.length }}</b> sự kiện {{ NHAN[span].trong }}</div>
      <div :class="['wk-grid', `wk-grid-${span}`]">
        <section v-for="d in data.days" :key="d" :class="['wk-day', { today: d === todayIso(), weekend: cuoiTuan(d) }]">
          <header class="wk-head">
            <span><strong>{{ WEEKDAY_NAMES[thuCua(d)] }}</strong> <span class="faint">{{ fmtDate(d) }}</span></span>
            <button type="button" class="mt-link" :aria-label="`Tạo cuộc họp ngày ${fmtDate(d)}`" @click="$emit('create', { date: d })"><AppIcon name="plus" :size="14" /></button>
          </header>
          <p v-if="!byDay(d).length" class="faint wk-empty">Không có lịch</p>
          <button
            v-for="m in byDay(d)"
            :key="m.id"
            type="button"
            :class="['wk-item', { off: m.status === 'cancelled' }]"
            :style="m.status !== 'cancelled' ? { borderLeftColor: kindColor(m.kind) } : undefined"
            @click="$emit('open', m.id)"
          >
            <span class="wk-time tabular">
              {{ hm(m.start_at) }}–{{ hm(m.end_at) }}
              <span v-if="m.series_id" class="wk-rep" title="Cuộc họp lặp lại">↻</span>
            </span>
            <span class="mt-title-cell">{{ m.title }}</span>
            <span class="faint">{{ m.place || 'Chưa có địa điểm' }}</span>
            <span v-if="m.chair_name || m.chair_text" class="faint">Chủ trì: {{ m.chair_name || m.chair_text }}</span>
            <span v-if="m.participants_label" class="faint wk-part">{{ m.participants_label }}</span>
            <span class="mt-row">
              <StatusChip v-if="m.status === 'cancelled'" tone="cancelled">Đã hủy</StatusChip>
              <StatusChip v-if="m.my_response" :tone="RESPONSE[m.my_response]?.tone">{{ RESPONSE[m.my_response]?.label }}</StatusChip>
            </span>
          </button>
        </section>
      </div>
      <div v-if="legendKinds.length" class="wk-legend">
        <span v-for="lk in legendKinds" :key="lk.key" class="wk-lg-item faint">
          <i class="wk-lg-dot" :style="{ background: lk.color }" />{{ lk.label }}
        </span>
        <span class="wk-lg-item faint"><b>↻</b> Cuộc họp lặp lại</span>
      </div>
    </StateView>
    <WeekPrintPreview :open="printOpen" :data="data" @close="printOpen = false" />
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { NCheckbox, NSelect } from 'naive-ui';
import { meetingsApi } from '@/api/meetings';
import { fmtDate, todayIso } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import WeekPrintPreview from './WeekPrintPreview.vue';
import { RESPONSE, WEEKDAY_NAMES, addDays, hm, kindColor, useAct } from './util';

const props = defineProps({
  meta: { type: Object, default: () => ({ kinds: {}, perms: {} }) }
});
defineEmits(['open', 'create']);
const { run } = useAct();

const legendKinds = computed(() =>
  Object.entries(props.meta?.kinds || {}).map(([key, label]) => ({ key, label, color: kindColor(key) }))
);

const scopes = computed(() => {
  const list = [
    { value: 'org', label: 'Lịch cơ quan' },
    { value: 'mine', label: 'Lịch của tôi' },
    { value: 'dept', label: 'Lịch phòng' }
  ];
  if (props.meta?.perms?.viewAll) list.push({ value: 'all', label: 'Tất cả tôi được xem' });
  return list;
});
// ?date= : mở đúng tuần khi đi từ nhánh điều hướng của trang chi tiết.
const date = ref(String(useRoute().query.date || '') || todayIso());
// Dòng 607 — khoảng hiển thị; ?span= để mở thẳng đúng chế độ từ nơi khác.
const SPANS = [{ key: 'day', label: 'Ngày' }, { key: 'week', label: 'Tuần' }, { key: 'month', label: 'Tháng' }];
const NHAN = {
  day: { truoc: 'Ngày trước', sau: 'Ngày sau', nay: 'Hôm nay', chon: 'Chọn ngày', trong: 'trong ngày' },
  week: { truoc: 'Tuần trước', sau: 'Tuần sau', nay: 'Tuần này', chon: 'Chọn tuần chứa ngày', trong: 'trong tuần' },
  month: { truoc: 'Tháng trước', sau: 'Tháng sau', nay: 'Tháng này', chon: 'Chọn tháng chứa ngày', trong: 'trong tháng' }
};
const spanQ = String(useRoute().query.span || '');
const span = ref(SPANS.some((s) => s.key === spanQ) ? spanQ : 'week');
const scope = ref('org');
const deptId = ref(null);
const cancelled = ref(false);
const data = ref({ days: [], items: [] });
const printOpen = ref(false);
const loading = ref(true);
const error = ref('');
let seq = 0;

const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : 'ready'));
const query = () => ({
  date: date.value,
  span: span.value,
  scope: scope.value,
  dept_id: scope.value === 'dept' ? deptId.value : '',
  include_cancelled: cancelled.value ? '1' : ''
});
// Lịch nhiều ngày hiện ở mọi ngày mà nó trải qua.
const byDay = (d) => data.value.items.filter((m) => String(m.start_at).slice(0, 10) <= d && String(m.end_at).slice(0, 10) >= d);

async function load() {
  const my = ++seq;
  loading.value = true;
  error.value = '';
  try {
    const r = await meetingsApi.week(query());
    if (my === seq) data.value = { ...r, days: r?.days || [], items: r?.items || [] };
  } catch (e) {
    if (my === seq) error.value = e.message;
  } finally {
    if (my === seq) loading.value = false;
  }
}
// Lùi/tới một ĐƠN VỊ của khoảng đang xem, không phải cứng 7 ngày.
function shift(n) {
  const d = date.value || todayIso();
  if (span.value === 'day') date.value = addDays(d, n);
  else if (span.value === 'week') date.value = addDays(d, 7 * n);
  else {
    // Tháng: đi tới ngày 1 rồi cộng/trừ, để 31/01 không nhảy sang tháng 3.
    const [y, m] = d.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1 + n, 1));
    date.value = `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-01`;
  }
  load();
}
function doiSpan(k) { span.value = k; load(); }
// Thứ trong tuần của một ngày (0 = Thứ Hai), để nhãn đúng cả khi tháng bắt đầu giữa tuần.
const thuCua = (d) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
const cuoiTuan = (d) => thuCua(d) >= 5;
function exportCsv() { run(() => meetingsApi.exportWeek(query())); }

onMounted(load);
</script>

<style scoped>
.wk-grid { display: grid; grid-template-columns: repeat(7, minmax(150px, 1fr)); gap: 8px; overflow-x: auto; }
/* Dòng 607 — một ngày thì trải rộng cả hàng; một tháng thì vẫn 7 cột nhưng ô thấp hơn cho đủ màn hình. */
.wk-grid-day { grid-template-columns: 1fr; }
.wk-grid-month .wk-day { min-height: 110px; }
.wk-span { display: inline-flex; border: 1px solid var(--border); border-radius: var(--r-sm); overflow: hidden; }
.wk-span-btn { border: 0; background: var(--surface-2); color: var(--ink-soft); padding: 5px 12px; cursor: pointer; font-size: 13px; }
.wk-span-btn + .wk-span-btn { border-left: 1px solid var(--border); }
.wk-span-btn.active { background: var(--accent); color: #fff; font-weight: 600; }
.wk-span-btn:focus-visible { outline: 2px solid var(--accent-strong); outline-offset: -2px; }
.wk-day { border: 1px solid var(--border); border-radius: var(--r); background: var(--surface-2); padding: 8px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.wk-day.weekend { background: var(--surface-3); }
.wk-day.today { border-color: var(--accent); }
.wk-sum { margin-bottom: 6px; font-size: 12.5px; }
.wk-rep { margin-left: 4px; font-weight: 700; color: var(--ink-soft); }
.wk-legend { display: flex; flex-wrap: wrap; gap: 8px 14px; margin-top: 10px; padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface-2); font-size: 12px; }
.wk-lg-item { display: inline-flex; align-items: center; gap: 5px; }
.wk-lg-dot { display: inline-block; width: 10px; height: 10px; border-radius: 2px; }
.wk-head { display: flex; justify-content: space-between; align-items: center; gap: 4px; font-size: 12.5px; }
.wk-empty { margin: 4px 0; }
.wk-item { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; text-align: left; border: 1px solid var(--border); border-left: 3px solid var(--accent); border-radius: var(--r-xs); background: var(--surface); padding: 7px 8px; font-size: 12.5px; }
.wk-item.off { opacity: 0.6; border-left-color: var(--danger); }
.wk-time { font-weight: 700; color: var(--accent-strong); font-size: 12px; }
.wk-part { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
@media (max-width: 900px) { .wk-grid { grid-template-columns: 1fr; } }
</style>
