<template>
  <div>
    <div class="att-bar">
      <NSelect v-model:value="kind" class="sel" :options="kindOpts" @update:value="reload" />
      <NSelect v-model:value="scope" class="sel" :options="scopeOpts" @update:value="reload" />
      <NSelect v-model:value="status" class="sel" clearable :options="toOptions(meta.req_status)" placeholder="Mọi trạng thái" @update:value="reload" />
      <NSelect v-if="kind === 'overtime'" v-model:value="actual" class="sel" clearable :options="actualOpts" placeholder="Giờ thực tế" @update:value="reload" />
      <input v-if="kind !== 'swaps'" v-model="month" type="month" class="att-inp" aria-label="Tháng" @change="reload" />
      <span class="grow" />
      <template v-if="kind === 'overtime'">
        <BaseButton size="sm" variant="ghost" @click="r.run(() => att.otCsv(params()))">CSV</BaseButton>
        <BaseButton size="sm" variant="ghost" @click="r.run(() => att.otXlsx(params()))">Excel</BaseButton>
      </template>
      <BaseButton size="sm" @click="openCreate">{{ createLabel }}</BaseButton>
    </div>

    <StateView :state="list.s.state === 'ready' && !rows.length ? 'empty' : list.s.state" :message="list.s.message" title="" @retry="list.load">
      <DataTable :columns="cols" :rows="rows" @row-click="(row) => (openId = row.id)">
        <template #cell-who="{ row }">{{ kind === 'swaps' ? `${row.requester_name} ↔ ${row.target_name}` : row.full_name }}</template>
        <template #cell-date="{ row }">{{ fmtDate(row.date) }}<div v-if="kind === 'overtime'" class="faint">{{ DAY_TYPE[row.day_type] || '' }}</div></template>
        <template #cell-kind="{ row }">{{ meta.corr_kinds?.[row.kind] || row.kind }}</template>
        <template #cell-times="{ row }">{{ row.check_in || '—' }} – {{ row.check_out || '—' }}</template>
        <template #cell-created_at="{ value }">{{ dmhm(value) }}</template>
        <template #cell-range="{ row }">{{ row.start_time }}–{{ row.end_time }}<div v-if="row.actual_start && (row.actual_start !== row.start_time || row.actual_end !== row.end_time)" class="faint">thực tế {{ row.actual_start }}–{{ row.actual_end }}</div></template>
        <template #cell-hours="{ value }">{{ num(value) }}</template>
        <template #cell-mode="{ row }">{{ row.comp_mode_label }}<span v-if="row.comp_choice"> — {{ row.comp_choice === 'comp' ? 'nghỉ bù' : 'trả tiền' }}</span><div v-if="row.compute?.comp_hours" class="faint">nghỉ bù {{ num(row.compute.comp_hours) }} giờ</div></template>
        <template #cell-reason="{ row }">{{ row.reason }}<div v-for="w in row.warnings || []" :key="w" style="color: var(--danger)">{{ w }}</div></template>
        <template #cell-target_date="{ row }">{{ row.target_date && row.target_date !== row.date ? fmtDate(row.target_date) : '—' }}</template>
        <template #cell-cells="{ row }"><div v-for="c in row.cells || []" :key="c.date" class="faint">{{ fmtDate(c.date) }}: {{ c.requester }} ↔ {{ c.target }}</div></template>
        <template #cell-status="{ row }">
          <StatusChip :tone="REQ_TONE[row.status] || 'todo'">{{ REQ_LABEL[row.status] || row.status }}</StatusChip>
          <span v-if="row.actual_status" class="faint"> {{ row.actual_status === 'confirmed' ? 'đã xác nhận giờ' : 'chờ xác nhận giờ' }}</span>
        </template>
      </DataTable>
    </StateView>
    <p v-if="kind === 'overtime' && rows.length" class="faint">Tổng giờ đã duyệt trong danh sách: <b>{{ num(approvedHours) }}</b></p>

    <RequestDrawer :kind="kind" :id="openId" :meta="meta" @close="openId = null" @changed="changed" />
    <FormModal :open="formOpen" :title="createLabel" :fields="fields" :initial="{ date: startDate || todayStr() }" ok-text="Gửi" :busy="r.state.busy" @close="formOpen = false" @submit="submit">
      <template #default>
        <div v-if="preview" class="info-banner" style="display: block">
          {{ num(preview.hours) }} giờ · {{ DAY_TYPE[preview.day_type] || preview.day_type }} · trong đó ban đêm {{ num(preview.compute?.split?.night_total) }} giờ · {{ meta.ot_comp[preview.policy] }}
          <div>Quy ra trả tiền {{ num(preview.compute?.weighted) }} giờ (đã nhân hệ số) · nghỉ bù {{ num(preview.compute?.comp_hours) }} giờ</div>
          <div>Tổng nếu tính cả đăng ký này: ngày {{ num(preview.day) }} giờ, tháng {{ num(preview.month) }}/{{ num(preview.limits?.month) }} giờ, năm {{ num(preview.year) }}/{{ num(preview.limits?.year) }} giờ</div>
          <div v-for="w in preview.warnings" :key="w" style="color: var(--danger)">{{ w }}</div>
        </div>
      </template>
      <template #extra="{ model }">
        <BaseButton v-if="kind === 'overtime'" variant="secondary" @click="doPreview(model)">Xem trước</BaseButton>
      </template>
    </FormModal>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';
