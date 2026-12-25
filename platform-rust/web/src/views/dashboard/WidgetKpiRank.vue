<template>
  <section class="kr">
    <div class="kr-head">
      <h3>Xếp loại KPI theo phòng</h3>
      <RouterLink to="/kpi" class="kr-link">Mở KPI</RouterLink>
    </div>
    <div v-if="loading" class="faint">Đang tải…</div>
    <div v-else-if="error" class="faint" role="alert">{{ error }}</div>
    <div v-else-if="!quarters.length" class="faint">Chưa có kỳ đánh giá KPI.</div>
    <template v-else>
      <label class="kr-pick">
        Phòng
        <select v-model="dept">
          <option value="">Tất cả phòng trong phạm vi</option>
          <option v-for="d in depts" :key="d" :value="d">{{ d }}</option>
        </select>
      </label>

      <h4 class="kr-sub">{{ quarters[0].label }}</h4>
      <div class="kr-scroll">
        <table class="kr-table">
          <thead><tr><th>Phòng</th><th v-for="g in GRADES" :key="g.code" :title="g.name">{{ g.short }}</th><th>Chưa xếp loại</th></tr></thead>
          <tbody>
            <tr v-for="r in byDept" :key="r.name">
              <td>{{ r.name }}</td>
              <td v-for="g in GRADES" :key="g.code" class="tabular">{{ r[g.code] }}</td>
              <td class="tabular">{{ r.none }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h4 class="kr-sub">Xu hướng {{ quarters.length }} quý</h4>
      <div v-for="q in trend" :key="q.value" class="kr-row">
        <span>{{ q.label }}</span>
        <span class="kr-bar" role="img" :aria-label="q.text">
          <span v-for="g in GRADES" :key="g.code" :class="`g-${g.short}`" :style="{ flexGrow: q.counts[g.code] }" />
        </span>
        <span class="tabular kr-num">{{ q.text }}</span>
      </div>
      <p class="faint kr-note">{{ GRADES.map((g) => `${g.short}: ${g.name}`).join(' · ') }}</p>
    </template>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { kpiApi } from '@/api/kpi';

// Số liệu lấy từ ma trận đánh giá của phân hệ KPI: máy chủ chỉ trả người trong phạm vi người xem.
const GRADES = [
  { code: 'HTXS', short: 'A', name: 'Hoàn thành xuất sắc' },
  { code: 'HTT', short: 'B', name: 'Hoàn thành tốt' },
  { code: 'HT', short: 'C', name: 'Hoàn thành' },
  { code: 'KHT', short: 'D', name: 'Không hoàn thành' }
];
const loading = ref(true);
const error = ref('');
const quarters = ref([]); // mới nhất đứng đầu: {value, label, people}
const dept = ref('');

const deptName = (p) => p.department_name || 'Chưa có phòng';
const depts = computed(() => [...new Set(quarters.value.flatMap((q) => q.people.map(deptName)))].sort((a, b) => a.localeCompare(b, 'vi')));

function count(people) {
  const c = { HTXS: 0, HTT: 0, HT: 0, KHT: 0, none: 0 };
  for (const p of people) c[p.rank in c ? p.rank : 'none'] += 1;
  return c;
}
const pick = (people) => (dept.value ? people.filter((p) => deptName(p) === dept.value) : people);
const byDept = computed(() =>
  depts.value
    .filter((d) => !dept.value || d === dept.value)
    .map((name) => ({ name, ...count(quarters.value[0].people.filter((p) => deptName(p) === name)) }))
);
const trend = computed(() =>
  [...quarters.value].reverse().map((q) => {
    const counts = count(pick(q.people));
    return { value: q.value, label: q.label, counts, text: GRADES.map((g) => `${g.short} ${counts[g.code]}`).join(' · ') };
  })
);

onMounted(async () => {
  try {
    const first = await kpiApi.matrix({});
    const list = (first.periods || []).filter((p) => p.value.startsWith('q:')).slice(0, 4);
    const res = await Promise.all(list.map((p) => (p.value === first.period ? first : kpiApi.matrix({ period: p.value }))));
    // Ma trận chỉ trả mã phòng của từng người; tên phòng nằm ở danh sách `depts`.
    const names = new Map((first.depts || []).map((d) => [d.id, d.name]));
    quarters.value = list.map((p, i) => ({ value: p.value, label: p.label, people: (res[i].people || []).map((x) => ({ ...x, department_name: x.department_name || names.get(x.department_id) })) }));
  } catch (e) {
    error.value = e.status === 403 ? 'Số liệu xếp loại dành cho lãnh đạo và trưởng phòng.' : e.message || 'Không tải được số liệu KPI.';
  } finally {
    loading.value = false;
  }
});
</script>

<style scoped>
.kr { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); box-shadow: var(--sh-1); padding: 16px; min-width: 0; }
.kr-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 10px; }
.kr-head h3 { font-size: 14.5px; }
.kr-link { font-size: 12.5px; font-weight: 600; color: var(--accent-strong); }
.kr-pick { display: inline-flex; gap: 8px; align-items: center; font-size: 12.5px; }
.kr-pick select { height: 32px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface); max-width: 220px; }
.kr-sub { font-size: 13px; margin: 14px 0 6px; }
.kr-scroll { overflow-x: auto; }
.kr-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.kr-table th, .kr-table td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); }
.kr-row { display: grid; grid-template-columns: 80px minmax(40px, 1fr) auto; gap: 8px; align-items: center; font-size: 12px; padding: 3px 0; }
.kr-bar { display: flex; height: 10px; background: var(--surface-3); border-radius: var(--r-pill); overflow: hidden; }
.kr-bar span { flex-basis: 0; }
.g-A { background: var(--ok); }
.g-B { background: var(--accent); }
.g-C { background: var(--warn); }
.g-D { background: var(--danger); }
.kr-num { color: var(--ink-soft); }
.kr-note { font-size: 11.5px; margin: 8px 0 0; }
</style>
