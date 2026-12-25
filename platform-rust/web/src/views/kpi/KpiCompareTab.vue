<template>
  <div>
    <div class="kpi-bar">
      <select v-model="f.scope" aria-label="Phạm vi" @change="load()">
        <option value="user">Cá nhân</option>
        <option v-if="meta.perms.viewAll || meta.perms.managedDeptIds?.length" value="dept">Phòng</option>
        <option v-if="meta.perms.viewAll" value="org">Toàn Ban</option>
      </select>
      <UserSelect v-if="f.scope === 'user' && (meta.perms.viewAll || meta.perms.managedDeptIds?.length)" v-model="f.user_id" class="kpi-select" placeholder="Bản thân" @update:model-value="load()" />
      <DeptSelect v-if="f.scope === 'dept'" v-model="f.dept_id" class="kpi-select" @update:model-value="load()" />
      <select v-model="f.kind" aria-label="Loại kỳ" @change="load()"><option value="month">Theo tháng</option><option value="quarter">Theo quý</option></select>
      <input v-model.number="f.from_year" type="number" min="2020" max="2100" class="kpi-score" aria-label="Từ năm" @change="load()" />
      <input v-model.number="f.to_year" type="number" min="2020" max="2100" class="kpi-score" aria-label="Đến năm" @change="load()" />
      <span class="kpi-spacer" />
      <BaseButton variant="secondary" size="sm" :loading="busy" :disabled="view.state !== 'ready'" @click="run(() => kpiApi.exportCompare({ ...f }))">Xuất Excel</BaseButton>
    </div>
    <StateView :state="view.state" :message="view.message" title="" @retry="load">
      <template v-if="data">
        <h3>{{ data.subject.label }}</h3>
        <p class="faint">{{ data.trend.label }}</p>
        <div class="kpi-bar">
          <BaseButton size="sm" :variant="chart === 'line' ? 'accent' : 'secondary'" @click="chart = 'line'">Đường</BaseButton>
          <BaseButton size="sm" :variant="chart === 'bar' ? 'accent' : 'secondary'" @click="chart = 'bar'">Cột</BaseButton>
          <span v-for="(s, i) in data.series" :key="s.key" class="faint"><i class="kpi-legend" :style="{ background: COLORS[i % COLORS.length] }" />{{ s.label }}</span>
        </div>
        <div class="table-wrap">
          <svg :viewBox="`0 0 ${W} 240`" :style="{ minWidth: `${Math.min(W, 560)}px`, width: '100%', maxWidth: '760px' }" role="img" :aria-label="`Biểu đồ điểm qua ${data.periods.length} kỳ. Số liệu chi tiết ở bảng bên dưới.`">
            <g v-for="t in [90, 75, 50, 0]" :key="t">
              <line x1="30" :x2="W" :y1="yOf(t)" :y2="yOf(t)" stroke="var(--border-strong)" :stroke-dasharray="t ? '4 3' : ''" />
              <text x="2" :y="yOf(t) + 3" font-size="10" fill="currentColor">{{ t }}</text>
            </g>
            <text v-for="(p, i) in data.periods" :key="p.key" :x="xOf(i)" y="232" font-size="10" text-anchor="middle" fill="currentColor">{{ p.label }}</text>
            <g v-for="(s, si) in data.series" :key="s.key">
              <polyline v-if="chart === 'line'" :points="linePoints(s)" fill="none" :stroke="COLORS[si % COLORS.length]" stroke-width="2" />
              <template v-for="(pt, i) in s.points" :key="i">
                <template v-if="pt.value != null && !pt.suppressed">
                  <circle v-if="chart === 'line'" :cx="xOf(i)" :cy="yOf(pt.value)" r="3" :fill="COLORS[si % COLORS.length]" />
                  <rect v-else :x="xOf(i) - 7 * data.series.length + 14 * si" :y="yOf(pt.value)" width="12" :height="yOf(0) - yOf(pt.value)" :fill="COLORS[si % COLORS.length]" />
                  <text :x="chart === 'line' ? xOf(i) : xOf(i) - 7 * data.series.length + 14 * si + 6" :y="yOf(pt.value) - 6 - (chart === 'line' ? si * 9 : 0)" font-size="9" text-anchor="middle" fill="currentColor">{{ num(pt.value) }}</text>
                </template>
              </template>
            </g>
          </svg>
        </div>
        <div class="table-wrap">
          <table class="kpi-table">
            <thead><tr><th>Kỳ</th><th v-for="s in data.series" :key="s.key" class="r">{{ s.label }}</th><th class="r">Thay đổi</th><th v-for="k in RANK_KEYS" :key="k" class="r">{{ k }}</th></tr></thead>
            <tbody>
              <tr v-for="(p, i) in data.periods" :key="p.key">
                <td>{{ p.long }}</td>
                <td v-for="s in data.series" :key="s.key" class="r">
                  <span v-if="s.points[i].suppressed" class="faint">Ẩn (nhóm dưới 5 người)</span>
                  <template v-else>
                    {{ num(s.points[i].value) }}
                    <span v-if="s.points[i].rank" class="faint"> · {{ rankLabel(s.points[i].rank) }}</span>
                    <span v-else-if="s.points[i].n != null && s.key !== 'user'" class="faint"> ({{ s.points[i].n }} người)</span>
                  </template>
                </td>
                <td class="r" :class="deltaClass(data.series[0]?.points[i].delta)">{{ data.series[0]?.points[i].delta > 0 ? '+' : '' }}{{ num(data.series[0]?.points[i].delta) }}</td>
                <td v-for="k in RANK_KEYS" :key="k" class="r">{{ groupSeries?.points[i].suppressed ? '—' : (groupSeries?.points[i].ranks?.[k] ?? '—') }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <BaseCard v-if="data.members?.length" class="kpi-block">
          <h3>Theo người</h3>
          <div class="kpi-bar"><input v-model="find" type="search" placeholder="Tìm nhanh theo tên..." aria-label="Tìm theo tên" /></div>
          <div class="table-wrap">
            <table class="kpi-table">
              <thead><tr><th>Họ và tên</th><th v-for="p in data.periods" :key="p.key" class="r">{{ p.label }}</th><th class="r">Bình quân</th><th>Xu hướng</th></tr></thead>
              <tbody>
                <tr v-for="m in data.members.filter((x) => !find || normText(x.full_name).includes(normText(find)))" :key="m.user_id">
                  <td>{{ m.full_name }}</td><td v-for="(v, i) in m.values" :key="i" class="r">{{ num(v) }}</td>
                  <td class="r">{{ num(m.average) }}</td><td>{{ TRENDS[m.trend] || '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </BaseCard>
      </template>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { normText } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { kpiApi } from '@/api/kpi';
import { num, rankLabel, thisYear, useLoad, useRun } from './kpiShared';

defineProps({ meta: { type: Object, required: true } });
const TRENDS = { up: 'Tăng', down: 'Giảm', flat: 'Ổn định' };
const { busy, run } = useRun();
const f = reactive({ scope: 'user', kind: 'month', from_year: thisYear(), to_year: thisYear(), user_id: null, dept_id: null });
const { data, view, load } = useLoad(() => kpiApi.compare({ ...f }), { isEmpty: (r) => !r?.periods?.length });
const chart = ref('line');
const find = ref('');
const COLORS = ['var(--accent)', '#d97706', '#64748b'];
const RANK_KEYS = ['HTXS', 'HTT', 'HT', 'KHT'];
// Cột đếm xếp loại lấy của chuỗi nhóm (phòng / toàn Ban); xem cá nhân thì dùng chuỗi đầu có số đếm.
const groupSeries = computed(() => data.value?.series?.find((s) => s.key !== 'user') || data.value?.series?.[0]);
const W = computed(() => Math.max(560, (data.value?.periods?.length || 1) * 80 + 40));
const xOf = (i) => 30 + ((i + 0.5) * (W.value - 30)) / (data.value.periods.length || 1);
const yOf = (v) => 210 - (Math.max(0, Math.min(100, v)) / 100) * 190;
const linePoints = (s) => s.points.map((p, i) => (p.value != null && !p.suppressed ? `${xOf(i)},${yOf(p.value)}` : null)).filter(Boolean).join(' ');
const deltaClass = (d) => (d > 0 ? 'kpi-up' : d < 0 ? 'kpi-down' : '');
onMounted(load);
</script>

<style scoped>
.kpi-up { color: var(--ok); }
.kpi-down { color: var(--danger); }
.kpi-legend { display: inline-block; width: 10px; height: 10px; margin-right: 4px; border-radius: 2px; }
</style>
