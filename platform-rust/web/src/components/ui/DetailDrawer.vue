<template>
  <NDrawer
    :show="open"
    placement="right"
    :width="widthNum"
    :close-on-esc="true"
    :trap-focus="true"
    :auto-focus="true"
    :style="{ maxWidth: '96vw' }"
    @update:show="(val) => { if (!val) $emit('close'); }"
  >
    <NDrawerContent :closable="true" :native-scrollbar="false">
      <template #header>
        <div class="bql-drawer-head">
          <slot name="header">
            <h3 style="font-size: 17px; font-weight: 700; margin: 0">{{ title || 'Chi tiết' }}</h3>
          </slot>
        </div>
      </template>
      <slot />
      <template v-if="$slots.footer" #footer>
        <div class="bql-drawer-foot">
          <slot name="footer" />
        </div>
      </template>
    </NDrawerContent>
  </NDrawer>
</template>

<script setup>
import { computed } from 'vue';
import { NDrawer, NDrawerContent } from 'naive-ui';

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '' },
  width: { type: [String, Number], default: 520 }
});

defineEmits(['close']);

const widthNum = computed(() => {
  const n = parseInt(String(props.width), 10);
  return Number.isFinite(n) ? n : 520;
});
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
  width: 100%;
}
@media (max-width: 640px) {
  .bql-drawer-foot {
    gap: 6px;
  }
}
</style>
