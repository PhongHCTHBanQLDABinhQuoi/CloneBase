<template>
  <section class="ac" aria-labelledby="ac-title">
    <header class="ac-head">
      <AppIcon name="inbox" :size="16" />
      <h3 id="ac-title">Cần bạn xử lý</h3>
      <span v-if="data" class="ac-total tabular">{{ data.total }}</span>
      <button type="button" class="ac-refresh" :disabled="loading" aria-label="Làm mới việc cần xử lý" @click="load">
        <AppIcon name="refresh" :size="14" />
      </button>
    </header>

    <div v-if="loading && !data" class="ac-note">Đang tải…</div>
    <div v-else-if="error" class="ac-note" role="alert">
      {{ error }}
      <button type="button" class="ac-link" @click="load">Thử lại</button>
    </div>
    <template v-else-if="data">
      <div v-if="!busy.length" class="ac-note">Không có việc nào đang chờ bạn xử lý.</div>
      <div v-else class="ac-grid">
        <div v-for="g in busy" :key="g.key" class="ac-group">
          <RouterLink :to="g.link" class="ac-gtitle">
            <AppIcon :name="g.icon" :size="14" />
            <span>{{ g.label }}</span>
            <b class="tabular">{{ g.count ?? '—' }}</b>
          </RouterLink>
          <p v-if="g.error" class="ac-err">{{ g.error }}</p>
          <ul v-else>
            <li v-for="x in g.items" :key="x.link">
              <RouterLink :to="x.link" class="ac-item">
                <span class="ac-t">{{ x.title }}</span>
                <span class="ac-s">{{ x.subtitle }}<em v-if="x.overdue"> · Quá hạn</em></span>
              </RouterLink>
            </li>
          </ul>
          <RouterLink v-if="g.count > g.items.length" :to="g.link" class="ac-more">Xem tất cả {{ g.count }}</RouterLink>
        </div>
      </div>
    </template>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { portalApi } from '@/api/portal';
import AppIcon from '@/components/ui/AppIcon.vue';

const data = ref(null);
const loading = ref(false);
const error = ref('');
const busy = computed(() => (data.value?.groups || []).filter((g) => g.error || g.count > 0));

async function load() {
  loading.value = true;
  error.value = '';
  try {
    data.value = await portalApi.actions();
  } catch (e) {
    error.value = e.message || 'Không tải được việc cần xử lý.';
  } finally {
    loading.value = false;
  }
}

defineExpose({ load });
onMounted(load);
</script>

<style scoped>
.ac { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); box-shadow: var(--sh-1); margin-bottom: 16px; overflow: hidden; }
.ac-head { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--border); }
.ac-head h3 { font-size: 14.5px; font-weight: 700; }
.ac-total { font-size: 12.5px; font-weight: 700; padding: 1px 9px; border-radius: var(--r-pill); background: var(--accent-soft); color: var(--accent-strong); }
.ac-refresh { margin-left: auto; min-width: 32px; min-height: 32px; border: 1px solid var(--border); background: var(--surface); border-radius: var(--r-sm); color: var(--ink-soft); display: grid; place-items: center; }
.ac-note { padding: 18px 16px; font-size: 13px; color: var(--ink-faint); text-align: center; }
.ac-link { background: none; border: none; color: var(--accent-strong); font-weight: 600; }
.ac-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }
.ac-group { padding: 10px 14px 12px; border-right: 1px solid var(--border); border-bottom: 1px solid var(--border); min-width: 0; }
.ac-gtitle { display: flex; align-items: center; gap: 7px; font-size: 13px; font-weight: 700; color: var(--ink); min-height: 32px; }
.ac-gtitle span { flex: 1; }
.ac-gtitle b { color: var(--accent-strong); font-size: 15px; }
.ac-group ul { list-style: none; margin: 4px 0 0; padding: 0; }
.ac-item { display: block; padding: 7px 4px; border-top: 1px solid var(--border); min-width: 0; }
.ac-item:hover { background: var(--row-hover); }
.ac-t, .ac-s { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ac-t { font-size: 13px; font-weight: 600; }
.ac-s { font-size: 12px; color: var(--ink-faint); }
.ac-s em { font-style: normal; color: var(--danger); font-weight: 600; }
.ac-more { font-size: 12.5px; font-weight: 600; color: var(--accent-strong); }
.ac-err { font-size: 12.5px; color: var(--warn); margin: 4px 0 0; }
</style>
