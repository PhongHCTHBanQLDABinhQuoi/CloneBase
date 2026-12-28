<template>
  <div>
    <div class="gm-bar" role="group" aria-label="Hướng sơ đồ">
      <BaseButton size="sm" :variant="vertical ? 'ghost' : 'secondary'" :aria-pressed="!vertical" @click="vertical = false">Ngang</BaseButton>
      <BaseButton size="sm" :variant="vertical ? 'secondary' : 'ghost'" :aria-pressed="vertical" @click="vertical = true">Dọc</BaseButton>
    </div>
    <div class="gm-scroll" tabindex="0" aria-label="Sơ đồ căn chỉnh mục tiêu, cuộn để xem">
      <div class="gm-canvas" :style="{ width: `${layout.width}px`, height: `${layout.height}px` }">
        <svg :width="layout.width" :height="layout.height" aria-hidden="true"><path v-for="l in layout.links" :key="l.key" :d="l.d" /></svg>
        <button
          v-for="n in layout.nodes"
          :key="n.g.id"
          type="button"
          class="gm-node"
          :class="`gm-${n.g.level}`"
          :style="{ left: `${n.x}px`, top: `${n.y}px`, width: `${layout.w}px`, height: `${layout.h}px` }"
          :title="n.g.title"
          @click="$emit('open', n.g.id)"
        >
          <span class="gm-title">{{ n.g.title }}</span>
          <span class="faint">{{ LEVEL[n.g.level]?.label }} · {{ n.g.owner_name || '—' }}</span>
          <ProgressBar :value="n.g.progress" :confidence="n.g.confidence" />
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import ProgressBar from './ProgressBar.vue';
import { LEVEL } from './goalsShared';
import { layoutTree } from './goalsMap';

const props = defineProps({ roots: { type: Array, required: true } });
defineEmits(['open']);
const vertical = ref(false);
const layout = computed(() => layoutTree(props.roots, { vertical: vertical.value }));
</script>

<style scoped>
.gm-bar { display: flex; justify-content: flex-end; gap: 6px; margin-bottom: 8px; }
.gm-scroll { overflow: auto; max-height: 70vh; background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px; }
.gm-canvas { position: relative; }
.gm-canvas svg { position: absolute; inset: 0; }
.gm-canvas path { fill: none; stroke: var(--border-strong); stroke-width: 1.5; }
.gm-node { position: absolute; display: flex; flex-direction: column; justify-content: space-between; gap: 2px; padding: 8px 10px; text-align: left; font: inherit; font-size: 12.5px; color: var(--ink); background: var(--surface); border: 1px solid var(--border-strong); border-left-width: 4px; border-radius: var(--r-sm); cursor: pointer; overflow: hidden; }
.gm-node:hover, .gm-node:focus-visible { border-color: var(--accent); }
.gm-org { border-left-color: var(--accent); }
.gm-dept { border-left-color: var(--info, var(--accent)); }
.gm-title { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
