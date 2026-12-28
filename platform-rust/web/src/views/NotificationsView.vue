<template>
  
    <PageHeader
      title="Thông báo"
      :subtitle="subtitle"
    >
      <template #actions>
        <BaseButton variant="secondary" :loading="marking" @click="markReadAll">
          <AppIcon name="check" :size="15" />
          <span>{{ tab === 'all' && !mod ? 'Đánh dấu đã đọc hết' : 'Đánh dấu đã đọc mục đang lọc' }}</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="notif-tabs" role="tablist">
      <button
        v-for="t in tabList"
        :key="t.key"
        type="button"
        role="tab"
        :aria-selected="tab === t.key"
        :class="['ntab', { active: tab === t.key }]"
        @click="switchTab(t.key)"
      >
        <span>{{ t.label }}</span>
        <span v-if="t.count" class="ntab-cnt tabular">{{ t.count }}</span>
      </button>
    </div>

    <div class="notif-filters">
      <NSelect
        v-model:value="mod"
        :options="modOptions"
        clearable
        placeholder="Tất cả phân hệ"
        style="width: 240px; max-width: 100%"
        @update:value="onModChange"
      />
      <span class="faint tabular">{{ total }} thông báo</span>
    </div>

    <MustConfirm />

    <section v-if="showPending && pending.length" class="pending">
      <h3>Việc đang chờ bạn</h3>
      <RouterLink v-for="(c, i) in pending" :key="i" :to="toPath(c.link)" class="pending-row">
        <span>{{ c.label }}<span class="faint">, {{ c.module_name }}</span></span>
        <b class="tabular">{{ c.value }}</b>
      </RouterLink>
    </section>

    <StateView
      :state="viewState"
      icon="bell"
      :title="emptyTitle"
      :message="errorMsg"
      @retry="load"
    >
      <div class="notif-card">
        <div
          v-for="n in items"
          :key="n.id"
          :class="['notif-row', { unread: !n.is_read }]"
        >
          <button
            type="button"
            class="notif-hit"
            @click="openNotif(n)"
          >
            <span class="notif-avatar" :style="{ background: n.actor_color || 'var(--accent)' }">
              <template v-if="n.actor_name">{{ userInitials(n.actor_name) }}</template>
              <AppIcon v-else name="bell" :size="15" />
            </span>
            <div class="notif-main">
              <div class="notif-title-row">
                <span class="notif-title">{{ n.title }}</span>
                <StatusChip v-if="n.action" tone="review">Cần xử lý</StatusChip>
                <StatusChip v-if="/(^|\.)mention$/.test(n.type || '')" tone="accent">Nhắc tới bạn</StatusChip>
              </div>
              <div v-if="n.body" class="notif-body">{{ n.body }}</div>
            </div>
          </button>
          <div class="notif-side">
            <span class="notif-time">{{ relTime(n.created_at) }}</span>
            <BaseButton
              v-if="quickTarget(n)"
              variant="secondary"
              size="sm"
              @click="openQuick(n)"
            >
              Xử lý nhanh
            </BaseButton>
          </div>
        </div>
      </div>

      <NotificationQuickAction
        :open="quickOpen"
        :target="activeQuick"
        @close="quickOpen = false"
        @done="onQuickDone"
      />

      <div v-if="totalPages > 1" class="notif-pager">
        <span class="faint tabular">Trang {{ page }} / {{ totalPages }}</span>
        <div class="pager-btns">
          <BaseButton variant="secondary" size="sm" :disabled="page <= 1" @click="goPage(page - 1)">Trang trước</BaseButton>
          <BaseButton variant="secondary" size="sm" :disabled="page >= totalPages" @click="goPage(page + 1)">Trang sau</BaseButton>
        </div>
      </div>
    </StateView>
  
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { useAbort } from '@/composables/useAbort';
import MustConfirm from '@/components/shared/MustConfirm.vue';
import { relTime, userInitials } from '@/utils/format';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import NotificationQuickAction from '@/components/shared/NotificationQuickAction.vue';

const router = useRouter();
const toast = useToastStore();
const { route, setQuery, getParam } = useUrlQuery();
const { createController } = useAbort();

const PAGE_SIZE = 30;
const items = ref([]);
const mods = ref([]);
const unread = ref(0);
const counts = ref({});
const total = ref(0);
const loading = ref(true);
const marking = ref(false);
const errorMsg = ref('');
const quickOpen = ref(false);
const activeQuick = ref(null);

