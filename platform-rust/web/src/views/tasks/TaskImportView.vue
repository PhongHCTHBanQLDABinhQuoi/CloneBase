<template>
  <AppShell>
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
      <DataTable :columns="cols" :rows="preview.rows || []" :clickable="false">
        <template #cell-errors="{ row }">
          <span v-if="row.errors?.length" style="color: var(--danger)">{{ row.errors.join('; ') }}</span>
          <StatusChip v-else tone="done">OK</StatusChip>
        </template>
      </DataTable>
    </section>
  </AppShell>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { NInput, NSelect } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
import { useToastStore } from '@/stores/toast';
import { fileToBase64 } from '@/utils/format';
import AppShell from '@/components/layout/AppShell.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';

const toast = useToastStore();
const projects = ref([]);
const projectId = ref(null);
const pasteText = ref('');
const b64 = ref('');
const preview = ref(null);
const checking = ref(false);
const importing = ref(false);

const cols = [
  { key: 'line', label: 'Dòng', width: 70 },
  { key: 'title', label: 'Tên việc', minWidth: 220 },
  { key: 'due_date', label: 'Hạn', width: 120 },
  { key: 'priority', label: 'Ưu tiên', width: 100 },
  { key: 'errors', label: 'Kiểm tra', minWidth: 180, sortable: false }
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
  try { const r = await tasksApi.projects({ status: 'active' }); projects.value = Array.isArray(r) ? r : []; } catch { /* ignore */ }
});
</script>

<style scoped>
.imp-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 18px 20px; }
.imp-sum { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; margin-bottom: 12px; font-size: 13.5px; }
</style>
