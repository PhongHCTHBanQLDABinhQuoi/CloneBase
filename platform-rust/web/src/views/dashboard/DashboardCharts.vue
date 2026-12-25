<template>
  <div ref="box" class="dch-box">
  <svg
    :viewBox="`0 0 ${W} ${H}`"
    :style="{ minWidth: W > boxW ? `${W}px` : undefined }"
    class="dch-svg"
    role="img"
    :aria-label="title"
  >
    <title>{{ title }}</title>

    <!-- Hatch patterns for column chart -->
    <defs v-if="type === 'column'">
      <pattern
        v-for="(s, i) in series"
        :key="i"
        :id="`${uid}-h${i}`"
        patternUnits="userSpaceOnUse"
        width="6"
        height="6"
        patternTransform="rotate(45)"
      >
        <rect width="6" height="6" :fill="s.light || '#f1f5f9'" />
        <line x1="0" y1="0" x2="0" y2="6" :stroke="s.color" stroke-width="2.2" />
      </pattern>
    </defs>

    <!-- Legend -->
    <g v-for="(s, i) in legendItems" :key="`lg-${i}`">
      <rect
        v-if="type === 'column'"
        :x="s.x"
        y="8"
        width="13"
        height="11"
        rx="2"
        :fill="s.style === 'outline' ? (s.light || '#fff') : s.style === 'hatch' ? `url(#${uid}-h${i})` : s.color"
        :stroke="s.color"
        :stroke-width="s.style === 'outline' ? 1.5 : 0.8"
      />
      <line
        v-else
        :x1="s.x"
        y1="14"
        :x2="s.x + 16"
        y2="14"
        :stroke="s.color"
        stroke-width="2.5"
        :stroke-dasharray="s.dash || 'none'"
      />
      <text :x="s.x + 20" y="18" class="dch-leg">{{ s.name }}</text>
    </g>

    <!-- Y grid & ticks -->
    <g v-for="(tk, i) in yTicks" :key="`yt-${i}`">
      <line :x1="L" :x2="W - R" :y1="yOf(tk)" :y2="yOf(tk)" class="dch-grid" />
      <text :x="L - 6" :y="yOf(tk) + 4" text-anchor="end" class="dch-axis">{{ Math.round(tk) }}</text>
    </g>

    <!-- Column bars -->
    <template v-if="type === 'column'">
      <g v-for="(c, ci) in categories" :key="`c-${ci}`">
        <g v-for="(s, si) in series" :key="`b-${si}`">
          <rect
            :x="barX(ci, si)"
            :y="yOf(c.values[si] || 0)"
            :width="Math.max(4, barW - 2)"
            :height="Math.max(1, T + plotH - yOf(c.values[si] || 0))"
            rx="2"
            :fill="s.style === 'outline' ? (s.light || '#fff') : s.style === 'hatch' ? `url(#${uid}-h${si})` : s.color"
            :stroke="s.color"
            :stroke-width="s.style === 'outline' ? 1.5 : 0"
            class="dch-click"
            @click="onSelect(c.links?.[si])"
          >
            <title>{{ c.full || c.label }} · {{ s.name }}: {{ c.values[si] || 0 }}</title>
          </rect>
          <text v-if="barW >= 12" :x="barX(ci, si) + (barW - 2) / 2" :y="yOf(c.values[si] || 0) - 4" text-anchor="middle" class="dch-val">
            {{ c.values[si] || 0 }}
          </text>
        </g>
        <text
          :x="groupCenter(ci)"
          :y="H - B + 16"
          :text-anchor="rotate ? 'end' : 'middle'"
          :transform="rotate ? `rotate(-35 ${groupCenter(ci)} ${H - B + 12})` : undefined"
          class="dch-lbl"
        >
          <title>{{ c.full || c.label }}</title>{{ short(c.label) }}
        </text>
      </g>
    </template>

    <!-- Line chart -->
    <template v-else>
      <polyline
        v-for="(s, si) in series"
        :key="`pl-${si}`"
        :points="polylineOf(si)"
        fill="none"
        :stroke="s.color"
        stroke-width="2.4"
        :stroke-dasharray="s.dash || 'none'"
        stroke-linejoin="round"
      />
      <g v-for="(p, pi) in points" :key="`pt-${pi}`">
        <text v-if="pi % labelEvery === 0" :x="ptX(pi)" :y="H - B + 16" text-anchor="middle" class="dch-lbl">{{ p.label }}</text>
        <circle
          v-for="(s, si) in series"
          :key="`d-${si}`"
          :cx="ptX(pi)"
          :cy="yOf(p.values[si] || 0)"
          r="3.8"
          :fill="si === 0 ? s.color : 'var(--surface)'"
          :stroke="s.color"
          stroke-width="1.8"
          class="dch-click"
          @click="onSelect(p.links?.[si])"
        >
          <title>{{ p.full || p.label }} · {{ s.name }}: {{ p.values[si] || 0 }}</title>
        </circle>
      </g>
    </template>

    <line :x1="L" :x2="W - R" :y1="T + plotH" :y2="T + plotH" class="dch-base" />
  </svg>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

