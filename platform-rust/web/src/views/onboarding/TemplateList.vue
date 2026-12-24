<template>
  <div>
    <FilterBar v-model="search" placeholder="Tìm mẫu quy trình...">
      <NSelect v-model:value="kind" :options="[{ value: '', label: 'Mọi loại' }, ...toOptions(meta.kinds)]" class="ob-sel" aria-label="Loại quy trình" @update:value="load" />
      <template v-if="manage">
        <BaseButton variant="secondary" size="sm" @click="cfgOpen = true"><AppIcon name="settings" :size="14" /><span>Cấu hình</span></BaseButton>
        <BaseButton variant="secondary" size="sm" @click="runOpen = true"><AppIcon name="bell" :size="14" /><span>Nhắc hết thử việc</span></BaseButton>
        <BaseButton size="sm" @click="formOpen = true"><AppIcon name="plus" :size="14" /><span>Thêm mẫu</span></BaseButton>
      </template>
    </FilterBar>

    <StateView :state="state" icon="list" title="" :message="error" @retry="load">
      <DataTable :columns="columns" :rows="filtered" :scroll-x="manage ? 820 : 640" @row-click="(r) => emit('open', r.id)">
        <template #cell-name="{ row }">
          <div><b>{{ row.name }}</b><div v-if="row.description" class="faint">{{ row.description }}</div></div>
        </template>
        <template #cell-kind="{ row }">{{ meta.kinds?.[row.kind] || row.kind }}</template>
        <template #cell-active="{ row }">
          <StatusChip :tone="row.active ? 'done' : 'todo'">{{ row.active ? 'Đang áp dụng' : 'Tạm ngừng' }}</StatusChip>
        </template>
        <template #cell-_actions="{ row }">
          <BaseButton variant="ghost" size="sm" :loading="copying === row.id" @click="copy(row)"><AppIcon name="copy" :size="14" /><span>Sao chép</span></BaseButton>
          <BaseButton variant="ghost" size="sm" @click="toDelete = row"><AppIcon name="trash" :size="14" /><span>Xóa</span></BaseButton>
        </template>
      </DataTable>
    </StateView>

    <TemplateFormModal :open="formOpen" :meta="meta" @close="formOpen = false" @saved="(id) => { formOpen = false; emit('open', id); }" />
    <SettingsModal :open="cfgOpen" @close="cfgOpen = false" />
    <ConfirmModal
      :open="!!toDelete"
      title="Xóa mẫu quy trình"
      :message="toDelete ? `Xóa mẫu “${toDelete.name}”? Quy trình đã khởi tạo theo mẫu không bị ảnh hưởng.` : ''"
      ok-text="Xóa"
      danger
      :loading="busy"
      @close="toDelete = null"
      @confirm="remove"
    />
    <ConfirmModal
      :open="runOpen"
      title="Chạy nhắc hết thử việc"
      message="Gửi thông báo cho các quy trình hội nhập sắp hết thử việc. Mỗi hạn chỉ nhắc một lần."
      ok-text="Gửi nhắc"
      :loading="busy"
      @close="runOpen = false"
      @confirm="runReminders"
    />
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NSelect } from 'naive-ui';
import { onboardingApi } from '@/api/onboarding';
import { useToastStore } from '@/stores/toast';
import { normText } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import SettingsModal from './SettingsModal.vue';
import TemplateFormModal from './TemplateFormModal.vue';
import { errorState, toOptions } from './onboardingShared';

const props = defineProps({ meta: { type: Object, required: true } });
const emit = defineEmits(['open']);
const toast = useToastStore();

const manage = computed(() => !!props.meta.perms?.manage);
const rows = ref([]);
const search = ref('');
const kind = ref('');
const loading = ref(true);
const error = ref('');
const failState = ref('error');
const formOpen = ref(false);
const cfgOpen = ref(false);
const runOpen = ref(false);
const toDelete = ref(null);
const copying = ref(null);
const busy = ref(false);
let seq = 0;

const filtered = computed(() => {
  const q = normText(search.value.trim());
  return q ? rows.value.filter((r) => normText(`${r.name} ${r.description || ''}`).includes(q)) : rows.value;
});
const state = computed(() => (loading.value ? 'loading' : error.value ? failState.value : filtered.value.length ? 'ready' : 'empty'));
const columns = computed(() => [
  { key: 'name', label: 'Mẫu quy trình', minWidth: 240 },
  { key: 'kind', label: 'Loại', width: 140 },
  { key: 'item_count', label: 'Đầu mục', width: 95, align: 'right' },
  { key: 'used_count', label: 'Đã dùng', width: 95, align: 'right' },
  { key: 'active', label: 'Tình trạng', width: 135 },
  ...(manage.value ? [{ key: '_actions', label: '', width: 200 }] : [])
]);

async function load() {
  const my = ++seq;
  loading.value = true;
  error.value = '';
  try {
    const r = await onboardingApi.templates({ all: manage.value ? 1 : '', kind: kind.value });
    if (my === seq) rows.value = Array.isArray(r) ? r : [];
  } catch (e) {
    if (my === seq) { error.value = e.message; failState.value = errorState(e); }
  } finally {
    if (my === seq) loading.value = false;
  }
}
async function copy(row) {
  copying.value = row.id;
  try {
    const r = await onboardingApi.copyTemplate(row.id);
    toast.push('Đã sao chép (đang tạm ngừng)', 'ok');
    emit('open', r.id);
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    copying.value = null;
  }
}
async function remove() {
  busy.value = true;
  try {
    await onboardingApi.deleteTemplate(toDelete.value.id);
    toast.push('Đã xóa mẫu', 'ok');
    toDelete.value = null;
    await load();
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
async function runReminders() {
  busy.value = true;
  try {
    const r = await onboardingApi.runProbation();
    toast.push(`Đã nhắc ${r?.sent ?? 0} quy trình`, 'ok');
    runOpen.value = false;
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
onMounted(load);
</script>

<style scoped>
.ob-sel { width: 200px; }
</style>
