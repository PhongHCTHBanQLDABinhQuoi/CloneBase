<template>
  <div class="ps-sign-wrap">
    <div
      class="ps-sign-row"
      :style="{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }"
    >
      <div v-for="(col, idx) in columns" :key="idx">
        <template v-if="col">
          <div v-if="col.date" class="ps-italic" style="margin-bottom: 3px">{{ col.date }}</div>
          <div v-if="col.title" class="ps-bold">{{ col.title }}</div>
          <div v-if="col.note" class="ps-italic">{{ col.note }}</div>
          <div v-if="col.comment !== undefined" class="ps-sign-comment">{{ col.comment }}</div>
          <div v-if="col.subTitle" class="ps-bold">{{ col.subTitle }}</div>
          <div class="ps-sign-space" :style="{ height: `${spaceHeight}px` }" />
          <div v-if="col.name" class="ps-bold">{{ col.name }}</div>
        </template>
      </div>
    </div>

    <div v-if="receivers && receivers.length" class="ps-receivers">
      <div class="ps-bold ps-italic">Nơi nhận:</div>
      <div v-for="(item, i) in receivers" :key="i">- {{ item }};</div>
    </div>
  </div>
</template>

<script setup>
defineProps({
  /** Mỗi phần tử: { date?, title, note?, comment?, subTitle?, name? } hoặc null để để trống cột */
  columns: { type: Array, default: () => [] },
  receivers: { type: Array, default: () => [] },
  spaceHeight: { type: Number, default: 76 }
});
</script>
