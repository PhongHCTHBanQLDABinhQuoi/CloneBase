<template>
  <div>
    <PageHeader title="Cuộc họp &amp; Lịch công tác" subtitle="Lịch tuần, phòng họp, chương trình, biên bản và kết luận giao việc">
      <template #actions>
        <BaseButton variant="secondary" @click="reload">
          <AppIcon name="refresh" :size="15" /><span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="openCreate()">
          <AppIcon name="plus" :size="15" /><span>Tạo cuộc họp</span>
        </BaseButton>
      </template>
    </PageHeader>

    <SubNav :model-value="tab" :tabs="tabs" aria-label="Phân mục cuộc họp" @update:model-value="switchTab" />

    <StateView :state="metaState" :message="metaError" @retry="loadMeta">
      <div class="mt-tiles">
        <button type="button" class="mt-tile" @click="goList('invites')">
          <StatTile label="Lời mời chờ tôi phản hồi" :value="counts.invites ?? '—'" icon="clock" tone="warn" />
        </button>
        <button type="button" class="mt-tile" @click="goList('mine')">
          <StatTile label="Cuộc họp sắp tới của tôi" :value="counts.mine ?? '—'" icon="video" tone="accent" />
        </button>
        <button type="button" class="mt-tile" @click="goList('created')">
          <StatTile label="Tôi tổ chức (sắp tới)" :value="counts.created ?? '—'" icon="userCheck" tone="info" />
        </button>
        <button type="button" class="mt-tile" @click="switchTab('rooms')">
          <StatTile label="Phòng họp đang dùng" :value="activeRooms" icon="building" tone="ok" />
        </button>
      </div>

      <WeekTab v-if="tab === 'week'" :key="`w${version}`" :meta="meta" @open="openDetail" @create="openCreate" />
      <ListTab v-else-if="tab === 'list'" :key="`l${version}`" v-model:scope="listScope" :meta="meta" @open="openDetail" />
      <RoomsTab v-else-if="tab === 'rooms'" :key="`r${version}`" :meta="meta" @open="openDetail" @create="openCreate" @changed="loadMeta" />
      <SeriesTab v-else-if="tab === 'series'" :key="`s${version}`" :meta="meta" @open="openSeries" @create="openCreate" @changed="reload" />
      <StatsTab v-else-if="tab === 'stats' && meta.perms.stats" :meta="meta" />
      <TemplatesTab v-else-if="tab === 'templates' && meta.perms.templates" :meta="meta" />
    </StateView>

    <MeetingDrawer
      :open="!!detailId"
      :meeting-id="detailId"
      :meta="meta"
      :version="version"
      @close="closeDetail"
      @changed="reload"
      @edit="onEdit"
      @series="openSeries"
      @duplicate="openCreate"
    />
    <SeriesDrawer
      :open="!!seriesId"
      :series-id="seriesId"
      :version="version"
      @close="closeSeries"
      @changed="reload"
      @edit="onEditSeries"
      @open="openDetail"
    />
    <MeetingFormModal
      :open="form.open"
      :mode="form.mode"
      :meeting="form.meeting"
      :series="form.series"
      :prefill="form.prefill"
      :meta="meta"
      @close="form.open = false"
      @saved="onSaved"
    />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { meetingsApi } from '@/api/meetings';
import { useDirectoryStore } from '@/stores/directory';
import { useUrlQuery } from '@/composables/useUrlQuery';
import PageHeader from '@/components/ui/PageHeader.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StatTile from '@/components/ui/StatTile.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import WeekTab from './meetings/WeekTab.vue';
import ListTab from './meetings/ListTab.vue';
import RoomsTab from './meetings/RoomsTab.vue';
import SeriesTab from './meetings/SeriesTab.vue';
import StatsTab from './meetings/StatsTab.vue';
import TemplatesTab from './meetings/TemplatesTab.vue';
import MeetingDrawer from './meetings/MeetingDrawer.vue';
import SeriesDrawer from './meetings/SeriesDrawer.vue';
import MeetingFormModal from './meetings/MeetingFormModal.vue';

const dir = useDirectoryStore();
const { route, setQuery, getParam } = useUrlQuery();

const meta = ref({ kinds: {}, perms: {}, rooms: [], series: {} });
const metaLoading = ref(true);
const metaError = ref('');
const counts = ref({});
const version = ref(0);

