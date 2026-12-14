<template>
  <div>
    <PageHeader
      title="Cổng thông tin cá nhân"
      subtitle="Tổng hợp việc cần làm, thông báo, lịch công tác cá nhân và đường dẫn đăng ký lịch iCal"
      badge="portal"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="openIcalModal">
          <AppIcon name="calendar" :size="16" />
          <span>Đồng bộ lịch .ics</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Khối thông tin" :value="blocks.length" icon="grid" tone="accent" hint="Phân hệ đang kết nối" />
      <StatTile label="Sự kiện lịch kỳ này" :value="calendarItems.length" icon="calendar" tone="info" hint="Theo phạm vi ngày lọc" />
      <StatTile label="Nguồn dữ liệu lịch" :value="availableSourcesCount" icon="check" tone="ok" hint="Đang hoạt động" />
      <StatTile label="Đăng ký iCal" :value="icalStatus?.active ? 'Đang bật' : 'Chưa tạo'" icon="shield" :tone="icalStatus?.active ? 'ok' : 'warn'" hint="Liên kết cá nhân" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục cổng thông tin" />

    <div v-if="loadError" class="error-banner" role="alert" style="margin-bottom: 16px">
      <span><strong>Không tải được dữ liệu cổng thông tin:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadAll">Thử lại</BaseButton>
    </div>

    <!-- Tab 1: Tổng quan khối cá nhân -->
    <template v-if="activeTab === 'overview'">
      <SkeletonBlock v-if="loading" :count="4" :height="110" />
      <EmptyState
        v-else-if="!blocks.length"
        icon="grid"
        title="Chưa có khối thông tin cá nhân"
        description="Các khối tổng hợp việc cần làm, văn bản và lịch họp của bạn sẽ hiển thị tại đây."
      />
      <div v-else class="portal-layout">
        <BaseCard v-if="profile" class="profile-card">
          <div class="prof-head">
            <div class="prof-av">{{ initials(profile.full_name || profile.username) }}</div>
            <div>
              <h3 class="sec-h" style="margin: 0">{{ profile.full_name || profile.username || 'Người dùng hệ thống' }}</h3>
              <div class="faint">{{ profile.title || 'Cán bộ / Viên chức' }} · {{ profile.department_name || 'Nội bộ' }}</div>
            </div>
          </div>
          <div class="kv-list" style="margin-top: 10px">
            <div v-if="profile.manager?.full_name" class="kv">
              <span class="kv-k">Quản lý trực tiếp</span>
              <span class="kv-v">{{ profile.manager.full_name }}</span>
            </div>
            <div v-if="profile.roles?.length" class="kv">
              <span class="kv-k">Vai trò</span>
              <span class="kv-v">{{ profile.roles.join(', ') }}</span>
            </div>
            <div class="kv">
              <span class="kv-k">Đồng nghiệp cùng phòng</span>
              <span class="kv-v tabular">{{ profile.colleagues ?? 0 }} người</span>
            </div>
          </div>
        </BaseCard>

        <div class="blocks-grid">
          <BaseCard v-for="blk in blocks" :key="blk.key" class="blk-card">
            <div class="blk-head">
              <div>
                <h3 class="sec-h" style="margin: 0">{{ blk.title }}</h3>
                <p v-if="blk.note" class="faint" style="margin: 2px 0 0">{{ blk.note }}</p>
              </div>
              <RouterLink v-if="blk.link" :to="linkTarget(routePath(blk.link))" class="blk-link">
                <span>Mở phân hệ</span>
                <AppIcon name="chevronRight" :size="14" />
              </RouterLink>
            </div>

            <div v-if="blk.items?.length" class="blk-metrics">
              <div v-for="(it, idx) in blk.items" :key="idx" class="blk-metric">
                <span class="faint">{{ it.label }}</span>
                <StatusChip v-if="it.tone" :tone="mapTone(it.tone)">{{ it.value }}</StatusChip>
                <strong v-else class="tabular">{{ it.value }}</strong>
              </div>
            </div>

            <div v-if="blk.list?.length" class="blk-list">
              <button
                v-for="(row, i) in blk.list"
                :key="i"
                type="button"
                class="blk-row"
                @click="openBlockItem(blk, row)"
              >
                <div class="blk-row-main">
                  <div class="cell-primary">{{ row.title }}</div>
                  <div v-if="row.sub" class="faint">{{ row.sub }}</div>
                </div>
                <StatusChip v-if="row.badge" :tone="mapTone(row.tone)">{{ row.badge }}</StatusChip>
              </button>
            </div>
            <div v-else-if="blk.empty" class="faint" style="margin-top: 8px">{{ blk.empty }}</div>
          </BaseCard>
        </div>
      </div>
    </template>

    <!-- Tab 2: Lịch công tác & Sự kiện -->
    <template v-else-if="activeTab === 'calendar'">
      <FilterBar v-model="search" placeholder="Tìm tên sự kiện, địa điểm, nguồn lịch...">
        <NSelect v-model:value="sourceFilter" :options="sourceOptions" aria-label="Lọc nguồn lịch" class="filter-sel" />
      </FilterBar>

      <SkeletonBlock v-if="loading" :count="4" :height="58" />
      <EmptyState
        v-else-if="!filteredCalendar.length"
        icon="calendar"
        :title="search || sourceFilter !== 'all' ? 'Không có sự kiện khớp bộ lọc' : 'Chưa có lịch trong kỳ đang xem'"
        description="Lịch họp, hạn công việc, nghỉ phép và trình ký của bạn sẽ tự động tổng hợp tại đây."
      >
        <template v-if="search || sourceFilter !== 'all'" #action>
          <BaseButton variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
        </template>
      </EmptyState>
      <DataTable
        v-else
        :columns="calColumns"
        :rows="filteredCalendar"
        row-key="uid"
        :selected-key="detail?.uid ?? null"
        @row-click="openCalDetail"
      >
        <template #cell-title="{ row }">
          <div class="cell-primary">{{ row.title }}</div>
          <div class="faint cell-sub">{{ sourceLabel(row.source) }}{{ row.location ? ` · ${row.location}` : '' }}</div>
        </template>
        <template #cell-start="{ row }">
          <span class="mono">{{ formatDateTime(row.start, row.all_day) }}</span>
        </template>
        <template #cell-badge="{ row }">
          <StatusChip :tone="row.badge ? 'review' : 'done'">{{ row.badge || 'Đã lên lịch' }}</StatusChip>
        </template>
      </DataTable>
    </template>

    <!-- Tab 3: Nguồn & Tiện ích iCal -->
    <template v-else>
      <SkeletonBlock v-if="loading" :count="2" :height="90" />
      <div v-else class="ical-grid">
        <BaseCard>
          <div class="blk-head">
            <div>
              <h3 class="sec-h" style="margin: 0">Nguồn lịch đang kết nối</h3>
              <p class="faint" style="margin: 3px 0 0">Tổng hợp tự động theo phân hệ được cấp quyền</p>
            </div>
          </div>
          <div v-if="calendarSources.length" class="blk-metrics" style="margin-top: 12px">
            <div v-for="s in calendarSources" :key="s.key" class="blk-metric">
              <div>
                <strong>{{ s.label }}</strong>
                <div class="faint">{{ s.available ? `${s.count || 0} mục trong kỳ` : 'Chưa kích hoạt' }}</div>
              </div>
              <StatusChip :tone="s.available ? 'done' : 'todo'">{{ s.available ? 'Sẵn sàng' : 'Ẩn' }}</StatusChip>
            </div>
          </div>
          <EmptyState v-else icon="calendar" title="Chưa có nguồn lịch" description="Nguồn lịch sẽ hiển thị khi các phân hệ được kích hoạt." />
        </BaseCard>

        <BaseCard>
          <div class="blk-head">
            <div>
              <h3 class="sec-h" style="margin: 0">Đăng ký lịch cá nhân (.ics)</h3>
              <p class="faint" style="margin: 3px 0 0">Dùng để đồng bộ vào Google Calendar, Outlook hoặc Apple Calendar</p>
            </div>
            <StatusChip :tone="icalStatus?.active ? 'done' : 'todo'">{{ icalStatus?.active ? 'Đang bật' : 'Chưa bật' }}</StatusChip>
          </div>
          <div class="kv-list" style="margin: 12px 0">
            <div class="kv"><span class="kv-k">Mã nhận diện</span><span class="kv-v mono">{{ icalStatus?.prefix ? `${icalStatus.prefix}••••` : 'Chưa khởi tạo' }}</span></div>
            <div class="kv"><span class="kv-k">Lượt đồng bộ</span><span class="kv-v tabular">{{ icalStatus?.use_count ?? 0 }}</span></div>
            <div v-if="icalStatus?.last_used_at" class="kv"><span class="kv-k">Đồng bộ gần nhất</span><span class="kv-v mono">{{ formatDateTime(icalStatus.last_used_at) }}</span></div>
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap">
            <BaseButton size="sm" :loading="icalActing" @click="generateIcalToken">
              <AppIcon name="refresh" :size="14" />
              <span>{{ icalStatus?.active ? 'Tạo lại liên kết .ics' : 'Tạo liên kết .ics' }}</span>
            </BaseButton>
            <BaseButton v-if="icalStatus?.active" variant="danger" size="sm" :loading="icalActing" @click="revokeIcalToken">
              Thu hồi liên kết
            </BaseButton>
            <BaseButton v-if="!auth.previewMode" variant="secondary" size="sm" @click="downloadIcs">
              <AppIcon name="external" :size="14" />
              <span>Tải tệp .ics kỳ này</span>
            </BaseButton>
          </div>
        </BaseCard>
      </div>
    </template>

    <!-- Ngăn chi tiết sự kiện / mục cổng -->
    <DetailDrawer :open="drawerOpen" :title="detail?.title || 'Chi tiết mục'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">{{ detail?.title || 'Chi tiết mục' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap">
            <span class="faint">{{ sourceLabel(detail.source) }}</span>
            <StatusChip v-if="detail.badge" tone="review">{{ detail.badge }}</StatusChip>
          </div>
        </div>
      </template>

      <div v-if="detail" class="kv-list">
        <div class="kv"><span class="kv-k">Nguồn phân hệ</span><span class="kv-v">{{ sourceLabel(detail.source) }}</span></div>
        <div v-if="detail.start" class="kv"><span class="kv-k">Bắt đầu</span><span class="kv-v mono">{{ formatDateTime(detail.start, detail.all_day) }}</span></div>
        <div v-if="detail.end" class="kv"><span class="kv-k">Kết thúc</span><span class="kv-v mono">{{ formatDateTime(detail.end, detail.all_day) }}</span></div>
        <div v-if="detail.location" class="kv"><span class="kv-k">Địa điểm</span><span class="kv-v">{{ detail.location }}</span></div>
        <div v-if="detail.sub" class="kv"><span class="kv-k">Thông tin</span><span class="kv-v">{{ detail.sub }}</span></div>
      </div>

      <template #footer>
        <BaseButton v-if="detail?.link" size="sm" @click="goToModule(detail.link)">
          <AppIcon name="external" :size="15" />
          <span>Đi tới phân hệ</span>
        </BaseButton>
        <span v-else class="faint">Thông tin tổng hợp theo tài khoản hiện tại</span>
      </template>
    </DetailDrawer>

    <!-- Modal đường dẫn iCal vừa tạo -->
    <BaseModal :open="icalModalOpen" title="Liên kết lịch cá nhân (.ics)" width="520px" @close="icalModalOpen = false">
      <p class="muted" style="margin-top: 0; font-size: 13.5px">
        Đường dẫn bí mật chỉ hiển thị đầy đủ một lần ngay sau khi tạo mới. Hãy sao chép và dán vào ứng dụng lịch của bạn.
      </p>
      <div class="field-group">
        <label for="pt-ical-url">Đường dẫn đăng ký (.ics)</label>
        <NInput :value="icalUrlText" readonly :input-props="{ id: 'pt-ical-url' }" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="icalModalOpen = false">Đóng</BaseButton>
        <BaseButton v-if="generatedUrl" @click="copyIcalUrl">Sao chép đường dẫn</BaseButton>
        <BaseButton v-else :loading="icalActing" @click="generateIcalToken">Tạo liên kết mới</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';

const router = useRouter();
const auth = useAuthStore();
const toast = useToastStore();

const activeTab = ref('overview');
const search = ref('');
const sourceFilter = ref('all');
const loading = ref(false);
const loadError = ref('');

const profile = ref(null);
const blocks = ref([]);
const calendarItems = ref([]);
const calendarSources = ref([]);
const icalStatus = ref(null);

const drawerOpen = ref(false);
const detail = ref(null);
const icalModalOpen = ref(false);
const icalActing = ref(false);
const generatedUrl = ref('');

const navTabs = computed(() => [
  { key: 'overview', label: 'Không gian cá nhân', count: blocks.value.length || null },
  { key: 'calendar', label: 'Lịch công tác', count: calendarItems.value.length || null },
  { key: 'ical', label: 'Nguồn & Đồng bộ iCal' }
]);

const calColumns = [
  { key: 'title', label: 'Sự kiện / Đầu việc' },
  { key: 'start', label: 'Thời gian' },
  { key: 'badge', label: 'Ghi chú' }
];

const sourceOptions = computed(() => [
  { label: 'Mọi nguồn lịch', value: 'all' },
  ...calendarSources.value.map((s) => ({ label: s.label, value: s.key }))
]);

const availableSourcesCount = computed(() => calendarSources.value.filter((s) => s.available).length);

const filteredCalendar = computed(() => {
  const q = search.value.trim().toLowerCase();
  return calendarItems.value.filter((ev) => {
    if (sourceFilter.value !== 'all' && ev.source !== sourceFilter.value) return false;
    if (!q) return true;
    return `${ev.title || ''} ${ev.location || ''} ${ev.source || ''}`.toLowerCase().includes(q);
  });
});

const icalUrlText = computed(() => {
  if (generatedUrl.value) return generatedUrl.value;
  if (icalStatus.value?.active) return `Đã kích hoạt (mã ${icalStatus.value.prefix}••••) — nhấn "Tạo liên kết mới" nếu muốn cấp lại.`;
  return 'Chưa có liên kết iCal đang hoạt động.';
});

const SOURCE_LABELS = {
  tasks: 'Công việc',
  meetings: 'Cuộc họp',
  timeoff: 'Nghỉ phép / Công tác',
  booking: 'Đặt phòng & Xe',
  news: 'Bảng tin',
  esign: 'Ký số'
};

function sourceLabel(s) {
  return SOURCE_LABELS[s] || s || 'Cổng thông tin';
}

function mapTone(t) {
  return ({ red: 'danger', orange: 'review', blue: 'info', green: 'done', gray: 'todo' })[t] || 'accent';
}

function initials(name) {
  return String(name || 'BQL').trim().split(/\s+/).map((w) => w[0] || '').slice(0, 2).join('').toUpperCase() || 'U';
}

function formatDateTime(s, allDay) {
  if (!s) return '—';
  const p = String(s).slice(0, 10).split('-');
  const d = p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(s);
  if (allDay || String(s).length <= 10) return d;
  return `${d} ${String(s).slice(11, 16)}`;
}

function routePath(link) {
  if (!link) return '/portal';
  const clean = String(link).split('?')[0];
  const seg = clean.split('/').filter(Boolean)[0];
  return seg ? `/${seg}` : '/portal';
}

function linkTarget(path) {
  return auth.previewMode ? { path, query: { preview: 'sample' } } : path;
}

function resetFilters() {
  search.value = '';
  sourceFilter.value = 'all';
}

function loadSample() {
  profile.value = {
    full_name: 'Cán bộ mẫu (phi-PII)',
    title: 'Chuyên viên nghiệp vụ',
    department_name: 'Phòng HC-TH',
    roles: ['Nhân sự nội bộ'],
    colleagues: 7,
    manager: { full_name: 'Trưởng phòng mẫu' }
  };
  blocks.value = [
    {
      key: 'tasks',
      module: 'tasks',
      title: 'Việc cần làm',
      link: '/tasks',
      items: [
        { label: 'Việc đang thực hiện', value: 3, tone: 'blue' },
        { label: 'Đến hạn 7 ngày tới', value: 1, tone: 'orange' }
      ],
      list: [
        { title: 'Rà soát tiến độ hồ sơ quý IV (mẫu)', sub: 'Hạn 18/12/2026', badge: 'Đang thực hiện', tone: 'blue', link: '/tasks' }
      ]
    },
    {
      key: 'meetings',
      module: 'meetings',
      title: 'Lịch họp của tôi',
      link: '/meetings',
      items: [{ label: 'Cuộc họp sắp tới', value: 2, tone: 'blue' }],
      list: [{ title: 'Họp giao ban đầu tuần (mẫu)', sub: '08:30 15/12/2026 · Phòng họp 1', badge: 'Sắp diễn ra', tone: 'green', link: '/meetings' }]
    }
  ];
  calendarSources.value = [
    { key: 'tasks', label: 'Hạn công việc', available: true, count: 1 },
    { key: 'meetings', label: 'Cuộc họp', available: true, count: 1 },
    { key: 'timeoff', label: 'Nghỉ phép, công tác', available: true, count: 0 }
  ];
  calendarItems.value = [
    { uid: 'sample-1', source: 'meetings', title: 'Họp giao ban đầu tuần (mẫu)', start: '2026-12-15 08:30', end: '2026-12-15 10:00', location: 'Phòng họp 1', link: '/meetings' },
    { uid: 'sample-2', source: 'tasks', title: 'Hạn: Rà soát tiến độ hồ sơ quý IV (mẫu)', start: '2026-12-18', end: '2026-12-18', all_day: true, badge: 'Ưu tiên cao', link: '/tasks' }
  ];
  icalStatus.value = { active: false, use_count: 0 };
}

async function loadAll() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) {
    loadSample();
    loading.value = false;
    return;
  }
  try {
    const [homeRes, calRes, icalRes] = await Promise.allSettled([
      api.get('/api/portal'),
      api.get('/api/portal/calendar'),
      api.get('/api/portal/ical-token')
    ]);
    if (homeRes.status === 'fulfilled' && homeRes.value) {
      profile.value = homeRes.value.profile || null;
      blocks.value = Array.isArray(homeRes.value.blocks) ? homeRes.value.blocks : [];
    } else if (homeRes.status === 'rejected') {
      loadError.value = homeRes.reason?.message || 'Không tải được dữ liệu cổng cá nhân';
    }
    if (calRes.status === 'fulfilled' && calRes.value) {
      calendarItems.value = Array.isArray(calRes.value.items) ? calRes.value.items : [];
      calendarSources.value = Array.isArray(calRes.value.sources) ? calRes.value.sources : [];
    }
    if (icalRes.status === 'fulfilled' && icalRes.value) {
      icalStatus.value = icalRes.value;
    }
  } catch (e) {
    loadError.value = e?.message || 'Lỗi kết nối cổng thông tin';
  } finally {
    loading.value = false;
  }
}

