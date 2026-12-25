<!-- Giải ngân theo tháng: cột = % giải ngân trong tháng, đường liền = lũy kế (đến tháng tham chiếu), đường đứt = chỉ tiêu. -->
<template>
  <div v-if="!chart || !chart.plan" class="ipm-empty-line">Chưa có kế hoạch vốn năm {{ chart?.year || '' }} để vẽ biểu đồ.</div>
  <div v-else>
    <div class="mc-scroll">
      <svg class="mc" :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="`Giải ngân theo tháng năm ${chart.year}`">
        <g v-for="g in grid" :key="g">
          <line class="mc-grid" :x1="L" :x2="W - R" :y1="y(g)" :y2="y(g)" />
          <text class="mc-axis" :x="L - 6" :y="y(g) + 4" text-anchor="end">{{ g }}%</text>
        </g>
        <g v-for="(m, i) in points" :key="m.m">
          <rect class="mc-bar" :x="x(i) - cw * 0.28" :y="y(m.monthPct)" :width="cw * 0.56" :height="Math.max(0, y(0) - y(m.monthPct))" rx="3" />
          <text class="mc-axis" :x="x(i)" :y="H - 8" text-anchor="middle">T{{ m.m }}</text>
        </g>
        <polyline class="mc-target" :points="targetLine" />
        <polyline v-if="cumLine" class="mc-line" :points="cumLine" />
        <circle v-for="(m, i) in shown" :key="m.m" class="mc-dot" :cx="x(i)" :cy="y(m.rate)" r="4" />
        <!-- Vùng rê chuột rộng cả cột tháng -->
        <rect v-for="(m, i) in points" :key="`h${m.m}`" class="mc-hit" :x="L + cw * i" :y="T" :width="cw" :height="H - T - B">
          <title>Tháng {{ m.m }}: giải ngân {{ fmtMoney(m.amount) }} ({{ fmtPct(m.monthPct) }} kế hoạch) · lũy kế {{ fmtPct(m.rate) }} · chỉ tiêu {{ fmtPct(m.target) }}</title>
        </rect>
      </svg>
    </div>
    <div class="mc-legend">
      <span><i class="lg-bar"></i>Giải ngân trong tháng (% kế hoạch)</span>
      <span><i class="lg-line"></i>Lũy kế</span>
      <span><i class="lg-target"></i>Chỉ tiêu lũy kế</span>
    </div>
    <details class="mc-details">
      <summary>Số liệu theo tháng</summary>
      <div class="mc-scroll">
        <table class="mc-table">
          <thead><tr><th>Tháng</th><th>Trong tháng (đồng)</th><th>Lũy kế (đồng)</th><th>Tỷ lệ lũy kế</th><th>Chỉ tiêu</th></tr></thead>
          <tbody>
            <tr v-for="m in points" :key="m.m">
              <td>Tháng {{ m.m }}</td><td>{{ fmtMoney(m.amount, false) }}</td><td>{{ fmtMoney(m.cum, false) }}</td><td>{{ fmtPct(m.rate) }}</td><td>{{ fmtPct(m.target) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { fmtMoney, fmtPct } from './ipmUtil';

const props = defineProps({
  /** `chart` của `/api/ipm/capital/summary`: { year, plan, months[], ref_month } */
  chart: { type: Object, default: null }
});

const W = 760;
const H = 260;
const L = 46;
const R = 12;
const T = 14;
const B = 30;
const cw = (W - L - R) / 12;

const points = computed(() => ((props.chart && props.chart.months) || []).map((m) => ({ ...m, monthPct: props.chart.plan ? (m.amount / props.chart.plan) * 100 : 0 })));
// Năm sau năm hiện tại (ref_month = 0) chưa có lũy kế để vẽ; số liệu vẫn xem được ở bảng.
const shown = computed(() => points.value.slice(0, props.chart?.ref_month || 0));
const top = computed(() => Math.ceil(Math.max(100, ...points.value.flatMap((m) => [m.rate, m.target, m.monthPct])) / 25) * 25);
const grid = computed(() => Array.from({ length: top.value / 25 + 1 }, (_, i) => i * 25));
const x = (i) => L + cw * i + cw / 2;
const y = (p) => T + (H - T - B) * (1 - Math.max(0, p) / top.value);
const targetLine = computed(() => points.value.map((m, i) => `${x(i)},${y(m.target)}`).join(' '));
const cumLine = computed(() => shown.value.map((m, i) => `${x(i)},${y(m.rate)}`).join(' '));
</script>

<style scoped>
.mc-scroll { overflow-x: auto; }
.mc { width: 100%; min-width: 480px; height: auto; display: block; }
.mc-grid { stroke: var(--border); stroke-width: 1; }
.mc-axis { fill: var(--ink-faint); font-size: 11px; }
.mc-bar { fill: var(--accent); opacity: 0.35; }
.mc-line { fill: none; stroke: var(--accent); stroke-width: 2; }
.mc-dot { fill: var(--accent); stroke: var(--surface); stroke-width: 2; }
.mc-target { fill: none; stroke: var(--warn); stroke-width: 2; stroke-dasharray: 6 4; }
.mc-hit { fill: transparent; }
.mc-hit:hover { fill: var(--ink); opacity: 0.06; }
.mc-legend { display: flex; gap: 16px; flex-wrap: wrap; font-size: 12px; color: var(--ink-soft); margin-top: 6px; }
.mc-legend i { display: inline-block; width: 16px; margin-right: 6px; vertical-align: middle; }
.lg-bar { height: 10px; background: var(--accent); opacity: 0.35; border-radius: 3px; }
.lg-line { border-top: 2px solid var(--accent); }
.lg-target { border-top: 2px dashed var(--warn); }
.mc-details { margin-top: 10px; font-size: 12.5px; }
.mc-details summary { cursor: pointer; color: var(--ink-soft); }
.mc-table { width: 100%; border-collapse: collapse; margin-top: 8px; font-variant-numeric: tabular-nums; }
.mc-table th, .mc-table td { padding: 4px 8px; border-bottom: 1px solid var(--border); text-align: right; }
.mc-table th:first-child, .mc-table td:first-child { text-align: left; }
</style>
