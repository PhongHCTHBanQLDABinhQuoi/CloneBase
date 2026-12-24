<template>
  <div>
    <div class="kpi-bar">
      <select v-model="period" aria-label="Kỳ" @change="load()"><option v-for="p in data?.periods || []" :key="p.value" :value="p.value">{{ p.label }}</option></select>
      <select v-model="dept" aria-label="Phòng" @change="load()"><option value="">Tất cả phòng</option><option v-for="x in depts" :key="x.id" :value="x.id">{{ x.name }}</option></select>
    </div>
    <StateView :state="view.state" :message="view.message" @retry="load">
      <template v-if="data">
        <p class="faint">{{ data.period_label }} · Đánh giá tiềm năng theo năm {{ data.year }}</p>
        <div class="kpi-matrix">
          <div v-for="c in data.cells" :key="c.key" class="kpi-cell">
            <b>{{ c.label }} ({{ c.users.length }})</b>
            <div class="faint">Tiềm năng {{ data.potential[c.potential] }} · Hiệu suất {{ data.perf[c.perf] }}</div>
            <div class="faint">{{ c.hint }}</div>
            <div v-for="u in c.users" :key="u">{{ nameOf(u) }}</div>
          </div>
        </div>
        <div class="table-wrap">
          <table class="kpi-table">
            <thead><tr><th>Họ và tên</th><th class="r">Điểm</th><th>Xếp loại</th><th>Tiềm năng</th><th>Ghi chú</th><th /></tr></thead>
            <tbody>
              <tr v-for="p in data.people" :key="p.user_id">
                <td>{{ p.full_name }}<div class="faint">{{ p.department_name }}</div></td>
                <td class="r">{{ num(p.score) }}</td>
                <td>{{ rankLabel(p.rank) }}</td>
                <td>
                  <select v-if="p.can_rate && draft[p.user_id]" v-model="draft[p.user_id].level" :aria-label="`Tiềm năng ${p.full_name}`" @change="dirty.add(p.user_id)">
                    <option :value="null">—</option><option v-for="(l, k) in data.potential" :key="k" :value="Number(k)">{{ l }}</option>
                  </select>
                  <span v-else>{{ data.potential[p.potential] || '—' }}</span>
                </td>
                <td>
                  <input v-if="p.can_rate && draft[p.user_id]" v-model="draft[p.user_id].note" maxlength="1000" :aria-label="`Ghi chú ${p.full_name}`" @input="dirty.add(p.user_id)" />
                  <span v-else>{{ p.potential_note }}</span>
                  <div v-if="p.rated_by" class="faint">{{ p.rated_by }} · {{ fmtDate(p.rated_at) }}</div>
                </td>
                <td><BaseButton variant="ghost" size="sm" @click="showHistory(p)">Lịch sử</BaseButton></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="dirty.size" class="kpi-bar kpi-actions"><BaseButton :loading="busy" @click="save">Lưu đánh giá tiềm năng ({{ dirty.size }})</BaseButton></div>
      </template>
    </StateView>

    <BaseModal :open="!!history" :title="`Lịch sử — ${history?.full_name || ''}`" width="640px" @close="history = null">
      <p v-for="h in history?.items || []" :key="h.period">{{ h.label }}: {{ num(h.score) }} · {{ rankLabel(h.rank) }} · {{ h.box_label || 'chưa xếp ô' }}</p>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StateView from '@/components/shared/StateView.vue';
import { kpiApi } from '@/api/kpi';
import { fmtDate } from '@/utils/format';
import { num, rankLabel, useLoad, useRun } from './kpiShared';

const { busy, run } = useRun();
const period = ref('');
const dept = ref('');
const depts = ref([]);
const draft = reactive({});
const dirty = reactive(new Set());
const { data, view, load } = useLoad(async () => {
  const r = await kpiApi.matrix({ period: period.value, dept_id: dept.value });
  period.value = r.period;
  depts.value = r.depts;
  dirty.clear();
  for (const p of r.people) draft[p.user_id] = { level: p.potential ?? null, note: p.potential_note || '' };
  return r;
});
const names = computed(() => new Map((data.value?.people || []).map((p) => [p.user_id, p.full_name])));
const nameOf = (id) => names.value.get(id) || `#${id}`;
const history = ref(null);
async function showHistory(p) { await run(async () => { history.value = await kpiApi.matrixHistory(p.user_id); }); }
async function save() {
  const items = [...dirty].map((id) => ({ user_id: id, level: draft[id].level, note: draft[id].note }));
  if (await run(() => kpiApi.savePotential(data.value.year, items), 'Đã lưu.')) load({ silent: true });
}
onMounted(load);
</script>
