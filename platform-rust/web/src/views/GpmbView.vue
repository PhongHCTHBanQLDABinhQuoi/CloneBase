<template>
  <div>
    <PageHeader
      class="no-print"
      title="Bồi thường – Giải phóng mặt bằng"
      subtitle="Hồ sơ hộ gia đình, cá nhân, tổ chức bị ảnh hưởng: kiểm đếm, phương án, chi trả, tái định cư, bàn giao mặt bằng"
      badge="gpmb"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="booting || listLoading" @click="reloadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton v-if="meta && tab === 'cases'" variant="secondary" size="sm" @click="alertsOpen = true">
          <AppIcon name="clock" :size="15" />
          <span>Cảnh báo hạn</span>
        </BaseButton>
        <BaseButton v-if="meta && tab === 'cases'" variant="secondary" size="sm" :loading="exportingList" :disabled="!list.total" @click="exportList">
          <AppIcon name="external" :size="15" />
          <span>Xuất danh sách</span>
        </BaseButton>
        <template v-if="meta && tab === 'report'">
          <BaseButton variant="secondary" size="sm" :loading="exporting" @click="exportReport">
            <AppIcon name="external" :size="15" />
            <span>Xuất Excel</span>
          </BaseButton>
          <BaseButton size="sm" :disabled="reportLoading || !report || !report.rows.length" @click="printReport">
            <AppIcon name="printer" :size="15" />
            <span>In báo cáo</span>
          </BaseButton>
        </template>
        <BaseButton v-if="canManage && tab === 'cases'" @click="openCreate">
          <AppIcon name="plus" :size="16" />
          <span>Thêm hồ sơ</span>
        </BaseButton>
      </template>
    </PageHeader>

    <!-- Chưa tải được thông tin phân hệ -->
    <SkeletonBlock v-if="booting && !meta" :count="4" :height="64" />

    <EmptyState
      v-else-if="denied"
      icon="shield"
      title="Bạn chưa được cấp quyền xem phân hệ Bồi thường – GPMB"
      :description="deniedText"
    >
      <template #action>
        <BaseButton variant="secondary" size="sm" @click="reloadAll">Thử lại</BaseButton>
      </template>
    </EmptyState>

    <div v-else-if="metaError" class="error-banner" role="alert">
      <span><strong>Không tải được phân hệ Bồi thường – GPMB:</strong> {{ metaError }}</span>
      <BaseButton variant="secondary" size="sm" @click="reloadAll">Thử lại</BaseButton>
    </div>

    <template v-else-if="meta">
      <SubNav class="no-print" :model-value="tab" :tabs="navTabs" aria-label="Phân mục bồi thường, GPMB" @update:model-value="goTab" />

      <!-- ═══ HỒ SƠ ═══ -->
      <template v-if="tab === 'cases'">
        <div class="stat-grid">
          <button v-for="t in statTiles" :key="t.key" type="button" class="stat-btn" :aria-pressed="t.milestone !== 'all' && filters.milestone === t.milestone" :title="t.action" @click="quickFilter({ milestone: t.milestone })">
            <StatTile :label="t.label" :value="tile(t.key)" :icon="t.icon" :tone="t.tone" :hint="t.hint" />
          </button>
        </div>

        <div v-if="totals.blocked || totals.overdue_payment" class="alert-row">
          <BaseButton v-if="totals.blocked" variant="secondary" size="sm" @click="quickFilter({ status: 'blocked' })">
            <AppIcon name="alert" :size="14" />
            <span>{{ totals.blocked }} hồ sơ vướng mắc</span>
          </BaseButton>
          <BaseButton v-if="totals.overdue_payment" variant="secondary" size="sm" @click="quickFilter({ overdue: true })">
            <AppIcon name="clock" :size="14" />
            <span>{{ totals.overdue_payment }} hồ sơ quá hạn chi trả</span>
          </BaseButton>
        </div>

        <FilterBar v-model="filters.q" :placeholder="searchPlaceholder">
          <NSelect v-model:value="filters.project_id" :options="projectFilterOptions" filterable aria-label="Lọc theo dự án" class="filter-sel wide" />
          <NSelect v-if="teamFilterOptions.length > 1" v-model:value="filters.team" :options="teamFilterOptions" aria-label="Lọc theo Tổ phụ trách" class="filter-sel" />
          <NSelect v-model:value="filters.status" :options="statusFilterOptions" aria-label="Lọc theo trạng thái" class="filter-sel" />
          <NSelect v-model:value="filters.milestone" :options="milestoneFilterOptions" aria-label="Lọc theo mốc tiến độ" class="filter-sel wide" />
          <NSelect v-model:value="filters.step" :options="stepFilterOptions" filterable aria-label="Lọc theo bước hoàn thành gần nhất" class="filter-sel wide" />
          <NCheckbox v-model:checked="filters.officerMe">Tôi phụ trách</NCheckbox>
          <NCheckbox v-model:checked="filters.overdue">Quá hạn chi trả</NCheckbox>
        </FilterBar>

        <div v-if="listError" class="error-banner" role="alert">
          <span><strong>{{ listForbidden ? 'Không đủ quyền xem danh sách hồ sơ:' : 'Không tải được danh sách hồ sơ:' }}</strong> {{ listError }}</span>
          <BaseButton variant="secondary" size="sm" @click="loadCases">Thử lại</BaseButton>
        </div>

        <SkeletonBlock v-else-if="listLoading && !rows.length" :count="5" :height="58" />

        <EmptyState
          v-else-if="!rows.length"
          icon="folder"
          :title="emptyTitle"
          :description="emptyDesc"
        >
          <template #action>
            <div class="empty-acts">
              <BaseButton v-if="hasFilters" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
              <BaseButton v-if="canManage && hasProjects" size="sm" @click="openCreate">
                <AppIcon name="plus" :size="15" />
                <span>Thêm hồ sơ</span>
              </BaseButton>
            </div>
          </template>
        </EmptyState>

        <template v-else>
          <div v-if="checked.length" class="alert-row" role="status">
            <span class="tabular">Đã chọn {{ checked.length }} hồ sơ</span>
            <BaseButton size="sm" @click="openBulk">Thao tác hàng loạt</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="checked = []">Bỏ chọn</BaseButton>
          </div>
          <DataTable v-model:checked-keys="checked" :checkable="canManage" :scroll-x="1260" :columns="columns" :rows="rows" :pagination="false" :selected-key="drawerOpen ? selectedId : null" @row-click="openDetail">
            <template #cell-code="{ row }">
              <div class="cell-primary mono">{{ row.code }}</div>
              <div class="faint cell-sub">{{ row.project_code || `Dự án #${row.project_id}` }}</div>
            </template>
            <template #cell-owners_text="{ row }">
              <div v-if="row.pii_hidden" class="faint">Ẩn theo quyền</div>
              <div v-else class="cell-owner">{{ row.owners_text || '—' }}</div>
              <div class="faint cell-sub">{{ row.kind_name }}</div>
            </template>
            <template #cell-map_sheet="{ row }">
              <div class="tabular nowrap">Tờ {{ row.map_sheet || '?' }} / thửa {{ row.parcel_no || '?' }}</div>
              <div v-if="row.pii_hidden" class="faint cell-sub">Địa chỉ ẩn theo quyền</div>
              <div v-else-if="row.address" class="faint cell-sub">{{ row.address }}</div>
            </template>
            <template #cell-recover_area="{ row }">
              <div class="tabular">{{ fmtArea(row.recover_area) || '—' }}</div>
              <div class="faint cell-sub">{{ recoverText(row) }}</div>
            </template>
            <template #cell-team_name="{ row }">
              <div>{{ row.team_name || 'Chưa phân Tổ' }}</div>
              <div v-if="row.officer_name" class="faint cell-sub">{{ row.officer_name }}</div>
            </template>
            <template #cell-pct="{ row }">
              <div class="cell-step">{{ row.last_step ? stepLabel(row.last_step) : 'Chưa bắt đầu' }}</div>
              <div class="mini-prog">
                <div class="bar-track" aria-hidden="true"><div :class="['bar-fill', { full: row.pct >= 100 }]" :style="{ width: `${Math.min(100, row.pct || 0)}%` }"></div></div>
                <span class="faint tabular">{{ row.pct || 0 }}%</span>
              </div>
            </template>
            <template #cell-status="{ row }">
              <div class="chip-col">
                <StatusChip :tone="statusTone(row.status)">{{ row.status_name || row.status }}</StatusChip>
                <StatusChip v-if="row.overdue_payment" tone="danger" icon="clock">Quá hạn chi trả</StatusChip>
              </div>
              <div v-if="row.issue_type_name" class="faint cell-sub">{{ row.issue_type_name }}</div>
            </template>
          </DataTable>
          <div class="list-foot">
            <span class="faint tabular">{{ fmtNum(list.total) }} hồ sơ</span>
            <NPagination
              v-if="list.total > PAGE_SIZE"
              v-model:page="page"
              :item-count="list.total"
              :page-size="PAGE_SIZE"
              :page-slot="7"
              aria-label="Phân trang danh sách hồ sơ"
            />
          </div>
        </template>
      </template>

      <!-- ═══ BÁO CÁO TIẾN ĐỘ ═══ -->
      <template v-else-if="tab === 'report'">
        <div class="rep-bar no-print">
          <NSelect v-model:value="filters.project_id" :options="projectFilterOptions" filterable aria-label="Chọn dự án báo cáo" class="filter-sel wide" />
          <span v-if="report && report.generated_at" class="faint tabular">Số liệu lúc {{ fmtDateTime(report.generated_at) }}</span>
        </div>
        <GpmbReportTab
          ref="reportRef"
          :report="report"
          :loading="reportLoading"
          :error="reportError"
          :forbidden="reportForbidden"
          :single-project="filters.project_id !== 'all'"
          :today="meta.today"
          @retry="loadReport"
        />
      </template>

      <!-- ═══ NHẬP TỪ EXCEL ═══ -->
      <GpmbImportTab
        v-else-if="tab === 'import'"
        :meta="meta"
        :preset-project-id="filters.project_id === 'all' ? null : filters.project_id"
        @imported="onImported"
      />

      <!-- ═══ DANH MỤC, THAM SỐ ═══ -->
      <GpmbSettingsTab v-else ref="settingsRef" @saved="onSettingsSaved" />
    </template>

    <GpmbCaseDrawer
      ref="drawerRef"
      :open="drawerOpen"
      :case-id="selectedId"
      :meta="meta"
      @close="closeDetail"
      @changed="refreshData"
      @edit="openEdit"
      @deleted="onDeleted"
    />

    <GpmbAlertsModal
      :open="alertsOpen"
      :project-id="filters.project_id === 'all' ? null : filters.project_id"
      @close="alertsOpen = false"
      @pick="pickAlert"
    />
    <GpmbBulkModal
      :open="bulkOpen"
      :ids="checked"
      :meta="meta"
      :users="users"
      @close="bulkOpen = false"
      @done="onBulkDone"
    />

    <GpmbCaseForm
      :open="formOpen"
      :meta="meta"
      :record="formRecord"
      :users="users"
      :preset-project-id="filters.project_id === 'all' ? null : filters.project_id"
      @close="formOpen = false"
      @saved="onSaved"
    />

  </div>
