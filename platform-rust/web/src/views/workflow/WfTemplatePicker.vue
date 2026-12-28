<template>
  <div>
    <NInput v-model:value="q" clearable placeholder="Tìm quy trình..." aria-label="Tìm quy trình" />
    <div v-if="!groups.length" class="faint wtp-none">{{ allowed.length ? 'Không có quy trình khớp từ khóa.' : 'Không có quy trình nào bạn được tạo phiếu.' }}</div>
    <section v-for="g in groups" :key="g.name">
      <h4>{{ g.name }}</h4>
      <div class="wtp-grid">
        <button v-for="t in g.items" :key="t.id" type="button" class="wtp-card" :style="t.color ? { borderLeftColor: t.color } : null" @click="$emit('pick', t.id)">
          <b>{{ t.name }}</b>
          <span v-if="t.description" class="faint wtp-desc">{{ t.description }}</span>
          <span class="faint">{{ (t.steps || []).length }} bước · {{ t.field_count }} trường<template v-if="t.counter_enabled"> · có bộ đếm số phiếu</template></span>
        </button>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { NInput } from 'naive-ui';
import { normText } from '@/utils/format';
import { groupByDept } from './wfUtils';

const props = defineProps({ templates: { type: Array, default: () => [] } });
defineEmits(['pick']);
const q = ref('');
const allowed = computed(() => props.templates.filter((t) => t.can_create));
const groups = computed(() => {
  const k = normText(q.value.trim());
  return groupByDept(allowed.value.filter((t) => !k || normText(`${t.name} ${t.code} ${t.department_name || ''}`).includes(k)));
});
</script>

<style scoped>
h4 { margin: 14px 0 6px; font-size: 13px; }
.wtp-none { margin-top: 10px; }
.wtp-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 8px; }
.wtp-card { display: flex; flex-direction: column; gap: 3px; text-align: left; padding: 10px 12px; border: 1px solid var(--border); border-left-width: 4px; border-radius: var(--r-sm); background: var(--surface); color: var(--ink); cursor: pointer; font-size: 13px; }
.wtp-card:hover { border-color: var(--accent); }
.wtp-desc { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 12px; }
</style>