import { att } from '@/api/attendance';
import { api } from '@/api/client';
import { fmtDate } from '@/utils/format';
import { useUrlQuery } from '@/composables/useUrlQuery';
import FormModal from './FormModal.vue';
import RequestDrawer from './RequestDrawer.vue';
import { DAY_TYPE, REQ_LABEL, REQ_TONE, dmhm, num, toOptions, todayStr, useLoader, useRunner } from './shared';

const props = defineProps({ meta: { type: Object, required: true }, counts: { type: Object, default: () => ({}) } });
const emit = defineEmits(['changed']);
const { route, getParam, setQuery } = useUrlQuery();
const r = useRunner();

const KINDS = { correction: 'corrections', overtime: 'overtime', swap: 'swaps' };
const kind = ref(KINDS[getParam('type')] || 'corrections');
const scope = ref('mine');
const status = ref(null);
const actual = ref(null);
const month = ref('');
const openId = ref(Number(getParam('open')) || null);
const formOpen = ref(false);
const preview = ref(null);

const params = () => ({ scope: scope.value, status: status.value, month: month.value, actual: kind.value === 'overtime' ? actual.value : '' });
const list = useLoader(() => att.list(kind.value, params()));
const rows = computed(() => list.s.data || []);

const kindOpts = computed(() => [
  { value: 'corrections', label: `Chấm công bổ sung (${props.counts.corrections_approve || 0} chờ duyệt)` },
  { value: 'overtime', label: `Làm thêm giờ (${props.counts.overtime_approve || 0} chờ duyệt)` },
  { value: 'swaps', label: `Đổi ca (${props.counts.swaps_approve || 0} chờ duyệt)` }
]);
const scopeOpts = computed(() => {
  const p = props.meta.perms;
  const all = kind.value === 'swaps' ? p.view_all || p.schedule : p.timesheet;
  return [{ value: 'mine', label: 'Của tôi' }, { value: 'approve', label: 'Chờ tôi duyệt' }, ...(all ? [{ value: 'all', label: 'Phạm vi phụ trách' }] : [])];
});
const actualOpts = [{ value: 'declared', label: 'Đã khai, chờ xác nhận' }, { value: 'none', label: 'Chưa khai' }];
const createLabel = computed(() => ({ corrections: 'Tự đề xuất chấm công', overtime: 'Đăng ký làm thêm', swaps: 'Đề xuất đổi ca' })[kind.value]);
const startDate = ref('');
const approvedHours = computed(() => rows.value.filter((x) => x.status === 'approved').reduce((n, x) => n + (x.hours || 0), 0));
const c = (key, label, extra) => ({ key, label, sortable: false, ...extra });
const cols = computed(() => {
  const who = c('who', 'Người đề xuất');
  const date = { key: 'date', label: 'Ngày' };
  const reason = c('reason', kind.value === 'overtime' ? 'Nội dung' : 'Lý do', { minWidth: 180 });
  const tail = [{ key: 'approver_name', label: 'Người duyệt' }, { key: 'status', label: 'Trạng thái' }];
  if (kind.value === 'corrections') return [who, date, c('kind', 'Loại'), c('times', 'Vào – ra đề nghị'), reason, ...tail, { key: 'created_at', label: 'Gửi lúc' }];
  if (kind.value === 'overtime') return [who, date, c('range', 'Khung giờ'), { key: 'hours', label: 'Số giờ' }, c('mode', 'Hình thức'), reason, ...tail];
  return [who, date, c('target_date', 'Ngày trả ca'), c('cells', 'Ca hiện tại của hai người', { minWidth: 220 }), reason, ...tail];
});

