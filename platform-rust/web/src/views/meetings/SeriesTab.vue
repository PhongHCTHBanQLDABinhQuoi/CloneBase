<template>
  <div class="mt-stack">
    <FilterBar v-model="q" placeholder="Tìm cuộc họp lặp lại..." @update:model-value="debounced">
      <NSelect v-model:value="status" :options="optionsOf(meta.series?.statuses)" clearable placeholder="Trạng thái" class="mt-sel" @update:value="load" />
      <NCheckbox v-model:checked="mine" @update:checked="load">Tôi phụ trách</NCheckbox>
      <BaseButton v-if="meta.perms.fixed" variant="secondary" size="sm" @click="createFixed">Tạo lịch cố định hằng tuần</BaseButton>
      <BaseButton v-if="meta.perms.admin" variant="secondary" size="sm" :loading="busy" @click="generate">Sinh lịch ngay</BaseButton>
      <BaseButton size="sm" @click="$emit('create', { repeat: true })">Tạo cuộc họp lặp lại</BaseButton>
    </FilterBar>
    <p class="faint">Lịch được sinh trước {{ meta.series?.horizonDays ?? '—' }} ngày. Tạo mới tại nút “Tạo cuộc họp”, bật “Lặp lại”.</p>

    <StateView :state="state" :message="error" title="" icon="refresh" @retry="load">
      <DataTable :columns="cols" :rows="rows" @row-click="(r) => $emit('open', r.id)">
        <template #cell-title="{ row }">
          <div class="mt-title-cell">
            {{ row.title }}
            <StatusChip v-if="row.in_week_schedule" tone="info" style="margin-left: 4px">Lịch tuần</StatusChip>
          </div>
          <div class="faint">{{ row.kind_name ? `${row.kind_name} · ` : '' }}{{ row.rule_text }}</div>
        </template>
        <template #cell-place="{ row }">
          <div>{{ row.place || '—' }}</div>
          <div class="faint">{{ row.chair_name || row.chair_text || '' }}</div>
        </template>
        <template #cell-next_at="{ row }">
          <button v-if="row.next_id && row.next_at" type="button" class="mt-link tabular" @click.stop="$emit('open', row.next_id)">{{ fmtDateTime(row.next_at) }}</button>
          <span v-else class="faint">—</span>
        </template>
        <template #cell-status="{ row }">
          <div class="mt-row">
            <StatusChip :tone="SERIES_TONE[row.status]">{{ row.status_name }}</StatusChip>
            <StatusChip v-if="row.issue_count" tone="review">{{ row.issue_count }} trùng phòng</StatusChip>
          </div>
          <div v-if="row.can_manage" class="mt-row" style="margin-top: 4px" @click.stop>
            <BaseButton v-if="row.status === 'active'" variant="warn" size="sm" @click="pauseRow(row)">Tạm dừng</BaseButton>
            <BaseButton v-if="row.status === 'paused'" variant="ok" size="sm" @click="resumeRow(row)">Tiếp tục</BaseButton>
            <BaseButton v-if="row.status !== 'ended'" variant="danger" size="sm" @click="openEndRow(row)">Kết thúc</BaseButton>
          </div>
        </template>
      </DataTable>
    </StateView>
    <ConfirmModal v-bind="confirm.bind.value" @close="confirm.close" @confirm="confirm.confirm" />
    <ConfirmModal :open="!!endRow" title="Kết thúc chuỗi họp" ok-text="Kết thúc" danger reason-mode="required" :loading="busy" @close="endRow = null" @confirm="doEndRow">
      <div class="field-group">
        <label for="st-end-from">Hủy các lần họp từ ngày</label>
        <input id="st-end-from" v-model="endFrom" type="date" class="mt-input" :min="todayIso()" />
      </div>
    </ConfirmModal>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { NCheckbox, NSelect } from 'naive-ui';
import { meetingsApi } from '@/api/meetings';
import { fmtDateTime, todayIso } from '@/utils/format';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { SERIES_TONE, optionsOf, showSeriesResult, useAct, useConfirm } from './util';

const props = defineProps({ meta: { type: Object, required: true } });
const emit = defineEmits(['open', 'create', 'changed']);
const { busy, run, toast } = useAct();
const confirm = useConfirm();

const cols = [
  { key: 'title', label: 'Cuộc họp lặp lại', minWidth: 240 },
  { key: 'place', label: 'Địa điểm / Chủ trì', width: 180 },
  { key: 'next_at', label: 'Lần kế tiếp', width: 150 },
  { key: 'upcoming_count', label: 'Sắp tới', width: 90, align: 'right' },
  { key: 'held_count', label: 'Đã họp', width: 90, align: 'right' },
  { key: 'status', label: 'Trạng thái', width: 200 }
];
const q = ref('');
const status = ref(null);
const mine = ref(false);
const rows = ref([]);
const loading = ref(true);
const error = ref('');
const endRow = ref(null);
const endFrom = ref(todayIso());
let timer = null;
let seq = 0;

