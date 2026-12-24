<template>
  <div>
    <PageHeader
      title="Bồi thường – Giải phóng mặt bằng"
      subtitle="Hồ sơ hộ gia đình, cá nhân, tổ chức bị ảnh hưởng: kiểm đếm, phương án, chi trả, tái định cư, bàn giao mặt bằng"
      badge="gpmb"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="booting || listLoading" @click="reloadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton v-if="meta" variant="secondary" size="sm" @click="exportReport">
          <AppIcon name="external" :size="15" />
          <span>Xuất Excel báo cáo</span>
        </BaseButton>
        <BaseButton v-if="canManage" @click="openCreate">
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
      <div class="stat-grid">
        <StatTile label="Tổng hồ sơ" :value="tile('total')" icon="folder" tone="accent" :hint="scopeHint" />
        <StatTile label="Đã kiểm đếm" :value="tile('counted')" icon="list" tone="info" :hint="`Đã niêm yết dự thảo: ${tile('listed')}`" />
        <StatTile label="Đã phê duyệt phương án" :value="tile('approved')" icon="check" tone="ok" :hint="`Đã chi trả: ${tile('paid')} hồ sơ`" />
        <StatTile label="Đã bàn giao mặt bằng" :value="tile('handed')" icon="landmark" tone="ok" :hint="areaHint" />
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

      <SubNav v-model="tab" :tabs="navTabs" aria-label="Phân mục bồi thường, GPMB" />

      <!-- ═══ HỒ SƠ ═══ -->
      <template v-if="tab === 'cases'">
        <FilterBar v-model="filters.q" :placeholder="searchPlaceholder">
          <NSelect v-model:value="filters.project_id" :options="projectFilterOptions" filterable aria-label="Lọc theo dự án" class="filter-sel wide" />
          <NSelect v-if="teamFilterOptions.length > 1" v-model:value="filters.team" :options="teamFilterOptions" aria-label="Lọc theo Tổ phụ trách" class="filter-sel" />
          <NSelect v-model:value="filters.status" :options="statusFilterOptions" aria-label="Lọc theo trạng thái" class="filter-sel" />
          <NSelect v-model:value="filters.milestone" :options="milestoneFilterOptions" aria-label="Lọc theo mốc tiến độ" class="filter-sel wide" />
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
          <DataTable :columns="columns" :rows="rows" :selected-key="drawerOpen ? selectedId : null" @row-click="openDetail">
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
              <div v-if="row.address" class="faint cell-sub">{{ row.address }}</div>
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
        <div class="rep-bar">
          <NSelect v-model:value="filters.project_id" :options="projectFilterOptions" filterable aria-label="Chọn dự án báo cáo" class="filter-sel wide" />
          <span v-if="report && report.generated_at" class="faint tabular">Số liệu lúc {{ fmtDateTime(report.generated_at) }}</span>
        </div>

        <div v-if="reportError" class="error-banner" role="alert">
          <span><strong>{{ reportForbidden ? 'Không đủ quyền xem báo cáo:' : 'Không tải được báo cáo tiến độ:' }}</strong> {{ reportError }}</span>
          <BaseButton variant="secondary" size="sm" @click="loadReport">Thử lại</BaseButton>
        </div>
        <SkeletonBlock v-else-if="reportLoading && !report" :count="3" :height="96" />
        <EmptyState
          v-else-if="!report || !report.rows.length"
          icon="chart"
          title="Chưa có số liệu báo cáo"
          description="Báo cáo tiến độ được tổng hợp từ hồ sơ bồi thường của từng dự án."
        />
        <template v-else>
          <p v-if="!report.money" class="faint rep-note">Giá trị phương án và số tiền đã chi trả chỉ hiển thị với người có quyền tài chính bồi thường.</p>
          <BaseCard v-if="report.rows.length > 1" class="rep-card">
            <h3 class="rep-h">Toàn bộ ({{ report.rows.length }} dự án)</h3>
            <div class="rep-grid">
              <div v-for="c in totalMetricCols" :key="c.key" class="rep-fig">
                <span class="rep-k">{{ c.label }}</span>
                <span class="rep-v tabular">{{ metricText(c, report.total) }}</span>
              </div>
            </div>
          </BaseCard>
          <BaseCard v-for="r in report.rows" :key="`p${r.project_id}`" class="rep-card">
            <h3 class="rep-h">{{ r.project }}</h3>
            <div class="rep-grid">
              <div v-for="c in metricCols" :key="c.key" :class="['rep-fig', { wide: c.type !== 'number' }]">
                <span class="rep-k">{{ c.label }}</span>
                <span :class="['rep-v', { tabular: c.type === 'number', text: c.type !== 'number' }]">{{ metricText(c, r) }}</span>
              </div>
            </div>
          </BaseCard>

          <template v-if="filters.project_id !== 'all' && report.teams.length">
            <div class="sec-kicker rep-sec">Theo Tổ phụ trách</div>
            <BaseCard v-for="(r, i) in report.teams" :key="`t${r.team_id ?? i}`" class="rep-card">
              <h3 class="rep-h">{{ r.team }}</h3>
              <div class="rep-grid">
                <div v-for="c in metricCols" :key="c.key" :class="['rep-fig', { wide: c.type !== 'number' }]">
                  <span class="rep-k">{{ c.label }}</span>
                  <span :class="['rep-v', { tabular: c.type === 'number', text: c.type !== 'number' }]">{{ metricText(c, r) }}</span>
                </div>
              </div>
            </BaseCard>
          </template>
        </template>
      </template>

      <!-- ═══ DANH MỤC, THAM SỐ (chỉ xem) ═══ -->
      <template v-else>
        <div v-if="settingsError" class="error-banner" role="alert">
          <span><strong>{{ settingsForbidden ? 'Không đủ quyền xem danh mục:' : 'Không tải được danh mục, tham số:' }}</strong> {{ settingsError }}</span>
          <BaseButton variant="secondary" size="sm" @click="loadSettings">Thử lại</BaseButton>
        </div>
        <SkeletonBlock v-else-if="settingsLoading && !settings" :count="3" :height="80" />
        <template v-else-if="settings">
          <div class="set-grid">
            <BaseCard>
              <h3 class="rep-h">Tham số</h3>
              <div class="kv-list">
                <div v-for="o in optionRows" :key="o.key" class="kv">
                  <span class="kv-k">{{ o.label }}</span>
                  <span class="kv-v">
                    <strong class="tabular">{{ o.value }}</strong>
                    <div v-if="o.basis" class="faint set-basis">{{ o.basis }}</div>
                  </span>
                </div>
              </div>
            </BaseCard>
            <BaseCard>
              <h3 class="rep-h">Tổ phụ trách</h3>
              <div v-if="(settings.teams || []).length" class="chip-row">
                <StatusChip v-for="t in settings.teams" :key="t.id" tone="accent">{{ t.name }}</StatusChip>
              </div>
              <p v-else class="faint">Chưa cấu hình Tổ phụ trách. Hồ sơ hiện không bị giới hạn theo Tổ.</p>
              <template v-if="canManage">
                <h3 class="rep-h set-gap">Nhập hồ sơ từ Excel</h3>
                <p class="faint">Tải tệp mẫu để chuẩn bị danh sách hồ sơ theo đúng cột của hệ thống.</p>
                <BaseButton variant="secondary" size="sm" @click="downloadTemplate">
                  <AppIcon name="table" :size="14" />
                  <span>Tải tệp mẫu nhập Excel</span>
                </BaseButton>
              </template>
            </BaseCard>
          </div>

          <BaseCard class="set-cat">
            <div class="set-cat-head">
              <h3 class="rep-h" style="margin: 0">Danh mục</h3>
              <NSelect v-model:value="catKey" :options="catOptions" aria-label="Chọn danh mục" class="filter-sel wide" />
              <StatusChip v-if="activeCat && activeCat.customized" tone="review">Đã tùy chỉnh</StatusChip>
              <StatusChip v-else-if="activeCat" tone="todo">Mặc định</StatusChip>
            </div>
            <p v-if="activeCat && activeCat.basis" class="faint set-basis">{{ activeCat.basis }}</p>
            <DataTable v-if="activeCat" :columns="catColumns" :rows="activeCat.items || []" row-key="code" :clickable="false">
              <template #cell-milestone="{ value }">{{ (settings.milestones && settings.milestones[value]) || '' }}</template>
            </DataTable>
          </BaseCard>
        </template>
      </template>
    </template>

    <GpmbCaseDrawer
      ref="drawerRef"
      :open="drawerOpen"
      :case-id="selectedId"
      :meta="meta"
      @close="drawerOpen = false"
      @changed="refreshData"
      @edit="openEdit"
      @deleted="onDeleted"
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
// Phân hệ Bồi thường – GPMB (bản v1 nối API thật /api/gpmb/*).
// ⛔ Phân hệ chứa thông tin cá nhân người dân và số tiền bồi thường: trang chỉ hiển thị đúng những gì máy chủ trả
// (đã lược theo quyền), không ghi log dữ liệu, không tự suy ra trường bị ẩn.
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { NCheckbox, NPagination, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import DataTable from '@/components/ui/DataTable.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import GpmbCaseDrawer from './gpmb/GpmbCaseDrawer.vue';
import GpmbCaseForm from './gpmb/GpmbCaseForm.vue';
import { SAMPLE_META, SAMPLE_REPORT, SAMPLE_SETTINGS, sampleList } from './gpmb/gpmbSample';
import { STATUS_TONE, fmtArea, fmtDateTime, fmtMoney, fmtNum, mapOptions, stepLabel } from './gpmb/gpmbShared';

const PAGE_SIZE = 10; // khớp cỡ trang của DataTable dùng chung; phân trang do máy chủ thực hiện

const auth = useAuthStore();
const toast = useToastStore();
const route = useRoute();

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
const tab = ref('cases');
const filters = reactive({ q: '', project_id: 'all', team: 'all', status: 'all', milestone: 'all', officerMe: false, overdue: false });
const page = ref(1);
const list = ref({ items: [], total: 0 });
const listLoading = ref(false);
const listError = ref('');
const listForbidden = ref(false);
let listSeq = 0;
let searchTimer = null;

const rows = computed(() => list.value.items || []);
const hasFilters = computed(
  () => !!filters.q.trim() || filters.project_id !== 'all' || filters.status !== 'all' || filters.milestone !== 'all' || filters.officerMe || filters.overdue || (filters.team !== 'all' && filters.team !== defaultTeam.value)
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
  { key: 'code', label: 'Mã hồ sơ', width: '150px' },
  { key: 'owners_text', label: 'Chủ sử dụng' },
  { key: 'map_sheet', label: 'Thửa đất, địa chỉ giải tỏa' },
  { key: 'recover_area', label: 'Thu hồi', width: '150px' },
  { key: 'team_name', label: 'Tổ, cán bộ', width: '150px' },
  { key: 'pct', label: 'Tiến trình', width: '190px' },
  { key: 'status', label: 'Trạng thái', width: '150px' }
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
  const qs = new URLSearchParams({ page: String(page.value), size: String(PAGE_SIZE) });
  const q = filters.q.trim();
  if (q) qs.set('q', q);
  if (filters.project_id !== 'all') qs.set('project_id', String(filters.project_id));
  if (filters.team !== 'all') qs.set('team', filters.team);
  if (filters.status !== 'all') qs.set('status', filters.status);
  if (filters.milestone !== 'all') qs.set('milestone', filters.milestone);
  if (filters.officerMe) qs.set('officer', 'me');
  if (filters.overdue) qs.set('overdue', '1');
  return qs.toString();
}

async function loadCases() {
  const seq = ++listSeq;
  listError.value = '';
  listForbidden.value = false;
  if (auth.previewMode) {
    list.value = sampleList({ q: filters.q, status: filters.status === 'all' ? '' : filters.status, milestone: filters.milestone === 'all' ? '' : filters.milestone, overdue: filters.overdue });
    return;
  }
  listLoading.value = true;
  try {
    const res = await api.get(`/api/gpmb/cases?${caseQuery()}`);
    if (seq !== listSeq) return;
    list.value = { items: (res && res.items) || [], total: (res && res.total) || 0 };
    // Trang hiện tại vượt quá tổng (vừa xóa/lọc) → lùi về trang cuối còn dữ liệu.
    const last = Math.max(1, Math.ceil(list.value.total / PAGE_SIZE));
    if (page.value > last) page.value = last;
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
  Object.assign(filters, { q: '', project_id: 'all', team: defaultTeam.value, status: 'all', milestone: 'all', officerMe: false, overdue: false });
}
function quickFilter(f) {
  tab.value = 'cases';
  Object.assign(filters, { q: '', status: 'all', milestone: 'all', officerMe: false, overdue: false, ...f });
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
const metricCols = computed(() => ((report.value && report.value.columns) || []).filter((c) => c.key !== 'project' && c.key !== 'team'));
const totalMetricCols = computed(() => metricCols.value.filter((c) => c.type === 'number' && totals.value[c.key] !== undefined));

function tile(key) {
  if (!report.value) return '—';
  return fmtNum(totals.value[key] || 0);
}
function metricText(col, row) {
  const v = row ? row[col.key] : undefined;
  if (col.type !== 'number') return v || '—';
  if (col.key === 'plan_total' || col.key === 'paid_amount') return fmtMoney(v);
  if (col.key === 'area_pct') return `${fmtNum(v || 0, 1)}%`;
  if (col.key === 'area_total' || col.key === 'area_handed') return `${fmtNum(v || 0, 1)} m²`;
  return fmtNum(v || 0);
}

async function loadReport() {
  const seq = ++reportSeq;
  reportError.value = '';
  reportForbidden.value = false;
  if (auth.previewMode) {
    report.value = SAMPLE_REPORT;
    return;
  }
  reportLoading.value = true;
  try {
    const qs = filters.project_id !== 'all' ? `?project_id=${encodeURIComponent(filters.project_id)}` : '';
    const res = await api.get(`/api/gpmb/report${qs}`);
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

function exportReport() {
  if (auth.previewMode) {
    toast.push('Chế độ xem mẫu — không xuất tệp.');
    return;
  }
  const qs = new URLSearchParams({ format: 'xlsx' });
  if (filters.project_id !== 'all') qs.set('project_id', String(filters.project_id));
  window.open(`/api/gpmb/report?${qs.toString()}`, '_blank', 'noopener');
}
function downloadTemplate() {
  if (auth.previewMode) {
    toast.push('Chế độ xem mẫu — không tải tệp.');
    return;
  }
  window.open('/api/gpmb/import/template', '_blank', 'noopener');
}

// ── Danh mục, tham số (chỉ xem) ───────────────────────────────────────────────────────────────
const settings = ref(null);
const settingsLoading = ref(false);
const settingsError = ref('');
const settingsForbidden = ref(false);
const catKey = ref('steps');

const catOptions = computed(() => ((settings.value && settings.value.catalogs) || []).map((c) => ({ label: `${c.label} (${(c.items || []).length})`, value: c.key })));
const activeCat = computed(() => ((settings.value && settings.value.catalogs) || []).find((c) => c.key === catKey.value) || null);
const catColumns = computed(() => {
  if (activeCat.value && activeCat.value.stepList) {
    return [
      { key: 'no', label: 'Số', width: '80px', sortable: false },
      { key: 'name', label: 'Bước', sortable: false },
      { key: 'milestone', label: 'Mốc báo cáo', width: '240px', sortable: false }
    ];
  }
  return [
    { key: 'code', label: 'Mã', width: '120px' },
    { key: 'name', label: 'Tên' }
  ];
});
const optionRows = computed(() => {
  const s = settings.value;
  if (!s) return [];
  const o = s.options || {};
  const b = s.options_basis || {};
  const days = (v) => (v === null || v === undefined ? '—' : `${v} ngày`);
  return [
    { key: 'restrict_team', label: 'Giới hạn cập nhật theo Tổ phụ trách', value: o.restrict_team ? 'Có' : 'Không', basis: b.restrict_team },
    { key: 'payment_days', label: 'Thời hạn chi trả sau phê duyệt phương án', value: days(o.payment_days), basis: b.payment_days },
    { key: 'listing_days', label: 'Thời gian niêm yết dự thảo phương án', value: days(o.listing_days), basis: b.listing_days },
    { key: 'notice_days_agri', label: 'Thông báo thu hồi đất nông nghiệp', value: days(o.notice_days_agri), basis: b.notice_days_agri },
    { key: 'notice_days_nonagri', label: 'Thông báo thu hồi đất phi nông nghiệp', value: days(o.notice_days_nonagri), basis: b.notice_days_nonagri }
  ];
});

async function loadSettings() {
  settingsError.value = '';
  settingsForbidden.value = false;
  if (auth.previewMode) {
    settings.value = SAMPLE_SETTINGS;
    return;
  }
  settingsLoading.value = true;
  try {
    const res = await api.get('/api/gpmb/settings');
    settings.value = res;
    if (!((res && res.catalogs) || []).some((c) => c.key === catKey.value) && res && res.catalogs && res.catalogs.length) catKey.value = res.catalogs[0].key;
  } catch (e) {
    settings.value = null;
    settingsForbidden.value = e?.status === 403;
    settingsError.value = e?.message || 'Lỗi kết nối máy chủ';
  } finally {
    settingsLoading.value = false;
  }
}

// ── Khởi động, tải lại ────────────────────────────────────────────────────────────────────────
const navTabs = computed(() => [
  { key: 'cases', label: 'Hồ sơ', count: report.value ? totals.value.total || 0 : null },
  { key: 'report', label: 'Báo cáo tiến độ' },
  { key: 'settings', label: 'Danh mục, tham số' }
]);

async function loadMeta() {
  denied.value = false;
  deniedDetail.value = '';
  metaError.value = '';
  if (auth.previewMode) {
    meta.value = SAMPLE_META;
    return true;
  }
  try {
    meta.value = await api.get('/api/gpmb/meta');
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
      // Cán bộ thuộc Tổ bị giới hạn phạm vi: mặc định xem "Tổ của tôi" (không kích hoạt tải lại hai lần).
      muteWatch = true;
      filters.team = defaultTeam.value;
      await nextTick();
      muteWatch = false;
    }
    const jobs = [loadCases(), loadReport()];
    if (tab.value === 'settings' || settings.value) jobs.push(loadSettings());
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
  () => [filters.project_id, filters.team, filters.status, filters.milestone, filters.officerMe, filters.overdue],
  (now, old) => {
    if (muteWatch || !meta.value) return;
    if (page.value !== 1) page.value = 1; // watcher của `page` sẽ tải lại
    else loadCases();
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
  if (meta.value) loadCases();
});
watch(tab, (t) => {
  if (t === 'settings' && !settings.value && !settingsLoading.value) loadSettings();
});

// ── Ngăn chi tiết + biểu mẫu ──────────────────────────────────────────────────────────────────
const drawerRef = ref(null);
const drawerOpen = ref(false);
const selectedId = ref(null);
const formOpen = ref(false);
const formRecord = ref(null);
const users = ref([]);
let usersLoaded = false;

function openDetail(row) {
  selectedId.value = row.id;
  drawerOpen.value = true;
}

// Danh bạ cán bộ để chọn "Cán bộ phụ trách" (không phải dữ liệu người dân). Lỗi thì bỏ qua, ô chọn bị khóa.
async function ensureUsers() {
  if (usersLoaded || auth.previewMode) return;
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
  if (res && res.created && res.id) {
    selectedId.value = res.id;
    drawerOpen.value = true;
  } else if (drawerRef.value) {
    drawerRef.value.reload();
  }
}
function onDeleted() {
  drawerOpen.value = false;
  selectedId.value = null;
  refreshData();
}

onMounted(async () => {
  await reloadAll();
  // Mở thẳng một hồ sơ qua ?case=<id> (ví dụ từ thông báo "được giao phụ trách hồ sơ").
  const id = Number(route.query.case);
  if (meta.value && Number.isInteger(id) && id > 0) openDetail({ id });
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
.chip-row {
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
.rep-note {
  margin: 0 0 12px;
}
.rep-card {
  margin-bottom: 14px;
}
.rep-h {
  font-size: 15px;
  font-weight: 700;
  margin: 0 0 12px;
  color: var(--ink);
}
.rep-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
.rep-fig {
  padding: 10px 12px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.rep-fig.wide {
  grid-column: span 2;
}
.rep-k {
  font-size: 12px;
  color: var(--ink-soft);
}
.rep-v {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink);
  overflow-wrap: anywhere;
}
.rep-v.text {
  font-size: 13px;
  font-weight: 500;
}
.rep-sec {
  margin: 20px 0 10px;
}
.sec-kicker {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--ink-faint);
}
.set-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 14px;
}
.set-gap {
  margin-top: 20px;
}
.set-basis {
  font-size: 12.5px;
  margin: 4px 0 0;
}
.set-cat-head {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 6px;
}
.set-cat .set-basis {
  margin-bottom: 12px;
}
.kv-list {
  display: flex;
  flex-direction: column;
}
.kv {
  display: flex;
  gap: 14px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
  font-size: 13.5px;
}
.kv-k {
  width: 220px;
  flex-shrink: 0;
  color: var(--ink-faint);
  font-weight: 500;
}
.kv-v {
  flex: 1;
  min-width: 0;
  color: var(--ink);
}

@media (max-width: 1023px) {
  .stat-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .rep-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .set-grid {
    grid-template-columns: 1fr;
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
  .rep-grid {
    grid-template-columns: 1fr;
  }
  .rep-fig.wide {
    grid-column: auto;
  }
  .kv {
    flex-direction: column;
    gap: 2px;
  }
  .kv-k {
    width: auto;
  }
}
</style>
