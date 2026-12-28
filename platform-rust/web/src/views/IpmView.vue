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
        <BaseButton v-if="importKind" variant="secondary" size="sm" @click="importOpen = true">
          <span>Nhập Excel</span>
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
      <div v-if="tab === 'projects' && !needsFilterLoad" class="ipm-stat-grid">
        <component
          :is="s.run ? 'button' : 'div'"
          v-for="s in statTiles"
          :key="s.label"
          :type="s.run ? 'button' : undefined"
          :class="s.run ? 'ipm-tile' : ''"
          @click="s.run && s.run()"
        >
          <StatTile :label="s.label" :value="s.value" :icon="s.icon" :tone="s.tone" :hint="s.hint" />
        </component>
      </div>

      <div v-if="!perms.values" class="ipm-note" role="status">
        <AppIcon name="eye" :size="16" />
        <span>
          Bạn đang xem ở chế độ chỉ đọc. Số tiền (tổng mức đầu tư, giá gói thầu, giá trị hợp đồng) chỉ hiển thị với người được cấp quyền
          quản lý dự án (ipm.manage) hoặc tài chính dự án (ipm.finance).
        </span>
      </div>

      <SubNav :model-value="tab" :tabs="navTabs" aria-label="Phân mục dự án đầu tư" @update:model-value="setTab" />

      <IpmFinancePanel v-if="tab === 'finance'" />
      <IpmReportsPanel v-else-if="tab === 'reports'" />
      <IpmSettingsPanel v-else-if="tab === 'settings'" />

      <template v-else>
        <FilterBar v-model="search" :placeholder="searchPlaceholder">
          <NSelect
            v-for="f in filterFields"
            :key="f.key"
            :value="filters[f.key]"
            :filterable="f.options.length > 8"
            :options="f.options"
            :aria-label="f.label"
            class="ipm-filter-sel"
            @update:value="(v) => setFilter(f.key, v)"
          />
        </FilterBar>

        <div v-if="currentError" class="error-banner" role="alert">
          <span><strong>Không tải được {{ tabNoun }}:</strong> {{ currentError }}</span>
          <BaseButton variant="secondary" size="sm" @click="loadAll()">Thử lại</BaseButton>
        </div>

        <SkeletonBlock v-else-if="loading || needsFilterLoad" :count="4" :height="58" />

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
          <template #cell-officer_name="{ row }">{{ row.officer_name || '—' }}</template>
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

    <IpmProjectDrawer
      :open="projectDrawer.open"
      :project-id="projectDrawer.id"
      :tab="projectTab"
      @update:tab="(v) => patch({ ptab: v === 'overview' ? null : v }, { replace: true })"
      @close="closeDrawers"
    />
    <IpmImportModal :open="importOpen" :kind="importKind || 'projects'" @close="importOpen = false" @imported="refresh" />
    <IpmRecordDrawer :open="recordDrawer.open" :kind="recordDrawer.kind" :record-id="recordDrawer.id" @close="closeDrawers" />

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
import IpmImportModal from './ipm/IpmImportModal.vue';
import IpmFormModal from './ipm/IpmFormModal.vue';
import IpmProjectDrawer from './ipm/IpmProjectDrawer.vue';
import IpmReportsPanel from './ipm/IpmReportsPanel.vue';
import IpmSettingsPanel from './ipm/IpmSettingsPanel.vue';
import IpmRecordDrawer from './ipm/IpmRecordDrawer.vue';
import { createActions } from './ipm/ipmActions';
import { useIpmQuery } from './ipm/useIpmQuery';
import { catalogOptions, clampPct, enumOptions, errText, fmtDate, fmtMoney, fmtMoneyShort, fmtPct, todayStr, tone, yearChoices } from './ipm/ipmUtil';
import './ipm/ipm.css';

const toast = useToastStore();
const { route, patch, param } = useIpmQuery();

const LIST_API = {
  projects: ipmApi.projects,
  packages: ipmApi.packages,
  contracts: ipmApi.contracts,
  contractors: ipmApi.contractors
};
const LIST_KEYS = Object.keys(LIST_API);
const TABS = [...LIST_KEYS, 'finance', 'reports', 'settings'];
// Tham số lọc trên đường dẫn — đổi thẻ thì bỏ hết.
const FILTER_KEYS = ['q', 'status', 'phase', 'group', 'source', 'mine', 'field', 'warranty', 'project_id', 'year', 'kind', 'days', 'type', 'month', 'period', 'unit'];

// ── Trạng thái trang ──
const meta = ref(null);
const metaError = ref('');
const forbidden = ref(false);
const forbiddenText = ref('');
const loading = ref(false);
const tab = param('tab', 'projects', { allow: TABS });
const lists = reactive({ projects: [], packages: [], contracts: [], contractors: [] });
const listErrors = reactive({ projects: '', packages: '', contracts: '', contractors: '' });
const version = ref(0);

