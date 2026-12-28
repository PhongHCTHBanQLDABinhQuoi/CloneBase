<template>
  <div>
    <div class="bar">
      <NSelect :value="viewId" :options="viewOptions" clearable placeholder="Chế độ xem" size="small" style="width: 210px" @update:value="selectView" />
      <NSelect :value="state.mode" :options="MODES" size="small" style="width: 125px" @update:value="setMode" />
      <NSelect v-if="state.mode === 'kanban'" v-model:value="state.group_col" :options="groupOptions" placeholder="Nhóm theo cột" size="small" style="width: 180px" @update:value="reload" />
      <NSelect v-if="state.mode === 'calendar'" v-model:value="state.date_col" :options="colsOfType('date')" placeholder="Cột ngày" size="small" style="width: 180px" @update:value="reload" />
      <NSelect v-if="state.mode === 'calendar'" v-model:value="state.end_col" :options="colsOfType('date').filter((o) => o.value !== state.date_col)" clearable placeholder="Đến ngày (khoảng)" size="small" style="width: 180px" @update:value="reload" />
      <NSelect v-if="state.mode === 'calendar'" v-model:value="state.cal" :options="[{ value: 'month', label: 'Theo tháng' }, { value: 'week', label: 'Theo tuần' }]" size="small" aria-label="Kiểu lịch" style="width: 130px" @update:value="reload" />
      <NSelect v-if="state.mode === 'gallery'" v-model:value="state.cover_col" :options="colsOfType('file')" clearable placeholder="Cột ảnh bìa" size="small" style="width: 180px" />
      <NInput :value="state.q" placeholder="Tìm trong bảng..." clearable size="small" style="width: 210px" @update:value="onSearch" />
      <BaseButton variant="secondary" size="sm" @click="panelOpen = !panelOpen">
        <AppIcon name="filter" :size="14" /><span>Lọc / Sắp xếp{{ state.filters.length + state.sort.length ? ` (${state.filters.length + state.sort.length})` : '' }}</span>
      </BaseButton>
      <NPopover trigger="click" placement="bottom-start">
        <template #trigger>
          <BaseButton variant="secondary" size="sm"><AppIcon name="eye" :size="14" /><span>Cột</span></BaseButton>
        </template>
        <div class="colpick">
          <label class="faint">Cố định cột bên trái</label>
          <NSelect :value="state.freeze || 0" :options="[0, 1, 2, 3].map((n) => ({ value: n, label: n ? `${n} cột đầu` : 'Không' }))" size="small" style="width: 200px" :to="false" @update:value="(v) => (state.freeze = v || null)" />
          <label class="faint">Nhóm dòng trong Lưới theo</label>
          <NSelect :value="state.group_by" :options="groupByOptions" clearable size="small" style="width: 200px" :to="false" @update:value="setGroupBy" />
          <NCheckbox v-for="c in table.columns" :key="c.id" :checked="!state.hidden.includes(c.id)" @update:checked="(v) => toggleCol(c.id, v)">{{ c.name }}</NCheckbox>
        </div>
      </NPopover>
      <BaseButton variant="ghost" size="sm" @click="openViewModal(null)">Lưu chế độ xem</BaseButton>
      <template v-if="currentView && canEditView">
        <BaseButton variant="ghost" size="sm" @click="openViewModal(currentView)">Cập nhật</BaseButton>
        <BaseButton variant="ghost" size="sm" @click="confirm = 'view'">Xóa chế độ xem</BaseButton>
      </template>
      <span class="spacer" />
      <BaseButton v-if="checked.length && table.perm.edit" variant="danger" size="sm" @click="confirm = 'bulk'">Xóa {{ checked.length }} dòng</BaseButton>
      <NDropdown trigger="click" :options="[{ key: 'xlsx', label: 'Excel (.xlsx)' }, { key: 'csv', label: 'CSV' }]" @select="exportFile">
        <BaseButton variant="secondary" size="sm" :loading="exporting"><AppIcon name="download" :size="14" /><span>Xuất</span></BaseButton>
      </NDropdown>
      <BaseButton v-if="table.perm.edit" variant="secondary" size="sm" @click="importOpen = true"><AppIcon name="upload" :size="14" /><span>Nhập</span></BaseButton>
      <BaseButton v-if="table.perm.edit" size="sm" @click="openRecord(null)"><AppIcon name="plus" :size="14" /><span>Thêm bản ghi</span></BaseButton>
    </div>

    <FilterSortPanel v-if="panelOpen" :columns="valueCols" :state="state" @apply="reload" />

    <div v-if="state.mode === 'kanban' && !groupCol" class="note">Kanban cần một cột kiểu “Chọn một”.</div>
    <div v-else-if="state.mode === 'calendar' && !dateCol" class="note">Lịch cần một cột kiểu “Ngày”.</div>
    <template v-else>
      <div v-if="state.mode === 'calendar'" class="cal-head">
        <BaseButton variant="secondary" size="sm" :aria-label="state.cal === 'week' ? 'Tuần trước' : 'Tháng trước'" @click="shiftCal(-1)"><AppIcon name="chevronLeft" :size="14" /></BaseButton>
        <b>{{ calTitle }}</b>
        <BaseButton variant="secondary" size="sm" :aria-label="state.cal === 'week' ? 'Tuần sau' : 'Tháng sau'" @click="shiftCal(1)"><AppIcon name="chevronRight" :size="14" /></BaseButton>
        <span v-if="table.perm.edit" class="faint">Kéo sự kiện để đổi ngày, hoặc dùng Alt + mũi tên.</span>
      </div>
      <p v-if="!error && state.mode !== 'grid' && state.mode !== 'gallery' && total > rows.length" class="faint">Đang hiện {{ rows.length }} trên {{ total }} bản ghi; hãy lọc bớt để thấy đủ.</p>

      <StateView :state="viewState" icon="table" :title="emptyTitle" :message="error" @retry="load">
        <InlineGrid
          v-if="state.mode === 'grid'"
          :columns="shownCols"
          :rows="rows"
          :sort="state.sort"
          :checkable="table.perm.edit"
          :checked-keys="checked"
          :editable="table.perm.edit"
          :saving-key="savingKey"
          :total="total"
          :summary="state.summary || {}"
          :summary-values="summaryValues"
          :widths="state.widths || {}"
          :freeze="state.freeze || 0"
          :group-column="groupByCol"
          :groups="groups"
          @set-summary="setSummary"
          @resize="setWidth"
          @update:checked-keys="(k) => (checked = k)"
          @open="(id) => openRecord(id)"
          @toggle-sort="toggleSort"
          @save-cell="saveCell"
        />

        <div v-else-if="state.mode === 'kanban'" class="kanban">
          <section v-for="lane in lanes" :key="lane.value ?? ''" class="lane" @dragover.prevent @drop="drop(lane.value)">
            <header><span>{{ lane.label }}</span><span class="faint">{{ lane.items.length }}</span></header>
            <article v-for="r in lane.items" :key="r.id" class="card" :draggable="table.perm.edit" tabindex="0" @dragstart="dragged = r" @click="openRecord(r.id)" @keydown.enter="openRecord(r.id)">
              <b>{{ r.label || `Bản ghi ${r.seq}` }}</b>
              <div v-for="c in cardCols" :key="c.id" class="card-line"><span class="faint">{{ c.name }}:</span> <CellValue :column="c" :record="r" /></div>
            </article>
            <button v-if="table.perm.edit" type="button" class="add" @click="openRecord(null, lane.value === null ? null : { [groupCol.key]: lane.value })">+ Thêm</button>
          </section>
        </div>

        <div v-else-if="state.mode === 'calendar'" class="cal">
          <div v-for="d in WEEK" :key="d" class="cal-wd">{{ d }}</div>
          <div v-for="(cell, i) in calendarCells" :key="i" class="cal-day" :class="{ off: !cell, week: state.cal === 'week' }" @dragover.prevent @drop="cell && dropDate(cell.iso)">
            <template v-if="cell">
              <span class="faint">{{ cell.day }}</span>
              <button
                v-for="r in cell.items"
                :key="r.id"
                type="button"
                class="ev"
                :draggable="table.perm.edit"
                @dragstart="startDateDrag(r, cell.iso)"
                @keydown.alt.left.prevent="nudge(r, -1)"
                @keydown.alt.right.prevent="nudge(r, 1)"
                @keydown.alt.up.prevent="nudge(r, -7)"
                @keydown.alt.down.prevent="nudge(r, 7)"
                @click="openRecord(r.id)"
              >{{ r.label || `Bản ghi ${r.seq}` }}</button>
            </template>
          </div>
        </div>

        <div v-else class="gallery">
          <article v-for="r in rows" :key="r.id" class="card" tabindex="0" @click="openRecord(r.id)" @keydown.enter="openRecord(r.id)">
            <img v-if="cover(r)" :src="`/api/files/${cover(r).id}?inline=1`" :alt="cover(r).original_name" loading="lazy" />
            <b>{{ r.label || `Bản ghi ${r.seq}` }}</b>
            <div v-for="c in cardCols" :key="c.id" class="card-line"><span class="faint">{{ c.name }}:</span> <CellValue :column="c" :record="r" /></div>
          </article>
        </div>
      </StateView>

      <div v-if="paged && total" class="pager">
        <span class="faint">{{ total }} bản ghi</span>
        <NPagination :page="page" :page-size="state.size" :item-count="total" :page-sizes="[20, 50, 100, 200]" show-size-picker @update:page="goPage" @update:page-size="setSize" />
      </div>
    </template>

    <RecordDrawer :open="drawer.open" :table="table" :record-id="drawer.id" :preset="drawer.preset" @close="closeDrawer" @changed="onChanged" />
    <ImportModal :open="importOpen" :table="table" @close="importOpen = false" @imported="onImported" />
    <ViewModal :open="viewModal.open" :table-id="table.id" :view="viewModal.view" :config="config()" :can-share="table.perm.manage" @close="viewModal.open = false" @saved="onViewSaved" />
    <ConfirmModal
      :open="!!confirm"
      :title="confirm === 'view' ? 'Xóa chế độ xem' : 'Xóa bản ghi'"
      :message="confirm === 'view' ? `Xóa chế độ xem “${currentView?.name}”?` : `Chuyển ${checked.length} bản ghi vào thùng rác?`"
      ok-text="Xóa"
      danger
      :loading="acting"
      @close="confirm = ''"
      @confirm="doConfirm"
    />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { NCheckbox, NDropdown, NInput, NPagination, NPopover, NSelect } from 'naive-ui';
