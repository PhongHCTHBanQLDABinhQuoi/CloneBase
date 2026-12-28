<template>
  <div>
    <div class="kpi-bar">
      <input v-model="f.month" type="month" aria-label="Tháng" @change="apply" />
      <DeptSelect v-if="can.seeAll || meta.perms.managedDeptIds?.length" v-model="f.department_id" class="kpi-select" @update:model-value="apply" />
      <UserSelect v-if="can.seeAll || meta.perms.managedDeptIds?.length" v-model="f.user_id" class="kpi-select" placeholder="Người vi phạm" @update:model-value="apply" />
      <select v-model="f.code" aria-label="Hành vi" class="kpi-select" @change="apply"><option value="">Tất cả hành vi</option><option v-for="c in meta.catalog" :key="c.code" :value="c.code">{{ c.label }}</option></select>
      <span class="kpi-spacer" />
      <BaseButton v-if="meta.perms.viewAll || meta.perms.managedDeptIds?.length" variant="secondary" size="sm" :loading="busy" @click="run(() => kpiApi.exportPl2(f.month))">Xuất Phụ lục II</BaseButton>
      <BaseButton v-if="can.record" variant="secondary" size="sm" @click="syncOpen = true">Đồng bộ</BaseButton>
      <BaseButton v-if="can.record" size="sm" @click="editing = {}">Ghi nhận vi phạm</BaseButton>
    </div>

    <StateView :state="view.state" :message="view.message" @retry="load">
      <template v-if="data">
        <BaseCard v-if="data.alerts?.length" class="kpi-block">
          <h3>Cảnh báo trong kỳ</h3>
          <p v-for="(x, i) in data.alerts" :key="i" class="kpi-warn">
            <b>{{ x.full_name }}</b> ({{ x.month }}): {{ [x.extra > 0 ? `trừ bổ sung ${num(x.extra)} điểm` : '', x.criticisms ? `${x.criticisms} văn bản phê bình` : '', x.discipline ? 'kỷ luật' : '', ...(x.demoteReasons || [])].filter(Boolean).join('; ') }}
          </p>
        </BaseCard>
        <p v-if="!data.rows.length" class="faint">Không có vi phạm nào được ghi nhận trong phạm vi đang xem.</p>
        <DataTable v-else :columns="cols" :rows="data.rows" :scroll-x="1500" @row-click="(r) => (current = r)">
          <template #cell-criterion="{ row }">{{ row.calc?.criterion_no ? `${row.calc.criterion_no}. ${row.calc.criterion_label || ''}` : '—' }}</template>
          <template #cell-applied="{ row }">{{ row.calc ? num(row.calc.applied) : '—' }}</template>
          <template #cell-extra="{ row }">{{ row.calc ? num(row.calc.extra) : '—' }}</template>
          <template #cell-flags="{ row }">{{ flagText(row) || '—' }}</template>
          <template #cell-source="{ row }">{{ SOURCES[row.source] || 'Trực tiếp' }}</template>
          <template #cell-date="{ row }">{{ fmtDate(row.date) }}</template>
          <template #cell-full_name="{ row }"><b>{{ row.full_name }}</b><div class="faint">{{ row.department_name }}</div></template>
          <template #cell-label="{ row }">{{ row.label }}<div v-if="row.section" class="faint">{{ row.section }}</div><div class="faint">{{ row.description }}</div></template>
          <template #cell-points="{ row }">
            <StatusChip v-if="row.excused" tone="cancelled">Không trừ</StatusChip>
            <span v-else>{{ num(row.points) }} × {{ row.times }}</span>
          </template>
        </DataTable>
        <p class="faint">Trừ bổ sung tối đa {{ meta.rules?.extraDeductionCapPerMonth ?? 10 }} điểm/tháng (chỉ nhóm I). Đề xuất hạ 01 bậc khi đi trễ/về sớm trên 30 phút từ {{ meta.rules?.demoteLate30Times ?? 5 }} lần, nghỉ không phép từ {{ meta.rules?.demoteUnpaidDays ?? 5 }} ngày hoặc vắng Lễ chào cờ đầu tuần từ {{ meta.rules?.demoteFlagAbsences ?? 3 }} lần. Có văn bản phê bình: không xếp loại HTXS; từ 02 văn bản trong quý: không quá Hoàn thành nhiệm vụ (Quy chế Điều 8).</p>
      </template>
    </StateView>

    <DetailDrawer :open="!!current" title="Chi tiết vi phạm" @close="closeDetail">
      <template v-if="current">
        <p><b>{{ current.full_name }}</b> · {{ fmtDate(current.date) }}</p>
        <p>{{ current.label }}</p>
        <p class="faint">{{ [current.department_name, current.section, SOURCES[current.source] || 'Trực tiếp'].filter(Boolean).join(' · ') }}</p>
        <p v-if="current.calc?.criterion_no">Tiêu chí bị trừ: {{ current.calc.criterion_no }}. {{ current.calc.criterion_label }}</p>
        <p class="kpi-pre">{{ current.description }}</p>
        <p>{{ num(current.points) }} điểm × {{ current.times }} lần<span v-if="current.calc"> · trừ trong tiêu chí {{ num(current.calc.applied) }}, trừ bổ sung {{ num(current.calc.extra) }}</span></p>
        <p v-if="current.excused" class="faint">Không trừ điểm: {{ current.excuse_note }}</p>
        <p class="faint">{{ [current.demote ? 'Hạ 01 bậc' : '', current.discipline ? 'Kỷ luật' : '', current.criticism ? 'Phê bình' : '', current.reminder ? 'Nhắc nhở' : ''].filter(Boolean).join(' · ') }}</p>
        <p v-if="current.recorder_name" class="faint">Người ghi: {{ current.recorder_name }}</p>
        <div v-if="current.can_edit && can.record" class="kpi-bar">
          <BaseButton variant="secondary" size="sm" @click="edit">Sửa</BaseButton>
          <BaseButton variant="danger" size="sm" @click="remove">Xóa</BaseButton>
        </div>
        <AttachmentsPanel entity="kpi_violation" :entity-id="current.id" :can-upload="!!current.can_edit" />
        <CommentsPanel entity="kpi_violation" :entity-id="current.id" />
      </template>
    </DetailDrawer>

    <KpiViolationForm v-if="editing" :item="editing.id ? editing : null" :catalog="meta.catalog" :can-decide="!!can.decide" @close="editing = null" @saved="onSaved" />
    <KpiSyncModal v-if="syncOpen" :initial-month="f.month" @close="syncOpen = false" @saved="load({ silent: true })" />
    <KpiConfirm ref="confirm" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import KpiViolationForm from './KpiViolationForm.vue';
