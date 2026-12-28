<template>
  <div>
    <PageHeader title="Quy trình" subtitle="Phiếu xử lý nhiều bước, hạn bước, biểu mẫu, chuyển tiếp và báo cáo">
      <template #actions>
        <BaseButton variant="secondary" size="sm" @click="reload"><AppIcon name="refresh" :size="15" /><span>Tải lại</span></BaseButton>
        <BaseButton @click="openCreate(null)"><AppIcon name="plus" :size="15" /><span>Khởi tạo phiếu</span></BaseButton>
      </template>
    </PageHeader>

    <SubNav :model-value="tab" :tabs="TABS" aria-label="Phân mục quy trình" @update:model-value="goTab" />

    <div class="wv-body">
      <WfJobsTab v-if="tab === 'jobs'" :key="jobsTemplate || 0" :templates="templates" :meta="meta" :version="version" :initial-template="jobsTemplate" @open="openJob" @changed="bump" />
      <WfBoardTab v-else-if="tab === 'board'" :templates="templates" :version="version" @open="openJob" @changed="bump" />
      <WfTemplatesTab v-else-if="tab === 'templates'" :templates="templates" :meta="meta" :loading="loading" :error="error" @reload="loadBase" @create="openCreate" @jobs="showJobs" @board="showBoard" @report="(id) => showFor('report', id)" @handlers="(id) => showFor('handlers', id)" />
      <WfReportTab v-else-if="tab === 'report'" :templates="templates" />
      <WfHandlersTab v-else-if="tab === 'handlers'" :templates="templates" @open-handler="showHandler" />
    </div>

    <WfJobDrawer :job-id="jobId" :meta="meta" :version="drawerVersion" @close="openJob(null)" @open="openJob" @changed="bump" @edit="openEdit" />
    <WfJobFormModal :open="formOpen" :templates="templates" :job="editJob" :template-id="formTemplate" @close="formOpen = false" @saved="onSaved" />
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { workflowApi } from '@/api/workflow';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SubNav from '@/components/ui/SubNav.vue';
import WfJobsTab from './workflow/WfJobsTab.vue';
import WfBoardTab from './workflow/WfBoardTab.vue';
import WfTemplatesTab from './workflow/WfTemplatesTab.vue';
import WfReportTab from './workflow/WfReportTab.vue';
import WfHandlersTab from './workflow/WfHandlersTab.vue';
import WfJobDrawer from './workflow/WfJobDrawer.vue';
import WfJobFormModal from './workflow/WfJobFormModal.vue';

const TABS = [
  { key: 'jobs', label: 'Phiếu' },
  { key: 'board', label: 'Bảng theo bước' },
  { key: 'templates', label: 'Quy trình' },
  { key: 'report', label: 'Báo cáo quy trình' },
  { key: 'handlers', label: 'Người xử lý' }
];
const dir = useDirectoryStore();
const toast = useToastStore();
const { getParam, setQuery } = useUrlQuery();

// Địa chỉ là nguồn duy nhất của tab và phiếu đang mở.
const tab = computed(() => (TABS.some((t) => t.key === getParam('tab')) ? getParam('tab') : 'jobs'));
const meta = ref({});
const templates = ref([]);
const loading = ref(true);
const error = ref('');
const version = ref(0);
const drawerVersion = ref(0);
const jobId = computed(() => Number(getParam('job')) || null);
const jobsTemplate = ref(null);
const formOpen = ref(false);
const editJob = ref(null);
const formTemplate = ref(null);

async function loadBase() {
  loading.value = true;
  error.value = '';
  try {
    meta.value = await workflowApi.meta();
    // all=1 (kèm quy trình đã ngừng) chỉ có tác dụng với người được thiết kế quy trình.
    templates.value = await workflowApi.templates(meta.value.canManageTemplates ? { all: 1 } : {});
  } catch (e) {
    error.value = e.message;
    toast.push(e.message, 'danger');
  } finally {
    loading.value = false;
  }
}
function bump() { version.value += 1; }
function reload() { loadBase(); bump(); drawerVersion.value += 1; }
function openJob(id) {
  setQuery({ job: id || '', print: '' });
}
function openCreate(templateId) {
  editJob.value = null;
  formTemplate.value = templateId || null;
  formOpen.value = true;
}
function openEdit(job) {
  editJob.value = job;
  formOpen.value = true;
}
function onSaved(id) {
  formOpen.value = false;
  bump();
  if (editJob.value) drawerVersion.value += 1;
  else openJob(id);
}
/** Tham số riêng của từng màn, bỏ khi chuyển màn. */
const CLEAR = { tpl: '', wt: '', design: '', import: '', assignee_id: '', scope: '', status: '' };
function goTab(key) {
  jobsTemplate.value = null;
  setQuery({ ...CLEAR, tab: key === 'jobs' ? '' : key });
}
function showJobs(templateId) {
  jobsTemplate.value = templateId;
  setQuery({ ...CLEAR, tab: '' });
}
const showFor = (key, templateId) => setQuery({ ...CLEAR, tab: key, tpl: templateId });
const showBoard = (templateId) => showFor('board', templateId);
/** Bấm một dòng ở "Người xử lý": xem các phiếu người đó đang giữ (trong phạm vi được xem). */
function showHandler({ userId, templateId }) {
  jobsTemplate.value = templateId || null;
  setQuery({ ...CLEAR, tab: '', assignee_id: userId, scope: 'visible' });
}

onMounted(() => {
  dir.load();
  loadBase();
});
</script>

<style scoped>
.wv-body { margin-top: 14px; }
</style>
