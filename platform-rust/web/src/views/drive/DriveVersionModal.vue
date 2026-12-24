<template>
  <BaseModal :open="!!target" :title="`Tải phiên bản mới: ${target?.name || ''}`" width="500px" @close="close">
    <p class="faint">Phiên bản hiện tại được giữ trong lịch sử, có thể tải lại hoặc khôi phục.</p>
    <div class="field-group">
      <label for="drv-ver-file">Tệp phiên bản mới *</label>
      <input id="drv-ver-file" :key="inputKey" type="file" @change="file = $event.target.files?.[0] || null" />
    </div>
    <div class="field-group" style="margin-bottom: 0">
      <label>Ghi chú thay đổi</label>
      <NInput v-model:value="note" type="textarea" :rows="2" :maxlength="1000" placeholder="VD: Cập nhật số liệu theo ý kiến Giám đốc" />
    </div>
    <template #footer>
      <BaseButton variant="ghost" :disabled="busy" @click="close">Hủy</BaseButton>
      <BaseButton :loading="busy" :disabled="!file" @click="submit">Tải lên</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { ref, watch } from 'vue';
import { NInput } from 'naive-ui';
import { driveApi } from '@/api/drive';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';

const props = defineProps({ target: { type: Object, default: null } });
const emit = defineEmits(['close', 'done']);
const toast = useToastStore();
const file = ref(null);
const note = ref('');
const busy = ref(false);
const inputKey = ref(0);

watch(() => props.target, () => {
  file.value = null;
  note.value = '';
  inputKey.value++;
});

function close() {
  if (!busy.value) emit('close');
}

async function submit() {
  busy.value = true;
  try {
    const up = await driveApi.upload([file.value]);
    const r = await driveApi.addVersion(props.target.id, { file_id: up[0].id, note: note.value.trim() });
    toast.push(`Đã cập nhật lên phiên bản ${r.version}`, 'ok');
    emit('done');
  } catch (e) {
    toast.push(e.message, 'danger', 6000);
  } finally {
    busy.value = false;
  }
}
</script>