</template>

<script setup>
// Phân hệ Bồi thường – GPMB, nối API thật /api/gpmb/*.
// ⛔ Phân hệ chứa thông tin cá nhân người dân và số tiền bồi thường: trang chỉ hiển thị đúng những gì máy chủ trả
// (đã lược theo quyền), không ghi log dữ liệu, không tự suy ra trường bị ẩn.
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { NCheckbox, NPagination, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { gpmbApi } from '@/api/gpmb';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import GpmbAlertsModal from './gpmb/GpmbAlertsModal.vue';
import GpmbBulkModal from './gpmb/GpmbBulkModal.vue';
import GpmbCaseDrawer from './gpmb/GpmbCaseDrawer.vue';
import GpmbCaseForm from './gpmb/GpmbCaseForm.vue';
import GpmbImportTab from './gpmb/GpmbImportTab.vue';
import GpmbReportTab from './gpmb/GpmbReportTab.vue';
import GpmbSettingsTab from './gpmb/GpmbSettingsTab.vue';
import { STATUS_TONE, errText, fmtArea, fmtDateTime, fmtNum, mapOptions, stepLabel } from './gpmb/gpmbShared';

const PAGE_SIZE = 25; // phân trang do máy chủ thực hiện (size 10–500)

const toast = useToastStore();
const route = useRoute();
const router = useRouter();

// ── Đường dẫn: tab, bộ lọc, trang, hồ sơ đang mở ──────────────────────────────────────────────
// Từ khóa tìm KHÔNG lên URL (có thể là tên người dân, địa chỉ); chỉ mã danh mục, id và số trang.
const TAB_PATHS = { cases: '/gpmb', report: '/gpmb/report', import: '/gpmb/import', settings: '/gpmb/settings' };
const inModule = () => /^\/gpmb(\/|$)/.test(route.path);
const tab = computed(() => Object.keys(TAB_PATHS).find((k) => k !== 'cases' && route.path === TAB_PATHS[k]) || 'cases');

// ── Thông tin phân hệ (quyền, danh mục, dự án) ────────────────────────────────────────────────
const meta = ref(null);
const booting = ref(false);
const denied = ref(false);
const deniedDetail = ref('');
const metaError = ref('');

const canManage = computed(() => !!(meta.value && meta.value.perms && meta.value.perms.manage));
// Máy chủ chỉ tìm theo họ tên, tên đường, số nhà ở những hồ sơ mà người dùng được xem thông tin người dân
// (cán bộ bồi thường trong phạm vi Tổ); người khác chỉ tìm được theo mã hồ sơ và tờ/thửa — gợi ý ô tìm nói đúng như vậy.
const searchPlaceholder = computed(() => {
  if (!canManage.value) return 'Tìm mã hồ sơ, tờ/thửa...';
  return meta.value.perms.restricted ? 'Tìm mã, tờ/thửa; chủ sử dụng, địa chỉ (hồ sơ trong Tổ)...' : 'Tìm mã, chủ sử dụng, địa chỉ, tờ/thửa...';
});
const hasProjects = computed(() => !!(meta.value && (meta.value.projects || []).length));
const deniedText = computed(() => {
  const base = 'Phân hệ chứa thông tin cá nhân của người dân và số tiền bồi thường nên chỉ mở cho tài khoản được cấp quyền xem, cập nhật hoặc tài chính bồi thường — kể cả tài khoản quản trị cũng phải được cấp riêng. Liên hệ Phòng HC-TH để được cấp quyền.';
  return deniedDetail.value ? `${deniedDetail.value}. ${base}` : base;
});

// ── Bộ lọc + danh sách ────────────────────────────────────────────────────────────────────────
const filters = reactive({ q: '', project_id: 'all', team: 'all', status: 'all', milestone: 'all', step: 'all', officerMe: false, overdue: false });
const page = ref(1);
const list = ref({ items: [], total: 0 });
const listLoading = ref(false);
const listError = ref('');
const listForbidden = ref(false);
let listSeq = 0;
let searchTimer = null;

const rows = computed(() => list.value.items || []);
const hasFilters = computed(
  () => !!filters.q.trim() || filters.project_id !== 'all' || filters.status !== 'all' || filters.milestone !== 'all' || filters.step !== 'all' || filters.officerMe || filters.overdue || (filters.team !== 'all' && filters.team !== defaultTeam.value)
);
const defaultTeam = computed(() => (meta.value && meta.value.perms && meta.value.perms.restricted ? 'mine' : 'all'));

const projectFilterOptions = computed(() => [
  { label: 'Mọi dự án', value: 'all' },
  ...((meta.value && meta.value.projects) || []).map((p) => ({ label: p.label, value: p.id }))
]);
const statusFilterOptions = computed(() => [{ label: 'Mọi trạng thái', value: 'all' }, ...mapOptions(meta.value && meta.value.statuses)]);
const milestoneFilterOptions = computed(() => {
  const out = [{ label: 'Mọi mốc tiến độ', value: 'all' }];
  for (const [k, v] of Object.entries((meta.value && meta.value.milestones) || {})) {
    out.push({ label: v, value: k });
    out.push({ label: `Chưa: ${String(v).replace(/^Đã (có )?/, '')}`, value: `!${k}` });
  }
  return out;
});
const stepFilterOptions = computed(() => [
  { label: 'Mọi bước', value: 'all' },
  { label: 'Chưa bắt đầu bước nào', value: '_none' },
  ...((meta.value && meta.value.catalogs && meta.value.catalogs.steps) || []).map((x) => ({ label: `Đến bước: ${stepLabel(x)}`, value: x.code }))
]);
const teamFilterOptions = computed(() => {
  const m = meta.value;
  if (!m) return [];
  const teams = (m.teams || []).map((t) => ({ label: t.name, value: String(t.id) }));
  if (!teams.length) return [];
  return [
    { label: 'Tất cả các Tổ', value: 'all' },
    ...((m.perms && (m.perms.teams || []).length) ? [{ label: 'Tổ của tôi', value: 'mine' }] : []),
    ...teams,
    { label: 'Chưa phân Tổ', value: 'none' }
  ];
});

const columns = [
  { key: 'code', label: 'Mã hồ sơ', width: '150px', sortable: false },
  { key: 'owners_text', label: 'Chủ sử dụng', width: '200px', sortable: false },
  { key: 'map_sheet', label: 'Thửa đất, địa chỉ giải tỏa', width: '220px', sortable: false },
  { key: 'recover_area', label: 'Thu hồi', width: '150px', sortable: false },
  { key: 'team_name', label: 'Tổ, cán bộ', width: '150px', sortable: false },
  { key: 'pct', label: 'Tiến trình', width: '190px', sortable: false },
  { key: 'status', label: 'Trạng thái', width: '150px', sortable: false }
];

const emptyTitle = computed(() => {
  if (hasFilters.value) return 'Không có hồ sơ phù hợp bộ lọc';
  if (!hasProjects.value) return 'Chưa có dự án nào để lập hồ sơ';
  return 'Chưa có hồ sơ bồi thường nào';
});
const emptyDesc = computed(() => {
  if (hasFilters.value) return 'Thử đổi từ khóa hoặc điều kiện lọc.';
  if (!hasProjects.value) return 'Hồ sơ bồi thường gắn với dự án của phân hệ Dự án đầu tư. Hãy thêm dự án ở phân hệ đó trước.';
  return canManage.value ? 'Thêm hồ sơ đầu tiên để bắt đầu theo dõi kiểm đếm, phương án, chi trả và bàn giao mặt bằng.' : 'Hồ sơ sẽ hiển thị khi cán bộ bồi thường lập trên hệ thống.';
});

function statusTone(s) {
  return STATUS_TONE[s] || 'todo';
}
function recoverText(row) {
  const kind = row.recover_kind === 'full' ? 'Toàn phần' : row.recover_kind === 'partial' ? 'Một phần' : '';
  return [kind, row.land_type_name].filter(Boolean).join(', ');
}

function caseQuery() {
  const all = (v) => (v === 'all' ? '' : v);
  return {
    page: page.value,
    size: PAGE_SIZE,
    q: filters.q.trim(),
    project_id: all(filters.project_id),
    team: all(filters.team),
    status: all(filters.status),
    milestone: all(filters.milestone),
    step: all(filters.step),
    officer: filters.officerMe ? 'me' : '',
    overdue: filters.overdue ? '1' : ''
  };
}

async function loadCases() {
  const seq = ++listSeq;
  listError.value = '';
  listForbidden.value = false;
  listLoading.value = true;
  try {
    const res = await gpmbApi.list(caseQuery());
    if (seq !== listSeq) return;
    list.value = { items: (res && res.items) || [], total: (res && res.total) || 0 };
    // Trang hiện tại vượt quá tổng (vừa xóa/lọc) → lùi về trang cuối còn dữ liệu.
    const last = Math.max(1, Math.ceil(list.value.total / PAGE_SIZE));
    if (page.value > last) {
      replaceUrl = true;
      page.value = last;
    }
  } catch (e) {
    if (seq !== listSeq) return;
    list.value = { items: [], total: 0 };
    listForbidden.value = e?.status === 403;
    listError.value = e?.message || 'Lỗi kết nối máy chủ';
  } finally {
    if (seq === listSeq) listLoading.value = false;
  }
}

function resetFilters() {
  Object.assign(filters, { q: '', project_id: 'all', team: defaultTeam.value, status: 'all', milestone: 'all', step: 'all', officerMe: false, overdue: false });
}
// Số ở ô thống kê đếm mọi Tổ (theo dự án đang lọc) nên bấm vào cũng bỏ lọc Tổ để danh sách khớp số.
function quickFilter(f) {
  Object.assign(filters, { q: '', team: 'all', status: 'all', milestone: 'all', step: 'all', officerMe: false, overdue: false, ...f });
}

function stateQuery() {
  const out = {};
  if (filters.project_id !== 'all') out.project_id = String(filters.project_id);
  if (filters.team !== defaultTeam.value) out.team = filters.team;
  for (const k of ['status', 'milestone', 'step']) if (filters[k] !== 'all') out[k] = filters[k];
  if (filters.officerMe) out.officer = 'me';
  if (filters.overdue) out.overdue = '1';
  if (page.value > 1) out.page = String(page.value);
  return out;
}
function sameQuery(a, b) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}
// Chỉ nhận giá trị hợp lệ từ URL; giá trị lạ quay về mặc định.
function applyQuery(query) {
  const m = meta.value;
  const str = (k) => (typeof query[k] === 'string' ? query[k] : '');
  const pid = Number(str('project_id'));
  const team = str('team');
  const status = str('status');
  const milestone = str('milestone');
  const step = str('step');
  const has = (obj, k) => Object.prototype.hasOwnProperty.call(obj || {}, k);
  Object.assign(filters, {
    project_id: Number.isInteger(pid) && pid > 0 ? pid : 'all',
    team: /^(all|mine|none|\d+)$/.test(team) ? team : defaultTeam.value,
    status: has(m.statuses, status) ? status : 'all',
    milestone: has(m.milestones, milestone.replace(/^!/, '')) ? milestone : 'all',
    step: step === '_none' || ((m.catalogs && m.catalogs.steps) || []).some((x) => x.code === step) ? step : 'all',
    officerMe: str('officer') === 'me',
    overdue: str('overdue') === '1'
  });
  const p = Number(str('page'));
  page.value = Number.isInteger(p) && p > 1 ? p : 1;
}
let replaceUrl = false;
function writeUrl() {
  const replace = replaceUrl;
  replaceUrl = false;
  if (!meta.value || !inModule()) return;
  const query = stateQuery();
  if (sameQuery(query, route.query)) return;
  router[replace ? 'replace' : 'push']({ path: route.path, query });
}
// Đổi trạng thái mà không để các watcher tự tải lại hay ghi URL.
async function quietly(fn) {
  muteWatch = true;
  fn();
  await nextTick();
  muteWatch = false;
}
async function syncFromRoute() {
  if (!meta.value || !inModule() || sameQuery(stateQuery(), route.query)) return;
  const project = filters.project_id;
  await quietly(() => applyQuery(route.query));
  loadCases();
  if (project !== filters.project_id) loadReport();
  replaceUrl = true;
  writeUrl();
}
function goTab(key) {
  router.push({ path: TAB_PATHS[key] || '/gpmb', query: stateQuery() });
}

