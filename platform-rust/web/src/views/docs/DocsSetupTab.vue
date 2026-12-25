<template>
  <div>
    <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 14px">
      <button v-for="t in subTabs" :key="t.key" type="button" :class="['dsu-chip', { active: sub === t.key }]" @click="sub = t.key; load()">{{ t.label }}</button>
    </div>

    <div v-if="sub === 'tags'" class="dsu-card">
      <div style="display: flex; gap: 8px; margin-bottom: 12px">
        <NInput v-model:value="newTag" placeholder="Tên nhãn mới..." style="flex: 1" />
        <BaseButton variant="primary" :disabled="!newTag.trim()" @click="addTag">Thêm nhãn</BaseButton>
      </div>
      <div v-for="t in tags" :key="t.id" class="dsu-row">
        <span class="dsu-pill" :style="labelColorStyle(t.color)">{{ t.name }}</span>
        <BaseButton variant="ghost" size="sm" @click="delTag(t.id)">Xóa</BaseButton>
      </div>
    </div>

    <div v-else-if="sub === 'contacts'" class="dsu-card">
      <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px">
        <NInput v-model:value="newContact.name" placeholder="Tên cơ quan..." style="flex: 1" />
        <NInput v-model:value="newContact.email" placeholder="Email..." style="flex: 1" />
        <BaseButton variant="primary" :disabled="!newContact.name.trim()" @click="addContact">Thêm</BaseButton>
      </div>
      <DataTable :columns="contactCols" :rows="contacts" :clickable="false">
        <template #cell-_actions="{ row }"><BaseButton variant="ghost" size="sm" @click="delContact(row.id)">Xóa</BaseButton></template>
      </DataTable>
    </div>

    <div v-else-if="sub === 'sends'" class="dsu-card">
      <div style="margin-bottom: 10px"><BaseButton variant="secondary" size="sm" @click="exportSends">Xuất nhật ký CSV</BaseButton></div>
      <DataTable :columns="sendCols" :rows="sends" :clickable="false" />
    </div>

    <div v-else class="dsu-card">
      <p class="faint" style="margin-top: 0">Quản lý mẫu in Word của văn thư.</p>
      <div v-for="pt in templates" :key="pt.key || pt.id" class="dsu-row">
        <b>{{ pt.label || pt.name || pt.key }}</b>
        <BaseButton variant="ghost" size="sm" @click="resetTpl(pt.key)">Về mặc định</BaseButton>
      </div>
    </div>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue';
import { NInput } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { labelColorStyle } from '@/utils/status';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';

const toast = useToastStore();
const sub = ref('tags');
const subTabs = [
  { key: 'tags', label: 'Nhãn văn bản' },
  { key: 'contacts', label: 'Danh bạ cơ quan' },
  { key: 'templates', label: 'Mẫu in Word' },
  { key: 'sends', label: 'Nhật ký gửi thư' }
];
const tags = ref([]);
const newTag = ref('');
const contacts = ref([]);
const newContact = reactive({ name: '', email: '' });
const sends = ref([]);
const templates = ref([]);

const contactCols = [
  { key: 'name', label: 'Cơ quan', minWidth: 180 },
  { key: 'email', label: 'Email', width: 200 },
  { key: 'phone', label: 'Điện thoại', width: 130 },
  { key: '_actions', label: '', width: 80, sortable: false }
];
const sendCols = [
  { key: 'created_at', label: 'Thời điểm', width: 150 },
  { key: 'recipient_email', label: 'Nơi nhận', minWidth: 180 },
  { key: 'status', label: 'Trạng thái', width: 120 }
];

async function load() {
  if (sub.value === 'tags') tags.value = await docsApi.tags().catch(() => []);
  else if (sub.value === 'contacts') contacts.value = await docsApi.contacts('').catch(() => []);
  else if (sub.value === 'sends') sends.value = (await docsApi.sends({}).catch(() => []))?.items || [];
  else templates.value = await docsApi.printTemplates().catch(() => []);
}
async function addTag() { try { await docsApi.createTag({ name: newTag.value.trim(), color: 'blue' }); newTag.value = ''; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function delTag(id) { try { await docsApi.deleteTag(id); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function addContact() { try { await docsApi.createContact({ ...newContact }); newContact.name = ''; newContact.email = ''; load(); } catch (e) { toast.push(e.message, 'error'); } }
async function delContact(id) { try { await docsApi.deleteContact(id); load(); } catch (e) { toast.push(e.message, 'error'); } }
async function exportSends() { try { await docsApi.sendsExport({}); } catch (e) { toast.push(e.message, 'error'); } }
async function resetTpl(k) { try { await docsApi.resetPrintTemplate(k); load(); } catch (e) { toast.push(e.message, 'error'); } }
onMounted(load);
</script>

<style scoped>
.dsu-chip { padding: 5px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 12.5px; font-weight: 600; }
.dsu-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
.dsu-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
.dsu-row { display: flex; justify-content: space-between; align-items: center; padding: 7px 9px; border-radius: var(--r-sm); background: var(--surface-2); margin-bottom: 6px; }
.dsu-pill { padding: 2px 9px; border-radius: var(--r-pill); border: 1px solid; font-size: 12.5px; font-weight: 600; }
</style>
