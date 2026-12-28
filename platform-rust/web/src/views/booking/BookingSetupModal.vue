<template>
  <BaseModal :open="open" title="Thiết lập đặt chỗ" width="760px" @close="$emit('close')">
    <SubNav v-model="tab" :tabs="TABS" aria-label="Phần thiết lập" />

    <template v-if="tab === 'groups'">
      <p class="faint">Người quản lý nhóm được duyệt lượt đặt của mọi tài nguyên trong nhóm. Mỗi tài nguyên thuộc một nhóm.</p>
      <ul class="bs-list">
        <li v-for="g in groups" :key="g.id">
          <span><b>{{ g.name }}</b> <span class="faint">· {{ g.manager_name || 'chưa có người quản lý' }} · {{ g.resources.length }} tài nguyên</span></span>
          <span class="bs-acts">
            <BaseButton variant="secondary" size="sm" @click="editGroup(g)">Sửa</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="remove(() => bookingApi.deleteGroup(g.id), `nhóm ${g.name}`)">Xóa</BaseButton>
          </span>
        </li>
      </ul>
      <form class="bs-form" @submit.prevent="saveGroup">
        <b>{{ gf.id ? 'Sửa nhóm' : 'Thêm nhóm' }}</b>
        <NInput v-model:value="gf.name" :maxlength="200" placeholder="VD: Xe công, Thiết bị hội trường" aria-label="Tên nhóm" />
        <UserSelect v-model="gf.manager_id" placeholder="Người quản lý nhóm" />
        <NSelect v-model:value="gf.keys" multiple filterable :options="resourceOptions" placeholder="Tài nguyên thuộc nhóm" />
        <div class="bs-acts">
          <BaseButton type="submit" size="sm">{{ gf.id ? 'Lưu nhóm' : 'Thêm nhóm' }}</BaseButton>
          <BaseButton v-if="gf.id" variant="ghost" size="sm" @click="resetGroup">Thôi sửa</BaseButton>
        </div>
      </form>
    </template>

    <template v-else-if="tab === 'fields'">
      <p class="faint">Thông tin phải khai thêm khi đặt, theo loại tài nguyên (ví dụ số quyết định công tác, tên đoàn khách).</p>
      <ul class="bs-list">
        <li v-for="x in fields" :key="x.id">
          <span><b>{{ x.label }}</b> <span class="faint">· {{ KIND_LABELS[x.kind] }} · {{ TYPE_LABELS[x.type] }}{{ x.required ? ' · bắt buộc' : '' }}</span></span>
          <span class="bs-acts">
            <BaseButton variant="secondary" size="sm" @click="Object.assign(ff, { ...x, required: !!x.required, options: x.options || '' })">Sửa</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="remove(() => bookingApi.deleteField(x.id), `trường ${x.label}`)">Xóa</BaseButton>
          </span>
        </li>
      </ul>
      <form class="bs-form" @submit.prevent="saveField">
        <b>{{ ff.id ? 'Sửa trường' : 'Thêm trường' }}</b>
        <NSelect v-model:value="ff.kind" :options="kindOptions" aria-label="Loại tài nguyên" />
        <NInput v-model:value="ff.label" :maxlength="200" placeholder="Tên trường" aria-label="Tên trường" />
        <NSelect v-model:value="ff.type" :options="typeOptions" aria-label="Kiểu dữ liệu" />
        <NInput v-if="ff.type === 'select'" v-model:value="ff.options" type="textarea" placeholder="Mỗi dòng một lựa chọn" aria-label="Các lựa chọn" />
        <NCheckbox v-model:checked="ff.required">Bắt buộc nhập</NCheckbox>
        <div class="bs-acts">
          <BaseButton type="submit" size="sm">{{ ff.id ? 'Lưu trường' : 'Thêm trường' }}</BaseButton>
          <BaseButton v-if="ff.id" variant="ghost" size="sm" @click="resetField">Thôi sửa</BaseButton>
        </div>
      </form>
    </template>

    <form v-else class="bs-form" @submit.prevent="saveSla">
      <label for="bs-sla">Hạn duyệt lượt đặt (giờ, 0 = không đặt hạn)</label>
      <NInputNumber v-model:value="slaHours" :min="0" :max="720" :input-props="{ id: 'bs-sla' }" />
      <p class="faint">Khi đã qua 3/4 hạn, người duyệt được nhắc; quá hạn thì báo thêm những người có quyền quản lý đặt chỗ. Hạn không muộn hơn giờ bắt đầu sử dụng.</p>
      <div><BaseButton type="submit" size="sm">Lưu hạn duyệt</BaseButton></div>
    </form>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import { bookingApi } from '@/api/booking';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import SubNav from '@/components/ui/SubNav.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { KIND_LABELS, resKey } from './bookingShared';

