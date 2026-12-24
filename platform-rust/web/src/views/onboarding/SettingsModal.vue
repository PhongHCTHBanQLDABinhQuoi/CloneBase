<template>
  <BaseModal :open="open" title="Cấu hình hội nhập" @close="close">
    <StateView :state="loading ? 'loading' : error ? 'error' : 'ready'" :message="error" @retry="load">
      <div class="field-group">
        <label>Nhắc trước ngày hết thử việc (ngày)</label>
        <NInputNumber v-model:value="days" :min="1" :max="90" :precision="0" />
      </div>
      <div class="field-group">
        <label>Mẫu hội nhập mặc định (khi Tuyển dụng khởi tạo cho người trúng tuyển)</label>
        <NSelect v-model:value="templateId" :options="options" placeholder="Chưa có mẫu đang áp dụng" />
      </div>
    </StateView>
    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="close">Hủy</BaseButton>
      <BaseButton :loading="saving" :disabled="loading || !!error" @click="submit">Lưu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { ref, watch } from 'vue';
import { NInputNumber, NSelect } from 'naive-ui';
import { onboardingApi } from '@/api/onboarding';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StateView from '@/components/shared/StateView.vue';

const props = defineProps({ open: { type: Boolean, default: false } });
const emit = defineEmits(['close']);
const toast = useToastStore();
const days = ref(7);
const templateId = ref(null);
const options = ref([]);
const loading = ref(false);
const saving = ref(false);
const error = ref('');

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [cfg, tpls] = await Promise.all([onboardingApi.settings(), onboardingApi.templates({ kind: 'onboard' })]);
    days.value = cfg.probation_remind_days;
    templateId.value = cfg.default_onboard_template_id || null;
    options.value = tpls.map((t) => ({ value: t.id, label: t.name }));
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}
function close() { if (!saving.value) emit('close'); }
async function submit() {
  if (!days.value) return toast.push('Vui lòng nhập số ngày từ 1 đến 90', 'warn');
  saving.value = true;
  try {
    const body = { probation_remind_days: days.value };
    if (templateId.value) body.default_onboard_template_id = templateId.value;
    await onboardingApi.saveSettings(body);
    toast.push('Đã lưu cấu hình', 'ok');
    emit('close');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
  return undefined;
}
watch(() => props.open, (v) => { if (v) load(); }, { immediate: true });
</script>