const tab = computed(() => {
  const t = getParam('tab', 'all');
  return ['unread', 'action', 'mention'].includes(t) ? t : 'all';
});
const mod = ref(getParam('module', '') || null);
const page = computed(() => Math.max(1, Number(getParam('page', '1')) || 1));

const tabList = computed(() => [
  { key: 'all', label: 'Tất cả', count: 0 },
  { key: 'unread', label: 'Chưa đọc', count: unread.value },
  { key: 'action', label: 'Cần xử lý', count: counts.value?.action || 0 },
  { key: 'mention', label: 'Nhắc tới tôi', count: counts.value?.mention || 0 }
]);

const modOptions = computed(() =>
  mods.value.map((m) => ({
    value: m.key,
    label: m.unread ? `${m.label} (${m.unread} chưa đọc)` : m.label
  }))
);

const subtitle = computed(() => {
  const parts = [`${unread.value} chưa đọc`];
  if (counts.value?.action) parts.push(`${counts.value.action} cần xử lý`);
  if (counts.value?.mention) parts.push(`${counts.value.mention} nhắc tới bạn`);
  return parts.join(' · ');
});

const emptyTitle = computed(() => {
  if (tab.value === 'action') return 'Không có thông báo cần xử lý';
  if (tab.value === 'mention') return 'Chưa có ai nhắc tới bạn';
  if (tab.value === 'unread') return 'Bạn đã đọc hết thông báo';
  return 'Không có thông báo nào';
});

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)));

const viewState = computed(() => {
  if (loading.value) return 'loading';
  if (errorMsg.value) return 'error';
  if (!items.value.length) return 'empty';
  return 'ready';
});

// Số liệu "việc đang chờ" từ các phân hệ: chỉ ở thẻ Cần xử lý, trang 1, không lọc phân hệ.
const pending = ref([]);
const showPending = computed(() => tab.value === 'action' && page.value === 1 && !mod.value);