import { tablesApi } from '@/api/tables';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { pad2 } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import CellValue from './CellValue.vue';
import InlineGrid from './InlineGrid.vue';
import FilterSortPanel from './FilterSortPanel.vue';
import ImportModal from './ImportModal.vue';
import RecordDrawer from './RecordDrawer.vue';
import ViewModal from './ViewModal.vue';
import { NO_VALUE_OPS, SYS_COLS, asValueColumn, isEmptyValue, isImage } from './helpers';

const MODES = [{ value: 'grid', label: 'Lưới' }, { value: 'kanban', label: 'Kanban' }, { value: 'calendar', label: 'Lịch' }, { value: 'gallery', label: 'Thư viện' }];
const WEEK = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

const props = defineProps({ table: { type: Object, required: true } });
const emit = defineEmits(['changed']);
const toast = useToastStore();
const { setQuery, getParam, route } = useUrlQuery();

const defaultState = () => ({
  mode: 'grid', q: '', match: 'all', filters: [], sort: [], size: 50,
  hidden: props.table.columns.filter((c) => c.hidden).map((c) => c.id),
  group_col: null, date_col: null, end_col: null, cal: 'month', cover_col: null,
  summary: null, widths: null, freeze: null, group_by: null
});
const state = reactive(defaultState());
const rows = ref([]);
const total = ref(0);
const page = ref(1);
const loading = ref(true);
const error = ref('');
const checked = ref([]);
const savingKey = ref('');
const panelOpen = ref(false);
const importOpen = ref(false);
const exporting = ref(false);
const acting = ref(false);
const confirm = ref('');
const views = ref([]);
const viewId = ref(null);
const viewModal = reactive({ open: false, view: null });
const drawer = reactive({ open: false, id: null, preset: null });
const now = new Date();
const month = reactive({ y: now.getFullYear(), m: now.getMonth() + 1 });
let dragged = null;
let timer = null;
let seq = 0;

