<template>
  <AppShell>
    <PageHeader :title="greetingTitle" :subtitle="todaySubtitle" />

    <div v-if="quickActions.length" class="quick-row">
      <RouterLink
        v-for="q in quickActions"
        :key="q.to"
        :to="q.to"
        class="quick-btn"
      >
        <AppIcon :name="q.icon" :size="15" />
        <span>{{ q.label }}</span>
      </RouterLink>
    </div>

    <StateView
      :state="viewState"
      title="Không tải được trang tổng quan"
      :message="errorMsg"
      @retry="load"
    >
      <div v-if="facts.length" class="facts-strip">
        <RouterLink
          v-for="(f, i) in facts"
          :key="i"
          :to="normalizeLink(f.link)"
          class="fact-item"
        >
          <b class="tabular">{{ f.value }}</b>
          <span>{{ f.label }}</span>
        </RouterLink>
      </div>

      <div class="home-grid">
        <div class="home-col">
          <section v-if="workCards.length" class="card">
            <div class="card-head">
              <AppIcon name="inbox" :size="16" />
              <h3>Cần bạn xử lý</h3>
            </div>
            <div v-if="pendingCards.length" class="ledger-list">
              <RouterLink
                v-for="(c, i) in pendingCards"
                :key="i"
                :to="normalizeLink(c.link)"
                :class="['ledger-row', `tone-${c.tone || 'blue'}`]"
              >
                <span class="ledger-lbl">{{ c.label }}</span>
                <span class="ledger-num tabular">{{ c.value }}</span>
              </RouterLink>
            </div>
            <div v-else class="ledger-clear">
              Không có việc nào đang chờ bạn xử lý.
            </div>
            <details v-if="idleCards.length" class="ledger-idle">
              <summary>{{ idleCards.length }} mục khác hiện không có việc</summary>
              <div class="idle-links">
                <RouterLink
                  v-for="(c, i) in idleCards"
                  :key="i"
                  :to="normalizeLink(c.link)"
                >
                  {{ c.label }}
                </RouterLink>
              </div>
            </details>
          </section>

          <section v-for="(l, i) in oddLists" :key="`o-${i}`" class="card">
            <div class="card-head">
              <AppIcon name="list" :size="16" />
              <h3>{{ l.title }}</h3>
              <RouterLink v-if="l.link" :to="normalizeLink(l.link)" class="head-link">Xem tất cả</RouterLink>
            </div>
            <div v-if="l.items?.length" class="sum-list">
              <RouterLink
                v-for="(it, j) in l.items"
                :key="j"
                :to="normalizeLink(it.link)"
                class="sum-item"
              >
                <div class="sum-main">
                  <div class="sum-title">{{ it.title }}</div>
                  <div v-if="it.subtitle" class="sum-sub">{{ it.subtitle }}</div>
                </div>
                <StatusChip v-if="it.badge" :tone="mapTone(it.badgeColor)">{{ it.badge }}</StatusChip>
              </RouterLink>
            </div>
            <div v-else class="sum-empty">{{ l.emptyText || 'Không có mục nào.' }}</div>
          </section>
        </div>

        <div class="home-col">
          <section v-for="(l, i) in evenLists" :key="`e-${i}`" class="card">
            <div class="card-head">
              <AppIcon name="list" :size="16" />
              <h3>{{ l.title }}</h3>
              <RouterLink v-if="l.link" :to="normalizeLink(l.link)" class="head-link">Xem tất cả</RouterLink>
            </div>
            <div v-if="l.items?.length" class="sum-list">
              <RouterLink
                v-for="(it, j) in l.items"
                :key="j"
                :to="normalizeLink(it.link)"
                class="sum-item"
              >
                <div class="sum-main">
                  <div class="sum-title">{{ it.title }}</div>
                  <div v-if="it.subtitle" class="sum-sub">{{ it.subtitle }}</div>
                </div>
                <StatusChip v-if="it.badge" :tone="mapTone(it.badgeColor)">{{ it.badge }}</StatusChip>
              </RouterLink>
            </div>
            <div v-else class="sum-empty">{{ l.emptyText || 'Không có mục nào.' }}</div>
          </section>

          <section v-if="!workCards.length && !lists.length" class="card">
            <div class="sum-empty">Chưa có dữ liệu tổng hợp từ các phân hệ.</div>
          </section>
        </div>
      </div>
    </StateView>
  </AppShell>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useAbort } from '@/composables/useAbort';
import { fmtDate } from '@/utils/format';
import AppShell from '@/components/layout/AppShell.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';

const auth = useAuthStore();
const { createController } = useAbort();

const blocks = ref([]);
const loading = ref(true);
const errorMsg = ref('');

const WEEKDAYS_FULL = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const now = new Date();
const hour = now.getHours();
const greet = hour < 11 ? 'Chào buổi sáng' : hour < 14 ? 'Chào buổi trưa' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';

const greetingTitle = computed(() => `${greet}, ${auth.user?.full_name || auth.user?.username || 'bạn'}`);
const todaySubtitle = computed(() => `${WEEKDAYS_FULL[now.getDay()]}, ngày ${fmtDate(now)}`);

