<template>
  <DocsShell :meta="meta" :active-tab="tab" @select-tab="switchTab" @meta-changed="loadMeta">
    <StateView :state="viewState" :message="errorMsg" @retry="loadMeta">
      <DocsIncomingTab v-if="tab === 'incoming'" :meta="meta" />
      <DocsOutgoingTab v-else-if="tab === 'outgoing'" :meta="meta" />
      <DocsInternalTab v-else-if="tab === 'internal'" :meta="meta" />
      <DocsArchiveTab v-else-if="tab === 'archive'" :meta="meta" />
      <DocsRegistersTab v-else-if="tab === 'registers'" :meta="meta" />
      <DocsStatsTab v-else-if="tab === 'stats'" :meta="meta" />
      <DocsNumbersTab v-else-if="tab === 'numbers'" :meta="meta" />
      <DocsSetupTab v-else-if="tab === 'setup'" :meta="meta" />
    </StateView>
  </DocsShell>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { docsApi } from '@/api/docs';
import { useDirectoryStore } from '@/stores/directory';
import { useUrlQuery } from '@/composables/useUrlQuery';
import StateView from '@/components/shared/StateView.vue';
import DocsShell from './docs/DocsShell.vue';
import DocsIncomingTab from './docs/DocsIncomingTab.vue';
import DocsOutgoingTab from './docs/DocsOutgoingTab.vue';
import DocsInternalTab from './docs/DocsInternalTab.vue';
import DocsArchiveTab from './docs/DocsArchiveTab.vue';
import DocsRegistersTab from './docs/DocsRegistersTab.vue';
import DocsStatsTab from './docs/DocsStatsTab.vue';
import DocsNumbersTab from './docs/DocsNumbersTab.vue';
import DocsSetupTab from './docs/DocsSetupTab.vue';

const dir = useDirectoryStore();
const { setQuery, getParam } = useUrlQuery();

const meta = ref(null);
const loading = ref(true);
const errorMsg = ref('');

const VALID_TABS = ['incoming', 'outgoing', 'internal', 'archive', 'registers', 'stats', 'numbers', 'setup'];
const tab = computed(() => {
  const t = getParam('tab', 'incoming');
  return VALID_TABS.includes(t) ? t : 'incoming';
});
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : 'ready'));

function switchTab(next) {
  setQuery({ tab: next === 'incoming' ? '' : next });
}

async function loadMeta() {
  loading.value = true;
  errorMsg.value = '';
  try {
    await dir.load();
    meta.value = await docsApi.meta();
  } catch (e) {
    errorMsg.value = e.message || 'Không tải được cấu hình phân hệ Văn thư.';
  } finally {
    loading.value = false;
  }
}

onMounted(loadMeta);
</script>