function openCalDetail(row) {
  detail.value = row;
  drawerOpen.value = true;
}

function openBlockItem(blk, row) {
  detail.value = {
    source: blk.module,
    title: row.title,
    sub: row.sub,
    badge: row.badge,
    link: row.link || blk.link
  };
  drawerOpen.value = true;
}

function goToModule(link) {
  drawerOpen.value = false;
  router.push(linkTarget(routePath(link)));
}

function openIcalModal() {
  generatedUrl.value = '';
  icalModalOpen.value = true;
}

async function generateIcalToken() {
  if (auth.previewMode) {
    generatedUrl.value = `${window.location.origin}/api/public/portal/ical/sample-token.ics`;
    icalStatus.value = { active: true, prefix: 'sample', use_count: 0 };
    icalModalOpen.value = true;
    toast.push('Chế độ xem mẫu: đã mô phỏng tạo liên kết .ics.', 'ok');
    return;
  }
  icalActing.value = true;
  try {
    const res = await api.post('/api/portal/ical-token', {});
    icalStatus.value = res;
    const rawPath = res?.url || res?.path || '';
    generatedUrl.value = rawPath.startsWith('http') ? rawPath : `${window.location.origin}${rawPath}`;
    icalModalOpen.value = true;
    toast.push('Đã tạo liên kết đăng ký lịch .ics mới', 'ok');
  } catch (e) {
    toast.push(e?.message || 'Không tạo được liên kết .ics', 'danger');
  } finally {
    icalActing.value = false;
  }
}