const valueCols = computed(() => props.table.columns.map(asValueColumn));
const GROUPABLE = ['text', 'select', 'multiselect', 'checkbox', 'user', 'date', 'number', 'currency', 'link'];
const groupByCol = computed(() => props.table.columns.find((c) => c.id === state.group_by && GROUPABLE.includes(c.type)) || null);
const groupByOptions = computed(() => props.table.columns.filter((c) => GROUPABLE.includes(c.type)).map((c) => ({ value: c.id, label: c.name })));
const summaryValues = ref({});
const groups = ref([]);
let summarySeq = 0;
async function loadSummary() {
  const n = ++summarySeq;
  const fields = Object.entries(state.summary || {}).map(([k, a]) => `${k}:${a}`).join(',');
  const group = state.mode === 'grid' && groupByCol.value ? groupByCol.value.key : '';
  if (state.mode !== 'grid' || (!fields && !group)) {
    summaryValues.value = {};
    groups.value = [];
    return;
  }
  try {
    const res = await tablesApi.summary(props.table.id, { ...queryParams(), sort: '', fields, group });
    if (n !== summarySeq) return;
    summaryValues.value = res.values || {};
    groups.value = res.groups || [];
  } catch (e) {
    if (n === summarySeq) toast.push(e.message, 'danger');
  }
}
function setSummary(key, agg) {
  const next = { ...(state.summary || {}) };
  if (agg) next[key] = agg;
  else delete next[key];
  state.summary = Object.keys(next).length ? next : null;
  loadSummary();
}
function setWidth(key, width) {
  state.widths = { ...(state.widths || {}), [key]: Math.max(60, Math.min(800, Math.round(width))) };
}
function setGroupBy(id) {
  state.group_by = id || null;
  reload();
}
const colsOfType = (...types) => props.table.columns.filter((c) => types.includes(c.type)).map((c) => ({ value: c.id, label: c.name }));
const groupOptions = computed(() => colsOfType('select'));
const groupCol = computed(() => props.table.columns.find((c) => c.id === state.group_col && c.type === 'select'));
const dateCol = computed(() => props.table.columns.find((c) => c.id === state.date_col && c.type === 'date'));
const shownCols = computed(() => props.table.columns.filter((c) => !state.hidden.includes(c.id)));
const cardCols = computed(() => shownCols.value.filter((c) => !c.is_primary && c.id !== state.group_col).slice(0, 4));
const gridColumns = computed(() => [
  { key: 'seq', label: 'STT', width: 70, sortable: false },
  ...shownCols.value.map((c) => ({ key: c.key, label: c.name, width: c.width || (c.type === 'longtext' ? 280 : 180), sortable: false }))
]);
const scrollX = computed(() => gridColumns.value.reduce((s, c) => s + c.width, 40));
const paged = computed(() => state.mode === 'grid' || state.mode === 'gallery');
const viewState = computed(() => (loading.value ? 'loading' : error.value ? 'error' : !rows.value.length && paged.value ? 'empty' : 'ready'));
const hasAnyFilter = computed(() => Boolean(state.q.trim() || activeFilters().length));
const emptyTitle = computed(() => {
  if (hasAnyFilter.value) return 'Không có bản ghi khớp điều kiện lọc';
  return props.table.perm.edit ? 'Chưa có bản ghi nào — bấm “Thêm bản ghi” hoặc “Nhập” Excel' : 'Chưa có bản ghi nào';
});

