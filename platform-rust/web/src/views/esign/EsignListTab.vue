<template>
  <div>
    <div v-if="sourceType && sourceId" class="ls-source">
      Đang xem hồ sơ ký của mục nguồn #{{ sourceId }}.
      <BaseButton variant="ghost" size="sm" @click="$emit('query', { source_type: '', source_id: '' })">Bỏ lọc</BaseButton>
    </div>
    <template v-else>
      <div class="ls-tiles">
        <button v-for="t in tiles" :key="t.key" type="button" @click="$emit('query', { box: t.key, page: '' })">
          <StatTile :label="t.label" :value="counts[t.key] ?? '—'" :icon="t.icon" :tone="t.tone" />
        </button>
      </div>
      <div class="ls-boxes" role="group" aria-label="Hộp hồ sơ">
        <button v-for="b in boxes" :key="b.key" type="button" :class="['ls-chip', { active: box === b.key }]" :aria-pressed="box === b.key" @click="$emit('query', { box: b.key === 'all' ? '' : b.key, page: '' })">
          {{ b.label }} <span v-if="counts[b.key]" class="tabular">({{ counts[b.key] }})</span>
        </button>
      </div>
      <FilterBar v-model="search" placeholder="Tìm theo tiêu đề, mã hồ sơ…">
        <NSelect :value="query.status || null" :options="statusOpts" clearable placeholder="Trạng thái" style="width: 160px" @update:value="(v) => $emit('query', { status: v || '', page: '' })" />
        <NSelect :value="query.role || null" :options="roleFilterOpts" clearable placeholder="Loại lượt của tôi" style="width: 180px" aria-label="Loại lượt của tôi" @update:value="(v) => $emit('query', { role: v || '', page: '' })" />
        <NSelect :value="query.source || null" :options="sourceOpts" clearable placeholder="Nơi ký" style="width: 160px" @update:value="(v) => $emit('query', { source: v || '', page: '' })" />
        <span class="faint">{{ total }} hồ sơ</span>
        <BaseButton v-if="picked.length" size="sm" variant="ok" @click="batchItems = picked">Ký {{ picked.length }} hồ sơ đã chọn</BaseButton>
      </FilterBar>
    </template>

    <StateView :state="state" :message="errorMsg" :title="state === 'empty' ? 'Chưa có hồ sơ ký phù hợp' : ''" icon="pen" @retry="load">
      <DataTable
        v-model:checked-keys="checked"
        :columns="columns"
        :rows="rows"
        :pagination="false"
        :checkable="batchable"
        :row-selectable="canBatch"
        :scroll-x="900"
        @row-click="(r) => $emit('open', r.id)"
      >
        <template #cell-title="{ row }">
          <b>{{ row.title }}</b>
          <div class="faint">{{ row.code }} · {{ row.page_count || '?' }} trang<template v-if="row.source_group && row.source_group !== 'esign'"> · {{ SOURCE_GROUPS[row.source_group] || row.source_group }}</template><template v-if="row.replaces_id"> · Hồ sơ thay thế</template></div>
        </template>
        <template #cell-progress="{ row }">
          <div class="ls-signers">
            <span v-for="uid in (row.signer_ids || []).slice(0, 4)" :key="uid" :title="dir.userName(uid)">
              <UserAvatar :name="dir.userName(uid)" :url="dir.user(uid)?.avatar_url" :color="dir.user(uid)?.avatar_color" :size="22" />
            </span>
            <span class="tabular">{{ row.done_count }}/{{ row.signer_count }}</span>
          </div>
          <div class="faint">{{ row.sign_order === 'parallel' ? 'song song' : 'tuần tự' }}</div>
        </template>
        <template #cell-due_date="{ row }">
          <span :class="{ 'ls-late': row.overdue }">{{ fmtDateTime(row.due_date) }}</span>
          <div v-if="row.status === 'pending' && row.sla_due_at" :class="['faint', { 'ls-late': row.sla_overdue }]">Lượt: {{ fmtDateTime(row.sla_due_at) }}</div>
        </template>
        <template #cell-status="{ row }">
          <StatusChip :tone="docStatus(row.status).tone">{{ docStatus(row.status).label }}</StatusChip>
          <StatusChip v-if="row.overdue" tone="danger">Quá hạn</StatusChip>
          <div v-if="row.status === 'pending' && row.my_status === 'pending'" class="ls-turn">Đến lượt bạn {{ { approve: 'xác nhận', number: 'điền số' }[row.my_role] || 'ký' }}</div>
          <div v-else-if="row.status === 'pending' && row.pending_ids?.length" class="faint">Đang chờ: {{ row.pending_ids.map((i) => dir.userName(i)).join(', ') }}</div>
        </template>
        <template #cell-updated_at="{ row }"><span class="faint">{{ relTime(row.updated_at || row.created_at) }}</span></template>
      </DataTable>
      <div v-if="total > size" class="ls-pages">
        <NPagination :page="page" :page-size="size" :item-count="total" @update:page="(p) => $emit('query', { page: p > 1 ? p : '' })" />
      </div>
    </StateView>

    <EsignBatchModal :open="!!batchItems" :items="batchItems || []" @close="batchItems = null" @done="onBatchDone" />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { NPagination, NSelect } from 'naive-ui';