// ── Báo cáo tiến độ (cũng là nguồn của các ô thống kê) ────────────────────────────────────────
const report = ref(null);
const reportLoading = ref(false);
const reportError = ref('');
const reportForbidden = ref(false);
let reportSeq = 0;

const totals = computed(() => (report.value && report.value.total) || {});
const scopeHint = computed(() => {
  if (filters.project_id === 'all') return 'Tất cả dự án';
  const p = ((meta.value && meta.value.projects) || []).find((x) => x.id === filters.project_id);
  return p ? `Dự án ${p.code}` : 'Theo dự án đang chọn';
});
const areaHint = computed(() => (report.value ? `${fmtNum(totals.value.area_pct || 0, 1)}% diện tích thu hồi` : 'Theo diện tích thu hồi'));
const statTiles = computed(() => [
  { key: 'total', milestone: 'all', label: 'Tổng hồ sơ', icon: 'folder', tone: 'accent', hint: scopeHint.value, action: 'Xem tất cả hồ sơ' },
  { key: 'counted', milestone: 'kiem_dem', label: 'Đã kiểm đếm', icon: 'list', tone: 'info', hint: `Đã niêm yết dự thảo: ${tile('listed')}`, action: 'Lọc hồ sơ đã kiểm đếm' },
  { key: 'approved', milestone: 'phe_duyet', label: 'Đã phê duyệt phương án', icon: 'check', tone: 'ok', hint: `Đã chi trả: ${tile('paid')} hồ sơ`, action: 'Lọc hồ sơ đã phê duyệt phương án' },
  { key: 'handed', milestone: 'ban_giao', label: 'Đã bàn giao mặt bằng', icon: 'landmark', tone: 'ok', hint: areaHint.value, action: 'Lọc hồ sơ đã bàn giao' }
]);

