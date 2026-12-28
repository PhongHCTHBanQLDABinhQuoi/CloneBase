<template>
  <div class="pc-card">
    <div class="pc-bar">
      <div style="display: flex; gap: 6px; align-items: center">
        <BaseButton variant="secondary" size="sm" @click="shift(-1)"><AppIcon name="chevronLeft" :size="14" /></BaseButton>
        <BaseButton variant="secondary" size="sm" @click="goToday">Hôm nay</BaseButton>
        <BaseButton variant="secondary" size="sm" @click="shift(1)"><AppIcon name="chevronRight" :size="14" /></BaseButton>
        <h3 style="margin: 0 0 0 8px; font-size: 15.5px">{{ title }}</h3>
        <span class="faint" style="font-size: 12.5px">{{ shownCount }} mục</span>
      </div>
      <div style="display: flex; gap: 6px; align-items: center; margin-left: auto; flex-wrap: wrap">
        <BaseButton :variant="view === 'month' ? 'primary' : 'secondary'" size="sm" @click="setView('month')">Tháng</BaseButton>
        <BaseButton :variant="view === 'week' ? 'primary' : 'secondary'" size="sm" @click="setView('week')">Tuần</BaseButton>
        <BaseButton :variant="view === 'day' ? 'primary' : 'secondary'" size="sm" @click="setView('day')">Ngày</BaseButton>
        <BaseButton variant="ghost" size="sm" @click="downloadIcs"><AppIcon name="download" :size="14" /><span>Tải .ics</span></BaseButton>
      </div>
    </div>

    <div v-if="availSources.length" class="pc-legend">
      <span v-for="s in availSources" :key="s.key" class="pc-src">
        <NCheckbox :checked="!hiddenSources.has(s.key)" @update:checked="(v) => toggleSource(s.key, v)">
          <span class="pc-dot" :style="{ background: colorOf(s.key) }" aria-hidden="true" />
          <span>{{ s.label }}<template v-if="!hiddenSources.has(s.key)"> ({{ s.count || 0 }})</template></span>
        </NCheckbox>
        <span v-if="s.error" class="pc-src-err" role="alert"><AppIcon name="alertTriangle" :size="12" /> {{ s.error }}</span>
      </span>
    </div>

    <StateView :state="viewState" icon="calendar" title="Không tải được lịch công tác" :message="errorMsg" @retry="load">
      <div :class="view === 'month' ? 'pc-month' : ['pc-week', { 'pc-one': view === 'day' }]">
        <template v-if="view === 'month'">
          <div v-for="w in WEEKDAYS" :key="w" class="pc-dow">{{ w }}</div>
        </template>
        <div
          v-for="d in dayList"
          :key="d.iso"
          :class="['pc-day', { other: d.other, off: d.off, 'off-am': d.offPart === 'morning', 'off-pm': d.offPart === 'afternoon', today: d.iso === today }]"
        >
          <div class="pc-dn tabular">
            <span>{{ view !== 'month' ? `${d.wd}, ` : '' }}{{ d.day }}{{ view !== 'month' ? `/${d.month}` : '' }}</span>
            <span
              v-if="d.holiday"
              :class="['pc-hol', { makeup: d.holiday.kind === 'makeup', half: !!d.offPart }]"
              :title="holTitle(d.holiday)"
            >{{ d.holiday.name }}<template v-if="d.offPart"> · {{ d.offPart === 'morning' ? 'nghỉ sáng' : 'nghỉ chiều' }}</template></span>
          </div>
          <button
            v-for="(it, idx) in (view !== 'month' ? d.items : d.items.slice(0, 4))"
            :key="idx"
            type="button"
            class="pc-ev"
            :style="{ borderLeftColor: colorOf(it.source) }"
            :title="tooltip(it)"
            @click="openEvent(it)"
          >
            <b v-if="!it.all_day">{{ hhmm(it.start) }}<template v-if="view === 'day' && it.end">–{{ hhmm(it.end) }}</template></b> {{ it.title }}<template v-if="view === 'day' && it.location"> · {{ it.location }}</template>
          </button>
          <button v-if="view === 'month' && d.items.length > 4" type="button" class="pc-more" @click="moreDay = d">
            +{{ d.items.length - 4 }} mục nữa
          </button>
        </div>
      </div>
    </StateView>

    <p class="faint pc-note">
      Lịch chỉ hiện các mục của chính bạn, theo đúng quyền xem ở từng phân hệ. Ô nền xám là ngày nghỉ, tên ngày chữ xanh là ngày làm bù.
      Bấm vào một mục để mở chi tiết.
    </p>

    <BaseModal :open="!!moreDay" :title="moreDay ? `Lịch ngày ${fmtDate(moreDay.iso)}` : ''" width="480px" @close="moreDay = null">
      <div v-if="moreDay" class="pc-more-list">
        <button v-for="(it, i) in moreDay.items" :key="i" type="button" class="pc-more-item" @click="openEvent(it)">
          <div class="bold">
            <span class="pc-dot" :style="{ background: colorOf(it.source) }" aria-hidden="true" />{{ it.title }}
            <span v-if="it.badge" class="pc-badge">{{ it.badge }}</span>
          </div>
          <div class="faint">{{ sourceLabel(it.source) }}<template v-if="!it.all_day"> · {{ hhmm(it.start) }}–{{ hhmm(it.end) }}</template><template v-if="it.location"> · {{ it.location }}</template></div>
        </button>
      </div>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { NCheckbox } from 'naive-ui';