const quickActions = computed(() => {
  const list = [
    { to: '/tasks?new=1', icon: 'tasks', label: 'Giao việc', show: auth.hasPerm('tasks.create') || auth.user?.is_admin },
    { to: '/requests?new=1', icon: 'send', label: 'Tạo đề xuất', show: true },
    { to: '/timeoff?new=1', icon: 'calendar', label: 'Đăng ký nghỉ / công tác', show: true },
    { to: '/docs?tab=incoming&new=1', icon: 'file', label: 'Vào sổ văn bản đến', show: auth.hasPerm('docs.incoming.manage') || auth.user?.is_admin }
  ];
  return list.filter((x) => x.show);
});

const allCards = computed(() => blocks.value.flatMap((b) => (b.cards || []).map((c) => ({ ...c }))));
const lists = computed(() => blocks.value.flatMap((b) => (b.lists || []).map((l) => ({ ...l }))));
const facts = computed(() => allCards.value.filter((c) => c.kind === 'info'));
const workCards = computed(() => allCards.value.filter((c) => c.kind !== 'info'));

const RANK = { red: 0, orange: 1, violet: 2, blue: 3, cyan: 4, green: 5 };
const toNum = (v) => Number(String(v ?? 0).replace(',', '.')) || 0;

const pendingCards = computed(() =>
  workCards.value
    .filter((c) => toNum(c.value) > 0)
    .sort((a, b) => (RANK[a.tone] ?? 9) - (RANK[b.tone] ?? 9))
);
const idleCards = computed(() => workCards.value.filter((c) => toNum(c.value) <= 0));
const evenLists = computed(() => lists.value.filter((_, i) => i % 2 === 0));
const oddLists = computed(() => lists.value.filter((_, i) => i % 2 === 1));

const viewState = computed(() => {
  if (loading.value) return 'loading';
  if (errorMsg.value) return 'error';
  return 'ready';
});

function normalizeLink(link) {
  if (!link) return '/home';
  const clean = String(link).replace(/^#/, '');
  return clean.startsWith('/') ? clean : `/${clean}`;
}

function mapTone(color) {
  if (color === 'red') return 'danger';
  if (color === 'orange' || color === 'amber') return 'review';
  if (color === 'green') return 'done';
  if (color === 'blue') return 'info';
  return 'todo';
}

async function load() {
  loading.value = true;
  errorMsg.value = '';
  const ctrl = createController();
  try {
    const res = await api.get('/api/home/summary', { signal: ctrl.signal });
    blocks.value = Array.isArray(res) ? res : [];
  } catch (e) {
    if (e.name === 'AbortError') return;
    errorMsg.value = e.message || 'Không tải được dữ liệu tổng hợp.';
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.quick-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 18px;
}
.quick-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 14px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font-size: 13px;
  font-weight: 600;
  box-shadow: var(--sh-1);
  transition: border-color var(--t-fast), color var(--t-fast), background var(--t-fast);
}
.quick-btn:hover {
  border-color: var(--accent);
  color: var(--accent-strong);
  background: var(--accent-soft);
}
.facts-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 16px;
}
.fact-item {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 8px 14px;
  border-radius: var(--r);
  border: 1px solid var(--border);
  background: var(--surface);
  font-size: 13px;
  color: var(--ink-soft);
}
.fact-item b {
  font-size: 16px;
  color: var(--ink);
}
.home-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.home-col {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  box-shadow: var(--sh-1);
  overflow: hidden;
}
.card-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 13px 16px;
  border-bottom: 1px solid var(--border);
}
.card-head h3 {
  font-size: 14.5px;
  font-weight: 700;
  flex: 1;
}
.head-link {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--accent-strong);
}
.head-link:hover { text-decoration: underline; }
.ledger-list {
  display: flex;
  flex-direction: column;
}
.ledger-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 16px;
  border-bottom: 1px solid var(--border);
  border-left: 3px solid var(--accent);
  transition: background var(--t-fast);
}
.ledger-row:hover { background: var(--row-hover); }
.ledger-row.tone-red { border-left-color: var(--danger); }
.ledger-row.tone-orange { border-left-color: var(--warn); }
.ledger-row.tone-green { border-left-color: var(--ok); }
.ledger-lbl { font-size: 13.5px; color: var(--ink); }
.ledger-num {
  font-size: 14px;
  font-weight: 700;
  padding: 2px 9px;
  border-radius: var(--r-pill);
  background: var(--accent-soft);
  color: var(--accent-strong);
}
.ledger-row.tone-red .ledger-num { background: var(--danger-soft); color: var(--danger); }
.ledger-row.tone-orange .ledger-num { background: var(--warn-soft); color: var(--warn); }
.ledger-clear,
.sum-empty {
  padding: 22px 16px;
  font-size: 13px;
  color: var(--ink-faint);
  text-align: center;
}
.ledger-idle {
  padding: 10px 16px;
  font-size: 12.5px;
  color: var(--ink-faint);
}
.ledger-idle summary { cursor: pointer; }
.idle-links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
  margin-top: 8px;
}
.idle-links a:hover { color: var(--accent-strong); text-decoration: underline; }
.sum-list { display: flex; flex-direction: column; }
.sum-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 16px;
  border-bottom: 1px solid var(--border);
  transition: background var(--t-fast);
}
.sum-item:last-child { border-bottom: none; }
.sum-item:hover { background: var(--row-hover); }
.sum-main { flex: 1; min-width: 0; }
.sum-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sum-sub {
  font-size: 12px;
  color: var(--ink-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@media (max-width: 900px) {
  .home-grid { grid-template-columns: 1fr; }
}
</style>
