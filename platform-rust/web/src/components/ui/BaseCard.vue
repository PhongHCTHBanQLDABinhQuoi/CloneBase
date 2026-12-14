<template>
  <section class="ui-card" :class="{ 'no-pad': noPad }">
    <slot />
  </section>
</template>

<script setup>
defineProps({
  noPad: { type: Boolean, default: false }
});
</script>

<style scoped>
.ui-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  box-shadow: var(--sh-1);
  padding: 20px 22px;
  transition: border-color var(--t-fast), box-shadow var(--t-fast);
}
.ui-card.no-pad {
  padding: 0;
}
</style>
