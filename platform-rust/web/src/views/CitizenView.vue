<template>
  <div>
    <PageHeader
      title="Tiếp công dân – Đơn thư"
      subtitle="Sổ tiếp công dân, sổ đơn thư khiếu nại, tố cáo, kiến nghị, phản ánh; theo dõi thời hạn xử lý và lập văn bản"
      badge="citizen"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="reloadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton v-if="meta?.perms?.can_receive" @click="startCreate">
          <AppIcon name="plus" :size="16" />
          <span>Tiếp nhận đơn</span>
        </BaseButton>
      </template>
    </PageHeader>

    <SkeletonBlock v-if="loading && !meta" :count="4" :height="72" />

    <EmptyState
      v-else-if="forbidden"
      icon="shield"
      title="Bạn không đủ quyền truy cập phân hệ Tiếp công dân – Đơn thư"
      :description="forbidden"
    >
      <template #action>
        <BaseButton variant="secondary" size="sm" @click="reloadAll">Thử lại</BaseButton>
      </template>
    </EmptyState>

    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu phân hệ:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="reloadAll">Thử lại</BaseButton>
    </div>

    <template v-else-if="meta">
      <div v-if="noRole" class="info-banner" role="status">
        <AppIcon name="shield" :size="16" />
        <span>
          Tài khoản của bạn chưa được cấp quyền nghiệp vụ tiếp công dân, xử lý đơn thư nên chỉ thấy các bản ghi do chính bạn vào sổ hoặc được giao xử lý.
          Quyền quản trị hệ thống không tự bao gồm quyền xem dữ liệu công dân; liên hệ người quản lý công tác tiếp công dân nếu cần cấp quyền.
        </span>
      </div>

      <div class="stat-grid">
        <StatTile label="Chờ xử lý ban đầu" :value="cnt('new')" icon="inbox" tone="warn" :hint="hasCounts ? 'Đơn mới vào sổ, chưa phân loại xử lý' : scopeHint" />
        <StatTile label="Đang giải quyết" :value="cnt('processing')" icon="workflow" tone="accent" :hint="hasCounts ? `${counts.suspended || 0} đơn tạm đình chỉ` : scopeHint" />
        <StatTile
          label="Quá hạn"
          :value="cnt('overdue')"
          icon="alert"
          :tone="Number(counts.overdue) > 0 ? 'danger' : 'ok'"
          :hint="hasCounts ? `${counts.soon || 0} đơn sắp đến hạn (trong ${meta.remind_days ?? 3} ngày)` : scopeHint"
        />
        <StatTile label="Tiếp nhận trong tháng" :value="cnt('received_month')" icon="users" tone="info" :hint="hasCounts ? `${counts.receptions_month || 0} lượt tiếp công dân trong tháng` : scopeHint" />
      </div>
      <p v-if="overviewError" class="faint ov-err">Không tải được số liệu tổng quan: {{ overviewError }}</p>

      <div v-if="mine.length || upcoming.length" class="ov-grid">
        <BaseCard v-if="mine.length">
          <div class="ov-title">Đơn tôi đang xử lý</div>
          <button v-for="p in mine.slice(0, 5)" :key="p.id" type="button" class="ov-row" @click="openPetition(p.id)">
            <span class="mono">{{ p.code }}</span>
            <StatusChip :tone="statusTone(p.status)">{{ L(meta, 'status', p.status) }}</StatusChip>
            <span class="faint tabular">{{ p.due ? `Hạn ${fmtDate(p.due)}` : '' }}</span>
            <StatusChip v-if="dueLabel(p.due_state)" :tone="dueTone(p.due_state)">{{ dueLabel(p.due_state) }}</StatusChip>
          </button>
        </BaseCard>
        <BaseCard v-if="upcoming.length">
          <div class="ov-title">Lịch tiếp sắp tới</div>
          <button v-for="x in upcoming.slice(0, 5)" :key="x.id" type="button" class="ov-row" @click="activeTab = 'schedules'">
            <span class="tabular">{{ fmtDate(x.date) }} {{ x.start_time }}–{{ x.end_time }}</span>
            <span>{{ x.title }}</span>
            <span class="faint">{{ x.host_name }}</span>
          </button>
        </BaseCard>
      </div>

      <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục tiếp công dân, đơn thư" />

      <PetitionsTab v-if="activeTab === 'petitions'" ref="tabRef" :meta="meta" :open-id="pendingId" @changed="loadOverview" />
      <ReceptionsTab v-else-if="activeTab === 'receptions'" ref="tabRef" :meta="meta" @changed="loadOverview" @open-petition="openPetition" />
      <SchedulesTab v-else-if="activeTab === 'schedules'" ref="tabRef" :meta="meta" @changed="loadOverview" />
      <TemplatesTab v-else-if="activeTab === 'templates'" ref="tabRef" :meta="meta" />
      <ReportsTab v-else-if="activeTab === 'reports'" ref="tabRef" :meta="meta" />
      <SettingsTab v-else-if="activeTab === 'settings'" ref="tabRef" :meta="meta" @saved="loadMeta(true)" />
    </template>
  </div>
</template>