function tile(key) {
  if (!report.value) return '—';
  return fmtNum(totals.value[key] || 0);
}
async function loadReport() {
  const seq = ++reportSeq;
  reportError.value = '';
  reportForbidden.value = false;
  reportLoading.value = true;
  try {
    const res = await gpmbApi.report(reportQuery());
    if (seq !== reportSeq) return;
    report.value = { rows: [], teams: [], total: {}, columns: [], ...res };
  } catch (e) {
    if (seq !== reportSeq) return;
    report.value = null;
    reportForbidden.value = e?.status === 403;
    reportError.value = e?.message || 'Lỗi kết nối máy chủ';
  } finally {
    if (seq === reportSeq) reportLoading.value = false;
  }
}

function reportQuery() {
  return filters.project_id !== 'all' ? { project_id: filters.project_id } : {};
}

const reportRef = ref(null);
function printReport() {
  reportRef.value?.openPrint();
}

const exporting = ref(false);
async function exportReport() {
  exporting.value = true;
  try {
    await gpmbApi.exportReport(reportQuery());
  } catch (e) {
    toast.push(errText(e, 'Không xuất được tệp'), 'danger', 4500);
  } finally {
    exporting.value = false;
  }
}

// ── Cảnh báo hạn, xuất danh sách, thao tác hàng loạt ──────────────────────────────────────────
const alertsOpen = ref(false);
function pickAlert(id) {
  alertsOpen.value = false;
  openDetail({ id });
}
const exportingList = ref(false);
async function exportList() {
  exportingList.value = true;
  try {
    const { page: _p, size: _s, ...query } = caseQuery();
    await gpmbApi.exportCases(query);
  } catch (e) {
    toast.push(errText(e, 'Không xuất được tệp'), 'danger', 4500);
  } finally {
    exportingList.value = false;
  }
}
const checked = ref([]);
const bulkOpen = ref(false);
function openBulk() {
  bulkOpen.value = true;
  ensureUsers();
}
function onBulkDone() {
  bulkOpen.value = false;
  checked.value = [];
  refreshData();
}
// Đổi trang hay bộ lọc thì bỏ chọn, tránh thao tác lên hồ sơ không còn thấy trên màn hình.
watch(rows, () => {
  checked.value = [];
});

