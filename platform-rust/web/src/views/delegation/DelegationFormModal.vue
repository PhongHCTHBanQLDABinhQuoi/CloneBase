<template>
  <BaseModal :open="open" :title="edit ? 'Sửa ủy quyền' : 'Tạo ủy quyền'" width="600px" @close="close">
    <p class="dl-intro">
      Người nhận ủy quyền sẽ xử lý thay bạn trong phạm vi đã chọn. Bạn vẫn có thể tự xử lý khi cần; lịch sử thao tác ghi rõ “thay mặt”. Ủy quyền không được chuyển tiếp cho người thứ ba.
    </p>
    <div v-if="canManage && !edit" class="field-group">
      <label>Người ủy quyền</label>
      <UserSelect v-model="form.principal_id" placeholder="Để trống nếu ủy quyền của chính bạn" />
      <span class="faint">Chọn người khác để tạo hộ; cả hai bên đều nhận thông báo.</span>
    </div>
    <p v-if="edit" class="faint dl-rule">
      {{ edit.principal_name }} ủy quyền cho {{ edit.delegate_name }}. Muốn đổi người thì hủy ủy quyền này rồi tạo mới.
    </p>
    <div v-else class="field-group">
      <label>Người nhận ủy quyền <span class="dl-req">*</span></label>
      <UserSelect v-model="form.delegate_id" :exclude-ids="[principalId]" placeholder="Chọn người xử lý thay..." />
    </div>
    <div class="field-group">
      <label>Phạm vi ủy quyền <span class="dl-req">*</span></label>
      <NCheckboxGroup v-model:value="form.scopes">
        <div class="dl-scopes">
          <NCheckbox v-for="s in scopeOptions" :key="s.value" :value="s.value" :label="s.label" />
        </div>
      </NCheckboxGroup>
    </div>
    <div v-if="form.scopes.includes('requests')" class="field-group">
      <label>Chỉ các loại đề xuất</label>
      <NSelect v-model:value="form.request_types" :options="typeOptions" multiple filterable clearable placeholder="Để trống: mọi loại đề xuất" />
    </div>
    <div v-if="form.scopes.includes('workflow')" class="field-group">
      <label>Chỉ các quy trình</label>
      <NSelect v-model:value="form.workflow_templates" :options="templateOptions" multiple filterable clearable placeholder="Để trống: mọi quy trình" />
    </div>
    <p v-if="catalogError" class="faint dl-rule" role="status">{{ catalogError }}</p>
    <NCheckbox v-model:checked="withTime" class="dl-withtime" @update:checked="resetDates">Chọn giờ cụ thể</NCheckbox>
    <div class="field-row">
      <div class="field-group">
        <label>Bắt đầu</label>
        <NDatePicker
          :key="`s-${withTime}`" v-model:formatted-value="form.start_at" :type="pickerType" :value-format="valueFormat"
          :format="showFormat" clearable placeholder="Ngay bây giờ" style="width: 100%" :disabled="edit?.state === 'active'"
        />
      </div>
      <div class="field-group">
        <label>Kết thúc <span class="dl-req">*</span></label>
        <NDatePicker
          :key="`e-${withTime}`" v-model:formatted-value="form.end_at" :type="pickerType" :value-format="valueFormat"
          :format="showFormat" clearable placeholder="Chọn thời điểm kết thúc" style="width: 100%"
        />
      </div>
    </div>
    <p class="faint dl-rule">
      Thời điểm bắt đầu đã qua sẽ được tính từ hiện tại. Mỗi lần ủy quyền tối đa 01 năm.
      <template v-if="!withTime">Tính từ 00:00 ngày bắt đầu đến hết ngày kết thúc.</template>
    </p>
    <div class="field-group">
      <label>Lý do / ghi chú</label>
      <NInput v-model:value="form.note" type="textarea" :rows="3" :maxlength="2000" show-count placeholder="VD: đi công tác, nghỉ phép..." />
    </div>
    <div v-if="error" class="error-banner" role="alert">{{ error }}</div>

    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="close">Hủy</BaseButton>
      <BaseButton :loading="saving" @click="submit">{{ edit ? 'Lưu thay đổi' : 'Xác nhận ủy quyền' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NCheckboxGroup, NDatePicker, NInput, NSelect } from 'naive-ui';
import { requestsApi } from '@/api/requests';
import { workflowApi } from '@/api/workflow';
import { delegationApi } from '@/api/delegation';
import { useAuthStore } from '@/stores/auth';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  canManage: { type: Boolean, default: false },
  scopeOptions: { type: Array, default: () => [] },
  // Bản ghi đang sửa (null: tạo mới) và thời gian điền sẵn khi tạo từ gợi ý đơn nghỉ
  edit: { type: Object, default: null },
  preset: { type: Object, default: null }
});
const emit = defineEmits(['close', 'saved']);
const auth = useAuthStore();

