<template>
  <div class="wj-tiles">
    <button v-for="t in shownTiles" :key="t.scope + t.tab" type="button" class="wj-tile" @click="pick(t)">
      <StatTile :label="t.label" :value="counts[t.key] ?? '—'" :tone="t.tone" />
    </button>
  </div>

  <div class="wj-chips">
    <button v-for="s in scopes" :key="s.key" type="button" :class="['wj-chip', { active: f.scope === s.key }]" @click="f.scope = s.key; apply()">{{ s.label }}</button>
  </div>
  <div class="wj-chips">
    <button v-for="s in statusTabs" :key="s.key" type="button" :class="['wj-chip', { active: f.tab === s.key }]" @click="f.tab = s.key; apply()">
      {{ s.label }} <span v-if="counts.tabs">({{ counts.tabs[s.key || 'all'] ?? 0 }})</span>
    </button>
  </div>

  <FilterBar v-model="f.q" placeholder="Tìm tiêu đề, mã, số phiếu, nội dung..." @update:model-value="debounced">
    <NSelect v-model:value="f.template_id" :options="templates.map((t) => ({ value: t.id, label: t.name }))" clearable filterable placeholder="Quy trình" style="width: 200px" @update:value="f.step_id = null; apply()" />
    <NSelect v-if="stepOptions.length" v-model:value="f.step_id" :options="stepOptions" clearable placeholder="Đang ở bước" style="width: 170px" @update:value="apply" />
    <UserSelect v-model="f.assignee_id" placeholder="Người xử lý" style="width: 180px" @update:model-value="apply" />
    <NDatePicker v-model:formatted-value="f.from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Tạo từ" style="width: 135px" @update:formatted-value="apply" />
    <NDatePicker v-model:formatted-value="f.to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Đến" style="width: 135px" @update:formatted-value="apply" />
    <NSelect v-if="tags.length" v-model:value="f.tag" :options="tags.map((t) => ({ value: t.tag, label: `${t.tag} (${t.count})` }))" clearable placeholder="Nhãn" style="width: 140px" @update:value="apply" />
    <NSelect v-model:value="f.sort" :options="SORTS" style="width: 150px" @update:value="apply" />
    <BaseButton variant="ghost" size="sm" @click="exportAs('xlsx')"><AppIcon name="download" :size="14" /><span>Excel</span></BaseButton>
    <BaseButton variant="ghost" size="sm" @click="exportAs('csv')">CSV</BaseButton>
  </FilterBar>

  <div class="wj-bar">
    <NInput v-model:value="code" placeholder="Tra mã / số phiếu" style="width: 220px" @keyup.enter="lookup" />
    <BaseButton variant="secondary" size="sm" @click="lookup">Tra cứu</BaseButton>
    <span class="faint tabular" style="margin-left: auto">{{ rows.length }} phiếu<template v-if="rows.length >= 1000"> (đã chạm giới hạn 1.000 dòng — hãy thu hẹp bộ lọc)</template></span>
    <template v-if="checked.length">
      <span class="faint">Đã chọn {{ checked.length }} phiếu (tối đa 20)</span>
      <BaseButton size="sm" variant="ok" @click="openBulk('forward')">Chuyển bước hàng loạt</BaseButton>
      <BaseButton size="sm" variant="secondary" @click="openBulk('back')">Trả về hàng loạt</BaseButton>
    </template>
  </div>
  <div v-if="hits" class="wj-hits">
    <div v-if="!hits.length" class="faint">Không tìm thấy phiếu (hoặc bạn không có quyền xem).</div>
    <button v-for="h in hits" :key="h.id" type="button" class="wj-hit" @click="$emit('open', h.id)">
      <b>{{ h.code }}</b><span v-if="h.counter_no"> · số {{ h.counter_no }}</span> · {{ h.title }} <span class="faint">({{ h.template_name }} — {{ h.status_label }})</span>
    </button>
  </div>

  <StateView :state="state" icon="workflow" title="" :message="state === 'error' ? error : 'Không có phiếu phù hợp bộ lọc.'" @retry="load">
    <DataTable :columns="COLS" :rows="rows" checkable :checked-keys="checked" :row-selectable="(r) => r.status === 'active'" @update:checked-keys="checked = $event" @row-click="(r) => $emit('open', r.id)">
      <template #cell-title="{ row }">
        <div><b>{{ row.title }}</b></div>
        <div class="faint">{{ row.code }}<span v-if="row.counter_no"> · số {{ row.counter_no }}</span> · {{ row.template_name }}<span v-if="row.comment_count"> · {{ row.comment_count }} trao đổi</span></div>
        <div v-if="row.fail_reason" class="wj-fail">Lý do thất bại: {{ row.fail_reason }}</div>
        <div v-if="row.tags?.length" class="wj-tags"><StatusChip v-for="t in row.tags" :key="t" tone="info">{{ t }}</StatusChip></div>
      </template>
      <template #cell-step_name="{ row }">
        <template v-if="row.step_name">
          <div>{{ row.step_no }}/{{ row.step_total }} · {{ row.step_name }}</div>
          <div v-if="row.step_started_at && row.status === 'active'" class="faint">từ {{ relTime(row.step_started_at) }}</div>
        </template>
        <template v-else>—</template>
      </template>
      <template #cell-assignee_name="{ row }">{{ row.assignee_name || '—' }}<div v-if="row.on_behalf_of" class="faint">bạn xử lý thay</div></template>
      <template #cell-created_at="{ row }">
        <div>{{ row.creator_name || '—' }}</div>
        <div class="faint tabular">{{ row.created_at ? fmtDateTime(row.created_at) : '' }}</div>
      </template>
      <template #cell-step_due_at="{ row }">
        <span v-if="row.step_due_at" :class="dueClass(row)">
          {{ fmtDateTime(row.step_due_at) }}
          <span v-if="dueNote(row)"> ({{ dueNote(row) }})</span>
        </span>
        <span v-else>—</span>
      </template>
      <template #cell-status="{ row }">
        <div class="wj-tags">
          <StatusChip :tone="jobStatus(row.status).tone">{{ jobStatus(row.status).label }}</StatusChip>
          <StatusChip v-if="row.urgent" tone="danger">Khẩn</StatusChip>
          <StatusChip v-if="row.overdue" tone="review">Quá hạn</StatusChip>
          <StatusChip v-if="row.archived_at" tone="todo">Đã lưu trữ</StatusChip>
        </div>
      </template>
    </DataTable>
  </StateView>

  <BaseModal :open="!!bulk.action" :title="bulk.action === 'back' ? 'Trả về hàng loạt' : 'Chuyển bước hàng loạt'" width="520px" @close="bulk.action = ''">
    <template v-if="!bulk.result">
      <div v-if="bulk.action === 'forward'" class="field-group"><label>Người xử lý bước kế (để trống: theo cấu hình)</label><UserSelect v-model="bulk.assignee_id" /></div>
      <div class="field-group"><label>{{ bulk.action === 'back' ? 'Lý do trả về *' : 'Ghi chú' }}</label><NInput v-model:value="bulk.note" type="textarea" :maxlength="4000" /></div>
    </template>
    <template v-else>
      <p>Thành công {{ bulk.result.ok }}/{{ bulk.result.total }} phiếu.</p>
      <div v-for="r in bulk.result.results" :key="r.id" class="wj-res">{{ r.code || `#${r.id}` }} — {{ r.ok ? `${r.step_name} · ${r.assignee_name}` : r.error }}</div>
    </template>
    <template #footer>
      <BaseButton variant="ghost" @click="bulk.action = ''">Đóng</BaseButton>
      <BaseButton v-if="!bulk.result" :loading="bulk.saving" @click="runBulk">Thực hiện</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NDatePicker, NInput, NSelect } from 'naive-ui';