const filtered = ref(null); // { key, rows } theo đúng điều kiện đang lọc
const filterError = ref('');

const perms = computed(() => (meta.value && meta.value.perms) || {});
const thisYear = computed(() => Number(todayStr(meta.value).slice(0, 4)));

// Mặc định danh mục dự án: "đang triển khai + tạm dừng".
const defaultOf = (key) => {
  if (key === 'status' && tab.value === 'projects') return 'open';
  if (key === 'year') return String(thisYear.value);
  return 'all';
};
const filters = computed(() => Object.fromEntries(FILTER_KEYS.map((k) => {
  const raw = route.query[k];
  return [k, typeof raw === 'string' && raw !== '' ? raw : defaultOf(k)];
})));
const setFilter = (key, v) => patch({ [key]: v === defaultOf(key) ? null : v });

function setTab(v) {
  patch({ ...Object.fromEntries(FILTER_KEYS.map((k) => [k, null])), tab: v === 'projects' ? null : v });
}

// Ô tìm kiếm: chờ gõ xong mới lọc. Tên người đại diện nhà thầu là thông tin cá nhân → không đưa lên đường dẫn.
const urlQ = computed(() => (typeof route.query.q === 'string' ? route.query.q : ''));
const search = ref(urlQ.value);
const contractorQ = ref('');
let searchTimer = null;
watch(search, (v) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    if (tab.value === 'contractors') contractorQ.value = v.trim();
    else patch({ q: v.trim() }, { replace: true });
  }, 400);
});
watch([urlQ, tab], ([q], [, oldTab]) => {
  if (tab.value !== oldTab) contractorQ.value = '';
  if (tab.value === 'contractors') {
    if (tab.value !== oldTab) search.value = '';
  } else if (q !== search.value.trim()) search.value = q;
});

// Điều kiện gửi máy chủ cho thẻ đang xem.
const apiQuery = computed(() => {
  if (!LIST_API[tab.value] || !meta.value) return null;
  const out = {};
  const q = tab.value === 'contractors' ? contractorQ.value : urlQ.value;
  if (q) out.q = q;
  filterFields.value.forEach((f) => {
    const v = filters.value[f.key];
    if (v === 'all') return;
    if (f.key === 'year' && v === String(thisYear.value)) return;
    out[f.key] = v;
  });
  return Object.keys(out).length ? out : null;
});
const queryKey = computed(() => (apiQuery.value ? JSON.stringify([tab.value, apiQuery.value]) : ''));

let loadSeq = 0;
let filterSeq = 0;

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
  const res = await Promise.allSettled(LIST_KEYS.map((k) => LIST_API[k]()));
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
  loading.value = false;
  await runFilter();
}

// ── Tìm kiếm và lọc phía máy chủ ──
async function runFilter() {
  filterSeq += 1;
  const my = filterSeq;
  filterError.value = '';
  const key = queryKey.value;
  if (!key) {
    filtered.value = null;
    return;
  }
  const query = { ...apiQuery.value };
  try {
    const r = await LIST_API[tab.value](query);
    if (my === filterSeq) filtered.value = { key, rows: Array.isArray(r) ? r : [] };
  } catch (e) {
    if (my === filterSeq) {
      filtered.value = { key, rows: [] };
      filterError.value = errText(e, 'Lỗi tải dữ liệu');
    }
  }
}
watch(queryKey, runFilter);

const needsFilterLoad = computed(() => !!queryKey.value && filtered.value?.key !== queryKey.value);
// Người dùng đã đổi khác mặc định (để chọn câu báo "không tìm thấy" hay "chưa có").
const filterActive = computed(() => search.value.trim() !== '' || filterFields.value.some((f) => filters.value[f.key] !== defaultOf(f.key)));

function resetFilters() {
  const wasActive = filterActive.value; // đọc trước khi xóa ô tìm
  search.value = '';
  contractorQ.value = '';
  const clear = Object.fromEntries(FILTER_KEYS.map((k) => [k, null]));
  // Danh mục dự án mặc định ẩn dự án đã kết thúc → "xóa bộ lọc" khi đang trống thì hiện mọi trạng thái.
  if (tab.value === 'projects' && !wasActive) clear.status = 'all';
  patch(clear);
}

const rows = computed(() => {
  if (queryKey.value) return needsFilterLoad.value ? [] : filtered.value.rows;
  return lists[tab.value] || [];
});
const currentError = computed(() => filterError.value || listErrors[tab.value] || '');