function toPath(link) {
  const clean = String(link || '/home').replace(/^#/, '');
  return clean.startsWith('/') && !clean.startsWith('//') ? clean : '/home';
}

async function loadPending() {
  if (!showPending.value) return;
  try {
    const blocks = await api.get('/api/home/summary');
    pending.value = (Array.isArray(blocks) ? blocks : []).flatMap((b) => (b.cards || [])
      .filter((c) => c.kind !== 'info' && Number(String(c.value ?? 0).replace(',', '.')) > 0)
      .map((c) => ({ ...c, module_name: b.name })));
  } catch {
    pending.value = [];
  }
}

async function load() {
  loadPending();
  loading.value = true;
  errorMsg.value = '';
  const ctrl = createController();
  try {
    const [data, modList] = await Promise.all([
      api.get('/api/notifications', {
        query: {
          page: page.value,
          size: PAGE_SIZE,
          tab: tab.value === 'all' ? '' : tab.value,
          module: mod.value || ''
        },
        signal: ctrl.signal
      }),
      api.get('/api/notifications/modules', { signal: ctrl.signal }).catch(() => [])
    ]);
    items.value = data?.items || [];
    unread.value = data?.unread || 0;
    counts.value = data?.counts || {};
    total.value = data?.total || 0;
    mods.value = Array.isArray(modList) ? modList : [];
  } catch (e) {
    if (e.name === 'AbortError') return;
    errorMsg.value = e.message || 'Không tải được thông báo.';
  } finally {
    loading.value = false;
  }
}

function switchTab(next) {
  setQuery({ tab: next === 'all' ? '' : next, page: '' });
}

function onModChange(val) {
  setQuery({ module: val || '', page: '' });
}

function goPage(p) {
  setQuery({ page: p <= 1 ? '' : p });
}

function quickTarget(n) {
  if (!n?.link) return null;
  // Hiển thị nút Xử lý nhanh cho thông báo cần xử lý hoặc thư mời họp khớp tuyến thật.
  if (!n.action && !/^meeting(\.|$)/.test(n.type || '')) return null;
  const clean = String(n.link).replace(/^#/, '').split('?')[0];
  let m = clean.match(/^\/?requests\/(\d+)$/);
  if (m) return { kind: 'requests', id: Number(m[1]), link: clean, notifId: n.id };
  m = clean.match(/^\/?timeoff\/(\d+)$/);
  if (m) return { kind: 'timeoff', id: Number(m[1]), link: clean, notifId: n.id };
  m = clean.match(/^\/?booking\/(\d+)$/);
  if (m) return { kind: 'booking', id: Number(m[1]), link: clean, notifId: n.id };
  m = clean.match(/^\/?meetings\/(\d+)$/);
  if (m) return { kind: 'meetings', id: Number(m[1]), link: clean, notifId: n.id };
  m = clean.match(/^\/?workflow\/jobs\/(\d+)$/);
  if (m) return { kind: 'workflow', id: Number(m[1]), link: clean, notifId: n.id };
  return null;
}

function openQuick(n) {
  const t = quickTarget(n);
  if (!t) return;
  activeQuick.value = t;
  quickOpen.value = true;
}

async function onQuickDone({ notifId }) {
  const found = items.value.find((x) => x.id === notifId);
  if (found && !found.is_read) {
    found.is_read = 1;
    unread.value = Math.max(0, unread.value - 1);
    api.post(`/api/notifications/${notifId}/read`).then(() => {
      window.dispatchEvent(new CustomEvent('qtdh:notif-read'));
    }).catch(() => {});
  }
  await load();
}

async function openNotif(n) {
  if (!n.is_read) {
    n.is_read = 1;
    unread.value = Math.max(0, unread.value - 1);
    api.post(`/api/notifications/${n.id}/read`).then(() => {
      window.dispatchEvent(new CustomEvent('qtdh:notif-read'));
    }).catch(() => {});
  }
  if (n.link) {
    const clean = String(n.link).replace(/^#/, '');
    router.push(clean.startsWith('/') ? clean : `/${clean}`);
  }
}

async function markReadAll() {
  marking.value = true;
  try {
    if (tab.value === 'all' && !mod.value) {
      await api.post('/api/notifications/read-all');
    } else {
      await api.post('/api/notifications/read-filtered', {
        tab: tab.value === 'all' ? '' : tab.value,
        module: mod.value || ''
      });
    }
    toast.push('Đã đánh dấu đã đọc.', 'success');
    window.dispatchEvent(new CustomEvent('qtdh:notif-read'));
    await load();
  } catch (e) {
    toast.push(e.message || 'Không cập nhật được trạng thái thông báo.', 'error');
  } finally {
    marking.value = false;
  }
}

function onExternalNotif() {
  load();
}

watch(() => route.query, () => {
  mod.value = getParam('module', '') || null;
  load();
});

onMounted(() => {
  load();
  window.addEventListener('qtdh:notification', onExternalNotif);
});
onBeforeUnmount(() => {
  window.removeEventListener('qtdh:notification', onExternalNotif);
});
</script>

<style scoped>
.notif-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 14px;
  border-bottom: 1px solid var(--border);
  padding-bottom: 10px;
}
.ntab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border-radius: var(--r-pill);
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 13px;
  font-weight: 600;
}
.ntab.active {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}
.ntab-cnt {
  padding: 1px 6px;
  border-radius: var(--r-pill);
  background: var(--surface-3);
  color: var(--ink);
  font-size: 11px;
}
.ntab.active .ntab-cnt {
  background: rgba(255, 255, 255, 0.25);
  color: #fff;
}
.notif-filters {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}
.pending {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  padding: 12px 16px;
  margin-bottom: 14px;
}
.pending h3 { margin: 0 0 6px; font-size: 14px; }
.pending-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 0;
  border-top: 1px solid var(--border);
  color: var(--ink);
  font-size: 13.5px;
}
.notif-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  overflow: hidden;
}
.notif-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
  transition: background var(--t-fast);
}
.notif-row:last-child { border-bottom: none; }
.notif-row:hover { background: var(--row-hover); }
.notif-row.unread {
  background: var(--row-selected);
  border-left: 3px solid var(--accent);
}
.notif-hit {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 3px 0;
  border: none;
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.notif-side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  flex-shrink: 0;
}
@media (max-width: 600px) {
  .notif-row {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
  .notif-side {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    padding-left: 46px;
  }
}
.notif-avatar {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  color: #fff;
  display: grid;
  place-items: center;
  font-size: 12px;
  font-weight: 700;
  flex-shrink: 0;
}
.notif-main { flex: 1; min-width: 0; }
.notif-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.notif-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink);
}
.notif-body {
  font-size: 12.5px;
  color: var(--ink-soft);
  margin-top: 2px;
}
.notif-time {
  font-size: 11.5px;
  color: var(--ink-faint);
  white-space: nowrap;
}
.notif-pager {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 14px;
}
.pager-btns { display: flex; gap: 8px; }
</style>
