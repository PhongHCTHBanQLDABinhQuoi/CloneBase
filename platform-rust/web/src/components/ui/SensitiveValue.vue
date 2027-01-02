<template>
  <span class="sv">
    <span v-if="!value" class="faint">—</span>
    <template v-else>
      <span class="sv-val" :class="{ 'sv-hidden': !hien }">{{ hien ? value : che }}</span>
      <button
        type="button"
        class="sv-btn"
        :title="hien ? `Ẩn ${nhan}` : `Hiện ${nhan}`"
        :aria-label="hien ? `Ẩn ${nhan}` : `Hiện ${nhan}`"
        :aria-pressed="hien"
        @click.stop="doi"
      >
        <AppIcon :name="hien ? 'eyeOff' : 'eye'" :size="14" />
      </button>
    </template>
  </span>
</template>

<script setup>
// Dòng 530 — CHE MẶC ĐỊNH TRƯỜNG NHẠY CẢM, BẤM MỚI HIỆN.
//
// Số định danh, mã số thuế, số tài khoản, số sổ bảo hiểm: hiện sẵn trên màn hình là ai đi ngang qua
// bàn cũng đọc được, và ảnh chụp màn hình gửi đi là lộ luôn. Mặc định che, chỉ hiện khi người dùng
// chủ động bấm, và **tự che lại** sau một lúc để màn hình không nằm phơi khi người ta đứng dậy.
//
// Đây chỉ là lớp che TRÊN MÀN HÌNH. Quyền xem vẫn do máy chủ quyết: trường nào người này không được
// xem thì máy chủ đã không gửi xuống.
import { ref, computed, onBeforeUnmount } from 'vue';
import AppIcon from './AppIcon.vue';

const props = defineProps({
  value: { type: [String, Number], default: '' },
  /** Số ký tự cuối vẫn hiện khi đang che (đủ để đối chiếu mà không lộ cả dãy). */
  tail: { type: Number, default: 4 },
  /** Tên trường, dùng cho nhãn trợ năng: "Hiện số định danh". */
  nhan: { type: String, default: 'giá trị' },
  /** Tự che lại sau bấy nhiêu giây; 0 = không tự che. */
  giay: { type: Number, default: 20 }
});

const hien = ref(false);
let hen = null;

const che = computed(() => {
  const s = String(props.value ?? '');
  if (!s) return '—';
  const duoi = props.tail > 0 ? s.slice(-props.tail) : '';
  return `${'•'.repeat(Math.max(4, s.length - duoi.length))}${duoi}`;
});

function doi() {
  hien.value = !hien.value;
  if (hen) { clearTimeout(hen); hen = null; }
  if (hien.value && props.giay > 0) {
    hen = setTimeout(() => { hien.value = false; hen = null; }, props.giay * 1000);
  }
}

onBeforeUnmount(() => { if (hen) clearTimeout(hen); });
</script>

<style scoped>
.sv { display: inline-flex; align-items: center; gap: 4px; }
.sv-val { font-variant-numeric: tabular-nums; }
.sv-hidden { letter-spacing: 0.06em; }
.sv-btn {
  display: inline-flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; padding: 0;
  border: 0; border-radius: 4px; background: transparent; cursor: pointer;
  color: var(--text-muted, #6b7280);
}
.sv-btn:hover { background: var(--surface-hover, rgba(0, 0, 0, 0.06)); color: var(--text, #111827); }
.sv-btn:focus-visible { outline: 2px solid var(--focus, #2563eb); outline-offset: 1px; }
</style>
