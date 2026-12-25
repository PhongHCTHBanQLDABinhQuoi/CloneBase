<template>
  <BaseModal :open="open" title="Nhận bản tóm tắt định kỳ" width="520px" @close="$emit('close')">
    <p class="faint dm-hint">Bản tóm tắt chỉ gồm các con số trong phạm vi của bạn, gửi vào chuông thông báo trong hệ thống.</p>
    <div v-if="loading" class="faint">Đang tải…</div>
    <form v-else class="dm-form" @submit.prevent="save">
      <label class="dm-check"><input v-model="form.enabled" type="checkbox" /> Bật gửi hằng tuần</label>
      <label>Thứ
        <select v-model.number="form.weekday" :disabled="!form.enabled">
          <option v-for="(d, i) in DAYS" :key="d" :value="i + 1">{{ d }}</option>
        </select>
      </label>
      <label>Giờ
        <select v-model.number="form.hour" :disabled="!form.enabled">
          <option v-for="h in 24" :key="h" :value="h - 1">{{ String(h - 1).padStart(2, '0') }}:00</option>
        </select>
      </label>
    </form>
    <p v-if="error" class="dm-err" role="alert">{{ error }}</p>
    <p v-if="preview" class="dm-preview">{{ preview }}</p>
    <template #footer>
      <BaseButton variant="secondary" :loading="testing" @click="test">Gửi thử cho tôi</BaseButton>
      <BaseButton variant="primary" :loading="saving" :disabled="loading" @click="save">Lưu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { dashboardApi } from '@/api/dashboard';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';

const props = defineProps({ open: { type: Boolean, default: false } });
const emit = defineEmits(['close']);
const DAYS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
const toast = useToastStore();
const form = reactive({ enabled: false, weekday: 1, hour: 7 });
const loading = ref(false);
const saving = ref(false);
const testing = ref(false);
const error = ref('');
const preview = ref('');

watch(() => props.open, async (o) => {
  if (!o) return;
  error.value = '';
  preview.value = '';
  loading.value = true;
  try {
    const d = await dashboardApi.digest();
    Object.assign(form, { enabled: d.enabled, weekday: d.weekday, hour: d.hour });
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
});

async function save() {
  saving.value = true;
  error.value = '';
  try {
    await dashboardApi.saveDigest({ ...form });
    toast.push('Đã lưu lịch nhận bản tóm tắt.', 'success');
    emit('close');
  } catch (e) {
    error.value = e.message || 'Không lưu được.';
  } finally {
    saving.value = false;
  }
}
async function test() {
  testing.value = true;
  error.value = '';
  try {
    preview.value = (await dashboardApi.testDigest()).body;
    toast.push('Đã gửi vào chuông thông báo của bạn.', 'success');
  } catch (e) {
    error.value = e.message || 'Không gửi được.';
  } finally {
    testing.value = false;
  }
}
</script>

<style scoped>
.dm-hint { font-size: 12.5px; margin-top: 0; }
.dm-form { display: flex; flex-wrap: wrap; gap: 14px; align-items: center; font-size: 13px; }
.dm-form label { display: inline-flex; gap: 6px; align-items: center; }
.dm-check { flex-basis: 100%; }
.dm-form select { height: 32px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface); }
.dm-err { color: var(--danger); font-size: 13px; }
.dm-preview { font-size: 13px; padding: 10px 12px; background: var(--surface-2); border-radius: var(--r-sm); }
</style>