import { workflowApi } from '@/api/workflow';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { fmtDateTime, relTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { jobStatus } from './wfUtils';

const props = defineProps({
  templates: { type: Array, default: () => [] },
  meta: { type: Object, default: () => ({}) },
  version: { type: Number, default: 0 },
  initialTemplate: { type: Number, default: null }
});
const emit = defineEmits(['open', 'changed']);
const auth = useAuthStore();
const dir = useDirectoryStore();
const toast = useToastStore();
const { getParam, setQuery } = useUrlQuery();

const f = reactive({
  scope: getParam('scope', 'mine'), tab: getParam('status', 'active'), q: '', template_id: props.initialTemplate, step_id: null,
  assignee_id: Number(getParam('assignee_id')) || null, from: null, to: null, tag: null, sort: ''
});
if (f.scope === 'visible') f.scope = '';
if (f.tab === 'any') f.tab = '';
// Chọn "Xem phiếu" của một quy trình: mọi trạng thái; đi từ "Người xử lý" thì giữ phiếu đang mở.
if (props.initialTemplate && !f.assignee_id) { f.scope = ''; f.tab = ''; }

const rows = ref([]);
const counts = ref({});
const tags = ref([]);
const checked = ref([]);
const loading = ref(true);
const error = ref('');
const code = ref('');
const hits = ref(null);
const bulk = reactive({ action: '', note: '', assignee_id: null, saving: false, result: null });
let timer = null;
let seq = 0;

const tiles = [
  { key: 'mine', scope: 'mine', tab: 'active', label: 'Chờ tôi xử lý', tone: 'accent' },
  { key: 'overdue', scope: 'mine', tab: 'overdue', label: 'Tôi đang quá hạn', tone: 'danger' },
  { key: 'created', scope: 'created', tab: 'active', label: 'Tôi tạo (đang mở)', tone: 'info' },
  { key: 'follow', scope: 'follow', tab: 'active', label: 'Đang theo dõi', tone: 'ok' },
  { key: 'team', scope: 'team', tab: 'active', label: 'Của nhân viên tôi', tone: 'warn' }
];
const hasTeamScope = computed(() => dir.directReports(auth.user?.id).length > 0 || dir.managedDeptIds(auth.user?.id).length > 0);
const shownTiles = computed(() => tiles.filter((t) => t.scope !== 'team' || hasTeamScope.value));
const scopes = computed(() => {
  const list = [
    { key: 'mine', label: 'Tôi xử lý' },
    { key: 'created', label: 'Tôi tạo' },
    { key: 'follow', label: 'Theo dõi' },
    { key: 'handled', label: 'Đã xử lý' }
  ];
  if (hasTeamScope.value) list.push({ key: 'team', label: 'Nhân viên của tôi' });
  list.push({ key: '', label: props.meta.canViewAll ? 'Toàn cơ quan' : 'Tất cả tôi được xem' });
  return list;
});
function dueDiffDays(row) {
  if (!row.step_due_at || row.status !== 'active') return null;
  const d = new Date(String(row.step_due_at).replace(' ', 'T')).getTime();
  if (!Number.isFinite(d)) return null;
  return (d - Date.now()) / 86400000;
}
function dueClass(row) {
  if (row.overdue) return 'wj-due-late';
  const dd = dueDiffDays(row);
  if (dd !== null && dd <= 1) return 'wj-due-soon';
  return '';
}
function dueNote(row) {
  if (!row.overdue) return '';
  const dd = dueDiffDays(row);
  if (dd === null) return 'quá hạn';
  const n = Math.max(1, Math.floor(-dd));
  return `quá ${n} ngày`;
}
const statusTabs = [
  { key: '', label: 'Tất cả' }, { key: 'active', label: 'Đang xử lý' }, { key: 'overdue', label: 'Quá hạn' }, { key: 'done', label: 'Hoàn thành' },
  { key: 'failed', label: 'Thất bại' }, { key: 'cancelled', label: 'Đã hủy' }, { key: 'archived', label: 'Lưu trữ' }
];
const SORTS = [{ value: '', label: 'Theo hạn' }, { value: 'recent', label: 'Mới cập nhật' }];
const COLS = [
  { key: 'title', label: 'Phiếu', minWidth: 260 },
  { key: 'step_name', label: 'Bước', width: 180 },
  { key: 'assignee_name', label: 'Người xử lý', width: 150 },
  { key: 'created_at', label: 'Người tạo / ngày tạo', width: 160 },
  { key: 'step_due_at', label: 'Hạn bước', width: 145 },
  { key: 'status', label: 'Trạng thái', width: 150 }
];
const stepOptions = computed(() => (props.templates.find((t) => t.id === f.template_id)?.steps || []).map((s) => ({ value: s.id, label: `${s.step_no}. ${s.name}` })));
const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

const query = () => ({ scope: f.scope, tab: f.tab, q: f.q.trim(), template_id: f.template_id, step_id: f.step_id, assignee_id: f.assignee_id, from: f.from, to: f.to, tag: f.tag, sort: f.sort });

async function load() {
  const mine = ++seq;
  loading.value = true;
  error.value = '';
  checked.value = [];
  // Backend coi scope rỗng của /counts là "mine" nên gửi giá trị khác để đếm toàn bộ phạm vi được xem.
  workflowApi.counts({ scope: f.scope || 'visible', template_id: f.template_id, q: f.q.trim(), tag: f.tag })
    .then((c) => { if (mine === seq) counts.value = c || {}; }).catch(() => {});
  workflowApi.tags().then((t) => { tags.value = Array.isArray(t) ? t : []; }).catch(() => {});
  try {
    const res = await workflowApi.jobs(query());
    if (mine === seq) rows.value = Array.isArray(res) ? res : [];
  } catch (e) {
    if (mine === seq) error.value = e.message;
  } finally {
    if (mine === seq) loading.value = false;
  }
}
function apply() {
  setQuery({ scope: f.scope === 'mine' ? '' : f.scope || 'visible', status: f.tab === 'active' ? '' : f.tab || 'any' });
  load();
}
function debounced() { clearTimeout(timer); timer = setTimeout(load, 300); }
function pick(t) { f.scope = t.scope; f.tab = t.tab; apply(); }

async function exportAs(format) {
  try { await workflowApi.exportJobs(query(), format); } catch (e) { toast.push(e.message, 'danger'); }
}
async function lookup() {
  if (!code.value.trim()) { hits.value = null; return; }
  try {
    const res = await workflowApi.lookup(code.value.trim());
    hits.value = res;
    if (res.length === 1 && res[0].exact) emit('open', res[0].id);
  } catch (e) { toast.push(e.message, 'danger'); }
}
function openBulk(action) {
  if (checked.value.length > 20) return toast.push('Mỗi lần tối đa 20 phiếu', 'warn');
  Object.assign(bulk, { action, note: '', assignee_id: null, result: null });
}
async function runBulk() {
  if (bulk.action === 'back' && !bulk.note.trim()) return toast.push('Nhập lý do trả về', 'warn');
  bulk.saving = true;
  try {
    bulk.result = await workflowApi.bulk({ ids: checked.value, action: bulk.action, note: bulk.note.trim() || undefined, assignee_id: bulk.assignee_id || undefined });
    emit('changed');
  } catch (e) { toast.push(e.message, 'danger'); } finally { bulk.saving = false; }
}

watch(() => props.version, load);
onMounted(load);
</script>

<style scoped>
.wj-tiles { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
.wj-tile { border: 0; background: none; padding: 0; text-align: left; cursor: pointer; }
.wj-chips, .wj-bar { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; align-items: center; }
.wj-chip { border: 1px solid var(--border); background: var(--surface); color: var(--ink); border-radius: 999px; padding: 4px 12px; font-size: 12.5px; cursor: pointer; }
.wj-chip.active { border-color: var(--accent); color: var(--accent); font-weight: 600; }
.wj-tags { display: flex; gap: 4px; flex-wrap: wrap; }
.wj-fail { font-size: 12px; color: var(--danger); margin-top: 2px; }
.wj-due-late { color: var(--danger); font-weight: 700; }
.wj-due-soon { color: var(--warn); font-weight: 600; }
.wj-hits { border: 1px solid var(--border); border-radius: var(--r-sm); padding: 6px 10px; margin-bottom: 10px; }
.wj-hit { display: block; width: 100%; text-align: left; border: 0; background: none; color: var(--ink); cursor: pointer; padding: 4px 0; }
.wj-res { font-size: 13px; padding: 3px 0; border-bottom: 1px solid var(--border); }
@media (max-width: 900px) { .wj-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
