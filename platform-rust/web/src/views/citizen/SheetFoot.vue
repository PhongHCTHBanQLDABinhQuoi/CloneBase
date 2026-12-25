<template>
  <div class="sf">
    <div class="sf-recv">
      <template v-if="receivers.length">
        <b><i>Nơi nhận:</i></b>
        <div v-for="r in receivers" :key="r">- {{ r }}</div>
      </template>
    </div>
    <div class="sf-sign">
      <i v-if="dateText">{{ dateText }}</i>
      <div><b>{{ title }}</b></div>
      <div v-if="note"><i>{{ note }}</i></div>
      <div class="sf-space"></div>
      <b v-if="name">{{ name }}</b>
    </div>
  </div>
</template>

<script setup>
// Chân văn bản: "Nơi nhận" bên trái, chỗ ký bên phải trên cùng một hàng.
defineProps({
  receivers: { type: Array, default: () => [] },
  dateText: { type: String, default: '' },
  title: { type: String, default: 'GIÁM ĐỐC' },
  note: { type: String, default: '' },
  name: { type: String, default: '' }
});
</script>

<style scoped>
.sf { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 18px; break-inside: avoid; page-break-inside: avoid; font-size: 12pt; }
.sf-recv { font-size: 11pt; line-height: 1.35; }
.sf-sign { text-align: center; }
.sf-space { height: 76px; }
</style>
