<template>
  <!-- Mã chỉ hiện một lần: không đóng khi bấm nền hoặc phím Esc, chỉ đóng bằng nút xác nhận. -->
  <NModal :show="codes.length > 0" preset="card" title="Lưu mã dự phòng (chỉ hiện một lần)" :bordered="false" :mask-closable="false" :close-on-esc="false" :closable="false" :style="{ width: '440px', maxWidth: '94vw' }">
    <p class="faint" style="margin-top: 0">
      In ra giấy hoặc lưu trong trình quản lý mật khẩu. Khi không dùng được điện thoại, nhập một mã thay cho mã 6 số. Mỗi mã chỉ dùng được một lần.
    </p>
    <ol class="bc-grid">
      <li v-for="c in codes" :key="c"><code>{{ c }}</code></li>
    </ol>
    <div class="bc-actions">
      <BaseButton variant="secondary" size="sm" @click="copy">Sao chép</BaseButton>
      <BaseButton variant="secondary" size="sm" @click="save">Tải tệp văn bản</BaseButton>
    </div>
    <template #footer>
      <div class="bc-foot">
        <BaseButton variant="primary" @click="$emit('close')">Tôi đã lưu các mã này</BaseButton>
      </div>
    </template>
  </NModal>
</template>

<script setup>
import { NModal } from 'naive-ui';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';

const props = defineProps({ codes: { type: Array, default: () => [] } });
defineEmits(['close']);

const auth = useAuthStore();
const toast = useToastStore();

async function copy() {
  try {
    await navigator.clipboard.writeText(props.codes.join('\n'));
    toast.push('Đã sao chép.', 'success');
  } catch {
    toast.push('Trình duyệt không cho sao chép. Hãy chép tay hoặc tải tệp.', 'error');
  }
}

function save() {
  const who = auth.user?.username || 'tai-khoan';
  const text = `Mã dự phòng xác thực hai lớp, tài khoản ${who}\nMỗi mã chỉ dùng được một lần.\n\n${props.codes.join('\n')}\n`;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `ma-du-phong-${who}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
</script>

<style scoped>
.bc-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; padding-left: 20px; margin: 0; }
.bc-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 14px; }
.bc-foot { display: flex; justify-content: flex-end; }
</style>