import { portalApi } from '@/api/portal';
import { useToastStore } from '@/stores/toast';
import { useUrlState } from '@/composables/useUrlState';
import { fmtDate, pad2, todayIso } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';

const router = useRouter();
const toast = useToastStore();

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const HIDDEN_KEY = 'bql_portal_cal_hidden';

const today = todayIso();
const { state: urlState, sync } = useUrlState(
  { view: 'month', date: '' },
  {
    types: { view: 'string', date: 'date' },
    validators: { view: ['month', 'week', 'day'] }
  }
);
const view = computed(() => urlState.view || 'month');
const cursor = computed(() => urlState.date || today);
const loading = ref(true);
const errorMsg = ref('');
const sources = ref([]);
const items = ref([]);
const holidays = ref([]);
const moreDay = ref(null);

let initHidden = [];
try { initHidden = JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]'); } catch { initHidden = []; }
const hiddenSources = ref(new Set(Array.isArray(initHidden) ? initHidden : []));

// Sáu nguồn máy chủ trả ở /api/portal/calendar; mỗi nguồn một màu, dùng chung cho mục lịch và chú giải.
const SOURCE_COLORS = {
  tasks: 'var(--info)', meetings: 'var(--accent)', timeoff: 'var(--ok)',
  booking: 'var(--warn)', news: '#8b5cf6', esign: 'var(--danger)'
};
const colorOf = (k) => SOURCE_COLORS[k] || 'var(--ink-faint)';
const shownCount = computed(() => items.value.filter((it) => !hiddenSources.value.has(it.source)).length);
function tooltip(it) {
  const time = it.all_day ? 'Cả ngày' : `${hhmm(it.start)}–${hhmm(it.end)}`;
  return [it.title, sourceLabel(it.source), time, it.location].filter(Boolean).join('\n');
}

const availSources = computed(() => sources.value.filter((s) => s.available !== false));
const sourceLabel = (k) => sources.value.find((s) => s.key === k)?.label || k;

const parseYmd = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const addD = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
const mondayOf = (s) => { const d = parseYmd(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d); };
const hhmm = (s) => (String(s || '').length > 10 ? String(s).slice(11, 16) : '');

const range = computed(() => {
  if (view.value === 'day') return { from: cursor.value, to: cursor.value };
  if (view.value === 'week') {
    const from = mondayOf(cursor.value);
    return { from, to: addD(from, 6) };
  }
  const first = `${cursor.value.slice(0, 7)}-01`;
  const lastD = new Date(parseYmd(first).getFullYear(), parseYmd(first).getMonth() + 1, 0);
  return { from: mondayOf(first), to: addD(mondayOf(ymd(lastD)), 6) };
});

const title = computed(() =>
  view.value === 'day' ? `Ngày ${fmtDate(cursor.value)}`
  : view.value === 'week'
    ? `Tuần ${fmtDate(range.value.from)} – ${fmtDate(range.value.to)}`
    : `Tháng ${Number(cursor.value.slice(5, 7))}/${cursor.value.slice(0, 4)}`
);

const dayList = computed(() => {
  const holMap = new Map(holidays.value.map((h) => [h.date, h]));
  const visible = items.value.filter((it) => !hiddenSources.value.has(it.source));
  const out = [];
  for (let d = range.value.from; d <= range.value.to; d = addD(d, 1)) {
    const dt = parseYmd(d);
    const dow = dt.getDay();
    const hol = holMap.get(d);
    // `holidays[].part` của máy chủ: full | morning | afternoon (migration 0033_holidays.sql).
    // Chỉ `full` (hoặc thiếu trường) mới là nghỉ trọn ngày; nửa buổi phải hiện khác.
    const makeup = !!hol && hol.kind === 'makeup';
    const holPart = hol && !makeup ? String(hol.part || 'full') : '';
    const offPart = holPart === 'morning' || holPart === 'afternoon' ? holPart : '';
    const off = (!!hol && !makeup && !offPart) || ((dow === 0 || dow === 6) && !makeup);
    const dayItems = visible.filter((it) => {
      const a = String(it.start).slice(0, 10);
      const b = String(it.end || it.start).slice(0, 10);
      return d >= a && d <= b;
    });
    out.push({
      iso: d, day: dt.getDate(), month: dt.getMonth() + 1, wd: WEEKDAYS[(dow + 6) % 7],
      other: view.value === 'month' && d.slice(0, 7) !== cursor.value.slice(0, 7),
      off, offPart, holiday: hol, items: dayItems
    });
  }
  return out;
});

const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : 'ready'));

