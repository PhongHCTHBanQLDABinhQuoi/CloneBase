<template>
  <NModal
    :show="open"
    preset="card"
    :title="title"
    :bordered="false"
    :mask-closable="true"
    :close-on-esc="true"
    :trap-focus="true"
    :auto-focus="true"
    role="dialog"
    aria-modal="true"
    :style="{ width: width, maxWidth: '94vw' }"
    @update:show="(val) => { if (!val) $emit('close'); }"
  >
    <slot />
    <template v-if="$slots.footer" #footer>
      <div class="bql-modal-foot">
        <slot name="footer" />
      </div>
    </template>
  </NModal>
</template>

<script setup>
import { NModal } from 'naive-ui';

defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, required: true },
  width: { type: String, default: '540px' }
});

defineEmits(['close']);
</script>

<style scoped>
.bql-modal-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}
@media (max-width: 640px) {
  .bql-modal-foot {
    width: 100%;
    justify-content: stretch;
  }
}
</style>