const tabs = computed(() => {
  const list = [
    { key: 'week', label: 'Lịch tuần' },
    { key: 'list', label: 'Cuộc họp', count: counts.value.invites || null },
    { key: 'rooms', label: 'Phòng họp' },
    { key: 'series', label: 'Lặp lại' }
  ];
  if (meta.value.perms?.stats) list.push({ key: 'stats', label: 'Thống kê' });
  if (meta.value.perms?.templates) list.push({ key: 'templates', label: 'Mẫu văn bản' });
  return list;
});

const tab = ref(getParam('tab', 'week'));
const listScope = ref(getParam('scope', 'mine'));
const detailId = ref(Number(getParam('id')) || null);
const seriesId = ref(Number(getParam('series')) || null);
const form = reactive({ open: false, mode: 'create', meeting: null, series: null, prefill: null });

const metaState = computed(() => (metaLoading.value ? 'loading' : metaError.value ? 'error' : 'ready'));
const activeRooms = computed(() => (meta.value.rooms || []).filter((r) => r.active).length);

function switchTab(next) { tab.value = next; setQuery({ tab: next === 'week' ? '' : next }); }
function goList(scope) { listScope.value = scope; switchTab('list'); }
function openDetail(id) { seriesId.value = null; detailId.value = id; setQuery({ id, series: '' }); }
function closeDetail() { detailId.value = null; setQuery({ id: '' }); }
function openSeries(id) { detailId.value = null; seriesId.value = id; setQuery({ series: id, id: '' }); }
function closeSeries() { seriesId.value = null; setQuery({ series: '' }); }

function openForm(mode, extra = {}) {
  Object.assign(form, { mode, meeting: null, series: null, prefill: null }, extra, { open: true });
}
function openCreate(prefill) { openForm('create', { prefill: prefill || null }); }
function onEdit({ meeting, following }) { openForm(following ? 'following' : 'edit', { meeting }); }
function onEditSeries(series) { openForm('series', { series }); }

function onSaved({ id, seriesId: sid }) {
  form.open = false;
  reload();
  if (id) openDetail(id);
  else if (sid) openSeries(sid);
}

async function loadCounts() {
  try { counts.value = await meetingsApi.counts(); } catch { counts.value = {}; }
}
async function loadMeta() {
  metaError.value = '';
  try {
    const m = await meetingsApi.meta();
    meta.value = { ...m, perms: m?.perms || {}, rooms: m?.rooms || [] };
  } catch (e) {
    metaError.value = e.message;
  } finally {
    metaLoading.value = false;
  }
}
function reload() {
  version.value += 1;
  loadMeta();
  loadCounts();
}

watch(() => route.query.id, (v) => { if (route.path === '/meetings') detailId.value = Number(v) || null; });

onMounted(() => {
  dir.load();
  loadMeta();
  loadCounts();
  if (getParam('new') === '1') openCreate();
});
</script>

<style>
.mt-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
.mt-tile { border: 0; background: transparent; padding: 0; text-align: left; display: flex; flex-direction: column; }
.mt-input { height: 34px; padding: 0 10px; border: 1px solid var(--border-strong); border-radius: var(--r-xs); background: var(--surface); color: var(--ink); min-width: 0; }
.mt-input:disabled { opacity: 0.6; }
.mt-sel { width: 180px; }
.mt-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mt-between { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.mt-stack { display: flex; flex-direction: column; gap: 10px; }
.mt-card { border: 1px solid var(--border); border-radius: var(--r); background: var(--surface); padding: 10px 12px; font-size: 13px; }
.mt-soft { background: var(--surface-2); }
.mt-h { font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--ink-faint); margin: 6px 0 0; }
.mt-pre { white-space: pre-wrap; overflow-wrap: anywhere; }
.mt-title-cell { font-weight: 600; color: var(--ink); overflow-wrap: anywhere; }
.mt-link { border: 0; background: transparent; padding: 0; color: var(--accent-strong); font-weight: 600; text-align: left; }
.mt-warn { border: 1px solid var(--warn-border); background: var(--warn-soft); color: var(--warn); border-radius: var(--r); padding: 9px 12px; font-size: 12.5px; }
.mt-kv { display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: 6px 12px; font-size: 13.5px; margin: 0; }
.mt-kv dt { color: var(--ink-faint); }
.mt-kv dd { margin: 0; overflow-wrap: anywhere; }
.mt-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.mt-table th, .mt-table td { border: 1px solid var(--border); padding: 6px 8px; text-align: left; vertical-align: top; }
.mt-table th { background: var(--surface-2); font-size: 11.5px; color: var(--ink-soft); }
.mt-num { text-align: right !important; font-variant-numeric: tabular-nums; }
@media (max-width: 900px) { .mt-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .mt-sel { width: 100%; } .mt-kv { grid-template-columns: 1fr; } }
</style>
