<template>
  <div>
    <EmptyState
      v-if="!canManage"
      icon="shield"
      title="Chỉ cán bộ bồi thường được nhập hồ sơ"
      description="Nhập từ Excel cần quyền cập nhật hồ sơ bồi thường (gpmb.manage), kể cả tài khoản quản trị cũng phải được cấp riêng."
    />
    <template v-else>
      <BaseCard class="im-card">
        <div class="im-row">
          <div class="field-group im-grow">
            <label for="gi-project">Dự án *</label>
            <NSelect v-model:value="projectId" :options="projectOptions" filterable placeholder="Chọn dự án" :input-props="{ id: 'gi-project' }" />
          </div>
          <div class="field-group im-grow">
            <label for="gi-file">Tệp Excel (.xlsx, tối đa 3,5 MB)</label>
            <input id="gi-file" :key="inputKey" type="file" accept=".xlsx" @change="pick" />
          </div>
        </div>
        <p class="im-hint">
          <strong>Cột bắt buộc: Chủ sử dụng, Số tờ, Số thửa.</strong> Nhiều người trong một ô cách nhau dấu chấm phẩy. Mã hồ sơ để trống sẽ tự sinh.
        </p>
        <p class="faint im-note">Tệp chứa thông tin cá nhân người dân: chỉ tải lên hệ thống này, không gửi qua kênh khác.</p>
        <div class="im-acts">
          <BaseButton variant="secondary" size="sm" @click="template"><AppIcon name="table" :size="14" /><span>Tải tệp mẫu</span></BaseButton>
          <BaseButton size="sm" :disabled="!projectId || !fileB64" :loading="checking" @click="check">Kiểm tra tệp</BaseButton>
        </div>
      </BaseCard>

      <div v-if="error" class="error-banner" role="alert"><span>{{ error }}</span></div>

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
        <div class="im-foot">
          <NCheckbox v-if="preview.counts.duplicate" v-model:checked="includeDup">Nhập cả các dòng trùng tờ, thửa</NCheckbox>
          <BaseButton class="im-go" :disabled="!importable" :loading="saving" @click="asking = true">Nhập {{ importable || '' }} hồ sơ</BaseButton>
        </div>
      </template>

      <ConfirmModal
        :open="asking"
        title="Nhập hồ sơ"
        :message="`Nhập ${importable} hồ sơ vào dự án đã chọn? Các dòng lỗi${includeDup ? '' : ', dòng trùng tờ, thửa'} sẽ bị bỏ qua.`"
        ok-text="Nhập"
        :loading="saving"
        @close="asking = false"
        @confirm="commit"
      />
    </template>
  </div>
</template>

<script setup>
// Nhập Excel: POST /api/gpmb/import/preview rồi /commit. Nội dung tệp chỉ giữ trong bộ nhớ, mất khi rời tab.
// Bảng xem trước chỉ hiện họ tên; không hiện CCCD, điện thoại đọc từ tệp.
import { computed, ref, watch } from 'vue';
import { NCheckbox, NSelect } from 'naive-ui';
import { gpmbApi } from '@/api/gpmb';
import { useToastStore } from '@/stores/toast';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import DataTable from '@/components/ui/DataTable.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { errText } from './gpmbShared';

const MAX_BYTES = 3.5 * 1024 * 1024; // máy chủ nhận thân yêu cầu tối đa 5 MB (base64)

const props = defineProps({
  meta: { type: Object, default: null },
  presetProjectId: { type: Number, default: null }
});
const emit = defineEmits(['imported']);
const toast = useToastStore();

const canManage = computed(() => !!(props.meta && props.meta.perms && props.meta.perms.manage));
const projectOptions = computed(() => ((props.meta && props.meta.projects) || []).map((p) => ({ label: p.label, value: p.id })));

const projectId = ref(props.presetProjectId || (projectOptions.value.length === 1 ? projectOptions.value[0].value : null));
const fileB64 = ref('');
const inputKey = ref(0);
const preview = ref(null);
const includeDup = ref(false);
const checking = ref(false);
const saving = ref(false);
const asking = ref(false);
const error = ref('');
let seq = 0; // đổi dự án/tệp khi đang kiểm tra thì bỏ kết quả cũ

const importable = computed(() => (preview.value ? preview.value.counts.ok + (includeDup.value ? preview.value.counts.duplicate : 0) : 0));
const columns = [
  { key: 'row', label: 'Dòng', width: '60px', sortable: false },
  { key: 'code', label: 'Mã hồ sơ', width: '120px', sortable: false },
  { key: 'owners', label: 'Chủ sử dụng', sortable: false },
  { key: 'parcel', label: 'Tờ / thửa', width: '100px', sortable: false },
  { key: 'note', label: 'Kết quả kiểm tra', sortable: false }
];

function clearPreview() {
  seq += 1;
  preview.value = null;
  includeDup.value = false;
  asking.value = false;
}
watch(projectId, clearPreview);

function pick(ev) {
  const f = ev.target.files && ev.target.files[0];
  fileB64.value = '';
  clearPreview();
  error.value = '';
  if (!f) return;
  if (f.size > MAX_BYTES) {
    error.value = 'Tệp lớn hơn 3,5 MB. Hãy chia danh sách thành nhiều tệp.';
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
  const s = ++seq;
  checking.value = true;
  error.value = '';
  try {
    const res = await gpmbApi.importPreview(body());
    if (s === seq) preview.value = res;
  } catch (e) {
    if (s !== seq) return;
    preview.value = null;
    error.value = errText(e, 'Không đọc được tệp');
  } finally {
    checking.value = false;
  }
}

async function commit() {
  if (saving.value) return;
  saving.value = true;
  error.value = '';
  const pid = projectId.value;
  try {
    const res = await gpmbApi.importCommit({ ...body(), include_duplicates: includeDup.value });
    toast.push(`Đã nhập ${res.created} hồ sơ, bỏ qua ${res.skipped} dòng`, 'ok', 4500);
    fileB64.value = '';
    inputKey.value += 1;
    clearPreview();
    emit('imported', pid);
  } catch (e) {
    asking.value = false;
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
</script>

<style scoped>
.im-card {
  margin-bottom: 14px;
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
.im-hint {
  font-size: 13px;
  margin: 12px 0 4px;
  color: var(--ink);
}
.im-note {
  font-size: 12.5px;
  margin: 0 0 12px;
}
.im-acts,
.im-counts {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 4px;
}
.im-foot {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 12px;
}
.im-go {
  margin-left: auto;
}
.im-err {
  color: var(--danger);
}
.im-warn {
  color: var(--warn);
}
</style>
