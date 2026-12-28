<template>
  <div>
    <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 14px">
      <button v-for="t in subTabs" :key="t.key" type="button" :class="['dsu-chip', { active: sub === t.key }]" @click="sub = t.key; load()">{{ t.label }}</button>
    </div>

    <div v-if="sub === 'tags'" class="dsu-card">
      <div class="dsu-form">
        <NInput v-model:value="tagForm.name" placeholder="Tên nhãn..." style="flex: 1; min-width: 160px" @keydown.enter="saveTag" />
        <NSelect v-model:value="tagForm.color" :options="COLORS" style="width: 130px" aria-label="Màu nhãn" />
        <NInputNumber v-model:value="tagForm.sort_order" :min="0" :max="9999" placeholder="Thứ tự" style="width: 110px" />
        <BaseButton variant="primary" :disabled="!tagForm.name.trim()" @click="saveTag">{{ tagForm.id ? 'Lưu nhãn' : 'Thêm nhãn' }}</BaseButton>
        <BaseButton v-if="tagForm.id" variant="ghost" @click="resetTag">Thôi sửa</BaseButton>
      </div>
      <div v-for="t in tags" :key="t.id" class="dsu-row">
        <span><span class="dsu-pill" :style="labelColorStyle(t.color)">{{ t.name }}</span> <span class="faint">thứ tự {{ t.sort_order || 0 }} · {{ t.count || 0 }} văn bản đang gắn</span></span>
        <span><BaseButton variant="ghost" size="sm" @click="editTag(t)">Sửa</BaseButton><BaseButton variant="ghost" size="sm" @click="removing = { type: 'tag', item: t }">Xóa</BaseButton></span>
      </div>
    </div>

    <div v-else-if="sub === 'fields'" class="dsu-card"><DocFieldsPanel /></div>

    <div v-else-if="sub === 'contacts'" class="dsu-card">
      <div class="dsu-form">
        <NInput v-model:value="contactQ" placeholder="Tìm tên, thư điện tử, nhóm..." clearable style="flex: 1; min-width: 200px" @update:value="load" />
        <BaseButton variant="primary" @click="openContact()">Thêm cơ quan</BaseButton>
      </div>
      <DataTable :columns="contactCols" :rows="contacts" :clickable="false">
        <template #cell-active="{ row }">{{ row.active ? 'Đang dùng' : 'Ngừng dùng' }}</template>
        <template #cell-_actions="{ row }"><BaseButton variant="ghost" size="sm" @click="openContact(row)">Sửa</BaseButton><BaseButton variant="ghost" size="sm" @click="removing = { type: 'contact', item: row }">Xóa</BaseButton></template>
      </DataTable>
    </div>

    <div v-else-if="sub === 'sends'" class="dsu-card">
      <div class="dsu-form">
        <NDatePicker v-model:formatted-value="sendRange.from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Từ ngày" />
        <NDatePicker v-model:formatted-value="sendRange.to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Đến ngày" />
        <BaseButton variant="primary" size="sm" @click="load">Lọc</BaseButton>
        <BaseButton variant="secondary" size="sm" @click="exportSends">Xuất nhật ký Excel</BaseButton>
      </div>
      <DataTable :columns="sendCols" :rows="sends" :clickable="false">
        <template #cell-sent_at="{ row }">{{ fmtDateTime(row.sent_at) }}</template>
        <template #cell-expires_at="{ row }">{{ fmtDateTime(row.expires_at) }}</template>
        <template #cell-state="{ row }">{{ SEND_STATE[row.state] || row.state }}</template>
      </DataTable>
    </div>

    <div v-else class="dsu-card">
      <p class="faint" style="margin-top: 0">Mẫu in Word của văn thư. Tải mẫu về, sửa bằng Word rồi tải lên lại; chỗ cần điền ghi theo tên biến.</p>
      <div v-for="pt in templates" :key="pt.key" class="dsu-tpl">
        <div class="dsu-tpl-head">
          <div><b>{{ pt.name }}</b><div class="faint">{{ pt.scope }} · {{ pt.custom ? `đang dùng mẫu riêng “${pt.custom.name}”` : 'đang dùng mẫu mặc định' }}</div></div>
          <div class="dsu-form" style="margin: 0">
            <BaseButton variant="ghost" size="sm" @click="download(docsApi.printDefault, pt.key)">Mẫu mặc định</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="download(docsApi.printCurrent, pt.key)">Mẫu đang dùng</BaseButton>
            <label class="dsu-up">Tải lên mẫu riêng<input type="file" accept=".docx" @change="uploadTpl(pt, $event)" /></label>
            <BaseButton v-if="pt.custom" variant="ghost" size="sm" @click="resetTpl(pt.key)">Về mặc định</BaseButton>
          </div>
        </div>
        <details><summary>Danh sách biến ({{ pt.vars?.length || 0 }})</summary><p class="mono dsu-vars">{{ varList(pt.vars) }}</p></details>
      </div>
    </div>

    <BaseModal :open="!!contactForm" :title="contactForm?.id ? 'Sửa cơ quan nhận' : 'Thêm cơ quan nhận'" width="520px" @close="contactForm = null">
      <template v-if="contactForm">
        <div class="field-group"><label>Tên cơ quan, tổ chức *</label><NInput v-model:value="contactForm.name" /></div>
        <div class="field-row">
          <div class="field-group"><label>Thư điện tử</label><NInput v-model:value="contactForm.email" /></div>
          <div class="field-group"><label>Điện thoại</label><NInput v-model:value="contactForm.phone" /></div>
        </div>
        <div class="field-group"><label>Nhóm</label><NInput v-model:value="contactForm.group_name" /></div>
        <div class="field-group"><label>Địa chỉ</label><NInput v-model:value="contactForm.address" /></div>
        <div class="field-group"><label>Ghi chú</label><NInput v-model:value="contactForm.note" type="textarea" :rows="2" /></div>
        <NCheckbox v-model:checked="contactForm.active">Đang dùng</NCheckbox>
      </template>
      <template #footer><BaseButton variant="ghost" @click="contactForm = null">Hủy</BaseButton><BaseButton variant="primary" :disabled="!contactForm?.name?.trim()" @click="saveContact">Lưu</BaseButton></template>
    </BaseModal>
    <ConfirmModal :open="!!removing" :title="removing?.type === 'tag' ? 'Xóa nhãn' : 'Xóa cơ quan nhận'" :message="`Xóa “${removing?.item?.name || ''}”?`" ok-text="Xóa" danger @close="removing = null" @confirm="doRemove" />
  </div>
