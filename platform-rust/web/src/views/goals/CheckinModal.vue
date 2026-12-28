<template>
  <BaseModal :open="open" :title="title" width="600px" @close="$emit('close')">
    <template v-if="goal">
      <p v-if="proxy" class="faint">Bạn đang check-in hộ {{ goal.owner_name || 'người phụ trách' }}; lần này được ghi nhận là check-in hộ.</p>
      <div v-for="k in krs" :key="k.id" class="ci-kr">
        <div class="ci-name">{{ k.title }}</div>
        <div v-if="k.auto_tasks" class="faint">Tự tính theo công việc liên kết: {{ pct(k.progress) }}</div>
        <div v-else-if="!k.can_update" class="faint">Hiện tại {{ krValueText(k) }}; do người phụ trách kết quả cập nhật</div>
        <NCheckbox v-else-if="k.kind === 'boolean'" :checked="values[k.id] === 1" @update:checked="(v) => (values[k.id] = v ? 1 : 0)">Đã đạt</NCheckbox>
        <template v-else>
          <div class="faint">Đầu {{ krAmount(k.start_value, k) }}, đích {{ krAmount(k.target_value, k) }}</div>
          <NInputNumber v-model:value="values[k.id]" placeholder="Giá trị hiện tại" />
          <TablePull @use="(v) => (values[k.id] = v)" />
        </template>
      </div>
      <p v-if="!krs.length" class="faint">Mục tiêu chưa có kết quả then chốt; check-in ghi nhận mức tự tin và ghi chú.</p>
      <div class="ci-field">
        <span>Mức tự tin đạt mục tiêu *</span>
        <NRadioGroup v-model:value="confidence" name="goal-confidence">
          <NRadio v-for="o in toOptions(CONFIDENCE)" :key="o.value" :value="o.value">{{ o.label }}</NRadio>
        </NRadioGroup>
      </div>
      <div class="ci-field">
        <span>Ghi chú: kết quả đạt được, khó khăn, kiến nghị</span>
        <NInput v-model:value="note" type="textarea" :autosize="{ minRows: 3, maxRows: 6 }" />
      </div>
      <p v-if="error" class="ci-err" role="alert">{{ error }}</p>
    </template>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="saving" @click="submit">Lưu check-in</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber, NRadio, NRadioGroup } from 'naive-ui';
import { goalsApi } from '@/api/goals';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import TablePull from './TablePull.vue';
import { CONFIDENCE, krAmount, krValueText, pct, toOptions } from './goalsShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  goal: { type: Object, default: null },
  kr: { type: Object, default: null },
  proxy: { type: Boolean, default: false }
});
const emit = defineEmits(['close', 'saved']);

const toast = useToastStore();
const values = reactive({});
const confidence = ref('on_track');
const note = ref('');
const saving = ref(false);
const error = ref('');

const krs = computed(() => (props.kr ? [props.kr] : props.goal?.krs || []));
const title = computed(() =>
  props.kr ? `Cập nhật: ${props.kr.title}` : `${props.proxy ? 'Check-in hộ' : 'Check-in'}: ${props.goal?.title || ''}`
);

watch(() => props.open, (v) => {
  if (!v) return;
  error.value = '';
  note.value = '';
  confidence.value = props.goal?.confidence || 'on_track';
  for (const k of Object.keys(values)) delete values[k];
  for (const k of krs.value) {
    if (k.can_update && !k.auto_tasks) values[k.id] = k.kind === 'boolean' ? (Number(k.current_value) >= 1 ? 1 : 0) : k.current_value;
  }
}, { immediate: true });

async function submit() {
  if (saving.value || !props.goal) return;
  error.value = '';
  saving.value = true;
  try {
    const base = { confidence: confidence.value, note: note.value.trim() };
    const res = props.kr
      ? await goalsApi.checkinKr(props.kr.id, { ...base, value: values[props.kr.id] ?? null })
      : await goalsApi.checkin(props.goal.id, { ...base, values: { ...values } });
    toast.push(`Đã ${res?.proxy ? 'check-in hộ' : 'check-in'}, tiến độ mục tiêu ${pct(res?.progress)}`, 'ok');
    emit('saved');
  } catch (e) {
    error.value = e.message;
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.ci-kr { padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--r-sm); margin-bottom: 8px; display: flex; flex-direction: column; gap: 6px; }
.ci-name { font-weight: 600; }
.ci-field { display: flex; flex-direction: column; gap: 6px; margin-top: 12px; font-size: 13px; }
.ci-err { color: var(--danger); font-size: 13px; }
</style>
