<template>
  <div v-if="state === 'loading'" class="sv-loading">
    <div v-for="n in rows" :key="n" class="sv-skel" :style="{ height: `${rowHeight}px` }" />
  </div>

  <div v-else-if="state === 'forbidden'" class="sv-box sv-warn">
    <div class="sv-icon">
      <AppIcon name="shieldAlert" :size="26" />
    </div>
    <h3>{{ title || 'Không có quyền truy cập' }}</h3>
    <p>{{ message || 'Bạn không có quyền xem hoặc thực hiện thao tác trên nội dung này. Vui lòng liên hệ người quản lý hoặc quản trị hệ thống nếu cần cấp quyền.' }}</p>
    <div v-if="$slots.action" class="sv-actions">
      <slot name="action" />
    </div>
  </div>

  <div v-else-if="state === 'not-found'" class="sv-box">
    <div class="sv-icon">
      <AppIcon name="search" :size="26" />
    </div>
    <h3>{{ title || 'Không tìm thấy nội dung' }}</h3>
    <p>{{ message || 'Bản ghi không tồn tại hoặc đã bị xóa khỏi hệ thống.' }}</p>
    <div v-if="$slots.action" class="sv-actions">
      <slot name="action" />
    </div>
  </div>

  <div v-else-if="state === 'error'" class="sv-box sv-error">
    <div class="sv-icon">
      <AppIcon name="alertTriangle" :size="26" />
    </div>
    <h3>{{ title || 'Không tải được dữ liệu' }}</h3>
    <p>{{ message || 'Đã xảy ra lỗi khi kết nối máy chủ. Vui lòng thử lại.' }}</p>
    <div class="sv-actions">
      <BaseButton v-if="showRetry" variant="secondary" @click="$emit('retry')">
        <AppIcon name="refresh" :size="15" />
        <span>Thử lại</span>
      </BaseButton>
      <slot name="action" />
    </div>
  </div>

  <div v-else-if="state === 'empty'" class="sv-box sv-empty">
    <div class="sv-icon">
      <AppIcon :name="icon" :size="26" />
    </div>
    <h3>{{ title || 'Chưa có dữ liệu' }}</h3>
    <p v-if="message">{{ message }}</p>
    <div v-if="$slots.action" class="sv-actions">
      <slot name="action" />
    </div>
  </div>

  <slot v-else />
</template>

<script setup>
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';

defineProps({
  state: { type: String, default: 'ready' }, // ready | loading | empty | error | forbidden | not-found
  icon: { type: String, default: 'inbox' },
  title: { type: String, default: '' },
  message: { type: String, default: '' },
  rows: { type: Number, default: 4 },
  rowHeight: { type: Number, default: 48 },
  showRetry: { type: Boolean, default: true }
});

defineEmits(['retry']);
</script>

<style scoped>
.sv-loading {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.sv-skel {
  border-radius: var(--r);
  background: linear-gradient(90deg, var(--surface-3) 25%, var(--surface-2) 50%, var(--surface-3) 75%);
  background-size: 200% 100%;
  animation: sv-pulse 1.3s ease-in-out infinite;
}
@keyframes sv-pulse {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
.sv-box {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  padding: 40px 24px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
.sv-empty {
  border-style: dashed;
  border-color: var(--border-strong);
}
.sv-error {
  border-color: var(--danger-border);
  background: var(--danger-soft);
}
.sv-warn {
  border-color: var(--warn-border);
  background: var(--warn-soft);
}
.sv-icon {
  width: 52px;
  height: 52px;
  border-radius: 14px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  color: var(--ink-faint);
  display: grid;
  place-items: center;
  margin-bottom: 4px;
}
.sv-error .sv-icon {
  background: var(--surface);
  color: var(--danger);
  border-color: var(--danger-border);
}
.sv-warn .sv-icon {
  background: var(--surface);
  color: var(--warn);
  border-color: var(--warn-border);
}
.sv-box h3 {
  font-size: 15.5px;
  font-weight: 700;
  margin: 0;
}
.sv-box p {
  margin: 0;
  max-width: 460px;
  font-size: 13.5px;
  color: var(--ink-soft);
}
.sv-actions {
  margin-top: 10px;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: center;
}
</style>