/** Mô tả ngày lễ theo đúng lời của phần Quản trị — Ngày nghỉ lễ. */
function holTitle(h) {
  if (!h) return '';
  if (h.kind === 'makeup') return `${h.name} — ngày làm bù`;
  const part = String(h.part || 'full');
  const label = part === 'morning' ? 'Nghỉ buổi sáng' : part === 'afternoon' ? 'Nghỉ buổi chiều' : 'Nghỉ cả ngày';
  return `${h.name} — ${label.toLowerCase()}`;
}

function toggleSource(key, checked) {
  const next = new Set(hiddenSources.value);
  if (checked) next.delete(key); else next.add(key);
  hiddenSources.value = next;
  try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next])); } catch { /* ignore */ }
  load();
}

function setView(v) {
  sync({ view: v });
  load();
}

function shift(delta) {
  const nextDate = view.value !== 'month'
    ? addD(cursor.value, delta * (view.value === 'week' ? 7 : 1))
    : (() => {
        const d = parseYmd(`${cursor.value.slice(0, 7)}-01`);
        d.setMonth(d.getMonth() + delta);
        return ymd(d);
      })();
  sync({ date: nextDate });
  load();
}
function goToday() { sync({ date: '' }); load(); }

function openEvent(it) {
  moreDay.value = null;
  if (!it?.link) return;
  const clean = String(it.link).replace(/^#/, '');
  router.push(clean.startsWith('/') ? clean : `/${clean}`);
}

async function downloadIcs() {
  try { await portalApi.downloadIcs(range.value.from, range.value.to); }
  catch (e) { toast.push(e.message || 'Không tải được tệp .ics.', 'error'); }
}

let seq = 0;
async function load() {
  const mine = ++seq;
  loading.value = true; errorMsg.value = '';
  // Có nguồn bị ẩn thì chỉ xin máy chủ các nguồn còn lại ('none' = ẩn hết).
  const keys = Object.keys(SOURCE_COLORS);
  const wanted = keys.filter((k) => !hiddenSources.value.has(k));
  const only = wanted.length === keys.length ? undefined : wanted.join(',') || 'none';
  try {
    const r = await portalApi.calendar(range.value.from, range.value.to, only);
    if (mine !== seq) return;
    sources.value = r?.sources || [];
    items.value = r?.items || [];
    holidays.value = r?.holidays || [];
  } catch (e) { if (mine === seq) errorMsg.value = e.message || 'Không tải được lịch công tác.'; }
  finally { if (mine === seq) loading.value = false; }
}

onMounted(load);
</script>

<style scoped>
.pc-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px 16px; }
.pc-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.pc-legend { display: flex; flex-wrap: wrap; gap: 10px 16px; margin-bottom: 12px; padding: 8px 10px; border-radius: var(--r-sm); background: var(--surface-2); }
.pc-month { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); border-top: 1px solid var(--border); border-left: 1px solid var(--border); }
.pc-week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); border-top: 1px solid var(--border); border-left: 1px solid var(--border); }
.pc-dow { padding: 7px; text-align: center; font-size: 12px; font-weight: 700; background: var(--surface-2); border-right: 1px solid var(--border); border-bottom: 1px solid var(--border); }
.pc-day { min-height: 96px; padding: 5px; border-right: 1px solid var(--border); border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 3px; }
.pc-day.off { background: var(--surface-2); }
/* Lễ nửa buổi: tô nền đúng nửa ngày được nghỉ, không tô cả ô như ngày nghỉ trọn. */
.pc-day.off-am { background: linear-gradient(to bottom, var(--surface-2) 0 50%, transparent 50% 100%); }
.pc-day.off-pm { background: linear-gradient(to bottom, transparent 0 50%, var(--surface-2) 50% 100%); }
.pc-day.other { opacity: 0.55; }
.pc-day.today { background: var(--accent-soft); }
.pc-dn { font-size: 11.5px; font-weight: 700; display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
.pc-hol { font-size: 10px; color: var(--warn); font-weight: 600; }
.pc-hol.makeup { color: var(--ok); }
.pc-hol.half { color: var(--accent-strong); font-weight: 500; }
.pc-src { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.pc-src-err { display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; color: var(--danger); }
.pc-dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 5px; }
.pc-badge { margin-left: 6px; font-size: 11px; font-weight: 600; padding: 1px 7px; border-radius: var(--r-pill); background: var(--warn-soft); color: var(--warn); }
.pc-note { font-size: 12px; margin: 10px 0 0; }
.pc-ev { border: none; border-left: 3px solid transparent; background: var(--info-soft); color: var(--info); border-radius: 4px; padding: 2px 5px; font-size: 11px; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pc-more { border: none; background: transparent; color: var(--accent-strong); font-size: 11px; font-weight: 600; text-align: left; padding: 0 3px; }
.pc-more-list { display: flex; flex-direction: column; gap: 6px; }
.pc-more-item { border: 1px solid var(--border); background: var(--surface-2); border-radius: var(--r-sm); padding: 8px 10px; text-align: left; }
@media (max-width: 768px) { .pc-week { grid-template-columns: 1fr; } }
</style>

<style scoped>
.pc-week.pc-one { grid-template-columns: minmax(0, 1fr); }
.pc-one .pc-ev { white-space: normal; }
</style>