const currentView = computed(() => views.value.find((v) => v.id === viewId.value) || null);
const canEditView = computed(() => !!currentView.value && (currentView.value.mine || (currentView.value.shared && props.table.perm.manage)));
const viewOptions = computed(() => views.value.map((v) => ({ value: v.id, label: v.shared ? `${v.name} (chung)` : v.name })));

const activeFilters = () => state.filters.filter((f) => NO_VALUE_OPS.includes(f.op) || !isEmptyValue(f.value));
const queryParams = () => ({
  q: state.q.trim(),
  match: state.match === 'any' ? 'any' : '',
  filters: activeFilters().length ? JSON.stringify(activeFilters()) : '',
  sort: state.sort.length ? JSON.stringify(state.sort) : ''
});
/** Đang nhóm trong Lưới thì sắp theo cột nhóm trước để các dòng cùng nhóm đứng liền nhau. */
const recordParams = () => {
  const params = queryParams();
  if (state.mode === 'grid' && groupByCol.value) {
    const col = groupByCol.value.key;
    params.sort = JSON.stringify([{ col, dir: 'asc' }, ...state.sort.filter((s) => s.col !== col)].slice(0, 3));
  }
  return params;
};
const config = () => JSON.parse(JSON.stringify({ ...state, filters: activeFilters() }));