</template>

<script setup>
import { onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { NCheckbox, NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import BaseModal from '@/components/ui/BaseModal.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { labelColorStyle } from '@/utils/status';
import { fmtDateTime } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DocFieldsPanel from './DocFieldsPanel.vue';

const toast = useToastStore();
const route = useRoute();
const sub = ref('tags');
const subTabs = [
  { key: 'tags', label: 'Nhãn văn bản' },
  { key: 'fields', label: 'Trường bổ sung' },
  { key: 'contacts', label: 'Danh bạ cơ quan' },
  { key: 'templates', label: 'Mẫu in Word' },
  { key: 'sends', label: 'Nhật ký gửi thư' }
];
const tags = ref([]);
const COLORS = [['blue', 'Xanh dương'], ['green', 'Xanh lá'], ['orange', 'Cam'], ['red', 'Đỏ'], ['violet', 'Tím'], ['cyan', 'Xanh ngọc'], ['gray', 'Xám']].map(([value, label]) => ({ value, label }));
const tagForm = reactive({ id: null, name: '', color: 'blue', sort_order: null });
const contactQ = ref('');
const contactForm = ref(null);
const removing = ref(null);
const sendRange = reactive({ from: null, to: null });
const contacts = ref([]);
const sends = ref([]);
const templates = ref([]);

const contactCols = [
  { key: 'name', label: 'Cơ quan', minWidth: 180 },
  { key: 'email', label: 'Email', width: 200 },
  { key: 'phone', label: 'Điện thoại', width: 120 },
  { key: 'group_name', label: 'Nhóm', width: 120 },
  { key: 'address', label: 'Địa chỉ', width: 180 },
  { key: 'note', label: 'Ghi chú', width: 130 },
  { key: 'active', label: 'Trạng thái', width: 110 },
  { key: '_actions', label: '', width: 130, sortable: false }
];
const sendCols = [
  { key: 'sent_at', label: 'Thời điểm', width: 140 },
  { key: 'symbol', label: 'Số ký hiệu', width: 130 },
  { key: 'email', label: 'Nơi nhận', minWidth: 180 },
  { key: 'sent_by_name', label: 'Người gửi', width: 140 },
  { key: 'expires_at', label: 'Hạn liên kết', width: 140 },
  { key: 'download_count', label: 'Lượt tải', width: 80, align: 'right' },
  { key: 'state', label: 'Trạng thái', width: 130 }
];
const SEND_STATE = { queued: 'Đã xếp hàng gửi', sent: 'Đã gửi', downloaded: 'Đã tải', expired: 'Hết hạn', revoked: 'Đã thu hồi', failed: 'Gửi lỗi' };

async function load() {
  if (sub.value === 'tags') tags.value = await docsApi.tags().catch(() => []);
  else if (sub.value === 'fields') return;
  else if (sub.value === 'contacts') contacts.value = await docsApi.contacts(contactQ.value.trim()).catch(() => []);
  else if (sub.value === 'sends') sends.value = await docsApi.sends(range()).catch((e) => { toast.push(e.message, 'error'); return []; });
  else templates.value = await docsApi.printTemplates().catch(() => []);
}
// Biến trong mẫu Word ghi giữa hai cặp ngoặc nhọn.
const varList = (vars) => (vars || []).map((v) => '{'.repeat(2) + v + '}'.repeat(2)).join('   ');
const range = () => ({ ...(sendRange.from ? { from: sendRange.from } : {}), ...(sendRange.to ? { to: sendRange.to } : {}) });
const resetTag = () => Object.assign(tagForm, { id: null, name: '', color: 'blue', sort_order: null });
const editTag = (t) => Object.assign(tagForm, { id: t.id, name: t.name, color: t.color, sort_order: t.sort_order ?? null });
async function saveTag() {
  if (!tagForm.name.trim()) return;
  const body = { name: tagForm.name.trim(), color: tagForm.color, ...(tagForm.sort_order != null ? { sort_order: tagForm.sort_order } : {}) };
  try { if (tagForm.id) await docsApi.updateTag(tagForm.id, body); else await docsApi.createTag(body); resetTag(); load(); } catch (e) { toast.push(e.message, 'error'); }
}
function openContact(row) {
  contactForm.value = row
    ? { id: row.id, name: row.name || '', email: row.email || '', phone: row.phone || '', group_name: row.group_name || '', address: row.address || '', note: row.note || '', active: !!row.active }
    : { id: null, name: '', email: '', phone: '', group_name: '', address: '', note: '', active: true };
}
async function saveContact() {
  const { id, ...body } = contactForm.value;
  try { if (id) await docsApi.updateContact(id, body); else await docsApi.createContact(body); contactForm.value = null; load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function doRemove() {
  const { type, item } = removing.value;
  try { if (type === 'tag') await docsApi.deleteTag(item.id); else await docsApi.deleteContact(item.id); removing.value = null; load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function download(fn, key) { try { await fn(key); } catch (e) { toast.push(e.message, 'error'); } }
async function uploadTpl(pt, ev) {
  const file = ev.target.files?.[0];
  if (!file) return;
  try {
    const up = await api.upload([file]);
    const r = await docsApi.uploadPrintTemplate(pt.key, up?.[0]?.id);
    toast.push(r?.unknown?.length ? `Đã tải mẫu. Biến chưa có dữ liệu: ${r.unknown.join(', ')}` : 'Đã tải mẫu lên.', r?.unknown?.length ? 'warning' : 'success');
    load();
  } catch (e) { toast.push(e.message, 'error'); }
  ev.target.value = '';
}
async function exportSends() { try { await docsApi.sendsExport(range()); } catch (e) { toast.push(e.message, 'error'); } }
async function resetTpl(k) { try { await docsApi.resetPrintTemplate(k); load(); } catch (e) { toast.push(e.message, 'error'); } }
watch(() => route.query.sec, (sec) => {
  if (subTabs.some((t) => t.key === sec) && sub.value !== sec) { sub.value = sec; load(); }
}, { immediate: true });
onMounted(load);
</script>

<style scoped>
.dsu-form { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 12px; }
.dsu-tpl { padding: 9px 11px; border-radius: var(--r-sm); background: var(--surface-2); margin-bottom: 8px; }
.dsu-tpl-head { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; align-items: center; }
.dsu-up { display: inline-flex; flex-direction: column; font-size: 12px; gap: 2px; }
.dsu-vars { white-space: pre-wrap; font-size: 12px; }
.dsu-chip { padding: 5px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 12.5px; font-weight: 600; }
.dsu-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
.dsu-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
.dsu-row { display: flex; justify-content: space-between; align-items: center; padding: 7px 9px; border-radius: var(--r-sm); background: var(--surface-2); margin-bottom: 6px; }
.dsu-pill { padding: 2px 9px; border-radius: var(--r-pill); border: 1px solid; font-size: 12.5px; font-weight: 600; }
</style>
