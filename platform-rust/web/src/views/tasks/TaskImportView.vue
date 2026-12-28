<template>
  
    <PageHeader title="Nhập công việc từ Excel" subtitle="Tải tệp mẫu, kiểm tra dữ liệu và nhập hàng loạt">
      <template #actions>
        <RouterLink to="/tasks"><BaseButton variant="ghost"><AppIcon name="arrowLeft" :size="14" /><span>Công việc</span></BaseButton></RouterLink>
        <BaseButton variant="secondary" @click="downloadTpl"><AppIcon name="download" :size="14" /><span>Tải mẫu Excel</span></BaseButton>
      </template>
    </PageHeader>

    <section class="imp-card">
      <div class="field-row">
        <div class="field-group">
          <label>Dự án đích (không bắt buộc)</label>
          <NSelect v-model:value="projectId" :options="projects.map((p) => ({ value: p.id, label: p.name }))" clearable filterable />
        </div>
        <div class="field-group">
          <label>Chọn tệp .xlsx (≤ 3 MB)</label>
          <input type="file" accept=".xlsx" @change="onPickFile" />
        </div>
      </div>
      <div class="field-group">
        <label>Hoặc dán dữ liệu bảng từ Excel</label>
        <NInput v-model:value="pasteText" type="textarea" :rows="4" placeholder="Dán các dòng tab-separated..." />
      </div>
      <BaseButton variant="primary" :loading="checking" @click="doPreview">Kiểm tra dữ liệu</BaseButton>
    </section>

    <section v-if="preview" class="imp-card" style="margin-top: 16px">
      <div class="imp-sum">
        <span>Tổng: <b>{{ preview.total }}</b></span>
        <span style="color: var(--ok)">Hợp lệ: <b>{{ preview.valid }}</b></span>
        <span style="color: var(--danger)">Lỗi: <b>{{ preview.invalid }}</b></span>
        <BaseButton variant="primary" :disabled="!preview.valid" :loading="importing" style="margin-left: auto" @click="doCommit">
          Nhập {{ preview.valid }} dòng hợp lệ
        </BaseButton>
      </div>
      <div v-if="preview.columns?.length" class="faint" style="margin-bottom: 10px">
        Cột nhận diện: <b>{{ preview.columns.filter((c) => c.key).map((c) => c.label).join(', ') || '—' }}</b>
        <template v-if="preview.columns.some((c) => !c.key && c.header)"> · Bỏ qua: {{ preview.columns.filter((c) => !c.key && c.header).map((c) => c.header).join(', ') }}</template>
      </div>
      <DataTable :columns="cols" :rows="preview.rows || []" :clickable="false">
        <template #cell-priority="{ row }">{{ TASK_PRIORITY[row.priority]?.label || row.priority }}</template>
        <template #cell-due_date="{ row }">{{ row.due_date ? fmtDateTime(row.due_date) : '—' }}</template>
        <template #cell-assignee_id="{ row }">{{ row.assignee_name || (row.assignee_id ? dir.userName(Number(row.assignee_id)) : '—') }}</template>
        <template #cell-warnings="{ row }">
          <span v-if="row.warnings?.length" style="color: var(--warn)">{{ row.warnings.join('; ') }}</span>
          <span v-else class="faint">—</span>
        </template>
        <template #cell-errors="{ row }">
          <span v-if="row.errors?.length" style="color: var(--danger)">{{ row.errors.join('; ') }}</span>
          <StatusChip v-else tone="done">OK</StatusChip>
        </template>
      </DataTable>
    </section>
  
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { NInput, NSelect } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { fileToBase64, fmtDateTime } from '@/utils/format';
import { TASK_PRIORITY } from './tasksShared';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';

const dir = useDirectoryStore();
const toast = useToastStore();
const projects = ref([]);
const projectId = ref(null);
const pasteText = ref('');
const b64 = ref('');
const preview = ref(null);
const checking = ref(false);
const importing = ref(false);

const cols = [
  { key: 'line', label: 'Dòng', width: 65 },
  { key: 'title', label: 'Tên việc', minWidth: 200 },
  { key: 'parent', label: 'Việc cha', width: 130 },
  { key: 'assignee_id', label: 'Chủ trì', width: 140 },
  { key: 'due_date', label: 'Hạn', width: 115 },
  { key: 'priority', label: 'Ưu tiên', width: 95 },
  { key: 'warnings', label: 'Cảnh báo', minWidth: 140, sortable: false },
  { key: 'errors', label: 'Kiểm tra', minWidth: 160, sortable: false }
];

async function downloadTpl() { try { await tasksApi.importTemplate(projectId.value || ''); } catch (e) { toast.push(e.message, 'error'); } }
async function onPickFile(e) {
  const f = e.target.files?.[0];
  if (!f) return;
  if (f.size > 3 * 1024 * 1024) { toast.push('Tệp vượt quá 3 MB.', 'error'); return; }
  b64.value = await fileToBase64(f);
}
async function doPreview() {
  if (!b64.value && !pasteText.value.trim()) { toast.push('Vui lòng chọn tệp .xlsx hoặc dán bảng.', 'warning'); return; }
  checking.value = true;
  try {
    preview.value = await tasksApi.importPreview({
      xlsx_base64: b64.value || undefined,
      text: !b64.value ? pasteText.value : undefined,
      project_id: projectId.value || undefined
    });
  } catch (e) { toast.push(e.message, 'error'); }
  finally { checking.value = false; }
}
async function doCommit() {
  importing.value = true;
  try {
    const r = await tasksApi.importCommit({
      xlsx_base64: b64.value || undefined,
      text: !b64.value ? pasteText.value : undefined,
      project_id: projectId.value || undefined,
      skip_errors: true
    });
    toast.push(`Đã nhập ${r?.created || 0} công việc (bỏ qua ${r?.skipped || 0}).`, 'success');
    preview.value = null;
  } catch (e) { toast.push(e.message, 'error'); }
  finally { importing.value = false; }
}
onMounted(async () => {
  dir.load();
  try { const r = await tasksApi.projects({ status: 'active' }); projects.value = Array.isArray(r) ? r : []; } catch { /* ignore */ }
});
</script>

<style scoped>
.imp-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 18px 20px; }
.imp-sum { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; margin-bottom: 12px; font-size: 13.5px; }
</style>
