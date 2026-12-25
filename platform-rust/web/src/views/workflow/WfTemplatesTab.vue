<template>
  <FilterBar v-model="q" placeholder="Tìm quy trình...">
    <NSelect v-model:value="dept" :options="deptOptions" clearable placeholder="Phòng phụ trách" style="width: 200px" />
    <template v-if="meta.canManageTemplates">
      <BaseButton variant="secondary" size="sm" :loading="busy" @click="confirm = { type: 'seed' }">Nạp bộ mẫu chuẩn</BaseButton>
      <BaseButton size="sm" @click="edit(null)"><AppIcon name="plus" :size="14" /><span>Tạo quy trình</span></BaseButton>
    </template>
  </FilterBar>

  <StateView :state="state" icon="workflow" title="" :message="state === 'error' ? error : 'Chưa có quy trình phù hợp.'" @retry="$emit('reload')">
    <DataTable :columns="COLS" :rows="rows" :selected-key="detail?.id ?? null" @row-click="(r) => (detailId = r.id)">
      <template #cell-name="{ row }">
        <div><span v-if="row.color" class="wt-dot" :style="{ background: row.color }" /><b>{{ row.name }}</b> <StatusChip v-if="!row.is_active" tone="cancelled">Ngừng sử dụng</StatusChip></div>
        <div class="faint">{{ row.code }} · {{ row.steps?.length || 0 }} bước · {{ row.field_count }} trường<span v-if="row.department_name"> · {{ row.department_name }}</span></div>
      </template>
      <template #cell-overdue_count="{ row }"><span :class="{ 'wt-late': row.overdue_count }">{{ row.overdue_count }}</span></template>
      <template #cell-_actions="{ row }">
        <BaseButton v-if="row.can_create" size="sm" variant="secondary" @click="$emit('create', row.id)">Tạo phiếu</BaseButton>
      </template>
    </DataTable>
  </StateView>

  <DetailDrawer :open="!!detail" :width="640" :title="detail?.name || ''" @close="detailId = null">
    <template v-if="detail">
      <p class="pre">{{ detail.description }}</p>
      <dl class="wt-kv">
        <dt>Mã phiếu</dt><dd class="mono">{{ detail.code }}</dd>
        <dt>Phòng phụ trách</dt><dd>{{ detail.department_name || '—' }}</dd>
        <dt>Quản lý quy trình</dt><dd>{{ (detail.managers || []).map((x) => dir.userName(x)).join(', ') || '—' }}</dd>
        <dt>Chuyển tiếp tới</dt><dd>{{ (detail.forwards_info || []).map((x) => x.name).join(', ') || '—' }}</dd>
        <dt>Lý do thất bại</dt><dd>{{ (detail.fail_reasons || []).join('; ') || '—' }}</dd>
      </dl>
      <h4>Các bước</h4>
      <div v-for="s in detail.steps" :key="s.id" class="wt-step">
        <b>{{ s.step_no }}. {{ s.name }}</b>
        <span class="faint">{{ meta.assigneeTypes?.[s.assignee_type] }}<template v-if="s.assignee_type === 'user'">: {{ dir.userName(s.assignee_user_id) }}</template><template v-if="s.assignee_type === 'department'">: {{ dir.deptName(s.assignee_dept_id) }}</template><template v-if="s.duration_days"> · {{ s.duration_days }} ngày</template><template v-if="s.is_final"> · kết thúc</template></span>
        <div v-if="s.description" class="faint">{{ s.description }}</div>
      </div>
    </template>
    <template v-if="detail" #footer>
      <BaseButton v-if="detail.can_create" size="sm" @click="$emit('create', detail.id)">Tạo phiếu</BaseButton>
      <BaseButton size="sm" variant="secondary" @click="$emit('jobs', detail.id)">Xem phiếu</BaseButton>
      <BaseButton size="sm" variant="secondary" @click="$emit('board', detail.id)">Bảng theo bước</BaseButton>
      <BaseButton size="sm" variant="secondary" @click="printTpl = detail">Mẫu in</BaseButton>
      <BaseButton v-if="detail.can_import" size="sm" variant="secondary" @click="importTpl = detail">Nhập từ tệp</BaseButton>
      <template v-if="detail.can_manage_jobs">
        <BaseButton size="sm" variant="secondary" @click="openArchive">Lưu trữ hàng loạt</BaseButton>
        <BaseButton v-if="detail.options?.auto_archive_days" size="sm" variant="secondary" @click="confirm = { type: 'auto', t: detail }">Chạy tự lưu trữ</BaseButton>
      </template>
      <template v-if="meta.canManageTemplates">
        <BaseButton size="sm" variant="secondary" @click="edit(detail)">Thiết kế</BaseButton>
        <BaseButton size="sm" variant="secondary" @click="cloneTpl(detail)">Nhân bản</BaseButton>
        <BaseButton size="sm" variant="warn" :loading="busy" @click="toggle(detail)">{{ detail.is_active ? 'Ngừng sử dụng' : 'Kích hoạt' }}</BaseButton>
        <BaseButton size="sm" variant="danger" @click="confirm = { type: 'remove', t: detail }">Xóa</BaseButton>
      </template>
    </template>
  </DetailDrawer>

  <WfTemplateEditor :open="editorOpen" :template="editing" :is-clone="isClone" :templates="templates" :meta="meta" @close="editorOpen = false" @saved="editorOpen = false; $emit('reload')" />
  <WfPrintModal :template="printTpl" :can-manage="!!meta.canManageTemplates" @close="printTpl = null" />
  <WfImportModal :template="importTpl" @close="importTpl = null" @done="$emit('reload')" />

  <ConfirmModal :open="!!confirm" :title="CONFIRM[confirm?.type]?.title || ''" :message="CONFIRM[confirm?.type]?.message || ''" :danger="confirm?.type === 'remove'" :loading="busy" @close="confirm = null" @confirm="doConfirm" />

  <BaseModal :open="!!archive.t" title="Lưu trữ phiếu đã kết thúc" width="460px" @close="archive.t = null">
    <div class="field-group"><label>Kết thúc trước ngày *</label><NDatePicker v-model:formatted-value="archive.before" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
    <div class="field-group">
      <NCheckboxGroup v-model:value="archive.statuses">
        <NCheckbox value="done">Hoàn thành</NCheckbox><NCheckbox value="failed">Thất bại</NCheckbox><NCheckbox value="cancelled">Đã hủy</NCheckbox>
      </NCheckboxGroup>
    </div>
    <template #footer><BaseButton variant="ghost" @click="archive.t = null">Đóng</BaseButton><BaseButton :loading="busy" @click="doArchive">Lưu trữ</BaseButton></template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { NCheckbox, NCheckboxGroup, NDatePicker, NSelect } from 'naive-ui';
