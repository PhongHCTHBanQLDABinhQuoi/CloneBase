<template>
  <BaseCard>
    <h3 class="adm-h">Chính sách mật khẩu</h3>
    <p v-if="error" class="faint" role="alert">{{ error }}</p>
    <template v-else>
      <div class="field-group"><label>Độ dài tối thiểu</label><NInputNumber v-model:value="f.min_length" :min="8" :max="64" :precision="0" :disabled="!canManage" style="width: 100%" /></div>
      <div class="field-group"><label>Bắt buộc có chữ hoa</label><NSwitch v-model:value="f.require_upper" :disabled="!canManage" aria-label="Bắt buộc có chữ hoa" /></div>
      <div class="field-group"><label>Bắt buộc có ký tự đặc biệt</label><NSwitch v-model:value="f.require_symbol" :disabled="!canManage" aria-label="Bắt buộc có ký tự đặc biệt" /></div>
      <div class="field-group"><label>Không dùng lại số mật khẩu gần nhất (0 = không giới hạn)</label><NInputNumber v-model:value="f.history" :min="0" :max="24" :precision="0" :disabled="!canManage" style="width: 100%" /></div>
      <div class="field-group"><label>Bắt đổi mật khẩu sau số ngày (0 = không bắt)</label><NInputNumber v-model:value="f.max_age_days" :min="0" :max="3650" :precision="0" :disabled="!canManage" style="width: 100%" /></div>
      <p class="faint">{{ hint }}</p>
      <BaseButton v-if="canManage" :loading="busy" @click="save">Lưu chính sách</BaseButton>
    </template>
  </BaseCard>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue';
import { NInputNumber, NSwitch } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import { adminApi } from '@/api/admin';
import { useToastStore } from '@/stores/toast';

defineProps({ canManage: Boolean });
const toast = useToastStore();
const f = reactive({ min_length: 8, require_upper: false, require_symbol: false, history: 0, max_age_days: 0 });
const hint = ref('');
const error = ref('');
const busy = ref(false);

async function load() {
  try {
    const { hint: h, ...p } = await adminApi.passwordPolicy();
    Object.assign(f, p);
    hint.value = h;
    error.value = '';
  } catch (e) { error.value = e.message || 'Không tải được chính sách mật khẩu'; }
}
async function save() {
  busy.value = true;
  try {
    await adminApi.savePasswordPolicy({ ...f });
    await load();
    toast.success('Đã lưu chính sách mật khẩu');
  } catch (e) { toast.error(e.message || 'Không lưu được'); }
  finally { busy.value = false; }
}
onMounted(load);
</script>
