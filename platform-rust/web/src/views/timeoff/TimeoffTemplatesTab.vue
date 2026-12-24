<template>
  <div class="ttpl-card">
    <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 12px">
      <h3 style="margin: 0; font-size: 15px; flex: 1">Mẫu in đơn Word</h3>
      <BaseButton variant="secondary" size="sm" @click="downloadSample">Tải mẫu gợi ý</BaseButton>
      <template v-if="isManage">
        <NInput v-model:value="newName" placeholder="Tên mẫu..." style="width: 180px" />
        <label class="ttpl-up"><AppIcon name="upload" :size="13" /><span>Tải .docx</span><input type="file" accept=".docx" hidden @change="uploadTpl" /></label>
      </template>
    </div>
    <DataTable :columns="cols" :rows="rows" :clickable="false">
      <template #cell-_actions="{ row }">
        <BaseButton v-if="isManage" variant="ghost" size="sm" @click="del(row.id)">Xóa</BaseButton>
      </template>
    </DataTable>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NInput } from 'naive-ui';
import { api } from '@/api/client';
import { timeoffApi } from '@/api/timeoff';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import DataTable from '@/components/ui/DataTable.vue';

const auth = useAuthStore();
const toast = useToastStore();
const isManage = computed(() => auth.hasPerm('timeoff.manage') || auth.user?.is_admin);
const rows = ref([]);
const newName = ref('');
const cols = [
  { key: 'name', label: 'Tên mẫu', minWidth: 200 },
  { key: 'description', label: 'Mô tả', minWidth: 180 },
  { key: '_actions', label: '', width: 80, sortable: false }
];

async function load() { rows.value = await timeoffApi.templates(1).catch(() => []); }
async function downloadSample() { try { await timeoffApi.downloadSample(); } catch (e) { toast.push(e.message, 'error'); } }
async function uploadTpl(e) {
  const f = e.target.files?.[0]; e.target.value = '';
  if (!f) return;
  try {
    const up = await api.upload([f]);
    const fileId = up?.[0]?.id;
    if (!fileId) return;
    const r = await timeoffApi.createTemplate({ name: newName.value.trim() || f.name.replace(/\.docx$/i, ''), file_id: fileId });
    newName.value = '';
    if (r?.unknown?.length) toast.push(`Biến chưa hỗ trợ: ${r.unknown.join(', ')}`, 'warning');
    load();
  } catch (err) { toast.push(err.message, 'error'); }
}
async function del(id) { try { await timeoffApi.deleteTemplate(id); load(); } catch (e) { toast.push(e.message, 'error'); } }
onMounted(load);
</script>

<style scoped>
.ttpl-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
.ttpl-up { display: inline-flex; align-items: center; gap: 5px; padding: 5px 11px; border-radius: var(--r-sm); border: 1px solid var(--border); background: var(--surface-2); font-size: 12.5px; font-weight: 600; cursor: pointer; }
</style>