import { esignApi } from '@/api/esign';
import { useDirectoryStore } from '@/stores/directory';
import { fmtDateTime, relTime } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import UserAvatar from '@/components/ui/UserAvatar.vue';
import EsignBatchModal from './EsignBatchModal.vue';
import { docStatus, DOC_STATUS, SOURCE_GROUPS } from './constants';

const props = defineProps({
  query: { type: Object, required: true },
  meta: { type: Object, default: null }
});
const emit = defineEmits(['query', 'open']);
const dir = useDirectoryStore();

const size = 30;
const rows = ref([]);
const total = ref(0);
const counts = ref({});
const loading = ref(true);
const errorMsg = ref('');
const errorStatus = ref(0);
const checked = ref([]);
const batchItems = ref(null);
const search = ref(props.query.q || '');
let timer = null;
let seq = 0;

const box = computed(() => props.query.box || 'all');
const roleFilterOpts = [{ value: 'initial', label: 'Ký nháy' }, { value: 'sign', label: 'Ký' }, { value: 'approve', label: 'Xác nhận' }, { value: 'number', label: 'Cấp số, ngày' }];
const page = computed(() => Math.max(1, Number(props.query.page) || 1));
const sourceType = computed(() => props.query.source_type || '');
const sourceId = computed(() => Number(props.query.source_id) || 0);
const tiles = [
  { key: 'my_turn', label: 'Đến lượt tôi ký', icon: 'pen', tone: 'warn' },
  { key: 'my_confirm', label: 'Chờ tôi xác nhận', icon: 'check', tone: 'accent' },
  { key: 'created', label: 'Tôi trình, đang chờ', icon: 'send', tone: 'info' },
  { key: 'following', label: 'Theo dõi, đang chờ', icon: 'eye', tone: 'ok' }
];
const boxes = computed(() => [
  { key: 'all', label: props.meta?.perms?.viewAll ? 'Tất cả (toàn cơ quan)' : 'Tất cả' },
  { key: 'my_turn', label: 'Đến lượt tôi ký' },
  { key: 'my_confirm', label: 'Chờ tôi xác nhận' },
  { key: 'waiting', label: 'Chưa đến lượt tôi' },
  { key: 'created', label: 'Tôi đã tạo' },
  { key: 'signed', label: 'Tôi đã ký' },
  { key: 'rejected', label: 'Đã từ chối' },
  { key: 'voided', label: 'Đã vô hiệu' },
  { key: 'following', label: 'Tôi theo dõi' }
]);
const statusOpts = Object.entries(DOC_STATUS).map(([value, m]) => ({ value, label: m.label }));
const sourceOpts = Object.entries(SOURCE_GROUPS).map(([value, label]) => ({ value, label }));
const columns = [
  { key: 'title', label: 'Tài liệu', minWidth: 240, sortable: false },
  { key: 'creator_name', label: 'Người trình', width: 150, sortable: false },
  { key: 'progress', label: 'Tiến độ', width: 90, sortable: false },
  { key: 'due_date', label: 'Hạn ký', width: 160, sortable: false },
  { key: 'status', label: 'Trạng thái', width: 180, sortable: false },
  { key: 'updated_at', label: 'Cập nhật', width: 110, sortable: false }
];
const canBatch = (r) => r.status === 'pending' && r.my_status === 'pending' && ['sign', 'initial'].includes(r.my_role);
const batchable = computed(() => box.value === 'my_turn' && rows.value.some(canBatch));
const picked = computed(() => (batchable.value ? rows.value.filter((r) => checked.value.includes(r.id) && canBatch(r)) : []));
const state = computed(() => (loading.value ? 'loading' : errorMsg.value ? (errorStatus.value === 403 ? 'forbidden' : 'error') : rows.value.length ? 'ready' : 'empty'));