import { workflowApi } from '@/api/workflow';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { normText } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import WfTemplateEditor from './WfTemplateEditor.vue';
import WfPrintModal from './WfPrintModal.vue';
import WfImportModal from './WfImportModal.vue';

const props = defineProps({
  templates: { type: Array, default: () => [] },
  meta: { type: Object, default: () => ({}) },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' }
});
const emit = defineEmits(['reload', 'create', 'jobs', 'board']);
const dir = useDirectoryStore();
const toast = useToastStore();
const q = ref('');
const dept = ref(null);
const detailId = ref(null);
const busy = ref(false);
const editorOpen = ref(false);
const editing = ref(null);
const isClone = ref(false);
const printTpl = ref(null);
const importTpl = ref(null);
const confirm = ref(null);
const archive = reactive({ t: null, before: null, statuses: [] });

const CONFIRM = {
  seed: { title: 'Nạp bộ mẫu chuẩn', message: 'Tạo các quy trình mẫu còn thiếu (quy trình trùng tên được bỏ qua).' },
  remove: { title: 'Xóa quy trình', message: 'Chỉ xóa được quy trình chưa có phiếu. Tiếp tục?' },
  auto: { title: 'Chạy tự lưu trữ', message: 'Lưu trữ các phiếu đã kết thúc quá số ngày cấu hình.' }
};
const COLS = [
  { key: 'name', label: 'Quy trình', minWidth: 260 },
  { key: 'active_count', label: 'Đang chạy', width: 100, align: 'right' },
  { key: 'overdue_count', label: 'Quá hạn', width: 90, align: 'right' },
  { key: 'done_count', label: 'Hoàn thành', width: 110, align: 'right' },
  { key: 'failed_count', label: 'Thất bại', width: 90, align: 'right' },
  { key: 'my_count', label: 'Chờ tôi', width: 90, align: 'right' },
  { key: '_actions', label: '', width: 110 }
];
const detail = computed(() => props.templates.find((t) => t.id === detailId.value) || null);
const rows = computed(() => {
  const k = normText(q.value.trim());
  return props.templates
    .filter((t) => (!dept.value || t.department_id === dept.value) && (!k || normText(`${t.name} ${t.code} ${t.department_name || ''}`).includes(k)))
    .slice()
    .sort((a, b) => String(a.department_name || 'zzz').localeCompare(String(b.department_name || 'zzz'), 'vi') || String(a.name).localeCompare(String(b.name), 'vi'));
});
const deptOptions = computed(() => [...new Map(props.templates.filter((t) => t.department_id).map((t) => [t.department_id, { value: t.department_id, label: t.department_name }])).values()]);
const state = computed(() => (props.loading && !props.templates.length ? 'loading' : props.error ? 'error' : !rows.value.length ? 'empty' : 'ready'));

