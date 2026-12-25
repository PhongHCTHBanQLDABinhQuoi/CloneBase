<template>
  <BaseModal :open="open" :title="kr ? 'Sửa kết quả then chốt' : 'Thêm kết quả then chốt'" width="640px" @close="$emit('close')">
    <form id="kr-form" class="kf" @submit.prevent="submit">
      <label class="kf-full">Tên kết quả then chốt *
        <NInput v-model:value="form.title" placeholder="Kết quả đo được" />
      </label>
      <div class="kf-full">
        <NCheckbox v-model:checked="form.auto_tasks">Tự tính theo tỷ lệ công việc liên kết đã hoàn thành</NCheckbox>
      </div>
      <label v-if="!form.auto_tasks">Kiểu chỉ số
        <NSelect v-model:value="form.kind" :options="toOptions(KR_KIND)" />
      </label>
      <label>Người phụ trách cập nhật
        <UserSelect v-model="form.owner_id" :clearable="false" />
      </label>
      <template v-if="!form.auto_tasks && form.kind !== 'boolean'">
        <label>Giá trị đầu
          <NInputNumber v-model:value="form.start_value" />
        </label>
        <label>Giá trị đích {{ form.kind === 'percent' ? '' : '*' }}
          <NInputNumber v-model:value="form.target_value" />
        </label>
        <label v-if="!kr">Giá trị hiện tại (để trống = giá trị đầu)
          <NInputNumber v-model:value="form.current_value" />
        </label>
        <label>Đơn vị
          <NInput v-model:value="form.unit" :placeholder="form.kind === 'percent' ? '%' : 'hộ, hồ sơ, tỷ đồng…'" />
        </label>
      </template>
      <label>Trọng số
        <NInputNumber v-model:value="form.weight" :min="0" />
      </label>
      <label>Hạn
        <NDatePicker v-model:formatted-value="form.due_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable />
      </label>
    </form>
    <p v-if="error" class="kf-err" role="alert">{{ error }}</p>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="saving" @click="submit">{{ kr ? 'Lưu' : 'Thêm' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { NCheckbox, NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import { goalsApi } from '@/api/goals';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { KR_KIND, toOptions } from './goalsShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  goal: { type: Object, required: true },
  kr: { type: Object, default: null }
});
const emit = defineEmits(['close', 'saved']);

const form = reactive({});
const saving = ref(false);
const error = ref('');

watch(() => props.open, (v) => {
  if (!v) return;
  error.value = '';
  const k = props.kr;
  Object.assign(form, {
    title: k?.title || '',
    auto_tasks: !!k?.auto_tasks,
    kind: k?.kind || 'number',
    owner_id: k?.owner_id ?? props.goal.owner_id,
    start_value: k?.start_value ?? 0,
    target_value: k?.target_value ?? null,
    current_value: null,
    unit: k?.unit || '',
    weight: k?.weight ?? 1,
    due_date: k?.due_date ? String(k.due_date).slice(0, 10) : null
  });
}, { immediate: true });

async function submit() {
  if (saving.value) return;
  error.value = '';
  if (!form.title.trim()) return void (error.value = 'Vui lòng nhập tên kết quả then chốt.');
  if (!form.auto_tasks && form.kind === 'number' && form.target_value === null) return void (error.value = 'Vui lòng nhập giá trị đích.');
  // `auto_tasks` phải là boolean: backend đọc bằng as_bool().
  const body = {
    title: form.title.trim(),
    auto_tasks: form.auto_tasks,
    owner_id: form.owner_id,
    weight: form.weight ?? 1,
    due_date: form.due_date || ''
  };
  if (!form.auto_tasks) {
    body.kind = form.kind;
    if (form.kind !== 'boolean') {
      body.start_value = form.start_value ?? 0;
      if (form.target_value !== null) body.target_value = form.target_value;
      body.unit = form.unit.trim();
      if (!props.kr && form.current_value !== null) body.current_value = form.current_value;
    }
  }
  saving.value = true;
  try {
    if (props.kr) await goalsApi.updateKr(props.kr.id, body);
    else await goalsApi.createKr(props.goal.id, body);
    emit('saved');
  } catch (e) {
    error.value = e.message;
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.kf { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.kf label { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; font-weight: 600; color: var(--ink-soft); }
.kf-full { grid-column: 1 / -1; }
.kf-err { color: var(--danger); font-size: 13px; }
@media (max-width: 560px) { .kf { grid-template-columns: 1fr; } }
</style>