// ── Danh mục, tham số ─────────────────────────────────────────────────────────────────────────
const settingsRef = ref(null);
async function onSettingsSaved() {
  await loadMeta(); // danh mục, Tổ, tham số trong meta đổi theo
  refreshData();
}

// ── Khởi động, tải lại ────────────────────────────────────────────────────────────────────────
const navTabs = computed(() => [
  { key: 'cases', label: 'Hồ sơ', count: report.value ? totals.value.total || 0 : null },
  { key: 'report', label: 'Báo cáo tiến độ' },
  ...(canManage.value ? [{ key: 'import', label: 'Nhập từ Excel' }] : []),
  { key: 'settings', label: 'Danh mục, tham số' }
]);

async function loadMeta() {
  denied.value = false;
  deniedDetail.value = '';
  metaError.value = '';
  try {
    meta.value = await gpmbApi.meta();
    return true;
  } catch (e) {
    meta.value = null;
    if (e?.status === 403) {
      denied.value = true;
      // Lý do riêng từ cổng (tài khoản khách, chưa đổi mật khẩu lần đầu) thì nêu rõ.
      const code = e?.data?.details?.code;
      deniedDetail.value = code ? e.message : '';
    } else if (e?.status !== 401) {
      metaError.value = e?.message || 'Lỗi kết nối máy chủ';
    }
    return false;
  }
}

