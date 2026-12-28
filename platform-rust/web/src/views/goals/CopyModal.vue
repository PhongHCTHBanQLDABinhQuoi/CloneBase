<template>
  <BaseModal :open="open" title="Sao chép khung mục tiêu từ kỳ trước" @close="$emit('close')">
    <p class="faint">Chép mục tiêu và kết quả then chốt vào {{ period?.name }}. Tiến độ, check-in, đánh giá và công việc liên kết không được mang theo.</p>
    <label class="cp-field">Kỳ nguồn
      <NSelect v-model:value="from" :options="options" placeholder="Chọn kỳ" aria-label="Kỳ nguồn" />
    </label>
    <p v-if="error" class="error-banner" role="alert">{{ error }}</p>
    <div v-if="preview" class="info-banner" aria-live="polite">
      Sẽ tạo <b>{{ preview.created }}</b> mục tiêu, <b>{{ preview.key_results }}</b> kết quả then chốt.
      <template v-if="preview.skipped_existing"> Bỏ qua {{ preview.skipped_existing }} mục tiêu đã có ở kỳ này.</template>
      <template v-if="preview.skipped_no_permission"> {{ preview.skipped_no_permission }} mục tiêu bạn không được tạo (hoặc người phụ trách đã nghỉ).</template>
    </div>
    <template #footer>
      <BaseButton variant="secondary" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="busy" :disabled="!from || !preview?.created" @click="run(false)">Sao chép</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { goalsApi } from '@/api/goals';
import { useToastStore } from '@/stores/toast';

const props = defineProps({
  open: { type: Boolean, default: false },
  period: { type: Object, default: null },
  periods: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'done']);
const toast = useToastStore();
const from = ref(null);
const preview = ref(null);
const error = ref('');
const busy = ref(false);
const options = computed(() => props.periods.filter((p) => p.id !== props.period?.id).map((p) => ({ value: p.id, label: p.name })));

async function run(dry) {
  busy.value = true;
  error.value = '';
  try {
    const res = await goalsApi.copyPeriod(props.period.id, { from_period_id: from.value, dry_run: dry });
    if (dry) preview.value = res;
    else {
      toast.push(`Đã sao chép ${res.created} mục tiêu.`, 'ok');
      emit('done');
    }
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
watch(() => props.open, (v) => {
  if (!v) return;
  from.value = null;
  preview.value = null;
  error.value = '';
});
watch(from, (v) => {
  preview.value = null;
  if (v) run(true);
});
</script>

<style scoped>
.cp-field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 12px; font-size: 13px; }
</style>