<script setup>
// Phân hệ Tiếp công dân – Đơn thư (`/api/citizen/*`).
// PII: trang chỉ hiển thị đúng giá trị API trả về (đã che theo quyền ở backend); không lưu cục bộ, không ghi console,
// không đưa dữ liệu công dân vào URL. Quyền thao tác lấy từ cờ API (`meta.perms`, `can`, `can_*`).
import { computed, nextTick, onMounted, ref } from 'vue';
import { api } from '@/api/client';
import { citizenApi } from '@/api/citizen';
import BaseCard from '@/components/ui/BaseCard.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatTile from '@/components/ui/StatTile.vue';
import SubNav from '@/components/ui/SubNav.vue';
import PetitionsTab from './citizen/PetitionsTab.vue';
import ReceptionsTab from './citizen/ReceptionsTab.vue';
import ReportsTab from './citizen/ReportsTab.vue';
import SchedulesTab from './citizen/SchedulesTab.vue';
import TemplatesTab from './citizen/TemplatesTab.vue';
import SettingsTab from './citizen/SettingsTab.vue';
import { L, dueLabel, dueTone, fmtDate, statusTone } from './citizen/shared';

const loading = ref(false);
const loadError = ref('');
const forbidden = ref('');
const overviewError = ref('');
const meta = ref(null);
const counts = ref({});
const mine = ref([]);
const upcoming = ref([]);
const pendingId = ref(null);
const activeTab = ref('petitions');
const tabRef = ref(null);

const hasCounts = computed(() => Object.keys(counts.value || {}).length > 0);
const noRole = computed(() => {
  const p = meta.value?.perms || {};
  return !p.see_all && !p.can_receive && !p.can_handle;
});
const scopeHint = 'Số liệu toàn Ban chỉ hiện với người có quyền xem, xử lý';

const navTabs = computed(() => {
  const open = hasCounts.value ? (Number(counts.value.new) || 0) + (Number(counts.value.processing) || 0) + (Number(counts.value.suspended) || 0) : null;
  const tabs = [
    { key: 'petitions', label: 'Sổ đơn thư', ...(open !== null ? { count: open } : {}) },
    { key: 'receptions', label: 'Sổ tiếp công dân' },
    { key: 'schedules', label: 'Lịch tiếp' },
    { key: 'templates', label: 'Mẫu văn bản' }
  ];
  const p = meta.value?.perms || {};
  if (p.report) tabs.push({ key: 'reports', label: 'Báo cáo' });
  if (p.config || p.see_all || p.can_handle) tabs.push({ key: 'settings', label: 'Cấu hình' });
  return tabs;
});

function cnt(key) {
  const v = counts.value?.[key];
  return v === null || v === undefined ? '—' : v;
}

async function loadOverview() {
  overviewError.value = '';
  try {
    const res = await citizenApi.overview();
    counts.value = res?.counts && typeof res.counts === 'object' ? res.counts : {};
    mine.value = res?.mine || [];
    upcoming.value = res?.schedules || [];
  } catch (e) {
    counts.value = {};
    mine.value = [];
    upcoming.value = [];
    overviewError.value = e?.message || 'Lỗi kết nối máy chủ';
  }
}

async function loadMeta(quiet = false) {
  loadError.value = '';
  forbidden.value = '';
  loading.value = quiet !== true;
  try {
    meta.value = await api.get('/api/citizen/meta');
    await loadOverview();
  } catch (e) {
    meta.value = null;
    if (e?.status === 403) {
      forbidden.value = e?.message || 'Tài khoản chưa được cấp quyền phân hệ này. Quyền quản trị hệ thống không tự bao gồm quyền xem dữ liệu công dân.';
    } else loadError.value = e?.message || 'Lỗi kết nối máy chủ';
  } finally {
    loading.value = false;
  }
}

async function reloadAll() {
  const hadMeta = !!meta.value;
  await loadMeta();
  if (hadMeta && meta.value) tabRef.value?.reload?.();
  if (!navTabs.value.some((t) => t.key === activeTab.value)) activeTab.value = 'petitions';
}

async function startCreate() {
  if (activeTab.value !== 'petitions') {
    activeTab.value = 'petitions';
    await nextTick();
  }
  tabRef.value?.openCreate?.();
}

async function openPetition(id) {
  if (activeTab.value === 'petitions') {
    tabRef.value?.openDetail?.({ id });
    return;
  }
  pendingId.value = id;
  activeTab.value = 'petitions';
  await nextTick();
  pendingId.value = null;
}

onMounted(() => loadMeta());
</script>

<style scoped>
.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 18px;
}
.info-banner {
  flex-wrap: nowrap;
  align-items: flex-start;
}
.info-banner :deep(svg) {
  flex-shrink: 0;
  margin-top: 2px;
}
.ov-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr));
  gap: 14px;
  margin-bottom: 16px;
}
.ov-title {
  font-weight: 700;
  font-size: 13.5px;
  margin-bottom: 6px;
}
.ov-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  width: 100%;
  padding: 6px 0;
  background: none;
  border: 0;
  border-top: 1px solid var(--border);
  text-align: left;
  font-size: 13px;
  color: var(--ink);
}
.ov-err {
  margin: -8px 0 14px;
}
@media (max-width: 1100px) {
  .stat-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 560px) {
  .stat-grid {
    grid-template-columns: 1fr;
  }
}
</style>
