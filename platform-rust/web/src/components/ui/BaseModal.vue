<template>
  <Dialog
    :visible="open"
    modal
    :header="title"
    :dismissable-mask="true"
    :draggable="false"
    :style="{ width: width, maxWidth: '94vw' }"
    @update:visible="(val) => { if (!val) $emit('close'); }"
  >
    <slot />
    <template v-if="$slots.footer" #footer>
      <div class="bql-modal-foot">
        <slot name="footer" />
      </div>
    </template>
  </Dialog>
</template>

<script setup>
import Dialog from 'primevue/dialog';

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
</style>
