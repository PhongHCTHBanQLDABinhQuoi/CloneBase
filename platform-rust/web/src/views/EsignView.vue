<template>
  <StateView :state="state" :message="errorMsg" @retry="loadMeta">
    <EsignRecordView v-if="docId && query.record === '1'" :key="`r${docId}`" :id="docId" @back="go({ id: docId })" />
    <EsignDetail
      v-else-if="docId"
      :key="docId"
      :id="docId"
      :meta="meta"
      @back="go({})"
      @open="(id) => go({ id })"
      @record="(id) => go({ id, record: '1' })"
      @verify="(code) => go({ tab: 'verify', code })"
      @replace="openReplace"
    />
    <template v-else>
      <PageHeader title="Ký điện tử nội bộ" subtitle="Trình ký tệp PDF: ký, ký nháy, xác nhận, lưu vết mã băm và xác minh">
        <template #actions>
          <BaseButton v-if="meta?.perms?.settings" variant="secondary" @click="settingsOpen = true"><AppIcon name="settings" :size="15" /><span>Thiết lập</span></BaseButton>
          <BaseButton @click="openCreate(null)"><AppIcon name="plus" :size="15" /><span>Trình ký</span></BaseButton>
        </template>
      </PageHeader>
      <SubNav :model-value="tab" :tabs="tabs" aria-label="Ký điện tử" @update:model-value="(k) => go(k === 'docs' ? {} : { tab: k })" />
      <div v-if="meta?.disclaimer" class="es-disclaimer">{{ meta.disclaimer }}</div>
      <div v-if="meta?.font && !meta.font.ok" class="es-warn" role="alert">{{ meta.font.warning }}</div>
      <div class="es-body">
        <EsignSignaturesTab v-if="tab === 'signatures'" />
        <EsignVerifyTab v-else-if="tab === 'verify'" :code="query.code || ''" @code="(code) => go({ tab: 'verify', code }, true)" @open="(id) => go({ id })" />
        <EsignReportTab v-else-if="tab === 'report'" :meta="meta" @open="(id) => go({ id })" />
        <EsignListTab v-else :query="query" :meta="meta" @query="patch" @open="(id) => go({ id })" />
      </div>
    </template>
    <EsignCreateModal :open="createOpen" :meta="meta" :preset="preset" @close="createOpen = false" @created="onCreated" />
    <EsignSettingsModal :open="settingsOpen" :meta="meta" @close="settingsOpen = false" @saved="onSettingsSaved" />
  </StateView>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { esignApi } from '@/api/esign';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import EsignListTab from './esign/EsignListTab.vue';
import EsignDetail from './esign/EsignDetail.vue';
import EsignRecordView from './esign/EsignRecordView.vue';
import EsignSignaturesTab from './esign/EsignSignaturesTab.vue';
import EsignVerifyTab from './esign/EsignVerifyTab.vue';
import EsignReportTab from './esign/EsignReportTab.vue';
import EsignCreateModal from './esign/EsignCreateModal.vue';
import EsignSettingsModal from './esign/EsignSettingsModal.vue';

const route = useRoute();
const router = useRouter();

const meta = ref(null);
const loading = ref(true);
const errorMsg = ref('');
const errorStatus = ref(0);
const createOpen = ref(false);
const preset = ref(null);
const settingsOpen = ref(false);

const query = computed(() => Object.fromEntries(Object.entries(route.query).map(([k, v]) => [k, Array.isArray(v) ? v[0] ?? '' : v ?? ''])));
const docId = computed(() => {
  const n = Number(query.value.id);
  return Number.isInteger(n) && n > 0 ? n : 0;
});
const tabs = computed(() => {
  const list = [
    { key: 'docs', label: 'Hồ sơ ký' },
    { key: 'signatures', label: 'Chữ ký của tôi' },
    { key: 'verify', label: 'Xác minh tài liệu' }
  ];
  if (meta.value?.perms?.report) list.push({ key: 'report', label: 'Báo cáo ký' });
  return list;
});
const tab = computed(() => (tabs.value.some((t) => t.key === query.value.tab) ? query.value.tab : 'docs'));
const state = computed(() => (loading.value ? 'loading' : errorMsg.value ? (errorStatus.value === 403 ? 'forbidden' : 'error') : 'ready'));

function go(next, replace = false) {
  const clean = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => [k, String(v)]));
  router[replace ? 'replace' : 'push']({ path: '/esign', query: clean });
}
function patch(p) {
  go({ ...query.value, ...p }, true);
}
function openCreate(p) {
  preset.value = p;
  createOpen.value = true;
}
function openReplace(d) {
  openCreate({
    title: d.title,
    replaces: { id: d.id, code: d.code },
    signers: d.signers.map((s) => ({ user_id: s.user_id, role: s.role }))
  });
}
function onCreated(r) {
  createOpen.value = false;
  go({ id: r.id });
}
async function loadMeta() {
  loading.value = true;
  errorMsg.value = '';
  try {
    meta.value = await esignApi.meta();
    consumeNew();
  } catch (e) {
    errorMsg.value = e.message;
    errorStatus.value = e.status;
  } finally {
    loading.value = false;
  }
}
async function onSettingsSaved() {
  settingsOpen.value = false;
  try { meta.value = await esignApi.meta(); } catch { /* giữ cấu hình đang hiển thị */ }
}
// Liên kết sâu ?new=1[&file_id=&title=&source_type=&source_id=] từ phân hệ khác.
function consumeNew() {
  const q = query.value;
  if (route.path !== '/esign' || q.new !== '1' || !meta.value) return;
  openCreate({ file_id: q.file_id, title: q.title, source_type: q.source_type, source_id: q.source_id });
  const { new: _n, file_id: _f, title: _t, ...rest } = q;
  delete rest.source_type;
  delete rest.source_id;
  go(rest, true);
}

watch(() => query.value.new, consumeNew);
onMounted(loadMeta);
</script>

<style scoped>
.es-body { margin-top: 14px; }
.es-warn { border: 1px solid var(--danger-border); background: var(--danger-soft); border-radius: var(--r-sm); padding: 9px 12px; margin-top: 10px; font-size: 13px; }
.es-disclaimer { border: 1px solid var(--border); border-left: 3px solid var(--info); background: var(--surface-2); border-radius: var(--r-sm); padding: 7px 12px; margin-top: 10px; font-size: 12.5px; color: var(--ink-soft); }
</style>
