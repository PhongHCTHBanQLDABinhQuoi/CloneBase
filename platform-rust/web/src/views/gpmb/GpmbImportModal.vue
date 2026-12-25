<template>
  <BaseModal :open="open" title="Nhập hồ sơ từ Excel" width="900px" @close="close">
    <div v-if="error" class="error-banner im-banner" role="alert"><span>{{ error }}</span></div>
    <div class="im-row">
      <div class="field-group im-grow">
        <label for="gi-project">Dự án *</label>
        <NSelect v-model:value="projectId" :options="projectOptions" filterable placeholder="Chọn dự án" :input-props="{ id: 'gi-project' }" />
      </div>
      <div class="field-group im-grow">
        <label for="gi-file">Tệp Excel (.xlsx, tối đa 1,4 MB)</label>
        <input id="gi-file" :key="inputKey" type="file" accept=".xlsx" @change="pick" />
      </div>
    </div>
    <p class="faint im-note">
      <BaseButton variant="ghost" size="sm" @click="template"><AppIcon name="table" :size="14" /><span>Tải tệp mẫu</span></BaseButton>
      Tệp chứa thông tin cá nhân người dân: chỉ tải lên hệ thống này, không gửi qua kênh khác.
    </p>

    <template v-if="preview">
      <div class="im-counts">
        <StatusChip tone="accent">{{ preview.counts.total }} dòng</StatusChip>
        <StatusChip tone="done">{{ preview.counts.ok }} hợp lệ</StatusChip>
        <StatusChip tone="review">{{ preview.counts.duplicate }} trùng tờ, thửa</StatusChip>
        <StatusChip tone="danger">{{ preview.counts.error }} lỗi</StatusChip>
      </div>
      <p class="faint im-note">
        Đã nhận cột: {{ preview.mapped.map((m) => m.label).join('; ') }}.
        <template v-if="preview.missing.length"> Không có: {{ preview.missing.join('; ') }}.</template>
      </p>
      <DataTable :columns="columns" :rows="preview.rows" row-key="row" :clickable="false">
        <template #cell-owners="{ row }">{{ row.data.owners.map((o) => o.full_name).join('; ') || '—' }}</template>
        <template #cell-parcel="{ row }"><span class="tabular">{{ row.data.map_sheet || '?' }} / {{ row.data.parcel_no || '?' }}</span></template>
        <template #cell-code="{ row }">{{ row.data.code || 'Tự sinh' }}</template>
        <template #cell-note="{ row }">
          <div v-for="(m, i) in row.errors" :key="`e${i}`" class="im-err">{{ m }}</div>
          <div v-if="row.duplicate" class="im-warn">Trùng tờ, thửa với {{ row.duplicate === 'db' ? 'hồ sơ ' : '' }}{{ row.dup_with }}</div>
          <div v-for="(m, i) in row.warnings" :key="`w${i}`" class="faint">{{ m }}</div>
          <span v-if="!row.errors.length && !row.duplicate && !row.warnings.length" class="faint">Hợp lệ</span>
        </template>
      </DataTable>
      <NCheckbox v-if="preview.counts.duplicate" v-model:checked="includeDup" class="im-dup">Nhập cả các dòng trùng tờ, thửa</NCheckbox>
    </template>

    <template #footer>
      <BaseButton variant="ghost" @click="close">Hủy</BaseButton>
      <BaseButton variant="secondary" :disabled="!projectId || !fileB64" :loading="checking" @click="check">Kiểm tra tệp</BaseButton>
      <BaseButton :disabled="!importable" :loading="saving" @click="commit">Nhập {{ importable || '' }} hồ sơ</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
// Nhập Excel: POST /api/gpmb/import/preview rồi /commit. Nội dung tệp chỉ giữ trong bộ nhớ, xóa khi đóng.
import { computed, ref, watch } from 'vue';
import { NCheckbox, NSelect } from 'naive-ui';
import { gpmbApi } from '@/api/gpmb';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { errText } from './gpmbShared';

const MAX_BYTES = 1.4 * 1024 * 1024; // máy chủ nhận thân yêu cầu mặc định 2 MB (base64)

const props = defineProps({
  open: { type: Boolean, default: false },
  meta: { type: Object, default: null },
  presetProjectId: { type: Number, default: null }
});
const emit = defineEmits(['close', 'imported']);
const toast = useToastStore();

const projectId = ref(null);
const fileB64 = ref('');
const inputKey = ref(0);
const preview = ref(null);
const includeDup = ref(false);
const checking = ref(false);
const saving = ref(false);
const error = ref('');

const projectOptions = computed(() => ((props.meta && props.meta.projects) || []).map((p) => ({ label: p.label, value: p.id })));
const importable = computed(() => (preview.value ? preview.value.counts.ok + (includeDup.value ? preview.value.counts.duplicate : 0) : 0));
const columns = [
  { key: 'row', label: 'Dòng', width: '60px', sortable: false },
  { key: 'code', label: 'Mã hồ sơ', width: '120px', sortable: false },
  { key: 'owners', label: 'Chủ sử dụng', sortable: false },
  { key: 'parcel', label: 'Tờ / thửa', width: '100px', sortable: false },
  { key: 'note', label: 'Kết quả kiểm tra', sortable: false }
];

function reset() {
  fileB64.value = '';
  preview.value = null;
  includeDup.value = false;
  error.value = '';
  inputKey.value += 1;
}
watch(() => props.open, (v) => {
  reset();
  if (v) projectId.value = props.presetProjectId || (projectOptions.value.length === 1 ? projectOptions.value[0].value : null);
});
watch(projectId, () => { preview.value = null; });

function pick(ev) {
  const f = ev.target.files && ev.target.files[0];
  fileB64.value = '';
  preview.value = null;
  error.value = '';
  if (!f) return;
  if (f.size > MAX_BYTES) {
    error.value = 'Tệp lớn hơn 1,4 MB. Hãy chia danh sách thành nhiều tệp.';
    return;
  }
  const r = new FileReader();
  r.onload = () => { fileB64.value = String(r.result || ''); };
  r.onerror = () => { error.value = 'Không đọc được tệp'; };
  r.readAsDataURL(f);
}

function body() {
  return { project_id: projectId.value, file_b64: fileB64.value };
}

async function check() {
  checking.value = true;
  error.value = '';
  try {
    preview.value = await gpmbApi.importPreview(body());
  } catch (e) {
    preview.value = null;
    error.value = errText(e, 'Không đọc được tệp');
  } finally {
    checking.value = false;
  }
}

async function commit() {
  saving.value = true;
  error.value = '';
  try {
    const res = await gpmbApi.importCommit({ ...body(), include_duplicates: includeDup.value });
    toast.push(`Đã nhập ${res.created} hồ sơ, bỏ qua ${res.skipped} dòng`, 'ok', 4500);
    emit('imported');
    close();
  } catch (e) {
    error.value = errText(e, 'Không nhập được');
  } finally {
    saving.value = false;
  }
}

async function template() {
  try {
    await gpmbApi.importTemplate();
  } catch (e) {
    toast.push(errText(e), 'danger', 4500);
  }
}

function close() {
  if (saving.value) return;
  emit('close');
}
</script>

<style scoped>
.im-banner {
  margin-bottom: 12px;
}
.im-row {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}
.im-grow {
  flex: 1 1 260px;
  min-width: 0;
}
.im-note {
  font-size: 12.5px;
  margin: 0 0 12px;
}
.im-counts {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.im-err {
  color: var(--danger);
}
.im-warn {
  color: var(--warn);
}
.im-dup {
  margin-top: 10px;
}
</style>
