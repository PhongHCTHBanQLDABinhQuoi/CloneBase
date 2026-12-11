<template>
  <Drawer
    :visible="open"
    position="right"
    :header="title || 'Chi tiết'"
    :style="{ width: width, maxWidth: '96vw' }"
    @update:visible="(val) => { if (!val) $emit('close'); }"
  >
    <template v-if="$slots.header" #header>
      <div class="bql-drawer-head">
        <slot name="header" />
      </div>
    </template>
    <slot />
    <template v-if="$slots.footer" #footer>
      <div class="bql-drawer-foot">
        <slot name="footer" />
      </div>
    </template>
  </Drawer>
</template>

<script setup>
import Drawer from 'primevue/drawer';

defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '' },
  width: { type: String, default: '520px' }
});

defineEmits(['close']);
</script>

<style scoped>
.bql-drawer-head {
  flex: 1;
  min-width: 0;
}
.bql-drawer-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
</style>
