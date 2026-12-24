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
        <NDropdown v-if="meta" trigger="click" :options="exportOptions" @select="(key) => exportReport(key)">
          <BaseButton variant="secondary" size="sm">
            <AppIcon name="external" :size="15" />
            <span>Xuất Excel</span>
          </BaseButton>
        </NDropdown>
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

      <template v-else>
        <FilterBar v-model="search" :placeholder="searchPlaceholder">
          <NSelect
            v-if="tab === 'projects'"
            v-model:value="phaseFilter"
            :options="phaseOptions"
            aria-label="Lọc theo giai đoạn"
            class="ipm-filter-sel"
          />
          <NSelect
            v-if="tab !== 'contractors'"
            v-model:value="statusFilter"
            :options="statusOptions"
            aria-label="Lọc theo trạng thái"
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
import { NDropdown, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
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
import IpmRecordDrawer from './ipm/IpmRecordDrawer.vue';
import {
  capitalPlanForm, contractForm, contractorForm, decisionForm, disbursementForm, guaranteeForm,
  milestoneForm, packageForm, packageResultForm, progressForm, projectForm, stageForm
} from './ipm/ipmForms';
import { sampleGet } from './ipm/ipmSample';
import { buildQuery, clampPct, enumLabel, enumOptions, errText, fmtDate, fmtMoney, fmtMoneyShort, fmtPct, todayStr, tone } from './ipm/ipmUtil';
import './ipm/ipm.css';

const auth = useAuthStore();
const toast = useToastStore();

const LIST_URL = {
  projects: '/api/ipm/projects',
  packages: '/api/ipm/packages',
  contracts: '/api/ipm/contracts',
  contractors: '/api/ipm/contractors'
};
const LIST_KEYS = Object.keys(LIST_URL);
const PREVIEW_NOTICE = 'Đang ở chế độ xem mẫu — không gửi lên máy chủ.';

/** Đọc dữ liệu: chế độ xem mẫu trả dữ liệu tổng hợp đúng hình dạng API, còn lại gọi máy chủ. */
function get(url) {
  return auth.previewMode ? Promise.resolve().then(() => sampleGet(url)) : api.get(url);
}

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
const statusFilter = ref('all');
const phaseFilter = ref('all');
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
    const m = await get('/api/ipm/meta');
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
  const jobs = LIST_KEYS.map((k) => get(LIST_URL[k]));
  if (perms.value.finance) jobs.push(get(`/api/ipm/capital/summary?year=${thisYear.value}`));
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
const filterActive = computed(() => tab.value !== 'finance' && (search.value.trim() !== '' || statusFilter.value !== 'all' || phaseFilter.value !== 'all'));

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
    const url = LIST_URL[key] + buildQuery({
      q: search.value.trim(),
      status: key === 'contractors' ? '' : statusFilter.value,
      phase: key === 'projects' ? phaseFilter.value : ''
    });
    const r = await get(url);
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

watch([search, statusFilter, phaseFilter], () => {
  clearTimeout(filterTimer);
  filterTimer = setTimeout(runFilter, 280);
});

function resetFilters() {
  search.value = '';
  statusFilter.value = 'all';
  phaseFilter.value = 'all';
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
  { key: 'finance', label: 'Vốn & giải ngân' }
]);

const TAB_NOUN = { projects: 'dự án', packages: 'gói thầu', contracts: 'hợp đồng', contractors: 'nhà thầu' };
const tabNoun = computed(() => TAB_NOUN[tab.value] || 'dữ liệu');

const searchPlaceholder = computed(() => ({
  projects: 'Tìm mã dự án, tên dự án, địa điểm...',
  packages: 'Tìm tên gói thầu, số QĐ KHLCNT, mã dự án...',
  contracts: 'Tìm số hợp đồng, nội dung, nhà thầu, mã dự án...',
  contractors: 'Tìm tên nhà thầu, mã số thuế, người đại diện...'
}[tab.value] || 'Tìm kiếm...'));