// Chế độ xem, kiểu hiển thị, từ khóa, bộ lọc và sắp xếp nằm trên địa chỉ để gửi được liên kết.
const COL_KEYS = ['group_col', 'date_col', 'end_col', 'cover_col'];
const snapshot = (s) => JSON.stringify([s.mode, s.match, s.filters.filter((f) => NO_VALUE_OPS.includes(f.op) || !isEmptyValue(f.value)), s.sort, ...COL_KEYS.map((k) => s[k] ?? null)]);
const savedSnapshot = ref('');
const ready = ref(false);
const urlState = computed(() => {
  const base = defaultState();
  const onlyView = viewId.value && snapshot(state) === savedSnapshot.value;
  // Đang đứng trên chế độ xem đã lưu mà sửa khác đi thì phải ghi đủ (kể cả danh sách rỗng) để ghi đè.
  const put = (value, isDefault) => (onlyView || (!viewId.value && isDefault) ? '' : value);
  const filters = activeFilters();
  const out = {
    view: viewId.value || '',
    q: state.q.trim(),
    mode: put(state.mode, state.mode === base.mode),
    match: put(state.match, state.match === base.match),
    f: put(JSON.stringify(filters), !filters.length),
    sort: put(JSON.stringify(state.sort), !state.sort.length)
  };
  for (const k of COL_KEYS) out[k] = put(state[k] || '', !state[k]);
  return out;
});
watch(urlState, (patch) => { if (ready.value) setQuery(patch); }, { flush: 'post' });

function parseList(raw) {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}
function applyUrl() {
  const known = new Set([...props.table.columns, ...SYS_COLS].map((c) => c.key));
  const mode = getParam('mode');
  if (MODES.some((m) => m.value === mode)) state.mode = mode;
  if (['all', 'any'].includes(getParam('match'))) state.match = getParam('match');
  state.q = getParam('q');
  const filters = parseList(getParam('f'));
  if (filters) state.filters = filters.filter((f) => f && known.has(f.col) && typeof f.op === 'string').slice(0, 30);
  const sort = parseList(getParam('sort'));
  if (sort) state.sort = sort.filter((x) => x && known.has(x.col) && ['asc', 'desc'].includes(x.dir)).slice(0, 3);
  for (const k of COL_KEYS) {
    const id = Number(getParam(k));
    if (props.table.columns.some((c) => c.id === id)) state[k] = id;
  }
  if (filters?.length || sort?.length) panelOpen.value = true;
}

