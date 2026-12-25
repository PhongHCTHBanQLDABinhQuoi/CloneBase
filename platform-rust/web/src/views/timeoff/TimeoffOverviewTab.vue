<template>
  <div class="tov-card">
    <div class="tov-bar">
      <div style="display: flex; gap: 6px; align-items: center">
        <BaseButton variant="secondary" size="sm" @click="shift(-1)"><AppIcon name="chevronLeft" :size="14" /></BaseButton>
        <BaseButton variant="secondary" size="sm" @click="goToday">Tháng này</BaseButton>
        <BaseButton variant="secondary" size="sm" @click="shift(1)"><AppIcon name="chevronRight" :size="14" /></BaseButton>
        <b style="margin-left: 6px">Tháng {{ label }}</b>
      </div>
      <DeptSelect v-model="deptId" placeholder="Tất cả phòng" style="width: 200px" @update:model-value="load" />
      <NInput v-model:value="q" clearable placeholder="Tìm tên..." style="width: 180px" @update:value="load" />
      <span class="faint">s = sáng · c = chiều · g = theo giờ · viền đứt = chờ duyệt</span>
    </div>
    <div class="tov-scroll">
      <table class="tov-tbl">
        <thead>
          <tr>
            <th class="tov-sticky">Nhân sự</th>
            <th v-for="d in data.days || []" :key="d.date" :class="{ wk: !d.working }">{{ Number(d.date.slice(8, 10)) }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="u in data.users || []" :key="u.id">
            <td class="tov-sticky"><b>{{ u.full_name }}</b><div class="faint">{{ u.department_name }}</div></td>
            <td
              v-for="d in data.days || []"
              :key="d.date"
              :class="['tov-td', { wk: !d.working, click: data.can_create && d.working && !cellOf(u.id, d.date) }]"
              @click="onCell(u.id, d)"
            >
              <span v-for="(c, i) in cellsOf(u.id, d.date)" :key="i" :class="['tov-tag', { pend: c.status === 'pending' }]" :title="`${c.type_name}${c.from_time ? ` ${c.from_time}-${c.to_time}` : ''}`">
                {{ c.type_code }}{{ suffix(c) }}
              </span>
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th class="tov-sticky">Số người vắng</th>
            <th v-for="d in data.days || []" :key="d.date" class="tabular">{{ absent(d.date) || '' }}</th>
          </tr>
        </tfoot>
      </table>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NInput } from 'naive-ui';
import { timeoffApi } from '@/api/timeoff';
import { pad2 } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import { useToastStore } from '@/stores/toast';
import DeptSelect from '@/components/shared/DeptSelect.vue';

const emit = defineEmits(['proxy-create']);
const toast = useToastStore();
const cursor = ref(new Date());
const deptId = ref(null);
const q = ref('');
const data = ref({ days: [], users: [], items: [], can_create: false });

const label = computed(() => `${pad2(cursor.value.getMonth() + 1)}/${cursor.value.getFullYear()}`);
function cellOf(uid, date) {
  return (data.value.items || []).find((x) => Number(x.user_id) === Number(uid) && String(x.date).slice(0, 10) === date) || null;
}
const cellsOf = (uid, date) => (data.value.items || []).filter((x) => Number(x.user_id) === Number(uid) && String(x.date).slice(0, 10) === date);
const suffix = (c) => (c.from_time ? 'g' : c.part === 'am' ? 's' : c.part === 'pm' ? 'c' : '');
const absent = (date) => new Set((data.value.items || []).filter((x) => String(x.date).slice(0, 10) === date).map((x) => x.user_id)).size;
function onCell(uid, d) {
  if (data.value.can_create && d.working && !cellOf(uid, d.date)) {
    const m = (data.value.locked_months || []).find((x) => String(x?.month || x?.[0] || x) === d.date.slice(0, 7));
    if (m) toast.push(`Tháng ${d.date.slice(0, 7)} đã chốt bảng công; đơn tạo cho tháng này có thể bị chặn.`, 'warning', 6000);
    emit('proxy-create', { userId: uid, date: d.date });
  }
}
function shift(delta) { cursor.value = new Date(cursor.value.getFullYear(), cursor.value.getMonth() + delta, 1); load(); }
function goToday() { cursor.value = new Date(); load(); }
async function load() {
  const y = cursor.value.getFullYear();
  const m = cursor.value.getMonth();
  const last = new Date(y, m + 1, 0).getDate();
  data.value = await timeoffApi.overview({ from: `${y}-${pad2(m + 1)}-01`, to: `${y}-${pad2(m + 1)}-${pad2(last)}`, department_id: deptId.value || undefined, q: q.value || undefined }).catch(() => ({ days: [], users: [], items: [] }));
}
onMounted(load);
</script>

<style scoped>
.tov-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px; }
.tov-bar { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 12px; }
.tov-scroll { overflow-x: auto; }
.tov-tbl { border-collapse: collapse; font-size: 11.5px; }
.tov-tbl th, .tov-tbl td { border: 1px solid var(--border); padding: 4px; text-align: center; min-width: 28px; }
.tov-sticky { position: sticky; left: 0; background: var(--surface); text-align: left !important; min-width: 170px !important; z-index: 1; }
.wk { background: var(--surface-3); }
.tov-td.click { cursor: pointer; }
.tov-td.click:hover { background: var(--accent-soft); }
.tov-tag { display: inline-block; padding: 1px 4px; border-radius: 3px; background: var(--info-soft); color: var(--info); font-weight: 700; }
.tov-tag.pend { background: var(--surface-2); color: var(--ink-soft); border: 1px dashed var(--border-strong); }
</style>
