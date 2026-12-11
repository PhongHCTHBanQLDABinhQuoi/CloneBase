<template>
  <section class="ui-card" :style="noPad ? 'padding: 0' : ''">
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
  border-radius: var(--r);
  box-shadow: var(--sh-1);
  padding: 18px 20px;
}
</style>