const form = reactive({ principal_id: null, delegate_id: null, scopes: [], start_at: null, end_at: null, note: '', request_types: [], workflow_templates: [] });
const typeOptions = ref([]);
const templateOptions = ref([]);
const catalogError = ref('');
let catalogLoaded = false;

async function loadCatalog() {
  if (catalogLoaded) return;
  catalogError.value = '';
  try {
    const [types, tpls] = await Promise.all([requestsApi.types(), workflowApi.templates()]);
    typeOptions.value = (Array.isArray(types) ? types : types?.types || []).map((t) => ({ value: t.id, label: t.name }));
    templateOptions.value = (Array.isArray(tpls) ? tpls : tpls?.templates || []).map((t) => ({ value: t.id, label: t.name }));
    catalogLoaded = true;
  } catch (e) {
    catalogError.value = `Không tải được danh mục loại việc (${e.message}). Ủy quyền vẫn tạo được cho toàn phân hệ.`;
  }
}
const withTime = ref(false);
const saving = ref(false);
const error = ref('');

const principalId = computed(() => (props.canManage && form.principal_id) || auth.user?.id);
const pickerType = computed(() => (withTime.value ? 'datetime' : 'date'));
const valueFormat = computed(() => (withTime.value ? 'yyyy-MM-dd HH:mm' : 'yyyy-MM-dd'));
const showFormat = computed(() => (withTime.value ? 'dd/MM/yyyy HH:mm' : 'dd/MM/yyyy'));

function resetDates() {
  form.start_at = null;
  form.end_at = null;
}

function pad2(n) { return String(n).padStart(2, '0'); }
function fmtLocalDt(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
function defaultWindow() {
  const now = new Date();
  const tmr = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 17, 30, 0);
  return { start: fmtLocalDt(now), end: fmtLocalDt(tmr) };
}

watch(() => props.open, (isOpen) => {
  if (!isOpen) return;
  loadCatalog();
  const { start, end } = defaultWindow();
  const d = props.edit;
  withTime.value = !props.preset;
  Object.assign(form, {
    principal_id: null,
    delegate_id: d ? d.delegate_id : null,
    scopes: d ? [...d.scopes] : props.scopeOptions.map((s) => s.value),
    start_at: d ? d.start_at.slice(0, 16) : props.preset?.from || start,
    end_at: d ? d.end_at.slice(0, 16) : props.preset?.to || end,
    note: d ? d.note || '' : props.preset?.note || '',
    request_types: [...(d?.limits?.request_types || [])],
    workflow_templates: [...(d?.limits?.workflow_templates || [])]
  });
  error.value = '';
}, { immediate: true });
// Mở bằng ?new=1 thì danh mục phạm vi có thể về sau hộp thoại
watch(() => props.scopeOptions, (opts) => {
  if (props.open && !form.scopes.length) form.scopes = opts.map((s) => s.value);
});

function close() {
  if (!saving.value) emit('close');
}

async function submit() {
  error.value = '';
  if (!props.edit && !form.delegate_id) error.value = 'Vui lòng chọn người nhận ủy quyền.';
  else if (form.delegate_id === principalId.value) error.value = 'Không thể ủy quyền cho chính mình.';
  else if (!form.scopes.length) error.value = 'Cần chọn ít nhất một phạm vi ủy quyền.';
  else if (!form.end_at) error.value = 'Vui lòng chọn thời điểm kết thúc.';
  else if (form.start_at && (withTime.value ? form.end_at <= form.start_at : form.end_at < form.start_at)) {
    error.value = 'Thời điểm kết thúc phải sau thời điểm bắt đầu.';
  }
  if (error.value) return;

  saving.value = true;
  try {
    const limits = { request_types: form.request_types, workflow_templates: form.workflow_templates };
    if (props.edit) {
      await delegationApi.update(props.edit.id, {
        scopes: form.scopes, start_at: form.start_at || undefined, end_at: form.end_at, note: form.note.trim(), limits
      });
      emit('saved', { edited: true });
      return;
    }
    const res = await delegationApi.create({
      limits,
      principal_id: props.canManage && form.principal_id ? form.principal_id : undefined,
      delegate_id: form.delegate_id,
      scopes: form.scopes,
      start_at: form.start_at || undefined,
      end_at: form.end_at,
      note: form.note.trim() || undefined
    });
    emit('saved', res);
  } catch (e) {
    // Gồm cả 409: trùng hoặc ủy quyền vòng tròn
    error.value = e.message || 'Không tạo được ủy quyền.';
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.dl-req { color: var(--danger); }
.dl-scopes { display: flex; flex-wrap: wrap; gap: 8px 18px; }
.dl-withtime { margin-bottom: 10px; }
.dl-rule { margin: -6px 0 14px; }
.dl-intro { margin: 0 0 14px; padding: 10px 12px; border-radius: var(--r-sm); background: var(--info-soft); border-left: 3px solid var(--info); color: var(--ink-soft); font-size: 13px; line-height: 1.5; }
</style>
