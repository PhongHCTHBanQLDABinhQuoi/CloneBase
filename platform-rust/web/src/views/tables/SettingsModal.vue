<template>
  <BaseModal :open="open" title="Cấu hình biểu mẫu công khai" @close="emit('close')">
    <StateView :state="loading ? 'loading' : error ? 'error' : 'ready'" :message="error" @retry="load">
      <div class="field-group"><NCheckbox v-model:checked="form.public_forms_enabled">Cho phép biểu mẫu công khai (không cần đăng nhập)</NCheckbox></div>
      <p v-if="!info.secure" class="faint">Máy chủ đang chạy không có HTTPS; chỉ nên bật khi có HTTPS.</p>
      <div class="field-group"><label>Số lần gửi tối đa mỗi IP trong 10 phút (1–100)</label><NInputNumber v-model:value="form.public_rate_ip" :min="1" :max="100" :precision="0" /></div>
      <div class="field-group"><label>Số phản hồi tối đa mỗi biểu mẫu mỗi ngày (10–20000)</label><NInputNumber v-model:value="form.public_rate_form_day" :min="10" :max="20000" :precision="0" /></div>
      <p class="faint">{{ info.forms_count }} biểu mẫu đang mở.</p>
    </StateView>
    <template #footer>
      <BaseButton variant="ghost" @click="emit('close')">Đóng</BaseButton>
      <BaseButton :loading="saving" :disabled="loading || !!error" @click="save">Lưu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { NCheckbox, NInputNumber } from 'naive-ui';
import { tablesApi } from '@/api/tables';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StateView from '@/components/shared/StateView.vue';

const props = defineProps({ open: { type: Boolean, default: false } });
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const info = ref({});
const form = reactive({ public_forms_enabled: false, public_rate_ip: 5, public_rate_form_day: 500 });

async function load() {
  loading.value = true;
  error.value = '';
  try {
    info.value = await tablesApi.settings();
    for (const k of Object.keys(form)) form[k] = info.value[k];
  } catch (e) {
    error.value = e.message;
  }
  loading.value = false;
}
async function save() {
  saving.value = true;
  try {
    const body = Object.fromEntries(Object.entries(form).filter(([, v]) => v !== null));
    await tablesApi.saveSettings(body);
    toast.push('Đã lưu cấu hình', 'ok');
    emit('saved');
    emit('close');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
}

watch(() => props.open, (o) => { if (o) load(); });
</script>
