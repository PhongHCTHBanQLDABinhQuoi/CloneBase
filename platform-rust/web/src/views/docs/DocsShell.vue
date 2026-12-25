<template>
  
    <PageHeader title="Văn bản – Văn thư" subtitle="Quản lý văn bản đến, đi, nội bộ, kho lưu trữ và sổ văn bản chuẩn NĐ 30">
      <template #actions>
        <BaseButton v-if="meta?.perms?.manage || meta?.perms?.issue" variant="secondary" @click="router.push('/docs/import')">
          <AppIcon name="upload" :size="14" />
          <span>Nhập Excel</span>
        </BaseButton>
        <BaseButton v-if="meta?.perms?.settings" variant="ghost" aria-label="Cấu hình ký hiệu" title="Cấu hình ký hiệu" @click="openSettings">
          <AppIcon name="settings" :size="16" />
        </BaseButton>
        <slot name="actions" />
      </template>
    </PageHeader>

    <div class="ds-tabs" role="tablist">
      <button
        v-for="t in visibleTabs"
        :key="t.key"
        type="button"
        role="tab"
        :aria-selected="activeTab === t.key"
        :class="['ds-tab', { active: activeTab === t.key }]"
        @click="$emit('select-tab', t.key)"
      >
        {{ t.label }}
      </button>
    </div>

    <slot />

    <BaseModal :open="settingsOpen" title="Cấu hình ký hiệu & dãy số" width="480px" @close="settingsOpen = false">
      <div class="field-group"><label>Mã cơ quan</label><NInput v-model:value="sForm.orgCode" /></div>
      <div class="field-group"><label>Mã phòng ký TL.</label><NInput v-model:value="sForm.tlDeptCode" /></div>
      <div class="field-group"><label>Hạn xử lý mặc định (ngày)</label><NInputNumber v-model:value="sForm.dueDays" :min="1" :max="60" style="width: 100%" /></div>
      <div class="field-group"><label>Loại văn bản đánh số theo dãy riêng</label><NSelect v-model:value="sForm.separateSeries" multiple filterable :options="(meta?.types || []).filter((t) => t.scope !== 'in').map((t) => ({ value: t.code, label: t.name }))" /></div>
      <NCheckbox v-model:checked="sForm.secretSeries">Dãy số riêng cho văn bản mật</NCheckbox>
      <template #footer>
        <BaseButton variant="ghost" @click="settingsOpen = false">Hủy</BaseButton>
        <BaseButton variant="primary" :loading="savingSettings" @click="saveSettings">Lưu cấu hình</BaseButton>
      </template>
    </BaseModal>
  
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';

const props = defineProps({
  meta: { type: Object, default: null },
  activeTab: { type: String, default: 'incoming' }
});

const emit = defineEmits(['select-tab', 'meta-changed']);
const router = useRouter();
const toast = useToastStore();

const settingsOpen = ref(false);
const savingSettings = ref(false);
const sForm = reactive({ orgCode: '', tlDeptCode: '', dueDays: 7, secretSeries: false, separateSeries: [] });

const visibleTabs = computed(() => {
  const p = props.meta?.perms || {};
  const list = [
    { key: 'incoming', label: 'Văn bản đến' },
    { key: 'outgoing', label: 'Văn bản đi' },
    { key: 'internal', label: 'Văn bản nội bộ' },
    { key: 'archive', label: 'Kho lưu trữ' }
  ];
  if (p.manage || p.issue || p.viewAll) {
    list.push({ key: 'registers', label: 'Sổ văn bản' });
    list.push({ key: 'stats', label: 'Thống kê' });
  }
  list.push({ key: 'numbers', label: 'Cấp số' });
  if (p.setup) list.push({ key: 'setup', label: 'Thiết lập' });
  return list;
});

async function openSettings() {
  try {
    const s = await docsApi.settings();
    Object.assign(sForm, { orgCode: s?.orgCode || '', tlDeptCode: s?.tlDeptCode || '', dueDays: Number(s?.dueDays) || 7, secretSeries: Boolean(s?.secretSeries), separateSeries: [...(s?.separateSeries || [])] });
    settingsOpen.value = true;
  } catch (e) { toast.push(e.message, 'error'); }
}

async function saveSettings() {
  savingSettings.value = true;
  try {
    await docsApi.saveSettings({ ...sForm });
    settingsOpen.value = false;
    toast.push('Đã lưu cấu hình.', 'success');
    emit('meta-changed');
  } catch (e) { toast.push(e.message, 'error'); }
  finally { savingSettings.value = false; }
}
</script>

<style scoped>
.ds-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; border-bottom: 1px solid var(--border); padding-bottom: 10px; }
.ds-tab { padding: 6px 13px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 13px; font-weight: 600; }
.ds-tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
</style>