let firstLoad = true;
async function reloadAll() {
  booting.value = true;
  try {
    const ok = await loadMeta();
    if (!ok) return;
    if (firstLoad) {
      firstLoad = false;
      // Bộ lọc lấy từ URL; không có thì cán bộ bị giới hạn phạm vi mặc định xem "Tổ của tôi".
      await quietly(() => applyQuery(route.query));
      // Bỏ tham số lạ khỏi URL (giữ ?case= để chuyển hướng liên kết kiểu cũ).
      if (!route.query.case) {
        replaceUrl = true;
        writeUrl();
      }
    }
    const jobs = [loadCases(), loadReport()];
    if (settingsRef.value) jobs.push(settingsRef.value.reload());
    await Promise.all(jobs);
    if (drawerOpen.value && drawerRef.value) drawerRef.value.reload();
  } finally {
    booting.value = false;
  }
}

function refreshData() {
  loadCases();
  loadReport();
}

let muteWatch = false;
watch(
  () => [filters.project_id, filters.team, filters.status, filters.milestone, filters.step, filters.officerMe, filters.overdue],
  (now, old) => {
    if (muteWatch || !meta.value) return;
    if (page.value !== 1) page.value = 1; // watcher của `page` sẽ tải lại và ghi URL
    else {
      loadCases();
      writeUrl();
    }
    if (now[0] !== old[0]) loadReport();
  }
);
watch(
  () => filters.q,
  () => {
    if (muteWatch || !meta.value) return;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      if (page.value !== 1) page.value = 1;
      else loadCases();
    }, 350);
  }
);
watch(page, () => {
  if (muteWatch || !meta.value) return;
  loadCases();
  writeUrl();
});
watch(() => route.query, syncFromRoute);