const fields = computed(() => {
  if (kind.value === 'corrections') {
    return [
      { key: 'date', label: 'Ngày', type: 'date', required: true, max: todayStr() },
      { key: 'kind', label: 'Loại đề xuất', type: 'select', options: toOptions(props.meta.corr_kinds), required: true },
      { key: 'check_in', label: 'Giờ vào', type: 'time' },
      { key: 'check_out', label: 'Giờ ra', type: 'time' },
      { key: 'reason', label: 'Lý do / giải trình', type: 'textarea', required: true, hint: props.meta.correction_month_limit ? `Tối đa ${props.meta.correction_month_limit} đề xuất mỗi tháng.` : '' },
      { key: 'files', label: 'Tệp minh chứng', type: 'files' }
    ];
  }
  if (kind.value === 'overtime') {
    return [
      ...(props.meta.perms.timesheet ? [{ key: 'user_id', label: 'Người làm thêm (trống = tôi)', type: 'user', wide: true }] : []),
      { key: 'date', label: 'Ngày làm thêm', type: 'date', required: true },
      ...(props.meta.ot_comp_policy === 'choice' ? [{ key: 'comp_choice', label: 'Hình thức quy đổi', type: 'select', options: [{ value: 'pay', label: 'Trả tiền' }, { value: 'comp', label: 'Nghỉ bù' }], default: 'pay' }] : []),
      { key: 'start_time', label: 'Từ giờ', type: 'time', required: true },
      { key: 'end_time', label: 'Đến giờ', type: 'time', required: true },
      { key: 'reason', label: 'Lý do, nội dung công việc', type: 'textarea', required: true }
    ];
  }
  return [
    { key: 'target_user_id', label: 'Người đổi ca', type: 'user', required: true, wide: true },
    { key: 'date', label: 'Ngày đổi ca', type: 'date', required: true },
    { key: 'target_date', label: 'Ngày trả ca (nếu khác)', type: 'date' },
    { key: 'reason', label: 'Lý do', type: 'textarea', required: true }
  ];
});

function reload() {
  if (!scopeOpts.value.some((o) => o.value === scope.value)) scope.value = 'mine';
  list.s.data = null;
  list.load();
}
function openCreate() { startDate.value = ''; preview.value = null; formOpen.value = true; }
// Liên kết từ màn "Bảng công": ?type=…&new=1&date=… mở sẵn biểu mẫu cho đúng ngày.
function openFromQuery() {
  if (!getParam('new')) return;
  openCreate();
  startDate.value = getParam('date');
  setQuery({ new: '', date: '' });
}
async function doPreview(m) {
  if (!m.date || !m.start_time || !m.end_time) return r.toast.push('Nhập ngày và khung giờ trước.', 'danger');
  preview.value = await r.run(() => att.otPreview({ user_id: m.user_id, date: m.date, start_time: m.start_time, end_time: m.end_time, comp_choice: m.comp_choice }));
}
async function submit(body) {
  if (!body.user_id) delete body.user_id;
  const { files, ...rest } = body;
  const res = await r.run(async () => {
    const up = files?.length ? await api.upload(files) : [];
    return att.create(kind.value, up.length ? { ...rest, file_ids: up.map((x) => x.id) } : rest);
  }, 'Đã gửi');
  if (res?.approver_name) r.toast.push(`Người duyệt: ${res.approver_name}`, 'ok', 5000);
  if (!res) return;
  formOpen.value = false;
  changed();
  if (res.id) openId.value = res.id;
}
function changed() { list.load(); emit('changed'); }

watch(() => route.query, () => {
  const k = KINDS[getParam('type')];
  if (k && k !== kind.value) { kind.value = k; reload(); }
  if (getParam('open')) openId.value = Number(getParam('open'));
  openFromQuery();
});
onMounted(() => { list.load(); openFromQuery(); });
</script>
