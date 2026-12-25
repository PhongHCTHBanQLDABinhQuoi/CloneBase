<template>
  <StateView :state="state" title="Không tải được kho ứng dụng" :message="error" @retry="load">
    <p class="ap-hint">Ghim tối đa {{ max }} ứng dụng để hiện ở đầu Trang chủ và Cổng. Danh sách chỉ gồm ứng dụng bạn được dùng.</p>
    <section v-for="g in groups" :key="g.key" class="ap-group">
      <h3>{{ g.label }}</h3>
      <ul class="ap-grid">
        <li v-for="a in g.apps" :key="a.module" class="ap-cell">
          <RouterLink :to="a.path" class="ap-app">
            <AppIcon :name="a.icon" :size="20" />
            <span>{{ a.label }}</span>
          </RouterLink>
          <button
            type="button"
            :class="['ap-pin', { on: isPinned(a) }]"
            :aria-pressed="isPinned(a)"
            :aria-label="`${isPinned(a) ? 'Bỏ ghim' : 'Ghim'} ${a.label}`"
            :title="isPinned(a) ? 'Bỏ ghim' : 'Ghim lên đầu trang'"
            :disabled="saving || (!isPinned(a) && pins.length >= max)"
            @click="toggle(a)"
          >
            <AppIcon name="star" :size="15" />
          </button>
        </li>
      </ul>
    </section>

    <section v-if="pins.length > 1" class="ap-group">
      <h3>Thứ tự ứng dụng đã ghim</h3>
      <ol class="ap-order">
        <li v-for="(m, i) in pins" :key="m">
          <span>{{ labelOf(m) }}</span>
          <button type="button" :disabled="saving || i === 0" :aria-label="`Đưa ${labelOf(m)} lên trước`" @click="move(i, -1)"><AppIcon name="arrowUp" :size="14" /></button>
          <button type="button" :disabled="saving || i === pins.length - 1" :aria-label="`Đưa ${labelOf(m)} ra sau`" @click="move(i, 1)"><AppIcon name="arrowDown" :size="14" /></button>
        </li>
      </ol>
    </section>
  </StateView>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { portalApi } from '@/api/portal';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';

const emit = defineEmits(['pinned']);
const toast = useToastStore();
const groups = ref([]);
const pins = ref([]);
const max = ref(8);
const loading = ref(true);
const saving = ref(false);
const error = ref('');
const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : 'ready'));

const all = computed(() => groups.value.flatMap((g) => g.apps));
const isPinned = (a) => pins.value.includes(a.module);
const labelOf = (m) => all.value.find((a) => a.module === m)?.label || m;

function publish() {
  emit('pinned', pins.value.map((m) => all.value.find((a) => a.module === m)).filter(Boolean));
}

async function save(next) {
  saving.value = true;
  try {
    const res = await portalApi.savePrefs({ pinned: next });
    pins.value = res?.pinned || [];
    publish();
  } catch (e) {
    toast.push(e.message || 'Không lưu được lối tắt.', 'danger');
  } finally {
    saving.value = false;
  }
}

const toggle = (a) => save(isPinned(a) ? pins.value.filter((m) => m !== a.module) : [...pins.value, a.module]);
function move(i, d) {
  const next = [...pins.value];
  [next[i], next[i + d]] = [next[i + d], next[i]];
  save(next);
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await portalApi.apps();
    groups.value = res?.groups || [];
    pins.value = (res?.pinned || []).map((a) => a.module);
    max.value = res?.max_pins || 8;
  } catch (e) {
    error.value = e.message || 'Không tải được kho ứng dụng.';
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.ap-hint { margin: 0 0 12px; font-size: 13px; color: var(--ink-faint); }
.ap-group { margin-bottom: 18px; }
.ap-group h3 { font-size: 14px; margin-bottom: 8px; }
.ap-grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; }
.ap-cell { display: flex; align-items: stretch; border: 1px solid var(--border); border-radius: var(--r); background: var(--surface); overflow: hidden; }
.ap-app { flex: 1; min-width: 0; display: flex; align-items: center; gap: 9px; min-height: 56px; padding: 8px 12px; font-size: 13px; font-weight: 600; }
.ap-app:hover { background: var(--accent-soft); color: var(--accent-strong); }
.ap-pin { width: 44px; border: none; border-left: 1px solid var(--border); background: transparent; color: var(--ink-faint); display: grid; place-items: center; }
.ap-pin.on { color: var(--warn); background: var(--warn-soft); }
.ap-pin:disabled { opacity: 0.4; }
.ap-order { margin: 0; padding-left: 20px; max-width: 360px; }
.ap-order li { display: list-item; margin-bottom: 4px; font-size: 13px; }
.ap-order span { display: inline-block; min-width: 180px; }
.ap-order button { min-width: 32px; min-height: 32px; border: 1px solid var(--border); background: var(--surface); border-radius: var(--r-xs); margin-left: 4px; }
</style>
