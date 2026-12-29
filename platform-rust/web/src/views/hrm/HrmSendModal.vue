<template>
  <BaseModal :open="!!target" title="Gửi thư cho nhân sự" @close="$emit('close')">
    <p>Thư gửi tới địa chỉ thư điện tử trong hồ sơ, báo {{ target?.what }} đã có trên hệ thống.</p>
    <label class="hs-check"><input v-model="attach" type="checkbox" /> <span>Đính kèm tệp của văn bản</span></label>
    <p v-if="attach" class="faint">Tệp có thể chứa lương và thông tin cá nhân, và sẽ rời khỏi hệ thống qua thư điện tử.</p>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :disabled="busy" @click="send"><AppIcon name="send" :size="14" /><span>Gửi</span></BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { ref, watch } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { useToastStore } from '@/stores/toast';

// target = { what, send(attach) → Promise } hoặc null.
const props = defineProps({ target: { type: Object, default: null } });
const emit = defineEmits(['close']);
const toast = useToastStore();
const attach = ref(false);
const busy = ref(false);
watch(() => props.target, () => { attach.value = false; });
async function send() {
  busy.value = true;
  try {
    const r = await props.target.send(attach.value);
    toast.push(r?.files ? `Đã xếp thư kèm ${r.files} tệp.` : 'Đã xếp thư báo.', 'ok');
    emit('close');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.hs-check { display: flex; gap: 8px; align-items: center; min-height: 40px; }
</style>