async function load() {
  const n = ++seq;
  loading.value = true;
  error.value = '';
  checked.value = [];
  try {
    const params = { ...recordParams(), page: paged.value ? page.value : 1, size: paged.value ? state.size : 1000 };
    if (state.mode === 'calendar' && dateCol.value && (state.match !== 'any' || activeFilters().length === 0)) {
      const [from, to] = calWindow();
      // Có cột kết thúc: lấy thêm sự kiện bắt đầu trước đó tối đa 62 ngày còn kéo sang khung đang xem.
      const range = { col: dateCol.value.key, op: 'between', value: endCol.value ? addDays(from, -62) : from, value2: to };
      params.filters = JSON.stringify([...activeFilters(), range]);
      params.match = '';
    }
    const res = await tablesApi.records(props.table.id, params);
    if (n !== seq) return;
    rows.value = res.records || [];
    total.value = res.total || 0;
    // Trang hiện tại đã trống (vừa xóa hết) → lùi về trang cuối còn dữ liệu.
    if (paged.value && !rows.value.length && total.value && page.value > 1) {
      page.value = Math.ceil(total.value / state.size);
      return load();
    }
  } catch (e) {
    if (n !== seq) return;
    error.value = e.message;
    rows.value = [];
    total.value = 0;
  }
  loading.value = false;
  loadSummary();
}
function reload() {
  page.value = 1;
  load();
}
function onSearch(v) {
  state.q = v || '';
  clearTimeout(timer);
  timer = setTimeout(reload, 300);
}
function goPage(p) { page.value = p; load(); }
function setSize(s) { state.size = s; reload(); }
function toggleCol(id, show) {
  state.hidden = show ? state.hidden.filter((x) => x !== id) : [...state.hidden, id];
}
function setMode(mode) {
  state.mode = mode;
  if (mode === 'kanban' && !groupCol.value) state.group_col = groupOptions.value[0]?.value ?? null;
  if (mode === 'calendar' && !dateCol.value) state.date_col = colsOfType('date')[0]?.value ?? null;
  if (mode === 'gallery' && !state.cover_col) state.cover_col = colsOfType('file')[0]?.value ?? null;
  reload();
}
function shiftMonth(step) {
  const d = new Date(month.y, month.m - 1 + step, 1);
  month.y = d.getFullYear();
  month.m = d.getMonth() + 1;
  load();
}