const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

async function load() {
  const my = ++seq;
  loading.value = true;
  error.value = '';
  try {
    const r = await meetingsApi.seriesList({ q: q.value.trim(), status: status.value, scope: mine.value ? 'mine' : '' });
    if (my === seq) rows.value = Array.isArray(r) ? r : [];
  } catch (e) {
    if (my === seq) error.value = e.message;
  } finally {
    if (my === seq) loading.value = false;
  }
}
function debounced() { clearTimeout(timer); timer = setTimeout(load, 300); }

function createFixed() {
  confirm.ask({
    title: 'Tạo lịch họp cố định hằng tuần',
    message: 'Tạo Chào cờ đầu tuần, Họp cơ quan đầu tuần và Họp cán bộ quản lý (bỏ qua lịch đã có). Thành phần được thông báo.'
  }, async () => {
    const r = await run(() => meetingsApi.fixedSeries(true));
    if (r) {
      const groups = [
        ...(r.created || []).map((x) => ({ state: 'Đã tạo', title: x.title, note: `${x.meetings ?? 0} lần họp` })),
        ...(r.skipped || []).map((x) => ({ state: 'Đã có, bỏ qua', title: x.title })),
        ...(r.errors || []).map((x) => ({ state: 'Lỗi', title: x.title, note: x.error }))
      ];
      showSeriesResult({
        title: 'Lịch họp cố định hằng tuần',
        summary: `Đã tạo ${r.created?.length || 0} lịch, bỏ qua ${r.skipped?.length || 0}, lỗi ${r.errors?.length || 0}.`,
        groups,
        conflicts: (r.created || []).flatMap((x) => x.conflicts || [])
      });
      emit('changed');
    }
    return r;
  });
}
async function generate() {
  const r = await run(() => meetingsApi.generateSeries());
  if (!r) return;
  const text = `Đã xét ${r.series} chuỗi: thêm ${r.created}, gỡ ${r.removed}, bố trí lại phòng ${r.healed}, kết thúc ${r.ended}, trùng phòng ${r.conflicts?.length || 0}.`;
  if (r.conflicts?.length) showSeriesResult({ title: 'Kết quả sinh lịch', summary: text, conflicts: r.conflicts });
  else toast.push(text, r.errors?.length ? 'warn' : 'ok', 7000);
  emit('changed');
}
function pauseRow(row) {
  confirm.ask({
    title: 'Tạm dừng chuỗi họp',
    message: `${row.upcoming_count || 0} lần họp chưa diễn ra sẽ được gỡ khỏi lịch và thông báo cho thành phần.`,
    okText: 'Tạm dừng',
    reasonMode: 'optional',
    reasonLabel: 'Lý do tạm dừng'
  }, async (reason) => {
    const r = await run(() => meetingsApi.pauseSeries(row.id, reason));
    if (r) {
      toast.push(`Đã tạm dừng, gỡ ${r.removed ?? 0} lần họp sắp tới.`, 'ok');
      emit('changed');
    }
    return r;
  });
}
function resumeRow(row) {
  confirm.ask({
    title: 'Tiếp tục chuỗi họp',
    message: `Hệ thống sẽ tạo lại lịch cho “${row.title}” trong ${props.meta.series?.horizonDays ?? '—'} ngày tới.`,
    okText: 'Tiếp tục'
  }, async () => {
    const r = await run(() => meetingsApi.resumeSeries(row.id));
    if (r) {
      const text = `Đã tiếp tục: thêm ${r.created ?? 0} lần họp, trùng phòng ${r.conflicts?.length || 0}.`;
      if (r.conflicts?.length) showSeriesResult({ title: 'Tiếp tục chuỗi họp', summary: text, conflicts: r.conflicts });
      else toast.push(text, 'ok', 6000);
      emit('changed');
    }
    return r;
  });
}
function openEndRow(row) { endRow.value = row; endFrom.value = todayIso(); }
async function doEndRow(reason) {
  if (!endRow.value) return;
  const r = await run(() => meetingsApi.endSeries(endRow.value.id, { from_date: endFrom.value, reason }));
  if (!r) return;
  toast.push(`Đã kết thúc chuỗi (hủy ${r.cancelled ?? 0} lần họp).`, 'ok');
  endRow.value = null;
  emit('changed');
}

onMounted(load);
onBeforeUnmount(() => clearTimeout(timer));
</script>
