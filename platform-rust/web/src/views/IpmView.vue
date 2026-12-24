<template>
  <div>
    <PageHeader
      title="Quản lý dự án đầu tư"
      subtitle="Danh mục dự án, hồ sơ pháp lý, gói thầu, hợp đồng, nhà thầu, kế hoạch vốn và giải ngân"
      badge="ipm"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll()">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton v-if="meta && (perms.finance || perms.manage)" variant="secondary" size="sm" @click="actions.runReminders()">
          <span>Chạy nhắc hạn</span>
        </BaseButton>
        <BaseButton v-if="primaryAction" @click="primaryAction.run">
          <AppIcon name="plus" :size="16" />
          <span>{{ primaryAction.label }}</span>
        </BaseButton>
      </template>
    </PageHeader>

    <!-- 403: người dùng chưa được cấp quyền xem phân hệ -->
    <EmptyState
      v-if="forbidden"
      icon="shield"
      title="Bạn chưa được cấp quyền xem phân hệ Dự án đầu tư"
      :description="forbiddenText"
    >
      <template #action>
        <BaseButton variant="secondary" size="sm" @click="loadAll()">Thử lại</BaseButton>
      </template>
    </EmptyState>

    <div v-else-if="metaError" class="error-banner" role="alert">
      <span><strong>Không tải được phân hệ Dự án đầu tư:</strong> {{ metaError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadAll()">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="!meta" :count="5" :height="60" />

    <template v-else>
      <div class="ipm-stat-grid">
        <StatTile label="Dự án" :value="stats.projects.value" icon="kanban" tone="accent" :hint="stats.projects.hint" />
        <StatTile label="Gói thầu" :value="stats.packages.value" icon="box" tone="info" :hint="stats.packages.hint" />
        <StatTile label="Hợp đồng" :value="stats.contracts.value" icon="scroll" tone="ok" :hint="stats.contracts.hint" />
        <StatTile :label="`Giải ngân năm ${thisYear}`" :value="stats.capital.value" icon="banknote" :tone="stats.capital.tone" :hint="stats.capital.hint" />
      </div>

      <div v-if="!perms.values" class="ipm-note" role="status">
        <AppIcon name="eye" :size="16" />
        <span>
          Bạn đang xem ở chế độ chỉ đọc. Số tiền (tổng mức đầu tư, giá gói thầu, giá trị hợp đồng) chỉ hiển thị với người được cấp quyền
          quản lý dự án (ipm.manage) hoặc tài chính dự án (ipm.finance).
        </span>
      </div>

      <SubNav v-model="tab" :tabs="navTabs" aria-label="Phân mục dự án đầu tư" />

      <IpmFinancePanel v-if="tab === 'finance'" />
      <IpmReportsPanel v-else-if="tab === 'reports'" />
      <IpmSettingsPanel v-else-if="tab === 'settings'" />

      <template v-else>
        <FilterBar v-model="search" :placeholder="searchPlaceholder">
          <NSelect
            v-for="f in filterFields"
            :key="f.key"
            v-model:value="filters[f.key]"
            :options="f.options"
            :aria-label="f.label"
            class="ipm-filter-sel"
          />
        </FilterBar>

        <div v-if="currentError" class="error-banner" role="alert">
          <span><strong>Không tải được {{ tabNoun }}:</strong> {{ currentError }}</span>
          <BaseButton variant="secondary" size="sm" @click="loadAll()">Thử lại</BaseButton>
        </div>

        <SkeletonBlock v-else-if="loading || (filterLoading && !filtered)" :count="4" :height="58" />

        <EmptyState
          v-else-if="!rows.length"
          :icon="emptyInfo.icon"
          :title="filterActive ? `Không tìm thấy ${tabNoun} phù hợp` : emptyInfo.title"
          :description="filterActive ? 'Thử đổi từ khóa hoặc điều kiện lọc.' : emptyInfo.description"
        >
          <template #action>
            <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
              <BaseButton v-if="filterActive" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
              <BaseButton v-if="primaryAction" size="sm" @click="primaryAction.run">
                <AppIcon name="plus" :size="15" />
                <span>{{ primaryAction.label }}</span>
              </BaseButton>
            </div>
          </template>
        </EmptyState>

        <!-- Dự án -->
        <DataTable
          v-else-if="tab === 'projects'"
          :columns="projectColumns"
          :rows="rows"
          :selected-key="projectDrawer.open ? projectDrawer.id : null"
          @row-click="(row) => openProject(row.id)"
        >
          <template #cell-name="{ row }">
            <div class="ipm-cell-primary">{{ row.name }}</div>
            <div class="faint ipm-cell-sub">{{ [row.code, row.group_name, row.location].filter(Boolean).join(' · ') }}</div>
          </template>
          <template #cell-phase="{ row }">
            <StatusChip :tone="tone('phase', row.phase)">{{ row.phase_name || '—' }}</StatusChip>
          </template>
          <template #cell-progress_pct="{ row }">
            <div class="ipm-progress-cell">
              <div class="ipm-bar" aria-hidden="true"><div class="ipm-bar-fill" :style="{ width: `${clampPct(row.progress_pct)}%` }"></div></div>
              <span class="tabular">{{ fmtPct(row.progress_pct) }}</span>
            </div>
          </template>
          <template #cell-total="{ row }">
            <span class="ipm-money">{{ fmtMoney(row.total, false) }}</span>
          </template>
          <template #cell-rate="{ row }">
            <div v-if="row.year_plan" class="ipm-chips">
              <span class="tabular">{{ fmtPct(row.rate) }}</span>
              <StatusChip v-if="row.late" tone="danger">Chậm</StatusChip>
            </div>
            <span v-else class="faint">Chưa giao vốn</span>
          </template>
          <template #cell-status="{ row }">
            <StatusChip :tone="tone('project', row.status)">{{ row.status_name || '—' }}</StatusChip>
          </template>
        </DataTable>

        <!-- Gói thầu -->
        <DataTable
          v-else-if="tab === 'packages'"
          :columns="packageColumns"
          :rows="rows"
          :selected-key="recordSelected('package')"
          @row-click="(row) => openRecord('package', row.id)"
        >
          <template #cell-name="{ row }">
            <div class="ipm-cell-primary">{{ row.name }}</div>
            <div class="faint ipm-cell-sub">{{ [row.project_code, row.field_name, row.method_name].filter(Boolean).join(' · ') }}</div>
          </template>
          <template #cell-price="{ row }">
            <span class="ipm-money">{{ fmtMoney(row.price, false) }}</span>
          </template>
          <template #cell-contractor_name="{ row }">{{ row.contractor_name || '—' }}</template>
          <template #cell-status="{ row }">
            <StatusChip :tone="tone('package', row.status)">{{ row.status_name || '—' }}</StatusChip>
          </template>
        </DataTable>

        <!-- Hợp đồng -->
        <DataTable
          v-else-if="tab === 'contracts'"
          :columns="contractColumns"
          :rows="rows"
          :selected-key="recordSelected('contract')"
          @row-click="(row) => openRecord('contract', row.id)"
        >
          <template #cell-number="{ row }">
            <div class="ipm-cell-primary">HĐ {{ row.number }}</div>
            <div class="faint ipm-cell-sub">{{ row.name || '—' }}</div>
          </template>
          <template #cell-contractor_name="{ row }">
            <div>{{ row.contractor_name || '—' }}</div>
            <div class="faint ipm-cell-sub">{{ row.project_code }}</div>
          </template>
          <template #cell-sign_date="{ row }"><span class="tabular">{{ fmtDate(row.sign_date) }}</span></template>
          <template #cell-current_value="{ row }">
            <span class="ipm-money">{{ fmtMoney(row.current_value ?? row.value, false) }}</span>
          </template>
          <template #cell-paid_pct="{ row }">
            <div v-if="row.paid_pct !== undefined && row.paid_pct !== null" class="ipm-progress-cell">
              <div class="ipm-bar" aria-hidden="true"><div class="ipm-bar-fill" :style="{ width: `${clampPct(row.paid_pct)}%` }"></div></div>
              <span class="tabular">{{ fmtPct(row.paid_pct) }}</span>
            </div>
            <span v-else class="faint">—</span>
          </template>
          <template #cell-status="{ row }">
            <div class="ipm-chips">
              <StatusChip :tone="tone('contract', row.status)">{{ row.status_name || '—' }}</StatusChip>
              <StatusChip v-if="row.warranty_active" tone="accent">Đang bảo hành</StatusChip>
            </div>
          </template>
        </DataTable>

        <!-- Nhà thầu -->
        <DataTable
          v-else
          :columns="contractorColumns"
          :rows="rows"
          :selected-key="recordSelected('contractor')"
          @row-click="(row) => openRecord('contractor', row.id)"
        >
          <template #cell-name="{ row }">
            <div class="ipm-cell-primary">{{ row.name }}</div>
            <div class="faint ipm-cell-sub">{{ [row.tax_code ? `MST ${row.tax_code}` : '', row.representative].filter(Boolean).join(' · ') || '—' }}</div>
          </template>
          <template #cell-contract_count="{ row }"><span class="tabular">{{ row.contract_count ?? 0 }}</span></template>
          <template #cell-review_count="{ row }"><span class="tabular">{{ row.review_count ?? 0 }}</span></template>
          <template #cell-last_rating_name="{ row }">
            <StatusChip v-if="row.last_rating_name" :tone="tone('rating', row.last_rating)">{{ row.last_rating_name }}</StatusChip>
            <span v-else class="faint">Chưa đánh giá</span>
          </template>
        </DataTable>
      </template>
    </template>

    <IpmProjectDrawer :open="projectDrawer.open" :project-id="projectDrawer.id" @close="projectDrawer.open = false" />
    <IpmRecordDrawer :open="recordDrawer.open" :kind="recordDrawer.kind" :record-id="recordDrawer.id" @close="recordDrawer.open = false" />

    <IpmFormModal
      :open="form.open"
      :title="form.title"
      :fields="form.fields"
      :initial="form.initial"
      :mode="form.mode"
      :validate="form.validate"
      :submit-label="form.submitLabel"
      :note="form.note"
      :width="form.width"
      :busy="form.busy"
      :error="form.error"
      @close="form.open = false"
      @submit="submitForm"
    />

    <!-- Xác nhận trước thao tác khó hoàn tác -->
    <BaseModal :open="confirm.open" :title="confirm.title || 'Xác nhận'" width="480px" @close="confirm.open = false">
      <p class="ipm-confirm-text">{{ confirm.message }}</p>
      <p v-if="confirm.detail" class="ipm-confirm-sub">{{ confirm.detail }}</p>
      <div v-if="confirm.error" class="error-banner ipm-form-error" role="alert" style="margin-top: 12px">
        <span>{{ confirm.error }}</span>
      </div>
      <template #footer>
        <BaseButton variant="ghost" :disabled="confirm.busy" @click="confirm.open = false">Đóng</BaseButton>
        <BaseButton :variant="confirm.variant" :loading="confirm.busy" @click="runConfirm">{{ confirm.label }}</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, markRaw, onBeforeUnmount, onMounted, provide, reactive, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import { useRoute } from 'vue-router';
import { ipmApi } from '@/api/ipm';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import IpmFinancePanel from './ipm/IpmFinancePanel.vue';
import IpmFormModal from './ipm/IpmFormModal.vue';
import IpmProjectDrawer from './ipm/IpmProjectDrawer.vue';
import IpmReportsPanel from './ipm/IpmReportsPanel.vue';
import IpmSettingsPanel from './ipm/IpmSettingsPanel.vue';
import IpmRecordDrawer from './ipm/IpmRecordDrawer.vue';
import { createActions } from './ipm/ipmActions';
import { catalogOptions, clampPct, enumOptions, errText, fmtDate, fmtMoney, fmtMoneyShort, fmtPct, todayStr, tone } from './ipm/ipmUtil';
import './ipm/ipm.css';

const toast = useToastStore();

const route = useRoute();

const LIST_API = {
  projects: ipmApi.projects,
  packages: ipmApi.packages,
  contracts: ipmApi.contracts,
  contractors: ipmApi.contractors
};
const LIST_KEYS = Object.keys(LIST_API);

// ── Trạng thái trang ──
const meta = ref(null);
const metaError = ref('');
const forbidden = ref(false);
const forbiddenText = ref('');
const loading = ref(false);
const tab = ref('projects');
const lists = reactive({ projects: [], packages: [], contracts: [], contractors: [] });
const listErrors = reactive({ projects: '', packages: '', contracts: '', contractors: '' });
const capital = ref(null);
const version = ref(0);

const search = ref('');
const FILTER_DEFAULTS = { status: 'all', phase: 'all', group: 'all', source: 'all', scope: 'all', field: 'all', warranty: 'all' };
const filters = reactive({ ...FILTER_DEFAULTS });
const filtered = ref(null);
const filterLoading = ref(false);
const filterError = ref('');

const perms = computed(() => (meta.value && meta.value.perms) || {});
const thisYear = computed(() => Number(todayStr(meta.value).slice(0, 4)));

let loadSeq = 0;
let filterSeq = 0;
let filterTimer = null;

async function loadAll(opts = {}) {
  loadSeq += 1;
  const my = loadSeq;
  if (!opts.silent) loading.value = true;
  metaError.value = '';
  try {
    const m = await ipmApi.meta();
    if (my !== loadSeq) return;
    meta.value = m || {};
    forbidden.value = false;
  } catch (e) {
    if (my !== loadSeq) return;
    meta.value = null;
    if (e && e.status === 403) {
      forbidden.value = true;
      forbiddenText.value = `${e.message || 'Bạn không có quyền xem module Dự án đầu tư'}. Liên hệ quản trị hệ thống để được cấp quyền ipm.view (xem), ipm.manage (quản lý) hoặc ipm.finance (tài chính dự án).`;
    } else {
      forbidden.value = false;
      metaError.value = errText(e, 'Lỗi kết nối máy chủ');
    }
    loading.value = false;
    return;
  }
  const jobs = LIST_KEYS.map((k) => LIST_API[k]());
  if (perms.value.finance) jobs.push(ipmApi.capitalSummary({ year: thisYear.value }));
  const res = await Promise.allSettled(jobs);
  if (my !== loadSeq) return;
  LIST_KEYS.forEach((k, i) => {
    if (res[i].status === 'fulfilled') {
      lists[k] = Array.isArray(res[i].value) ? res[i].value : [];
      listErrors[k] = '';
    } else {
      lists[k] = [];
      listErrors[k] = errText(res[i].reason, 'Lỗi tải dữ liệu');
    }
  });
  const cap = res[LIST_KEYS.length];
  capital.value = cap && cap.status === 'fulfilled' ? cap.value : null;
  loading.value = false;
  if (filterActive.value) runFilter();
}

// ── Tìm kiếm và lọc phía máy chủ (q, status, phase) ──
const filterActive = computed(() => !!LIST_API[tab.value] && (search.value.trim() !== '' || Object.values(filters).some((v) => v !== 'all')));

async function runFilter() {
  filterSeq += 1;
  const my = filterSeq;
  if (!filterActive.value) {
    filtered.value = null;
    filterError.value = '';
    filterLoading.value = false;
    return;
  }
  const key = tab.value;
  filterLoading.value = true;
  filterError.value = '';
  try {
    const query = { q: search.value.trim() };
    filterFields.value.forEach((f) => {
      if (filters[f.key] !== 'all') query[f.key === 'scope' ? 'mine' : f.key] = filters[f.key];
    });
    const r = await LIST_API[key](query);
    if (my === filterSeq) filtered.value = Array.isArray(r) ? r : [];
  } catch (e) {
    if (my === filterSeq) {
      filtered.value = [];
      filterError.value = errText(e, 'Lỗi tải dữ liệu');
    }
  } finally {
    if (my === filterSeq) filterLoading.value = false;
  }
}

watch([search, () => ({ ...filters })], () => {
  clearTimeout(filterTimer);
  filterTimer = setTimeout(runFilter, 280);
});

function resetFilters() {
  search.value = '';
  Object.assign(filters, FILTER_DEFAULTS);
}

watch(tab, () => {
  clearTimeout(filterTimer);
  filterSeq += 1;
  filtered.value = null;
  filterError.value = '';
  filterLoading.value = false;
  resetFilters();
});

const rows = computed(() => {
  if (filterActive.value && filtered.value) return filtered.value;
  return lists[tab.value] || [];
});
const currentError = computed(() => filterError.value || listErrors[tab.value] || '');

// ── Thống kê từ số liệu thật ──
function countBy(list, key, value) {
  return list.filter((x) => x[key] === value).length;
}

const stats = computed(() => {
  const p = lists.projects;
  const g = lists.packages;
  const c = lists.contracts;
  const out = {
    projects: listErrors.projects
      ? { value: '—', hint: 'Không tải được danh mục' }
      : { value: p.length, hint: `${countBy(p, 'status', 'active')} đang triển khai · ${countBy(p, 'status', 'done')} hoàn thành` },
    packages: listErrors.packages
      ? { value: '—', hint: 'Không tải được gói thầu' }
      : { value: g.length, hint: `${countBy(g, 'status', 'awarded')} đã có kết quả · ${countBy(g, 'status', 'selecting')} đang lựa chọn` },
    contracts: listErrors.contracts
      ? { value: '—', hint: 'Không tải được hợp đồng' }
      : { value: c.length, hint: `${countBy(c, 'status', 'active')} đang thực hiện · ${c.filter((x) => x.warranty_active).length} đang bảo hành` },
    capital: { value: '—', hint: 'Cần quyền tài chính dự án (ipm.finance)', tone: 'info' }
  };
  if (perms.value.finance) {
    const t = capital.value && capital.value.total;
    if (!t) out.capital = { value: '—', hint: 'Không tải được số liệu giải ngân', tone: 'warn' };
    else if (!t.plan && !t.disbursed) out.capital = { value: fmtMoneyShort(0), hint: 'Chưa giao kế hoạch vốn năm', tone: 'info' };
    else {
      out.capital = {
        value: fmtMoneyShort(t.disbursed),
        hint: `${fmtPct(t.rate)} kế hoạch ${fmtMoneyShort(t.plan)}${t.late ? ` · chậm so với chỉ tiêu ${fmtPct(t.target)}` : ''}`,
        tone: t.late ? 'danger' : 'ok'
      };
    }
  }
  return out;
});

// ── Tab, bộ lọc, cột ──
const navTabs = computed(() => [
  { key: 'projects', label: 'Dự án', count: lists.projects.length || null },
  { key: 'packages', label: 'Gói thầu', count: lists.packages.length || null },
  { key: 'contracts', label: 'Hợp đồng', count: lists.contracts.length || null },
  { key: 'contractors', label: 'Nhà thầu', count: lists.contractors.length || null },
  ...(perms.value.finance ? [{ key: 'finance', label: 'Vốn & giải ngân' }] : []),
  { key: 'reports', label: 'Báo cáo' },
  { key: 'settings', label: 'Cấu hình' }
]);

const TAB_NOUN = { projects: 'dự án', packages: 'gói thầu', contracts: 'hợp đồng', contractors: 'nhà thầu' };
const tabNoun = computed(() => TAB_NOUN[tab.value] || 'dữ liệu');

const searchPlaceholder = computed(() => ({
  projects: 'Tìm mã dự án, tên dự án, địa điểm...',
  packages: 'Tìm tên gói thầu, số QĐ KHLCNT, mã dự án...',
  contracts: 'Tìm số hợp đồng, nội dung, nhà thầu, mã dự án...',
  contractors: 'Tìm tên nhà thầu, mã số thuế, người đại diện...'
}[tab.value] || 'Tìm kiếm...'));

const filterFields = computed(() => {
  const m = meta.value;
  const pick = (key, label, all, options) => ({ key, label: `Lọc theo ${label}`, options: [{ label: all, value: 'all' }, ...options] });
  if (tab.value === 'projects') {
    return [
      pick('phase', 'giai đoạn', 'Mọi giai đoạn', enumOptions(m, 'phases')),
      pick('status', 'trạng thái', 'Mọi trạng thái', [{ label: 'Chưa kết thúc', value: 'open' }, ...enumOptions(m, 'statuses')]),
      pick('group', 'nhóm dự án', 'Mọi nhóm', catalogOptions(m, 'groups')),
      pick('source', 'nguồn vốn', 'Mọi nguồn vốn', catalogOptions(m, 'funding_sources')),
      pick('scope', 'người phụ trách', 'Mọi cán bộ phụ trách', [{ label: 'Tôi phụ trách', value: '1' }])
    ];
  }
  if (tab.value === 'packages') {
    return [
      pick('status', 'trạng thái', 'Mọi trạng thái', enumOptions(m, 'package_status')),
      pick('field', 'lĩnh vực', 'Mọi lĩnh vực', catalogOptions(m, 'package_fields'))
    ];
  }
  if (tab.value === 'contracts') {
    return [
      pick('status', 'trạng thái', 'Mọi trạng thái', enumOptions(m, 'contract_status')),
      pick('warranty', 'bảo hành', 'Mọi hợp đồng', [{ label: 'Đang bảo hành', value: '1' }])
    ];
  }
  return [];
});

// Cột số tiền chỉ hiện khi máy chủ báo người dùng được xem giá trị (`perms.values` / `perms.finance`).
const projectColumns = computed(() => [
  { key: 'name', label: 'Dự án' },
  { key: 'phase', label: 'Giai đoạn' },
  { key: 'progress_pct', label: 'Khối lượng', width: '150px' },
  perms.value.values && { key: 'total', label: 'Tổng mức đầu tư (đồng)', align: 'right' },
  perms.value.finance && { key: 'rate', label: `Giải ngân ${thisYear.value}`, width: '140px' },
  { key: 'status', label: 'Trạng thái' }
].filter(Boolean));

const packageColumns = computed(() => [
  { key: 'name', label: 'Gói thầu' },
  perms.value.values && { key: 'price', label: 'Giá gói thầu (đồng)', align: 'right' },
  { key: 'contractor_name', label: 'Nhà thầu trúng thầu' },
  { key: 'status', label: 'Trạng thái' }
].filter(Boolean));

const contractColumns = computed(() => [
  { key: 'number', label: 'Hợp đồng' },
  { key: 'contractor_name', label: 'Nhà thầu / Dự án' },
  { key: 'sign_date', label: 'Ngày ký', width: '110px' },
  perms.value.values && { key: 'current_value', label: 'Giá trị (đồng)', align: 'right' },
  perms.value.finance && { key: 'paid_pct', label: 'Đã giải ngân', width: '150px' },
  { key: 'status', label: 'Trạng thái' }
].filter(Boolean));

const contractorColumns = [
  { key: 'name', label: 'Nhà thầu' },
  { key: 'contract_count', label: 'Số hợp đồng', align: 'right', width: '130px' },
  { key: 'review_count', label: 'Lượt đánh giá', align: 'right', width: '130px' },
  { key: 'last_rating_name', label: 'Đánh giá gần nhất' }
];

const emptyInfo = computed(() => ({
  projects: { icon: 'kanban', title: 'Chưa có dự án đầu tư nào', description: perms.value.manage ? 'Thêm dự án đầu tiên để theo dõi pháp lý, gói thầu, hợp đồng và giải ngân.' : 'Danh mục dự án sẽ hiển thị khi Phòng Quản lý công trình xây dựng cập nhật.' },
  packages: { icon: 'box', title: 'Chưa có gói thầu nào', description: 'Gói thầu thuộc kế hoạch lựa chọn nhà thầu của từng dự án sẽ hiển thị tại đây.' },
  contracts: { icon: 'scroll', title: 'Chưa có hợp đồng nào', description: 'Hợp đồng ký với nhà thầu sẽ hiển thị tại đây cùng tình hình tạm ứng, thanh toán.' },
  contractors: { icon: 'briefcase', title: 'Chưa có nhà thầu nào', description: 'Thêm nhà thầu vào danh mục trước khi ghi kết quả lựa chọn nhà thầu hoặc hợp đồng.' }
}[tab.value] || { icon: 'inbox', title: 'Chưa có dữ liệu', description: '' }));

// ── Ngăn chi tiết ──
const projectDrawer = reactive({ open: false, id: null });
const recordDrawer = reactive({ open: false, kind: 'package', id: null });

function openProject(id) {
  if (!id) return;
  recordDrawer.open = false;
  projectDrawer.id = Number(id);
  projectDrawer.open = true;
}
function openRecord(kind, id) {
  if (!id) return;
  projectDrawer.open = false;
  recordDrawer.kind = kind;
  recordDrawer.id = Number(id);
  recordDrawer.open = true;
}
function recordSelected(kind) {
  return recordDrawer.open && recordDrawer.kind === kind ? recordDrawer.id : null;
}

// ── Biểu mẫu và xác nhận ──
const FORM_DEFAULTS = { title: '', fields: [], initial: {}, mode: 'create', validate: null, submitLabel: 'Lưu', note: '', width: '720px', okText: 'Đã lưu', run: null, after: null };
const form = reactive({ open: false, busy: false, error: '', ...FORM_DEFAULTS });

function openForm(cfg) {
  Object.assign(form, FORM_DEFAULTS, cfg, { fields: markRaw(cfg.fields || []), initial: markRaw({ ...(cfg.initial || {}) }), busy: false, error: '', open: true });
}

async function refresh() {
  version.value += 1;
  await loadAll({ silent: true });
}

async function submitForm(payload) {
  if (form.mode === 'edit' && !Object.keys(payload).length) {
    toast.push('Không có thay đổi nào để lưu.');
    form.open = false;
    return;
  }
  form.busy = true;
  form.error = '';
  try {
    const res = await form.run(payload);
    form.open = false;
    toast.push(form.okText, 'ok');
    if (form.after) form.after(res);
    await refresh();
  } catch (e) {
    form.error = errText(e, 'Không lưu được, vui lòng thử lại');
  } finally {
    form.busy = false;
  }
}

const CONFIRM_DEFAULTS = { title: '', message: '', detail: '', label: 'Xác nhận', variant: 'danger', okText: 'Đã thực hiện', run: null, done: null };
const confirm = reactive({ open: false, busy: false, error: '', ...CONFIRM_DEFAULTS });

function askConfirm(cfg) {
  Object.assign(confirm, CONFIRM_DEFAULTS, cfg, { busy: false, error: '', open: true });
}

async function runConfirm() {
  confirm.busy = true;
  confirm.error = '';
  try {
    const text = await confirm.run();
    confirm.open = false;
    if (confirm.done) confirm.done();
    toast.push(typeof text === 'string' && text ? text : confirm.okText, 'ok');
    await refresh();
  } catch (e) {
    confirm.error = errText(e, 'Thao tác không thành công');
  } finally {
    confirm.busy = false;
  }
}

function closeDrawers() {
  projectDrawer.open = false;
  recordDrawer.open = false;
}

const actions = createActions({ meta, perms, lists, thisYear, toast, openForm, askConfirm, refresh, openProject, openRecord, closeDrawers });

// Nút chính trên đầu trang: hiện theo cờ quyền máy chủ trả trong `/api/ipm/meta`.
const primaryAction = computed(() => {
  if (!meta.value) return null;
  if (tab.value === 'projects' && perms.value.manage) return { label: 'Thêm dự án', run: actions.addProject };
  if (tab.value === 'packages' && perms.value.procure) return { label: 'Thêm gói thầu', run: () => actions.addPackage() };
  if (tab.value === 'contracts' && perms.value.procure) return { label: 'Thêm hợp đồng', run: () => actions.addContract() };
  if (tab.value === 'contractors' && perms.value.procure) return { label: 'Thêm nhà thầu', run: actions.addContractor };
  return null;
});

/** Tải lại meta (danh mục, tham số) sau khi đổi cấu hình; không tăng `version` để giữ nguyên trang cấu hình. */
async function refreshMeta() {
  await loadAll({ silent: true });
}

// ── Xuất Excel: tải tệp máy chủ dựng ──
async function exportReport(type, params = {}) {
  try {
    await ipmApi.exportReport(type, params);
  } catch (e) {
    toast.push(errText(e, 'Không xuất được báo cáo'), 'danger', 5000);
  }
}

provide('ipmCtx', { meta, perms, version, actions, openProject, openRecord, exportReport, reload: refreshMeta });

// Liên kết sâu `/ipm?project=<id>` hoặc `?contract=<id>`.
onMounted(async () => {
  await loadAll();
  if (!meta.value) return;
  if (route.query.project) openProject(route.query.project);
  else if (route.query.contract) openRecord('contract', route.query.contract);
});
onBeforeUnmount(() => clearTimeout(filterTimer));
</script>
