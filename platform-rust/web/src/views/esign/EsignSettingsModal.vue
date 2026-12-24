<template>
  <BaseModal :open="open" title="Thiết lập Ký điện tử" width="640px" @close="close">
    <p v-if="meta?.font" class="faint" style="margin-top: 0">Phông hiện tại: {{ meta.font.path }} — {{ meta.font.ok ? 'đã tìm thấy' : 'không tìm thấy (PDF sẽ in không dấu)' }}</p>
    <div class="field-group"><label>Đường dẫn phông .ttf trên máy chủ</label><NInput v-model:value="f.font_path" placeholder="Để trống = mặc định" /></div>
    <div class="field-group"><label>Địa chỉ truy cập hệ thống (cho mã QR xác minh)</label><NInput v-model:value="f.base_url" placeholder="http://… hoặc https://…" /></div>
    <div class="field-row">
      <div class="field-group"><label>Thời hạn mỗi lượt (giờ làm việc)</label><NInputNumber v-model:value="f.sla_hours" :min="1" :max="720" /></div>
      <div class="field-group"><label>Nhắc trước hạn (giờ làm việc)</label><NInputNumber v-model:value="f.sla_remind_hours" :min="0" :max="72" /></div>
    </div>
    <div class="field-row">
      <div class="field-group"><label>Giờ làm việc</label><NInput v-model:value="f.work_hours" placeholder="07:30-11:30,13:00-17:00" /></div>
      <div class="field-group"><label>Địa danh ghi trước ngày</label><NInput v-model:value="f.place_name" /></div>
    </div>
    <h4>Mẫu hiển thị chữ ký chung</h4>
    <div class="se-checks">
      <NCheckbox v-for="[k, label] in flags" :key="k" v-model:checked="ap[k]">{{ label }}</NCheckbox>
    </div>
    <div class="field-row">
      <div class="field-group"><label>Định dạng thời gian</label><NSelect v-model:value="ap.date_format" :options="Object.entries(meta?.dateFormats || {}).map(([value, label]) => ({ value, label }))" /></div>
      <div class="field-group"><label>Màu chữ</label><NSelect v-model:value="ap.color" :options="[{ value: 'blue', label: 'Xanh đậm' }, { value: 'black', label: 'Đen' }]" /></div>
    </div>
    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="close">Hủy</BaseButton>
      <BaseButton :loading="saving" @click="save">Lưu thiết lập</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import { esignApi } from '@/api/esign';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  meta: { type: Object, default: null }
});
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();
const f = reactive({});
const ap = reactive({});
const saving = ref(false);
const flags = [['show_image', 'Ảnh chữ ký'], ['show_label', 'Nhãn “Đã ký”'], ['show_name', 'Họ tên'], ['show_title', 'Chức vụ'], ['show_time', 'Thời gian ký'], ['allow_personal', 'Cho phép mẫu cá nhân']];

watch(() => props.open, (v) => {
  if (!v) return;
  const { appearance, ...rest } = props.meta?.settings || {};
  Object.assign(f, rest);
  Object.assign(ap, appearance || {});
});
function close() {
  if (!saving.value) emit('close');
}
async function save() {
  saving.value = true;
  try {
    const r = await esignApi.saveSettings({
      font_path: f.font_path, base_url: f.base_url, sla_hours: f.sla_hours, sla_remind_hours: f.sla_remind_hours,
      work_hours: f.work_hours, place_name: f.place_name, appearance: { ...ap }
    });
    const fontOk = r?.font?.ok;
    toast.push(fontOk === false ? 'Đã lưu — chưa tìm thấy phông tại đường dẫn này' : 'Đã lưu thiết lập', fontOk === false ? 'warn' : 'ok');
    emit('saved');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.se-checks { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; }
h4 { margin: 8px 0; }
</style>