const phaseOptions = computed(() => [{ label: 'Mọi giai đoạn', value: 'all' }, ...enumOptions(meta.value, 'phases')]);
const statusOptions = computed(() => {
  const key = { projects: 'statuses', packages: 'package_status', contracts: 'contract_status' }[tab.value];
  return [{ label: 'Mọi trạng thái', value: 'all' }, ...(key ? enumOptions(meta.value, key) : [])];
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
  if (auth.previewMode) {
    toast.push(PREVIEW_NOTICE);
    form.open = false;
    return;
  }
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
  if (auth.previewMode) {
    toast.push(PREVIEW_NOTICE);
    confirm.open = false;
    return;
  }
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

// Danh bạ nội bộ cho ô "Cán bộ / Phòng phụ trách" (chỉ dùng họ tên, tên phòng). Lỗi → ẩn hai ô này.
const dirs = reactive({ loaded: false, users: [], departments: [] });

async function ensureDirs() {
  if (dirs.loaded || auth.previewMode) return;
  const [u, d] = await Promise.allSettled([api.get('/api/directory/users'), api.get('/api/directory/departments')]);
  dirs.users = u.status === 'fulfilled' && Array.isArray(u.value)
    ? u.value.filter((x) => !x.is_guest && (!x.status || x.status === 'active')).map((x) => ({ label: x.department_name ? `${x.full_name} — ${x.department_name}` : x.full_name, value: x.id }))
    : [];
  dirs.departments = d.status === 'fulfilled' && Array.isArray(d.value)
    ? d.value.filter((x) => !x.deleted_at).map((x) => ({ label: x.name, value: x.id }))
    : [];
  dirs.loaded = true;
}

/** Giữ lựa chọn hiện tại trong danh sách dù người/phòng đó không còn trong danh bạ. */
function withCurrent(options, id, label) {
  if (!id || options.some((o) => o.value === id)) return options;
  return [...options, { label: label || `#${id}`, value: id }];
}

function needProjects() {
  if (lists.projects.length) return true;
  toast.push('Chưa có dự án nào — hãy thêm dự án trước.', 'danger');
  return false;
}
function needContractors() {
  if (lists.contractors.length) return true;
  toast.push('Chưa có nhà thầu nào — hãy thêm nhà thầu ở mục “Nhà thầu” trước.', 'danger');
  return false;
}

const actions = {
  // Dự án
  async addProject() {
    await ensureDirs();
    const f = projectForm(meta.value, dirs);
    openForm({
      title: 'Thêm dự án đầu tư', fields: f.fields, initial: f.defaults, validate: f.validate, submitLabel: 'Thêm dự án', okText: 'Đã thêm dự án',
      run: (body) => api.post('/api/ipm/projects', body),
      after: (res) => { if (res && res.id) openProject(res.id); }
    });
  },
  async editProject(p) {
    await ensureDirs();
    const f = projectForm(meta.value, {
      users: withCurrent(dirs.users, p.officer_id, p.officer_name),
      departments: withCurrent(dirs.departments, p.department_id, p.department_name)
    });
    openForm({
      title: `Sửa dự án ${p.code}`, mode: 'edit', fields: f.fields, initial: p, validate: f.validate, okText: 'Đã lưu dự án',
      run: (body) => api.put(`/api/ipm/projects/${p.id}`, body)
    });
  },
  changeStage(p) {
    const f = stageForm(meta.value);
    openForm({
      title: 'Chuyển giai đoạn, trạng thái dự án', mode: 'edit', width: '480px', fields: f.fields, initial: { phase: p.phase, status: p.status },
      note: `Dự án ${p.code}. Việc chuyển giai đoạn, trạng thái được ghi vào nhật ký hệ thống; trạng thái “Dừng thực hiện” dùng thay cho xóa khi dự án đã phát sinh hợp đồng, vốn.`,
      submitLabel: 'Xác nhận chuyển', okText: 'Đã chuyển giai đoạn, trạng thái dự án',
      run: (body) => api.put(`/api/ipm/projects/${p.id}`, body)
    });
  },
  updateProgress(p) {
    const f = progressForm(meta.value, todayStr(meta.value));
    openForm({
      title: 'Cập nhật khối lượng hoàn thành', width: '480px', fields: f.fields, initial: { ...f.defaults, percent: p.progress_pct }, validate: f.validate,
      note: `Dự án ${p.code}. Mỗi lần cập nhật được lưu vào nhật ký tiến độ.`, submitLabel: 'Cập nhật', okText: 'Đã cập nhật tiến độ',
      run: (body) => api.post(`/api/ipm/projects/${p.id}/progress`, body)
    });
  },
  deleteProject(p) {
    askConfirm({
      title: 'Xóa dự án', message: `Xóa dự án ${p.code} — ${p.name}?`,
      detail: 'Dự án đã có hợp đồng, kế hoạch vốn, giải ngân hoặc hồ sơ bồi thường sẽ không xóa được. Thao tác này không hoàn tác được từ giao diện.',
      label: 'Xóa dự án', okText: 'Đã xóa dự án',
      run: () => api.del(`/api/ipm/projects/${p.id}`),
      done: () => { projectDrawer.open = false; }
    });
  },
  addDecision(p) {
    const f = decisionForm(meta.value, !!(p.perms && p.perms.values));
    openForm({
      title: `Thêm quyết định — ${p.code}`, fields: f.fields, initial: f.defaults, submitLabel: 'Thêm quyết định', okText: 'Đã thêm quyết định',
      run: (body) => api.post(`/api/ipm/projects/${p.id}/decisions`, body)
    });
  },
  loadLegalTemplate(p) {
    askConfirm({
      title: 'Nạp thủ tục pháp lý mẫu', message: `Nạp danh mục thủ tục pháp lý mẫu cho dự án ${p.code}?`,
      detail: 'Thủ tục đã có cùng tên được bỏ qua. Sau khi nạp, muốn gỡ phải xóa từng thủ tục.',
      label: 'Nạp thủ tục mẫu', variant: 'accent',
      run: async () => {
        const r = await api.post(`/api/ipm/projects/${p.id}/legal/template`, {});
        return `Đã nạp ${(r && r.added) || 0} thủ tục mẫu`;
      }
    });
  },
  async setLegalStatus(item, status) {
    if (auth.previewMode) {
      toast.push(PREVIEW_NOTICE);
      return;
    }
    try {
      await api.put(`/api/ipm/legal/${item.id}`, { status });
      toast.push(`Đã chuyển “${item.name}” sang ${enumLabel(meta.value, 'legal_status', status).toLowerCase()}`, 'ok');
      await refresh();
    } catch (e) {
      toast.push(errText(e, 'Không cập nhật được hồ sơ pháp lý'), 'danger', 5000);
    }
  },
  addMilestone(p) {
    const f = milestoneForm(meta.value);
    openForm({
      title: `Thêm mốc tiến độ — ${p.code}`, fields: f.fields, initial: f.defaults, submitLabel: 'Thêm mốc', okText: 'Đã thêm mốc tiến độ',
      run: (body) => api.post(`/api/ipm/projects/${p.id}/milestones`, body)
    });
  },

  // Gói thầu
  addPackage(preset = {}) {
    if (!needProjects()) return;
    const f = packageForm(meta.value, lists.projects, !!perms.value.values);
    openForm({
      title: 'Thêm gói thầu', fields: f.fields, initial: { ...f.defaults, ...preset }, submitLabel: 'Thêm gói thầu', okText: 'Đã thêm gói thầu',
      run: (body) => api.post('/api/ipm/packages', body)
    });
  },
  editPackage(g) {
    const f = packageForm(meta.value, lists.projects, !!perms.value.values);
    openForm({
      title: 'Sửa gói thầu', mode: 'edit', fields: f.fields, initial: g, okText: 'Đã lưu gói thầu',
      run: (body) => api.put(`/api/ipm/packages/${g.id}`, body)
    });
  },
  packageResult(g) {
    if (!needContractors()) return;
    const f = packageResultForm(lists.contractors, !!perms.value.values);
    openForm({
      title: 'Kết quả lựa chọn nhà thầu', width: '560px', fields: f.fields,
      initial: { contractor_id: g.contractor_id, award_price: g.award_price, award_decision_no: g.award_decision_no, award_decision_date: g.award_decision_date },
      note: `Gói thầu: ${g.name}. Lưu kết quả sẽ chuyển gói thầu sang trạng thái “Đã có kết quả”.`,
      submitLabel: 'Lưu kết quả', okText: 'Đã cập nhật kết quả lựa chọn nhà thầu',
      run: (body) => api.put(`/api/ipm/packages/${g.id}/result`, body)
    });
  },
  deletePackage(g) {
    askConfirm({
      title: 'Xóa gói thầu', message: `Xóa gói thầu “${g.name}”?`, detail: 'Gói thầu đã có hợp đồng sẽ không xóa được.',
      label: 'Xóa gói thầu', okText: 'Đã xóa gói thầu',
      run: () => api.del(`/api/ipm/packages/${g.id}`),
      done: () => { recordDrawer.open = false; }
    });
  },

  // Nhà thầu
  addContractor() {
    const f = contractorForm();
    openForm({
      title: 'Thêm nhà thầu', fields: f.fields, validate: f.validate, submitLabel: 'Thêm nhà thầu', okText: 'Đã thêm nhà thầu',
      run: (body) => api.post('/api/ipm/contractors', body)
    });
  },
  editContractor(k) {
    const f = contractorForm();
    openForm({
      title: 'Sửa nhà thầu', mode: 'edit', fields: f.fields, initial: k, validate: f.validate, okText: 'Đã lưu nhà thầu',
      run: (body) => api.put(`/api/ipm/contractors/${k.id}`, body)
    });
  },
  deleteContractor(k) {
    askConfirm({
      title: 'Xóa nhà thầu', message: `Xóa nhà thầu “${k.name}” khỏi danh mục?`, detail: 'Nhà thầu đã có hợp đồng hoặc kết quả trúng thầu sẽ không xóa được.',
      label: 'Xóa nhà thầu', okText: 'Đã xóa nhà thầu',
      run: () => api.del(`/api/ipm/contractors/${k.id}`),
      done: () => { recordDrawer.open = false; }
    });
  },

  // Hợp đồng
  addContract(preset = {}) {
    if (!needProjects() || !needContractors()) return;
    const f = contractForm(meta.value, lists, !!perms.value.values, false);
    openForm({
      title: 'Thêm hợp đồng', fields: f.fields, initial: preset, validate: f.validate, submitLabel: 'Thêm hợp đồng', okText: 'Đã thêm hợp đồng',
      run: (body) => api.post('/api/ipm/contracts', body),
      after: (res) => { if (res && res.id && !preset.project_id) openRecord('contract', res.id); }
    });
  },
  editContract(c) {
    const f = contractForm(meta.value, lists, !!(c.perms ? c.perms.values : perms.value.values), true);
    openForm({
      title: `Sửa hợp đồng số ${c.number}`, mode: 'edit', fields: f.fields, initial: c, validate: f.validate, okText: 'Đã lưu hợp đồng',
      run: (body) => api.put(`/api/ipm/contracts/${c.id}`, body)
    });
  },
  deleteContract(c) {
    askConfirm({
      title: 'Xóa hợp đồng', message: `Xóa hợp đồng số ${c.number}?`, detail: 'Hợp đồng đã có tạm ứng, thanh toán sẽ không xóa được.',
      label: 'Xóa hợp đồng', okText: 'Đã xóa hợp đồng',
      run: () => api.del(`/api/ipm/contracts/${c.id}`),
      done: () => { recordDrawer.open = false; }
    });
  },
  addGuarantee(c) {
    const f = guaranteeForm(meta.value);
    openForm({
      title: `Thêm bảo lãnh — HĐ ${c.number}`, fields: f.fields, initial: f.defaults, validate: f.validate, submitLabel: 'Thêm bảo lãnh', okText: 'Đã thêm bảo lãnh',
      run: (body) => api.post(`/api/ipm/contracts/${c.id}/guarantees`, body)
    });
  },
  releaseGuarantee(g, c) {
    askConfirm({
      title: 'Giải tỏa bảo lãnh', message: `Ghi nhận đã giải tỏa, hoàn trả ${String(g.kind_name || 'bảo lãnh').toLowerCase()}${c ? ` của hợp đồng số ${c.number}` : ''}?`,
      detail: 'Bảo lãnh đã giải tỏa sẽ không còn được nhắc hạn.', label: 'Giải tỏa', variant: 'accent', okText: 'Đã giải tỏa bảo lãnh',
      run: () => api.put(`/api/ipm/guarantees/${g.id}`, { status: 'released' })
    });
  },

  // Vốn và giải ngân
  addDisbursement(preset = {}) {
    if (!needProjects()) return;
    const f = disbursementForm(meta.value, lists, todayStr(meta.value));
    openForm({
      title: 'Ghi nhận giải ngân', fields: f.fields, initial: { ...f.defaults, ...preset }, validate: f.validate, submitLabel: 'Ghi nhận', okText: 'Đã ghi nhận giải ngân',
      note: 'Số liệu giải ngân dùng để tính tỷ lệ so với kế hoạch vốn và cảnh báo chậm giải ngân — kiểm tra kỹ số tiền trước khi lưu.',
      run: (body) => api.post('/api/ipm/disbursements', body)
    });
  },
  deleteDisbursement(d) {
    askConfirm({
      title: 'Xóa lần giải ngân', message: `Xóa lần ${String(d.kind_name || 'giải ngân').toLowerCase()} ngày ${fmtDate(d.pay_date)}, số tiền ${fmtMoney(d.amount)}?`,
      detail: `Dự án ${d.project_code}${d.contract_number ? `, hợp đồng số ${d.contract_number}` : ''}. Tỷ lệ giải ngân sẽ được tính lại.`,
      label: 'Xóa lần giải ngân', okText: 'Đã xóa lần giải ngân',
      run: () => api.del(`/api/ipm/disbursements/${d.id}`)
    });
  },
  addPlan(preset = {}) {
    if (!needProjects()) return;
    const f = capitalPlanForm(meta.value, lists.projects, thisYear.value);
    openForm({
      title: 'Thêm kế hoạch vốn', fields: f.fields, initial: { ...f.defaults, ...preset }, validate: f.validate, submitLabel: 'Thêm kế hoạch vốn', okText: 'Đã thêm kế hoạch vốn',
      run: (body) => api.post('/api/ipm/capital/plans', body)
    });
  },
  deletePlan(x) {
    askConfirm({
      title: 'Xóa kế hoạch vốn', message: `Xóa dòng kế hoạch vốn năm ${x.year} (${String(x.kind_name || '').toLowerCase()}), số vốn ${fmtMoney(x.amount)}?`,
      detail: `Dự án ${x.project_code}, nguồn ${x.source_name || 'chưa xác định'}.`,
      label: 'Xóa kế hoạch vốn', okText: 'Đã xóa kế hoạch vốn',
      run: () => api.del(`/api/ipm/capital/plans/${x.id}`)
    });
  }
};

// Nút chính trên đầu trang: hiện theo cờ quyền máy chủ trả trong `/api/ipm/meta`.
const primaryAction = computed(() => {
  if (!meta.value) return null;
  if (tab.value === 'projects' && perms.value.manage) return { label: 'Thêm dự án', run: actions.addProject };
  if (tab.value === 'packages' && perms.value.procure) return { label: 'Thêm gói thầu', run: () => actions.addPackage() };
  if (tab.value === 'contracts' && perms.value.procure) return { label: 'Thêm hợp đồng', run: () => actions.addContract() };
  if (tab.value === 'contractors' && perms.value.procure) return { label: 'Thêm nhà thầu', run: actions.addContractor };
  return null;
});

// ── Xuất Excel: mở liên kết tải của máy chủ ──
const exportOptions = computed(() => {
  const opts = [
    { label: 'Tổng hợp danh mục dự án', key: 'catalog' },
    { label: `Giám sát, đánh giá đầu tư năm ${thisYear.value}`, key: 'monitoring' }
  ];
  if (perms.value.finance) opts.push({ label: `Giải ngân theo nguồn vốn năm ${thisYear.value}`, key: 'disbursement' });
  return opts;
});

function exportReport(type, params = {}) {
  if (auth.previewMode) {
    toast.push('Chế độ xem mẫu không xuất tệp.');
    return;
  }
  const query = buildQuery({ year: type === 'catalog' ? '' : (params.year || thisYear.value), format: 'xlsx' });
  window.open(`/api/ipm/reports/${type}${query}`, '_blank', 'noopener');
}

provide('ipmCtx', { meta, perms, version, get, actions, openProject, openRecord, exportReport });

onMounted(() => loadAll());
onBeforeUnmount(() => clearTimeout(filterTimer));
</script>