// ── Ngăn chi tiết + biểu mẫu ──────────────────────────────────────────────────────────────────
const drawerRef = ref(null);
// Hồ sơ đang mở nằm trên đường dẫn /gpmb/cases/<id> (khớp liên kết trong thông báo "được giao phụ trách hồ sơ").
const selectedId = computed(() => {
  const id = Number(route.params.id);
  return inModule() && Number.isInteger(id) && id > 0 ? id : null;
});
const drawerOpen = computed(() => !!(meta.value && selectedId.value));
const formOpen = ref(false);
const formRecord = ref(null);
const users = ref([]);
let usersLoaded = false;

function openDetail(row) {
  router.push({ path: `/gpmb/cases/${row.id}`, query: stateQuery() });
}
function closeDetail() {
  if (!selectedId.value) return;
  const back = window.history.state && window.history.state.back;
  if (typeof back === 'string' && /^\/gpmb(\?|$)/.test(back)) router.back();
  else router.replace({ path: '/gpmb', query: stateQuery() });
}
watch(selectedId, () => {
  formOpen.value = false;
  formRecord.value = null;
});

// Danh bạ cán bộ để chọn "Cán bộ phụ trách" (không phải dữ liệu người dân). Lỗi thì bỏ qua, ô chọn bị khóa.
async function ensureUsers() {
  if (usersLoaded) return;
  usersLoaded = true;
  try {
    const res = await api.get('/api/directory/users');
    users.value = (Array.isArray(res) ? res : [])
      .filter((u) => !u.is_guest && (!u.status || u.status === 'active'))
      .map((u) => ({ id: u.id, full_name: u.full_name, department_name: u.department_name || '' }));
  } catch {
    usersLoaded = false;
    users.value = [];
  }
}

