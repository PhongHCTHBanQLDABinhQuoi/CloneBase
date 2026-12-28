<template>
  <!-- Giá trị bí mật chỉ nằm trong bộ nhớ; không đóng khi nhấn nền để tránh mất. -->
  <NModal :show="!!items.length" preset="card" :title="title" :mask-closable="false" :close-on-esc="false" :style="{ width: '520px', maxWidth: '94vw' }" @update:show="(v) => !v && $emit('close')">
    <p class="faint" style="margin-top: 0">Chỉ hiển thị một lần. Hãy chép và chuyển cho đúng người nhận; đóng hộp thoại là không xem lại được.</p>
    <div class="adm-list">
      <div v-for="(it, i) in items" :key="i" class="adm-item">
        <div style="min-width: 0">
          <div v-if="it.label"><b>{{ it.label }}</b></div>
          <code style="word-break: break-all">{{ it.value }}</code>
        </div>
        <BaseButton size="sm" variant="secondary" @click="copy(it.value)">Sao chép</BaseButton>
      </div>
    </div>
    <template #footer>
      <div class="adm-row" style="justify-content: flex-end">
        <BaseButton v-if="items.length > 1" variant="secondary" @click="copy(items.map((x) => `${x.label || ''}\t${x.value}`).join('\n'))">Sao chép cả danh sách</BaseButton>
        <BaseButton @click="$emit('close')">Đã lưu lại, đóng</BaseButton>
      </div>
    </template>
  </NModal>
</template>

<script setup>
import { NModal } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard } from '@/utils/format';

defineProps({
  items: { type: Array, required: true }, // [{ label?, value }]
  title: { type: String, default: 'Giá trị bảo mật vừa tạo' }
});
defineEmits(['close']);

const toast = useToastStore();
async function copy(v) {
  const ok = await copyToClipboard(v);
  toast.push(ok ? 'Đã sao chép' : 'Không sao chép được, hãy chép tay', ok ? 'ok' : 'warn');
}
</script>