async function loadCounts() {
  try { counts.value = await esignApi.counts(); } catch { counts.value = {}; }
}
async function load() {
  const mine = ++seq;
  loading.value = true;
  errorMsg.value = '';
  checked.value = [];
  try {
    let items;
    let count;
    if (sourceType.value && sourceId.value) {
      items = await esignApi.bySource(sourceType.value, sourceId.value);
      count = items.length;
    } else {
      const q = props.query;
      const res = await esignApi.list({ box: box.value, role: q.role, status: q.status, source: q.source, q: q.q, page: page.value, size });
      items = res.items || [];
      count = res.total || 0;
    }
    if (mine !== seq) return;
    rows.value = items;
    total.value = sourceType.value ? Math.min(count, size) : count;
  } catch (e) {
    if (mine !== seq) return;
    rows.value = [];
    errorMsg.value = e.message;
    errorStatus.value = e.status;
  } finally {
    if (mine === seq) loading.value = false;
  }
}
function onBatchDone() {
  batchItems.value = null;
  load();
  loadCounts();
}

watch(() => JSON.stringify(['box', 'role', 'status', 'source', 'q', 'page', 'source_type', 'source_id'].map((k) => props.query[k] || '')), load);
watch(search, (v) => {
  clearTimeout(timer);
  if (v.trim() === (props.query.q || '')) return;
  timer = setTimeout(() => emit('query', { q: v.trim(), page: '' }), 300);
});
watch(() => props.query.q, (v) => {
  if ((v || '') !== search.value.trim()) search.value = v || '';
});
const onLive = () => { if (!batchItems.value) { load(); loadCounts(); } };
onMounted(() => {
  dir.load();
  load();
  loadCounts();
  window.addEventListener('qtdh:esign', onLive);
});
onBeforeUnmount(() => {
  clearTimeout(timer);
  window.removeEventListener('qtdh:esign', onLive);
});
</script>

<style scoped>
.ls-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
.ls-tiles button { border: 0; background: transparent; padding: 0; text-align: left; cursor: pointer; }
.ls-boxes { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.ls-chip { padding: 5px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 12.5px; font-weight: 600; cursor: pointer; }
.ls-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
.ls-source { margin-bottom: 10px; font-size: 13.5px; }
.ls-late { color: var(--danger); font-weight: 700; }
.ls-turn { font-size: 12.5px; font-weight: 700; color: var(--accent-strong); }
.ls-pages { display: flex; justify-content: flex-end; margin-top: 10px; }
.ls-signers { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
@media (max-width: 820px) { .ls-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