function openCreate() {
  if (!hasProjects.value) {
    toast.push('Chưa có dự án nào trong phân hệ Dự án đầu tư — chưa thể lập hồ sơ.', 'danger', 4000);
    return;
  }
  formRecord.value = null;
  formOpen.value = true;
  ensureUsers();
}
function openEdit(detail) {
  formRecord.value = detail;
  formOpen.value = true;
  ensureUsers();
}
function onSaved(res) {
  formOpen.value = false;
  refreshData();
  if (res && res.created && res.id) openDetail(res);
  else if (drawerRef.value) drawerRef.value.reload();
}
function onDeleted() {
  router.replace({ path: '/gpmb', query: stateQuery() });
  refreshData();
}
// Nhập xong: về danh sách của đúng dự án vừa nhập (mọi Tổ, vì hồ sơ mới có thể chưa phân Tổ).
async function onImported(projectId) {
  await quietly(() => {
    resetFilters();
    Object.assign(filters, { project_id: projectId, team: 'all' });
    page.value = 1;
  });
  router.push({ path: '/gpmb', query: stateQuery() });
  refreshData();
}

onMounted(async () => {
  await reloadAll();
  // Liên kết kiểu cũ ?case=<id>.
  const legacy = Number(route.query.case);
  if (meta.value && Number.isInteger(legacy) && legacy > 0) router.replace({ path: `/gpmb/cases/${legacy}`, query: stateQuery() });
});
onBeforeUnmount(() => clearTimeout(searchTimer));
</script>

<style scoped>
.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 18px;
}
.alert-row {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin: -4px 0 16px;
}
.filter-sel {
  width: 180px;
}
.filter-sel.wide {
  width: 240px;
}
.empty-acts {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: center;
}
.cell-primary {
  font-weight: 600;
  color: var(--ink);
}
.cell-sub {
  margin-top: 2px;
}
.cell-owner {
  font-weight: 600;
  color: var(--ink);
  overflow-wrap: anywhere;
}
.cell-step {
  font-size: 12.5px;
  color: var(--ink);
}
.nowrap {
  white-space: nowrap;
}
.mini-prog {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 5px;
}
.mini-prog .bar-track {
  flex: 1;
}
.bar-track {
  height: 6px;
  border-radius: var(--r-pill);
  background: var(--border);
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  border-radius: var(--r-pill);
  background: var(--accent);
  transition: width var(--t-base);
}
.bar-fill.full {
  background: var(--ok);
}
.chip-col {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.list-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 12px;
}
.rep-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}
.stat-btn {
  display: grid;
  padding: 0;
  border: 0;
  background: none;
  text-align: left;
  font: inherit;
  cursor: pointer;
  border-radius: var(--r-lg);
}
.stat-btn[aria-pressed='true'] {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
@media (max-width: 1023px) {
  .stat-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 560px) {
  .stat-grid {
    grid-template-columns: 1fr;
  }
  .filter-sel,
  .filter-sel.wide {
    width: 100%;
  }
}
</style>