const props = defineProps({ open: { type: Boolean, default: false } });
defineEmits(['close']);
const toast = useToastStore();

const TABS = [{ key: 'groups', label: 'Nhóm tài nguyên' }, { key: 'fields', label: 'Trường khai thêm' }, { key: 'sla', label: 'Hạn duyệt' }];
const TYPE_LABELS = { text: 'Chữ', number: 'Số', date: 'Ngày', select: 'Chọn một' };
const typeOptions = Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }));
const kindOptions = Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label }));

const tab = ref('groups');
const groups = ref([]);
const fields = ref([]);
const resources = ref([]);
const slaHours = ref(0);
const gf = reactive({ id: null, name: '', manager_id: null, keys: [] });
const ff = reactive({ id: null, kind: 'vehicle', label: '', type: 'text', options: '', required: false });
const resourceOptions = computed(() => resources.value.map((r) => ({ value: resKey(r), label: `${KIND_LABELS[r.kind]}: ${r.label || r.name}` })));

const resetGroup = () => Object.assign(gf, { id: null, name: '', manager_id: null, keys: [] });
const resetField = () => Object.assign(ff, { id: null, label: '', options: '', required: false });
const editGroup = (g) => Object.assign(gf, { id: g.id, name: g.name, manager_id: g.manager_id, keys: g.resources.map((r) => `${r.kind}:${r.resource_id}`) });

async function load() {
  try {
    const [g, f, r, s] = await Promise.all([bookingApi.groups(), bookingApi.fields(), bookingApi.resources(), bookingApi.sla()]);
    groups.value = g;
    fields.value = f;
    resources.value = r;
    slaHours.value = s.hours;
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
watch(() => props.open, (v) => { if (v) { resetGroup(); resetField(); load(); } });

async function save(action, message) {
  try {
    await action();
    toast.push(message, 'ok');
    await load();
    return true;
  } catch (e) {
    toast.push(e.message, 'danger');
    return false;
  }
}
async function saveGroup() {
  const body = {
    name: gf.name.trim(), manager_id: gf.manager_id,
    resources: gf.keys.map((k) => { const [kind, id] = k.split(':'); return { kind, resource_id: Number(id) }; })
  };
  if (await save(() => (gf.id ? bookingApi.updateGroup(gf.id, body) : bookingApi.createGroup(body)), 'Đã lưu nhóm')) resetGroup();
}
async function saveField() {
  const { id, ...body } = ff;
  if (await save(() => (id ? bookingApi.updateField(id, body) : bookingApi.createField(body)), 'Đã lưu trường')) resetField();
}
const saveSla = () => save(() => bookingApi.saveSla(slaHours.value ?? 0), 'Đã lưu hạn duyệt');
const remove = (action, what) => {
  if (window.confirm(`Xóa ${what}?`)) save(action, 'Đã xóa');
};
</script>

<style scoped>
.bs-list { list-style: none; margin: 0 0 12px; padding: 0; }
.bs-list li { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; padding: 6px 0; border-bottom: 1px solid var(--border); }
.bs-acts { display: flex; gap: 6px; flex-wrap: wrap; }
.bs-form { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
</style>
