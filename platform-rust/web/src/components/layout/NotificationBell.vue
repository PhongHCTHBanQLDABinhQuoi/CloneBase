<template>
  <NPopover trigger="click" placement="bottom-end" :width="360" v-model:show="open" @update:show="onToggle">
    <template #trigger>
      <button type="button" class="nb-btn" aria-label="Thông báo" title="Thông báo">
        <AppIcon name="bell" :size="18" />
        <span v-if="unread > 0" class="nb-dot tabular">{{ unread > 99 ? '99+' : unread }}</span>
      </button>
    </template>

    <div class="nb-panel">
      <div class="nb-head">
        <b>Thông báo</b>
        <button v-if="unread > 0" type="button" class="nb-link" @click="readAll">Đánh dấu đã đọc hết</button>
      </div>
      <div class="nb-quick-tabs">
        <RouterLink to="/notifications?tab=action" @click="open = false">
          Cần xử lý <span v-if="counts.action">({{ counts.action }})</span>
        </RouterLink>
        <RouterLink to="/notifications?tab=mention" @click="open = false">
          Nhắc tới tôi <span v-if="counts.mention">({{ counts.mention }})</span>
        </RouterLink>
      </div>
      <div v-if="loading" class="nb-state">Đang tải thông báo...</div>
      <div v-else-if="!items.length" class="nb-state">Chưa có thông báo nào.</div>
      <div v-else class="nb-list">
        <button
          v-for="n in items"
          :key="n.id"
          type="button"
          :class="['nb-item', { unread: !n.is_read }]"
          @click="openItem(n)"
        >
          <span class="nb-av" :style="{ background: n.actor_color || 'var(--accent)' }">
            <template v-if="n.actor_name">{{ userInitials(n.actor_name) }}</template>
            <AppIcon v-else name="bell" :size="13" />
          </span>
          <span class="nb-txt">
            <span class="nb-t">{{ n.title }}</span>
            <span v-if="n.body" class="nb-b">{{ n.body }}</span>
            <span class="nb-time">{{ relTime(n.created_at) }}</span>
          </span>
        </button>
      </div>
      <RouterLink to="/notifications" class="nb-foot" @click="open = false">
        Xem tất cả thông báo
      </RouterLink>
    </div>
  </NPopover>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { NPopover } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { relTime, userInitials } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';

const router = useRouter();
const auth = useAuthStore();

const open = ref(false);
const loading = ref(false);
const unread = ref(0);
const counts = ref({});
const items = ref([]);

async function refreshCount() {
  if (auth.previewMode || !auth.isAuthenticated) return;
  try {
    const res = await api.get('/api/notifications/count');
    unread.value = Number(res?.unread) || 0;
  } catch {
    // Im lặng nếu máy chủ chưa bật thông báo
  }
}

async function loadList() {
  if (auth.previewMode || !auth.isAuthenticated) {
    items.value = [];
    return;
  }
  loading.value = true;
  try {
    const res = await api.get('/api/notifications', { query: { size: 15 } });
    items.value = res?.items || [];
    unread.value = Number(res?.unread ?? unread.value) || 0;
    counts.value = res?.counts || {};
  } catch {
    items.value = [];
  } finally {
    loading.value = false;
  }
}

function onToggle(show) {
  if (show) loadList();
}

async function openItem(n) {
  open.value = false;
  if (!n.is_read) {
    n.is_read = 1;
    unread.value = Math.max(0, unread.value - 1);
    api.post(`/api/notifications/${n.id}/read`).then(refreshCount).catch(() => {});
  }
  if (n.link) {
    const clean = String(n.link).replace(/^#/, '');
    router.push(clean.startsWith('/') ? clean : `/${clean}`);
  }
}

async function readAll() {
  try {
    await api.post('/api/notifications/read-all');
    items.value.forEach((n) => { n.is_read = 1; });
    unread.value = 0;
    window.dispatchEvent(new CustomEvent('qtdh:notif-read'));
  } catch {
    // ignore
  }
}

function onNotifEvent() {
  refreshCount();
  if (open.value) loadList();
}

onMounted(() => {
  refreshCount();
  window.addEventListener('qtdh:notification', onNotifEvent);
  window.addEventListener('qtdh:notif-read', refreshCount);
});

onBeforeUnmount(() => {
  window.removeEventListener('qtdh:notification', onNotifEvent);
  window.removeEventListener('qtdh:notif-read', refreshCount);
});
</script>

<style scoped>
.nb-btn {
  position: relative;
  width: 36px;
  height: 36px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink-soft);
  display: grid;
  place-items: center;
  transition: background var(--t-fast), color var(--t-fast), border-color var(--t-fast);
}
.nb-btn:hover {
  background: var(--surface-3);
  color: var(--ink);
  border-color: var(--border-strong);
}
.nb-dot {
  position: absolute;
  top: -4px;
  right: -4px;
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  border-radius: var(--r-pill);
  background: var(--danger);
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1.5px solid var(--surface);
}
.nb-panel { display: flex; flex-direction: column; max-height: 70vh; }
.nb-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
}
.nb-link {
  border: none;
  background: transparent;
  color: var(--accent-strong);
  font-size: 12px;
  font-weight: 600;
  padding: 0;
}
.nb-quick-tabs {
  display: flex;
  gap: 14px;
  padding: 7px 0;
  border-bottom: 1px solid var(--border);
  font-size: 12px;
  font-weight: 600;
}
.nb-quick-tabs a { color: var(--ink-soft); }
.nb-quick-tabs a:hover { color: var(--accent-strong); }
.nb-state {
  padding: 20px 8px;
  text-align: center;
  font-size: 12.5px;
  color: var(--ink-faint);
}
.nb-list {
  overflow-y: auto;
  max-height: 360px;
  margin: 0 -8px;
  padding: 4px 0;
}
.nb-item {
  width: 100%;
  border: none;
  background: transparent;
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 8px 10px;
  text-align: left;
  border-radius: var(--r-xs);
}
.nb-item:hover { background: var(--row-hover); }
.nb-item.unread { background: var(--row-selected); }
.nb-av {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  color: #fff;
  font-size: 10.5px;
  font-weight: 700;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.nb-txt { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.nb-t { font-size: 12.5px; font-weight: 600; color: var(--ink); line-height: 1.3; }
.nb-b {
  font-size: 12px;
  color: var(--ink-soft);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.nb-time { font-size: 11px; color: var(--ink-faint); margin-top: 2px; }
.nb-foot {
  display: block;
  text-align: center;
  padding-top: 9px;
  border-top: 1px solid var(--border);
  font-size: 12.5px;
  font-weight: 600;
  color: var(--accent-strong);
}
</style>