// ── Ô thống kê danh mục dự án: tính trên danh sách đang lọc ──
// `year_plan`, `year_disbursed`, `late` chỉ có khi người xem có quyền tài chính.
const statTiles = computed(() => {
  const p = currentError.value ? null : rows.value;
  const count = (ph) => (p ? p.filter((x) => x.phase === ph).length : '—');
  const phaseTile = (ph, label, icon, toneName) => ({ label, value: count(ph), icon, tone: toneName, run: () => setFilter('phase', ph) });
  const out = [
    { label: 'Dự án theo bộ lọc', value: p ? p.length : '—', icon: 'kanban', tone: 'accent' },
    phaseTile('prepare', 'Đang chuẩn bị', 'box', 'info'),
    phaseTile('execute', 'Đang thực hiện', 'scroll', 'ok')
  ];
  if (!perms.value.finance) return [...out, phaseTile('close', 'Kết thúc xây dựng', 'shield', 'info')];
  const plan = (p || []).reduce((t, x) => t + (x.year_plan || 0), 0);
  const disb = (p || []).reduce((t, x) => t + (x.year_disbursed || 0), 0);
  const late = (p || []).some((x) => x.late);
  out.push({
    label: `Giải ngân năm ${filters.value.year}`,
    value: p && plan ? fmtPct(Math.round((disb / plan) * 1000) / 10) : '—',
    hint: p ? `${fmtMoneyShort(disb)} / ${fmtMoneyShort(plan)}` : '',
    icon: 'banknote',
    tone: late ? 'danger' : 'ok',
    run: () => patch({ ...Object.fromEntries(FILTER_KEYS.map((k) => [k, null])), tab: 'finance', year: filters.value.year === String(thisYear.value) ? null : filters.value.year })
  });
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
  const projectPick = () => pick('project_id', 'dự án', 'Mọi dự án', lists.projects.map((p) => ({ label: `${p.code} — ${p.name}`, value: String(p.id) })));
  if (tab.value === 'projects') {
    const out = [
      pick('phase', 'giai đoạn', 'Mọi giai đoạn', enumOptions(m, 'phases')),
      pick('status', 'trạng thái', 'Mọi trạng thái', [{ label: 'Đang triển khai, tạm dừng', value: 'open' }, ...enumOptions(m, 'statuses')]),
      pick('group', 'nhóm dự án', 'Mọi nhóm', catalogOptions(m, 'groups')),
      pick('source', 'nguồn vốn', 'Mọi nguồn vốn', catalogOptions(m, 'funding_sources')),
      pick('mine', 'người phụ trách', 'Mọi cán bộ phụ trách', [{ label: 'Tôi phụ trách', value: '1' }])
    ];
    if (perms.value.finance) {
      out.push({ key: 'year', label: 'Năm tính giải ngân', options: yearChoices(thisYear.value).map((o) => ({ label: `Giải ngân ${o.value}`, value: String(o.value) })) });
    }
    return out;
  }
  if (tab.value === 'packages') {
    return [
      projectPick(),
      pick('status', 'trạng thái', 'Mọi trạng thái', enumOptions(m, 'package_status')),
      pick('field', 'lĩnh vực', 'Mọi lĩnh vực', catalogOptions(m, 'package_fields'))
    ];
  }
  if (tab.value === 'contracts') {
    return [
      projectPick(),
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
  perms.value.finance && { key: 'rate', label: `Giải ngân ${filters.value.year}`, width: '140px' },
  { key: 'officer_name', label: 'Phụ trách' },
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

// ── Ngăn chi tiết: bản ghi đang mở nằm trên đường dẫn (`project`, `package`, `contract`, `contractor`) ──
const idOf = (key) => {
  const n = Number(route.query[key]);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const projectDrawer = computed(() => ({ open: !!meta.value && !!idOf('project'), id: idOf('project') }));
const recordDrawer = computed(() => {
  const kind = ['package', 'contract', 'contractor'].find((k) => idOf(k));
  return { open: !!meta.value && !!kind && !idOf('project'), kind: kind || 'package', id: kind ? idOf(kind) : null };
});
const projectTab = computed(() => (typeof route.query.ptab === 'string' ? route.query.ptab : 'overview'));
const NO_DRAWER = { project: null, ptab: null, package: null, contract: null, contractor: null };

function openProject(id) {
  if (!id) return;
  patch({ ...NO_DRAWER, project: Number(id) });
}
function openRecord(kind, id) {
  if (!id) return;
  patch({ ...NO_DRAWER, [kind]: Number(id) });
}
function recordSelected(kind) {
  return recordDrawer.value.open && recordDrawer.value.kind === kind ? recordDrawer.value.id : null;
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
    toast.push(typeof form.okText === 'function' ? form.okText(res) : form.okText, 'ok');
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
  patch(NO_DRAWER, { replace: true });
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

// ── Nhập Excel ──
const importOpen = ref(false);
const importKind = computed(() => {
  if (!meta.value) return '';
  if (tab.value === 'projects' && perms.value.manage) return 'projects';
  if (tab.value === 'contracts' && perms.value.procure) return 'contracts';
  if (tab.value === 'finance' && perms.value.finance) return 'plans';
  return '';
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

provide('ipmCtx', { meta, perms, lists, version, actions, openProject, openRecord, exportReport, reload: refreshMeta });

onMounted(() => loadAll());
onBeforeUnmount(() => clearTimeout(searchTimer));
</script>