import KpiSyncModal from './KpiSyncModal.vue';
import KpiConfirm from './KpiConfirm.vue';
import { kpiApi } from '@/api/kpi';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { fmtDate } from '@/utils/format';
import { num, thisMonth, useLoad, useRun } from './kpiShared';

defineProps({ meta: { type: Object, required: true } });
const { busy, run, toast } = useRun();
const { getParam, setQuery } = useUrlQuery();
const f = reactive({
  month: getParam('month') || thisMonth(),
  department_id: Number(getParam('department_id')) || null,
  user_id: Number(getParam('user_id')) || null,
  code: getParam('code')
});
const { data, view, load } = useLoad(() => kpiApi.violations({ ...f }));
const can = computed(() => data.value?.can || {});
const cols = [
  { key: 'date', label: 'Ngày', width: 110 },
  { key: 'full_name', label: 'Người vi phạm', minWidth: 180 },
  { key: 'label', label: 'Hành vi', minWidth: 300 },
  { key: 'criterion', label: 'Tiêu chí bị trừ', width: 200 },
  { key: 'points', label: 'Trừ/lần × số lần', width: 120, align: 'right' },
  { key: 'applied', label: 'Trừ trong khung', width: 110, align: 'right' },
  { key: 'extra', label: 'Trừ bổ sung', width: 100, align: 'right' },
  { key: 'flags', label: 'Cờ', width: 150 },
  { key: 'source', label: 'Nguồn', width: 100 },
  { key: 'file_count', label: 'Tệp', width: 70, align: 'right' }
];
const current = ref(null);
const SOURCES = { manual: 'Trực tiếp', meeting: 'Lịch họp', meetings: 'Lịch họp', task: 'Công việc', tasks: 'Công việc', attendance: 'Chấm công' };
const flagText = (v) => [v.demote ? 'Hạ bậc' : '', v.discipline ? 'Kỷ luật' : '', v.criticism ? 'Phê bình' : '', v.reminder ? 'Nhắc nhở' : '', v.excused ? 'Không trừ' : ''].filter(Boolean).join(' · ');
const editing = ref(null);
const syncOpen = ref(false);
const confirm = ref(null);

function apply() { setQuery({ ...f }); load(); }
function closeDetail() { current.value = null; if (getParam('id')) setQuery({ id: '' }); }
function edit() { editing.value = current.value; current.value = null; }
function onSaved() { editing.value = null; load({ silent: true }); }
function remove() {
  const row = current.value;
  confirm.value.ask({ title: 'Xóa dòng vi phạm này?', danger: true, reasonMode: 'required', reasonLabel: 'Lý do xóa', done: 'Đã xóa.', run: async (reason) => { await kpiApi.deleteViolation(row.id, reason); current.value = null; await load({ silent: true }); } });
}
onMounted(async () => {
  await load();
  const id = Number(getParam('id'));
  if (!id) return;
  const found = data.value?.rows.find((r) => r.id === id);
  if (found) { current.value = found; return; }
  try {
    const one = await kpiApi.violation(id);
    // Bản ghi lẻ không kèm phần tính điểm và phòng: lấy dòng đầy đủ từ sổ của đúng người, đúng tháng.
    const list = await kpiApi.violations({ month: String(one.date).slice(0, 7), user_id: one.user_id }).catch(() => null);
    current.value = { ...one, ...(list?.rows || []).find((r) => r.id === id) };
  } catch (e) { toast.push(e.message, 'danger'); }
});
</script>
