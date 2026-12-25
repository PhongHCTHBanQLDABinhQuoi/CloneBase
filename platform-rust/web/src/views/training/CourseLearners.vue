<template>
  <div class="tr-toolbar">
    <NInput v-model:value="search" clearable placeholder="Tìm tên học viên, phòng..." style="width: 240px" />
    <NSelect v-model:value="statusFilter" :options="STATUS_OPTS" class="tr-sel" style="width: 170px" />
    <NCheckbox v-model:checked="showAll" @update:checked="() => load()">Gồm cả đã hủy ghi danh</NCheckbox>
    <span class="tr-grow" />
    <BaseButton variant="ghost" size="sm" :loading="busy === 'xlsx'" @click="exportAs('xlsx')">Excel</BaseButton>
    <BaseButton variant="ghost" size="sm" :loading="busy === 'csv'" @click="exportAs('csv')">CSV</BaseButton>
    <template v-if="course.can_manage">
      <BaseButton v-if="course.status === 'published'" variant="secondary" size="sm" :loading="busy === 'remind'" @click="remind">Nhắc người chưa xong</BaseButton>
      <BaseButton v-if="course.status !== 'archived'" size="sm" @click="enrollOpen = true">Ghi danh</BaseButton>
    </template>
  </div>

  <StateView :state="state" :message="message" icon="users" :title="state === 'empty' ? 'Chưa có học viên' : ''" @retry="load">
    <DataTable :columns="cols" :rows="filtered" :clickable="false" :page-size="50" :scroll-x="1080">
      <template #cell-full_name="{ row }">
        <div class="tr-strong">{{ row.full_name }}</div>
        <div class="faint">{{ [row.user_title, row.department_name].filter(Boolean).join(' · ') }}</div>
      </template>
      <template #cell-enrolled_at="{ value }">{{ fmtDate(value) }}</template>
      <template #cell-due_date="{ value }">{{ fmtDate(value) }}</template>
      <template #cell-progress_pct="{ row }"><span class="tabular">{{ pct(row.progress_pct) }}</span></template>
      <template #cell-best_percent="{ value }"><span class="tabular">{{ pct(value) }}</span></template>
      <template #cell-status="{ row }">
        <StatusChip :tone="enrChip(row, meta).tone">{{ enrChip(row, meta).label }}</StatusChip>
        <div v-if="row.ack_at" class="faint" style="font-size: 11.5px">Xác nhận {{ fmtDate(row.ack_at) }}</div>
        <div v-if="row.certificate_no" class="mono">{{ row.certificate_no }}</div>
      </template>
      <template #cell-_actions="{ row }">
        <div class="tr-acts">
          <template v-if="course.can_manage">
            <BaseButton v-if="row.status === 'active'" variant="ghost" size="sm" @click="editDue(row)">Đổi hạn</BaseButton>
            <BaseButton v-if="row.status === 'active'" variant="ghost" size="sm" @click="cancel(row)">Hủy</BaseButton>
            <BaseButton v-if="row.status === 'completed' && meta.has_hrm && meta.cfg?.hrm_sync && !row.hrm_record_id" variant="ghost" size="sm" @click="sync(row)">Ghi hồ sơ</BaseButton>
          </template>
          <BaseButton v-if="course.can_manage && row.status === 'completed' && row.certificate_no" variant="ghost" size="sm" @click="certId = row.id">Chứng nhận</BaseButton>
        </div>
      </template>
    </DataTable>
  </StateView>

  <EnrollModal :open="enrollOpen" :course-id="course.id" :course-status="course.status" @close="enrollOpen = false" @saved="enrollOpen = false; changed()" />
  <CertificateModal :enrollment-id="certId" @close="certId = null" />
  <BaseModal :open="!!dueRow" title="Đổi hạn hoàn thành" @close="dueRow = null">
    <div class="field-group">
      <label>{{ dueRow?.full_name }} (để trống = không có hạn)</label>
      <NDatePicker v-model:formatted-value="due" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable />
    </div>
    <template #footer>
      <BaseButton variant="ghost" @click="dueRow = null">Hủy</BaseButton>
      <BaseButton :loading="busy === 'due'" @click="saveDue">Lưu</BaseButton>
    </template>
  </BaseModal>
  <ConfirmModal v-bind="bind" @close="box.open = false" @confirm="confirm" />
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NCheckbox, NDatePicker, NInput, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import EnrollModal from './EnrollModal.vue';
import CertificateModal from './CertificateModal.vue';
import { fmtDate, normText } from '@/utils/format';
import { trainingApi } from '@/api/training';
import { enrChip, pct, useAction, useConfirm, useLoader } from './trainingShared';