const props = defineProps({
  type: { type: String, default: 'column' }, // column | line
  title: { type: String, default: '' },
  categories: { type: Array, default: () => [] },
  points: { type: Array, default: () => [] },
  series: { type: Array, default: () => [] }
});

const router = useRouter();
const uid = `dch-${Math.random().toString(36).slice(2, 7)}`;
// Bề rộng vẽ theo cột lưới đang chứa biểu đồ, để chữ giữ nguyên cỡ thay vì co theo ảnh.
const box = ref(null);
const boxW = ref(640);
let observer = null;
onMounted(() => {
  observer = new ResizeObserver(([e]) => { if (e.contentRect.width) boxW.value = Math.round(e.contentRect.width); });
  observer.observe(box.value);
});
onBeforeUnmount(() => observer?.disconnect());

const rotate = computed(() => props.type === 'column' && props.categories.length > 7);
const L = 40;
const R = 16;
const T = 38;
const B = computed(() => (rotate.value ? 70 : 38));
const H = computed(() => 222 + B.value);
// Nhiều phòng quá thì giữ mỗi nhóm tối thiểu 44px và cho cuộn ngang.
const W = computed(() => Math.max(boxW.value, 300, props.type === 'column' ? L + R + props.categories.length * 44 : 0));
const plotW = computed(() => W.value - L - R);
const plotH = 184;
const labelEvery = computed(() => Math.max(1, Math.ceil((props.points.length * 40) / Math.max(1, plotW.value))));

const maxVal = computed(() => {
  const vals = props.type === 'column'
    ? props.categories.flatMap((c) => c.values || [])
    : props.points.flatMap((p) => p.values || []);
  const m = Math.max(1, ...vals);
  const raw = m / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = raw / p;
  const step = Math.max(1, (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p);
  return step * 4;
});

const yTicks = computed(() => [0, 0.25, 0.5, 0.75, 1].map((f) => maxVal.value * f));
const yOf = (v) => T + plotH - (Math.max(0, v) / maxVal.value) * plotH;

const gw = computed(() => plotW.value / Math.max(1, props.categories.length));
const barW = computed(() => Math.max(6, Math.min(24, (gw.value - 10) / Math.max(1, props.series.length))));
const barX = (ci, si) => L + ci * gw.value + (gw.value - barW.value * props.series.length) / 2 + si * barW.value;
const groupCenter = (ci) => L + ci * gw.value + gw.value / 2;

const ptX = (i) => L + (props.points.length <= 1 ? plotW.value / 2 : (i * plotW.value) / (props.points.length - 1));
const polylineOf = (si) => props.points.map((p, i) => `${ptX(i)},${yOf(p.values[si] || 0)}`).join(' ');

const legendItems = computed(() => {
  let x = L;
  return props.series.map((s) => {
    const item = { ...s, x };
    x += 34 + (s.name || '').length * 6.5;
    return item;
  });
});

function short(s) {
  const str = String(s || '');
  return str.length > 12 ? `${str.slice(0, 11)}…` : str;
}

function onSelect(link) {
  if (!link) return;
  const clean = String(link).replace(/^#/, '');
  router.push(clean.startsWith('/') ? clean : `/${clean}`);
}
</script>

<style scoped>
.dch-box { overflow-x: auto; }
.dch-svg { width: 100%; height: auto; display: block; font-family: var(--font); }
.dch-grid { stroke: var(--border); stroke-width: 1; }
.dch-base { stroke: var(--border-strong); stroke-width: 1; }
.dch-axis { font-size: 11px; fill: var(--ink-faint); }
.dch-leg { font-size: 11.5px; fill: var(--ink-soft); }
.dch-val { font-size: 10.5px; fill: var(--ink); font-variant-numeric: tabular-nums; }
.dch-lbl { font-size: 10.5px; fill: var(--ink-soft); }
.dch-click { cursor: pointer; }
@media print { .dch-box { overflow: visible; } .dch-svg { min-width: 0 !important; } }
</style>