async function revokeIcalToken() {
  if (auth.previewMode) {
    icalStatus.value = { active: false, use_count: 0 };
    toast.push('Chế độ xem mẫu: đã thu hồi liên kết.', 'ok');
    return;
  }
  icalActing.value = true;
  try {
    await api.delete('/api/portal/ical-token');
    icalStatus.value = { active: false, use_count: 0 };
    generatedUrl.value = '';
    toast.push('Đã thu hồi đường dẫn .ics', 'ok');
  } catch (e) {
    toast.push(e?.message || 'Không thu hồi được liên kết', 'danger');
  } finally {
    icalActing.value = false;
  }
}

async function copyIcalUrl() {
  if (!generatedUrl.value) return;
  try {
    await navigator.clipboard.writeText(generatedUrl.value);
    toast.push('Đã sao chép đường dẫn vào bộ nhớ tạm', 'ok');
  } catch {
    toast.push('Không tự sao chép được — hãy chọn và Ctrl+C', 'warn');
  }
}

function downloadIcs() {
  window.open('/api/portal/calendar.ics', '_blank', 'noopener');
}

onMounted(loadAll);
</script>

<style scoped>
.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 18px;
}
.portal-layout {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.prof-head {
  display: flex;
  align-items: center;
  gap: 12px;
}
.prof-av {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-weight: 700;
  font-size: 14px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.blocks-grid,
.ical-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.blk-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.sec-h {
  font-size: 15.5px;
  font-weight: 700;
}
.blk-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--accent-strong);
  cursor: pointer;
}
.blk-metrics {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 12px;
}
.blk-metric {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 12px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--border);
  font-size: 13px;
}
.blk-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 12px;
}
.blk-row {
  width: 100%;
  text-align: left;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border);
  background: var(--surface);
  cursor: pointer;
  transition: border-color var(--t-fast), background var(--t-fast);
}
.blk-row:hover {
  background: var(--surface-2);
  border-color: var(--border-strong);
}
.blk-row-main {
  min-width: 0;
  flex: 1;
}
.cell-primary {
  font-weight: 600;
  color: var(--ink);
}
.cell-sub {
  margin-top: 2px;
}
.filter-sel {
  width: 210px;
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
  width: 130px;
  flex-shrink: 0;
  color: var(--ink-faint);
  font-weight: 500;
}
.kv-v {
  flex: 1;
  color: var(--ink);
}

@media (max-width: 1023px) {
  .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .blocks-grid, .ical-grid { grid-template-columns: 1fr; }
}
@media (max-width: 560px) {
  .stat-grid { grid-template-columns: 1fr; }
  .filter-sel { width: 100%; }
}
</style>
