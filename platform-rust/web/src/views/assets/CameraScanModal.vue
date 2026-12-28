<template>
  <BaseModal :open="open" title="Quét mã bằng máy ảnh" width="460px" @close="$emit('close')">
    <div v-if="error" class="error-banner" role="alert"><span>{{ error }}</span></div>
    <video v-show="!error" ref="video" class="cam" muted playsinline aria-label="Khung ngắm máy ảnh"></video>
    <p class="faint">Đưa tem QR vào khung. Mỗi mã đọc được sẽ ghi nhận ngay theo lựa chọn Có / Hỏng đang chọn.</p>
    <p v-if="last" role="status">{{ last }}</p>
  </BaseModal>
</template>

<script setup>
// Giải mã tại trình duyệt bằng BarcodeDetector (không thêm thư viện). Ảnh máy ảnh không rời khỏi thiết bị.
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import BaseModal from '@/components/ui/BaseModal.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  last: { type: String, default: '' }
});
const emit = defineEmits(['close', 'code']);

const video = ref(null);
const error = ref('');
let stream = null;
let timer = null;
let lastValue = '';
let lastAt = 0;
let session = 0;

function stop() {
  session += 1;
  clearTimeout(timer);
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}

async function start() {
  stop();
  const mine = session;
  error.value = '';
  lastValue = '';
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) {
    error.value = 'Trình duyệt này chưa đọc được mã bằng máy ảnh (cần Chrome trên Android và kết nối HTTPS). Hãy gõ mã hoặc dùng máy quét.';
    return;
  }
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    if (mine !== session) {
      s.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = s;
    await nextTick();
    video.value.srcObject = s;
    await video.value.play();
    const detector = new window.BarcodeDetector();
    const tick = async () => {
      if (mine !== session) return;
      try {
        const [hit] = await detector.detect(video.value);
        const value = hit?.rawValue;
        // Cùng một tem còn trong khung thì không gửi lại liên tục.
        if (value && (value !== lastValue || Date.now() - lastAt > 4000)) {
          lastValue = value;
          emit('code', value);
        }
        if (value === lastValue && value) lastAt = Date.now();
      } catch {
        // khung hình chưa sẵn sàng
      }
      timer = setTimeout(tick, 250);
    };
    tick();
  } catch {
    if (mine === session) error.value = 'Không mở được máy ảnh — kiểm tra quyền truy cập máy ảnh của trình duyệt.';
  }
}

watch(
  () => props.open,
  (o) => (o ? start() : stop())
);
onBeforeUnmount(stop);
</script>

<style scoped>
.cam {
  width: 100%;
  max-height: 60vh;
  background: #000;
  border-radius: var(--r-sm);
}
</style>
