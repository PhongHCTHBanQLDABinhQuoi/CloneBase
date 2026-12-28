<template>
  <div>
    <PageHeader title="Hội nhập – nghỉ việc" subtitle="Quy trình tiếp nhận nhân sự mới và thủ tục nghỉ việc, chuyển công tác">
      <template #actions>
        <BaseButton v-if="meta?.perms?.manage" variant="secondary" @click="importOpen = true">Nhập Excel</BaseButton>
        <BaseButton v-if="meta?.perms?.manage" @click="startOpen = true">
          <AppIcon name="plus" :size="15" /><span>Khởi tạo quy trình</span>
        </BaseButton>
      </template>
    </PageHeader>

    <StateView :state="meta ? 'ready' : metaError ? metaState : 'loading'" :message="metaError" @retry="loadMeta">
      <template v-if="meta">
        <SubNav v-if="navTabs.length > 1" :model-value="tab" :tabs="navTabs" aria-label="Phân mục hội nhập" @update:model-value="switchTab" />

        <StateView v-if="tab === 'templates' && !meta.perms?.manage" state="forbidden" message="Bạn không có quyền quản lý mẫu quy trình." />
        <template v-else-if="tab === 'templates'">
          <TemplateDetail v-if="id" :meta="meta" :template-id="id" @back="back" />
          <TemplateList v-else :meta="meta" @open="open" />
        </template>
        <template v-else>
          <ProcessDetail v-if="id" :meta="meta" :process-id="id" @back="back" />
          <ProcessList v-else :key="listKey" :meta="meta" @open="open" />
        </template>

        <OnboardingImportModal :open="importOpen" @close="importOpen = false" @done="listKey++" />
        <StartModal :open="startOpen" :meta="meta" @close="startOpen = false" @created="onCreated" />
      </template>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { onboardingApi } from '@/api/onboarding';
import { useUrlQuery } from '@/composables/useUrlQuery';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import ProcessDetail from './onboarding/ProcessDetail.vue';
import ProcessList from './onboarding/ProcessList.vue';
import StartModal from './onboarding/StartModal.vue';
import OnboardingImportModal from './onboarding/OnboardingImportModal.vue';
const importOpen = ref(false);
const listKey = ref(0);
import TemplateDetail from './onboarding/TemplateDetail.vue';
import TemplateList from './onboarding/TemplateList.vue';
import { errorState } from './onboarding/onboardingShared';

const TABS = [
  { key: 'processes', label: 'Quy trình' },
  { key: 'templates', label: 'Mẫu quy trình' }
];
const navTabs = computed(() => (meta.value?.perms?.manage ? TABS : [TABS[0]]));

const { setQuery, getParam } = useUrlQuery();
const tab = computed(() => (getParam('tab') === 'templates' ? 'templates' : 'processes'));
const id = computed(() => (/^\d+$/.test(getParam('id')) ? getParam('id') : ''));

const meta = ref(null);
const metaError = ref('');
const metaState = ref('error');
const startOpen = ref(false);

async function loadMeta() {
  metaError.value = '';
  try {
    meta.value = await onboardingApi.meta();
    if (getParam('new') === '1') {
      setQuery({ new: null });
      if (meta.value?.perms?.manage) startOpen.value = true;
    }
  } catch (e) {
    metaError.value = e.message;
    metaState.value = errorState(e);
  }
}
function switchTab(next) { setQuery({ tab: next === 'templates' ? next : null, id: null }, { replace: false }); }
function open(nextId) { setQuery({ id: nextId }, { replace: false }); }
function back() { setQuery({ id: null }, { replace: false }); }
function onCreated(newId) {
  startOpen.value = false;
  setQuery({ tab: null, id: newId }, { replace: false });
}

onMounted(loadMeta);
</script>