async function loadViews() {
  try {
    views.value = await tablesApi.views(props.table.id);
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
function selectView(id) {
  applyView(id);
  setMode(state.mode);
}
function applyView(id) {
  viewId.value = id;
  const cfg = views.value.find((v) => v.id === id)?.config;
  Object.assign(state, defaultState(), cfg ? JSON.parse(JSON.stringify(cfg)) : {});
  delete state.audience;
  // Máy chủ lưu giá trị lọc dạng chuỗi và giữ cả điều kiện của cột đã xóa → chuẩn hóa lại.
  const all = [...valueCols.value, ...SYS_COLS];
  const typeOf = (key) => all.find((c) => c.key === key)?.type;
  state.filters = state.filters.filter((f) => typeOf(f.col)).map((f) => {
    if (f.op === 'in') return { ...f, value: String(f.value || '').split(',').filter(Boolean) };
    if (typeOf(f.col) === 'link') return { ...f, value: Number(f.value) || null };
    return { ...f, value: f.value || null };
  });
  state.sort = state.sort.filter((x) => typeOf(x.col));
  savedSnapshot.value = snapshot(state);
}
function openViewModal(view) {
  viewModal.view = view;
  viewModal.open = true;
}
async function onViewSaved(id) {
  viewModal.open = false;
  await loadViews();
  viewId.value = id;
  savedSnapshot.value = snapshot(state);
}

const lanes = computed(() => {
  if (!groupCol.value) return [];
  const k = groupCol.value.key;
  const list = (groupCol.value.options?.choices || []).map((c) => ({ value: c.label, label: c.label, items: [] }));
  const none = { value: null, label: 'Chưa chọn', items: [] };
  for (const r of rows.value) (list.find((l) => l.value === r.data?.[k]) || none).items.push(r);
  return [...list, none];
});
async function drop(value) {
  const r = dragged;
  dragged = null;
  const k = groupCol.value?.key;
  if (!r || !props.table.perm.edit || (r.data?.[k] ?? null) === value) return;
  try {
    await tablesApi.updateRecord(props.table.id, r.id, { [k]: value });
    await load();
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
const endCol = computed(() => props.table.columns.find((c) => c.id === state.end_col && c.type === 'date' && c.id !== state.date_col));
const isoOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const dateOf = (iso) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
const addDays = (iso, n) => {
  const d = dateOf(iso);
  d.setDate(d.getDate() + n);
  return isoOf(d);
};
const mondayOf = (iso) => addDays(iso, -((dateOf(iso).getDay() + 6) % 7));
const weekStart = ref(mondayOf(isoOf(new Date())));
function calWindow() {
  if (state.cal === 'week') return [weekStart.value, addDays(weekStart.value, 6)];
  const last = new Date(month.y, month.m, 0).getDate();
  return [`${month.y}-${pad2(month.m)}-01`, `${month.y}-${pad2(month.m)}-${pad2(last)}`];
}
const dmy = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const calTitle = computed(() => (state.cal === 'week' ? `Tuần ${dmy(weekStart.value)} – ${dmy(addDays(weekStart.value, 6))}/${addDays(weekStart.value, 6).slice(0, 4)}` : `Tháng ${month.m}/${month.y}`));
function shiftCal(step) {
  if (state.cal !== 'week') return shiftMonth(step);
  weekStart.value = addDays(weekStart.value, 7 * step);
  reload();
}
const dayOf = (r, col) => String(r.data?.[col.key] || '').slice(0, 10);
const calendarCells = computed(() => {
  if (!dateCol.value) return [];
  const [from, to] = calWindow();
  const cells = state.cal === 'week' ? [] : Array((dateOf(from).getDay() + 6) % 7).fill(null);
  for (let iso = from; iso <= to; iso = addDays(iso, 1)) {
    const items = rows.value.filter((r) => {
      const start = dayOf(r, dateCol.value);
      const end = (endCol.value && dayOf(r, endCol.value)) || start;
      return start && start <= iso && iso <= (end < start ? start : end);
    });
    cells.push({ iso, day: state.cal === 'week' ? dmy(iso) : Number(iso.slice(8, 10)), items });
  }
  return cells;
});
let dateDrag = null;
const startDateDrag = (r, iso) => { dateDrag = { r, iso }; };
function dropDate(iso) {
  const d = dateDrag;
  dateDrag = null;
  if (d) nudge(d.r, Math.round((dateOf(iso) - dateOf(d.iso)) / 86400000));
}
/** Dời sự kiện `n` ngày, giữ giờ và độ dài khoảng; máy chủ kiểm quyền sửa như sửa ô thường. */
async function nudge(r, n) {
  if (!n || !props.table.perm.edit) return;
  const patch = {};
  for (const col of [dateCol.value, endCol.value]) {
    const v = col && String(r.data?.[col.key] || '');
    if (v) patch[col.key] = addDays(v.slice(0, 10), n) + v.slice(10);
  }
  try {
    await tablesApi.updateRecord(props.table.id, r.id, patch);
    await load();
    emit('changed');
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
const cover = (r) => (state.cover_col ? (r.files?.[`c${state.cover_col}`] || []).find(isImage) : null);

function openRecord(id, preset = null) {
  drawer.id = id;
  drawer.preset = preset;
  drawer.open = true;
  if (id) setQuery({ record: id });
}

function toggleSort(colKey) {
  const cur = (state.sort || []).find((x) => x.col === colKey);
  if (!cur) state.sort = [{ col: colKey, dir: 'asc' }];
  else if (cur.dir === 'asc') state.sort = [{ col: colKey, dir: 'desc' }];
  else state.sort = [];
  reload();
}

async function saveCell({ row, col, value }) {
  const key = `${row.id}:${col.key}`;
  savingKey.value = key;
  try {
    const res = await tablesApi.updateRecord(props.table.id, row.id, { [col.key]: value });
    if (res?.record) {
      const idx = rows.value.findIndex((r) => r.id === row.id);
      if (idx >= 0) rows.value.splice(idx, 1, res.record);
      loadSummary();
    } else {
      await load();
    }
    emit('changed');
  } catch (e) {
    toast.push(e?.message || 'Không lưu được ô dữ liệu.', 'danger');
  } finally {
    if (savingKey.value === key) savingKey.value = '';
  }
}
function closeDrawer() {
  drawer.open = false;
  if (getParam('record')) setQuery({ record: '' });
}
function onChanged() {
  load();
  emit('changed');
}
function onImported() {
  load();
  emit('changed');
}

async function exportFile(format) {
  exporting.value = true;
  try {
    await tablesApi.export(props.table.id, { ...queryParams(), hidden: state.hidden, format });
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    exporting.value = false;
  }
}
async function doConfirm() {
  acting.value = true;
  try {
    if (confirm.value === 'view') {
      await tablesApi.deleteView(props.table.id, viewId.value);
      viewId.value = null;
      await loadViews();
      toast.push('Đã xóa chế độ xem', 'ok');
    } else {
      const res = await tablesApi.bulkDelete(props.table.id, checked.value);
      toast.push(`Đã chuyển ${res.deleted} bản ghi vào thùng rác`, 'ok');
      onChanged();
    }
    confirm.value = '';
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    acting.value = false;
  }
}

onMounted(async () => {
  const wanted = Number(route.query.view) || null;
  await loadViews();
  if (wanted && views.value.some((v) => v.id === wanted)) applyView(wanted);
  else if (wanted) toast.push('Chế độ xem trong liên kết không còn hoặc không dành cho bạn', 'danger');
  applyUrl();
  ready.value = true;
  setMode(state.mode);
  const rid = Number(getParam('record'));
  if (rid > 0) openRecord(rid);
});
onBeforeUnmount(() => clearTimeout(timer));
</script>

<style scoped>
.bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 12px; }
.spacer { flex: 1; }
.colpick { display: flex; flex-direction: column; gap: 6px; max-height: 420px; overflow: auto; }
.note { padding: 24px; text-align: center; color: var(--ink-faint); border: 1px dashed var(--border); border-radius: 10px; }
.pager { display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between; align-items: center; margin-top: 12px; }
.kanban { display: flex; gap: 12px; overflow-x: auto; align-items: flex-start; padding-bottom: 8px; }
.lane { width: 260px; flex-shrink: 0; border: 1px solid var(--border); border-radius: 10px; padding: 8px; }
.lane header { display: flex; justify-content: space-between; font-weight: 700; margin-bottom: 8px; }
.card { border: 1px solid var(--border); border-radius: 8px; background: var(--surface); padding: 10px; margin-bottom: 8px; cursor: pointer; overflow: hidden; }
.card-line { font-size: 12.5px; margin-top: 3px; }
.card img { width: 100%; height: 130px; object-fit: cover; border-radius: 6px; margin-bottom: 8px; }
.add { border: none; background: transparent; color: var(--accent); cursor: pointer; }
.gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px; }
.cal-head { display: flex; gap: 12px; align-items: center; margin-bottom: 8px; }
.cal { display: grid; grid-template-columns: repeat(7, minmax(90px, 1fr)); gap: 4px; overflow-x: auto; }
.cal-wd { font-weight: 700; font-size: 12px; text-align: center; }
.cal-day { min-height: 90px; border: 1px solid var(--border); border-radius: 6px; padding: 4px; min-width: 0; }
.cal-day.off { border-color: transparent; }
.cal-day.week { min-height: 240px; }
.ev { display: block; width: 100%; text-align: left; border: none; border-radius: 4px; background: var(--accent-soft); padding: 2px 5px; margin-top: 3px; font-size: 12px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; cursor: pointer; color: var(--ink); }
</style>