function edit(t) { isClone.value = false; editing.value = t; detailId.value = null; editorOpen.value = true; }
function cloneTpl(t) {
  isClone.value = true;
  editing.value = { ...t, id: null, name: `${t.name} (bản sao)`, code: '' };
  detailId.value = null;
  editorOpen.value = true;
}
async function act(fn) {
  busy.value = true;
  try { await fn(); emit('reload'); } catch (e) { toast.push(e.message, 'danger', 6000); } finally { busy.value = false; }
}
const toggle = (t) => act(async () => {
  await workflowApi.setTemplateStatus(t.id, !t.is_active);
  toast.push('Đã cập nhật trạng thái quy trình', 'ok');
});
function doConfirm() {
  const c = confirm.value;
  return act(async () => {
    if (c.type === 'seed') {
      const r = await workflowApi.seedBase();
      toast.push(`Tạo mới ${r.created.length}, bỏ qua ${r.skipped.length} quy trình`, 'ok', 5000);
    } else if (c.type === 'remove') {
      await workflowApi.removeTemplate(c.t.id);
      detailId.value = null;
      toast.push('Đã xóa quy trình', 'ok');
    } else {
      const r = await workflowApi.autoArchive(c.t.id);
      toast.push(`Đã lưu trữ ${r.count} phiếu`, 'ok');
    }
    confirm.value = null;
  });
}
function openArchive() { Object.assign(archive, { t: detail.value, before: null, statuses: ['done', 'failed', 'cancelled'] }); }
function doArchive() {
  if (!archive.before || !archive.statuses.length) return toast.push('Chọn ngày và trạng thái', 'warn');
  return act(async () => {
    const r = await workflowApi.archiveBulk(archive.t.id, { before: archive.before, statuses: archive.statuses });
    toast.push(`Đã lưu trữ ${r.count} phiếu`, 'ok');
    archive.t = null;
  });
}
</script>

<style scoped>
.wt-dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 6px; }
.wt-late { color: #be123c; font-weight: 700; }
.wt-kv { display: grid; grid-template-columns: 150px 1fr; gap: 6px 12px; font-size: 13.5px; }
.wt-kv dt { color: var(--ink-faint); }
.wt-kv dd { margin: 0; }
.wt-step { padding: 7px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
.wt-step span { margin-left: 8px; }
.pre { white-space: pre-wrap; }
</style>
