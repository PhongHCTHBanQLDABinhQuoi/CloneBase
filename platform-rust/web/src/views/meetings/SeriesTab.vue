<template>
  <div class="mt-stack">
    <FilterBar v-model="q" placeholder="Tìm cuộc họp lặp lại..." @update:model-value="debounced">
      <NSelect v-model:value="status" :options="optionsOf(meta.series?.statuses)" clearable placeholder="Trạng thái" class="mt-sel" @update:value="load" />
      <NCheckbox v-model:checked="mine" @update:checked="load">Tôi phụ trách</NCheckbox>
      <BaseButton v-if="meta.perms.fixed" variant="secondary" size="sm" @click="createFixed">Tạo lịch cố định hằng tuần</BaseButton>
      <BaseButton v-if="meta.perms.admin" variant="secondary" size="sm" :loading="busy" @click="generate">Sinh lịch ngay</BaseButton>
    </FilterBar>
    <p class="faint">Lịch được sinh trước {{ meta.series?.horizonDays ?? '—' }} ngày. Tạo mới tại nút “Tạo cuộc họp”, bật “Lặp lại”.</p>

    <StateView :state="state" :message="error" title="" icon="refresh" @retry="load">
      <DataTable :columns="cols" :rows="rows" @row-click="(r) => $emit('open', r.id)">
        <template #cell-title="{ row }">
          <div class="mt-title-cell">{{ row.title }}</div>
          <div class="faint">{{ row.rule_text }}</div>
        </template>
        <template #cell-place="{ row }">
          <div>{{ row.place || '—' }}</div>
          <div class="faint">{{ row.chair_name || row.chair_text || '' }}</div>
        </template>
        <template #cell-next_at="{ value }"><span class="tabular">{{ value ? fmtDateTime(value) : '—' }}</span></template>
        <template #cell-status="{ row }">
          <div class="mt-row">
            <StatusChip :tone="SERIES_TONE[row.status]">{{ row.status_name }}</StatusChip>
            <StatusChip v-if="row.issue_count" tone="review">{{ row.issue_count }} trùng phòng</StatusChip>
          </div>
        </template>
      </DataTable>
    </StateView>
    <ConfirmModal v-bind="confirm.bind.value" @close="confirm.close" @confirm="confirm.confirm" />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { NCheckbox, NSelect } from 'naive-ui';
import { meetingsApi } from '@/api/meetings';
import { fmtDateTime } from '@/utils/format';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { SERIES_TONE, optionsOf, useAct, useConfirm } from './util';

defineProps({ meta: { type: Object, required: true } });
const emit = defineEmits(['open', 'changed']);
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
      const errs = r.errors?.length ? `, lỗi ${r.errors.map((x) => x.title).join(', ')}` : '';
      toast.push(`Đã tạo ${r.created?.length || 0} lịch, bỏ qua ${r.skipped?.length || 0}${errs}`, errs ? 'warn' : 'ok', 6000);
      emit('changed');
    }
    return r;
  });
}
async function generate() {
  const r = await run(() => meetingsApi.generateSeries());
  if (!r) return;
  toast.push(`Đã xét ${r.series} chuỗi: thêm ${r.created}, gỡ ${r.removed}, bố trí lại phòng ${r.healed}, kết thúc ${r.ended}, trùng phòng ${r.conflicts?.length || 0}`, r.errors?.length ? 'warn' : 'ok', 7000);
  emit('changed');
}

onMounted(load);
onBeforeUnmount(() => clearTimeout(timer));
</script>