const props = defineProps({ course: { type: Object, required: true }, meta: { type: Object, required: true } });
const emit = defineEmits(['changed']);
const { busy, run } = useAction();
const { box, bind, ask, confirm } = useConfirm();
const STATUS_OPTS = [
  { value: 'all', label: 'Mọi trạng thái' },
  { value: 'active', label: 'Đang học' },
  { value: 'completed', label: 'Đã hoàn thành' },
  { value: 'overdue', label: 'Quá hạn' }
];
const search = ref('');
const statusFilter = ref('all');
const showAll = ref(false);
const enrollOpen = ref(false);
const certId = ref(null);
const dueRow = ref(null);
const due = ref(null);
const { data, state, message, load } = useLoader(() => trainingApi.enrollments(props.course.id, { all: showAll.value ? 1 : '' }), { isEmpty: (d) => !d?.length });
const filtered = computed(() => {
  const q = normText(search.value.trim());
  return (data.value || []).filter((r) => {
    if (statusFilter.value === 'overdue' && !r.overdue) return false;
    if (statusFilter.value === 'active' && r.status !== 'active') return false;
    if (statusFilter.value === 'completed' && r.status !== 'completed') return false;
    if (!q) return true;
    return normText(`${r.full_name || ''} ${r.department_name || ''} ${r.user_title || ''}`).includes(q);
  });
});
const cols = [
  { key: 'full_name', label: 'Học viên', minWidth: 200 },
  { key: 'enrolled_at', label: 'Ngày ghi danh', width: 120 },
  { key: 'due_date', label: 'Hạn', width: 110 },
  { key: 'progress_pct', label: 'Tiến độ', width: 90, align: 'right' },
  { key: 'best_percent', label: 'Điểm', width: 80, align: 'right' },
  { key: 'status', label: 'Trạng thái', width: 150 },
  { key: '_actions', label: '', width: 260 }
];

const changed = () => { load(true); emit('changed'); };
const exportAs = (fmt) => run(fmt, () => trainingApi.exportEnrollments(props.course.id, fmt));
const remind = () => ask({
  title: 'Nhắc học viên', message: 'Gửi thông báo nhắc đến tất cả học viên chưa hoàn thành?', okText: 'Gửi nhắc',
  run: () => run('remind', () => trainingApi.remind(props.course.id), (r) => `Đã gửi ${r.sent} thông báo`)
});
function editDue(row) {
  dueRow.value = row;
  due.value = row.due_date || null;
}
async function saveDue() {
  if (await run('due', () => trainingApi.updateEnrollment(dueRow.value.id, { due_date: due.value }), 'Đã đổi hạn')) {
    dueRow.value = null;
    changed();
  }
}
const cancel = (row) => ask({
  title: 'Hủy ghi danh', message: `Hủy ghi danh của ${row.full_name}?`, okText: 'Hủy ghi danh', danger: true,
  run: async () => {
    const ok = await run('cancel', () => trainingApi.cancelEnrollment(row.id), 'Đã hủy ghi danh');
    if (ok) changed();
    return ok;
  }
});
async function sync(row) {
  if (await run('sync', () => trainingApi.hrmSync(row.id), 'Đã ghi vào hồ sơ nhân sự')) load(true);
}

onMounted(() => load());
</script>
