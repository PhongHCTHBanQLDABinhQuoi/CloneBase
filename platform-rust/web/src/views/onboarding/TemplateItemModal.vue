<template>
  <BaseModal :open="open" :title="item ? 'Sửa đầu mục mẫu' : 'Thêm đầu mục mẫu'" width="640px" @close="close">
    <div class="field-group"><label>Loại đầu mục *</label><NSelect v-model:value="form.item_kind" :options="toOptions(meta.item_kinds)" /></div>
    <div class="field-group"><label>Nội dung đầu mục *</label><NInput v-model:value="form.title" :maxlength="400" /></div>
    <div class="field-group"><label>Hướng dẫn thực hiện</label><NInput v-model:value="form.description" type="textarea" :rows="2" /></div>
    <template v-if="!isSelf">
      <div class="field-group"><label>Người phụ trách *</label><NSelect v-model:value="form.owner_type" :options="toOptions(meta.owner_types)" /></div>
      <div v-if="form.owner_type === 'role'" class="field-group">
        <label>Vai trò *</label>
        <NSelect v-model:value="form.owner_role" filterable :options="(meta.roles || []).map((r) => ({ value: r.code, label: r.name }))" />
      </div>
      <div v-if="form.owner_type === 'user'" class="field-group"><label>Người cụ thể *</label><UserSelect v-model="form.owner_user_id" /></div>
    </template>
    <div class="field-group">
      <label>Hạn (số ngày làm việc sau ngày bắt đầu)</label>
      <NInputNumber v-model:value="form.due_days" :min="0" :max="365" :precision="0" />
    </div>
    <NCheckbox v-if="!isSelf" v-model:checked="form.require_approval">Người khởi tạo duyệt kết quả công việc trước khi hoàn thành</NCheckbox>
    <div v-if="form.item_kind === 'read_ack'" class="field-group">
      <label>Đường dẫn tài liệu cần đọc</label>
      <NInput v-model:value="form.doc_url" placeholder="http(s)://... hoặc /trang-noi-bo" />
      <span class="faint">Có thể đính kèm tệp sau khi lưu (nút Tài liệu).</span>
    </div>
    <div v-if="form.item_kind === 'read_ack' && courses.length" class="field-group">
      <label>Gắn khóa học, quy chế (phải hoàn thành mới xác nhận được)</label>
      <NSelect v-model:value="form.course_id" :options="courses" clearable filterable placeholder="Không gắn" />
    </div>
    <div v-if="form.item_kind === 'form'" class="field-group">
      <label>Thông tin người mới cần khai báo</label>
      <NCheckboxGroup v-model:value="form.form_fields">
        <div class="ob-checks">
          <NCheckbox v-for="f in fieldOptions" :key="f.value" :value="f.value" :label="f.label" />
        </div>
      </NCheckboxGroup>
    </div>
    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="close">Hủy</BaseButton>
      <BaseButton :loading="saving" @click="submit">Lưu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NCheckboxGroup, NInput, NInputNumber, NSelect } from 'naive-ui';
import { onboardingApi } from '@/api/onboarding';
import { trainingApi } from '@/api/training';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { FIELD_LABELS, SELF_KINDS, toOptions } from './onboardingShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  meta: { type: Object, required: true },
  templateId: { type: Number, required: true },
  item: { type: Object, default: null }
});
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();
const saving = ref(false);
const form = reactive({});
const courses = ref([]);
// Người không xem được Đào tạo thì không có ô chọn khóa.
trainingApi.courses({})
  .then((r) => { courses.value = (Array.isArray(r) ? r : []).filter((c) => c.status === 'published').map((c) => ({ value: c.id, label: c.title })); })
  .catch(() => {});

const isSelf = computed(() => SELF_KINDS.includes(form.item_kind));
const fieldOptions = computed(() => (props.meta.profile_fields?.length
  ? props.meta.profile_fields.map((f) => ({ value: f.key, label: f.label }))
  : (props.meta.default_form_fields || []).map((k) => ({ value: k, label: FIELD_LABELS[k] || k }))));

watch(() => props.open, (v) => {
  if (!v) return;
  const it = props.item;
  Object.assign(form, {
    item_kind: it?.item_kind || 'task',
    title: it?.title || '',
    description: it?.description || '',
    owner_type: it?.owner_type || 'role',
    owner_role: it?.owner_role || null,
    owner_user_id: it?.owner_user_id || null,
    due_days: it?.due_days || 0,
    require_approval: !!it?.require_approval,
    doc_url: it?.doc_url || '',
    course_id: it?.course_id || null,
    form_fields: it?.form_fields?.length ? [...it.form_fields] : [...(props.meta.default_form_fields || [])]
  });
}, { immediate: true });

function close() { if (!saving.value) emit('close'); }
async function submit() {
  if (!form.title.trim()) return toast.push('Vui lòng nhập nội dung đầu mục', 'warn');
  if (!isSelf.value && form.owner_type === 'role' && !form.owner_role) return toast.push('Vui lòng chọn vai trò phụ trách', 'warn');
  if (!isSelf.value && form.owner_type === 'user' && !form.owner_user_id) return toast.push('Vui lòng chọn người phụ trách', 'warn');
  const url = form.doc_url.trim();
  if (form.item_kind === 'read_ack' && url && !/^(https?:\/\/|\/(?![/\\]))/i.test(url)) return toast.push('Đường dẫn phải bắt đầu bằng http(s):// hoặc /', 'warn');
  const body = {
    item_kind: form.item_kind,
    title: form.title.trim(),
    description: form.description.trim(),
    owner_type: isSelf.value ? 'employee' : form.owner_type,
    owner_role: !isSelf.value && form.owner_type === 'role' ? form.owner_role : null,
    owner_user_id: !isSelf.value && form.owner_type === 'user' ? form.owner_user_id : null,
    due_days: form.due_days || 0,
    require_approval: !isSelf.value && form.require_approval,
    doc_url: form.item_kind === 'read_ack' ? url : null,
    course_id: form.item_kind === 'read_ack' ? (form.course_id || 0) : null
  };
  if (form.item_kind === 'form') body.form_fields = form.form_fields;
  saving.value = true;
  try {
    if (props.item) await onboardingApi.updateTemplateItem(props.item.id, body);
    else await onboardingApi.addTemplateItem(props.templateId, body);
    toast.push('Đã lưu đầu mục', 'ok');
    emit('saved');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
  return undefined;
}
</script>

<style scoped>
.ob-checks { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 12px; }
@media (max-width: 560px) { .ob-checks { grid-template-columns: 1fr; } }
</style>
