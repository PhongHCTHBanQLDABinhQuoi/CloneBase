<template>
  <!-- Các bước bật xác thực hai lớp. `data` là phản hồi của POST /api/me/2fa/setup, chỉ giữ trong bộ nhớ. -->
  <form class="tf" @submit.prevent="confirm" novalidate>
    <ol class="tf-steps">
      <li>
        <b>Cài ứng dụng xác thực</b> trên điện thoại, ví dụ Google Authenticator hoặc Microsoft Authenticator (miễn phí trên CH Play, App Store).
      </li>
      <li>
        <b>Thêm tài khoản bằng mã QR.</b> Không quét được thì chọn nhập khóa thủ công (loại theo thời gian, 6 chữ số).
        <div class="tf-qr">
          <img v-if="data.qr" :src="data.qr" alt="Mã QR xác thực hai lớp" width="176" height="176" />
          <div class="tf-info">
            <div class="faint">Tài khoản</div>
            <div><b>{{ data.issuer }}: {{ data.account }}</b></div>
            <div class="faint">Khóa thiết lập</div>
            <code class="mono">{{ data.secret_display || data.secret }}</code>
            <BaseButton variant="secondary" size="sm" @click="copyKey">Sao chép khóa</BaseButton>
          </div>
        </div>
      </li>
      <li>
        <b>Nhập mã 6 số</b> ứng dụng đang hiển thị để xác nhận.
        <NInput v-model:value="code" placeholder="000000" maxlength="7" :input-props="{ inputmode: 'numeric', autocomplete: 'one-time-code', 'aria-label': 'Mã xác nhận 6 số' }" />
      </li>
    </ol>
    <div v-if="err" class="tf-err" role="alert">{{ err }}</div>
    <BaseButton type="submit" block :loading="saving">Xác nhận và bật</BaseButton>
  </form>
</template>

<script setup>
import { ref } from 'vue';
import { NInput } from 'naive-ui';
import { api } from '@/api/client';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';

const props = defineProps({ data: { type: Object, required: true } });
const emit = defineEmits(['enabled']);
const toast = useToastStore();

const code = ref('');
const err = ref('');
const saving = ref(false);

async function copyKey() {
  try {
    await navigator.clipboard.writeText(props.data.secret);
    toast.push('Đã sao chép khóa.', 'success');
  } catch {
    toast.push('Trình duyệt không cho sao chép. Hãy chép tay.', 'error');
  }
}

async function confirm() {
  const c = code.value.replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) { err.value = 'Vui lòng nhập đủ 6 chữ số.'; return; }
  saving.value = true;
  err.value = '';
  try {
    const r = await api.post('/api/me/2fa/enable', { code: c });
    code.value = '';
    emit('enabled', r?.backup_codes || []);
  } catch (e) {
    err.value = e?.message || 'Mã xác thực không hợp lệ.';
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.tf { display: flex; flex-direction: column; gap: 12px; }
.tf-steps { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 12px; font-size: 13.5px; }
.tf-steps .n-input { margin-top: 6px; }
.tf-qr { display: flex; gap: 14px; flex-wrap: wrap; margin-top: 8px; }
.tf-qr img { border-radius: var(--r); border: 1px solid var(--border); background: #fff; }
.tf-info { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; min-width: 0; }
.tf-info code { word-break: break-all; }
.tf-err { color: var(--danger); font-size: 12.5px; }
</style>
