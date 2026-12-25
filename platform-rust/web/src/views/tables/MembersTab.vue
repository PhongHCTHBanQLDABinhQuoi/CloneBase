<template>
  <StateView :state="loading ? 'loading' : error ? 'error' : 'ready'" :message="error" @retry="load">
    <div class="info-banner" style="margin-bottom: 12px">
      <span>
        <b>Quản lý:</b> sửa cột, phân quyền, biểu mẫu, xóa bảng ·
        <b>Biên tập:</b> thêm, sửa, xóa bản ghi, nhập dữ liệu ·
        <b>Xem:</b> chỉ xem và xuất Excel.
        Nếu một người vừa được cấp riêng vừa thuộc phòng (hoặc phòng con) có quyền, hệ thống lấy vai trò cao nhất.
      </span>
    </div>
    <div class="field-group">
      <label>Người quản lý chính</label>
      <UserSelect v-if="table.perm.manage" v-model="ownerId" :clearable="false" />
      <div v-else>{{ ownerName || '—' }}</div>
    </div>

    <div v-for="(m, i) in members" :key="`${m.kind}-${m.ref_id}`" class="item">
      <span><AppIcon :name="m.kind === 'dept' ? 'building' : 'user'" :size="14" /> {{ m.name }}</span>
      <span class="acts">
        <template v-if="table.perm.manage">
          <NSelect v-model:value="m.role" :options="roleOptions" size="small" style="width: 130px" />
          <BaseButton variant="ghost" size="sm" aria-label="Bỏ thành viên" @click="members.splice(i, 1)"><AppIcon name="x" :size="13" /></BaseButton>
        </template>
        <StatusChip v-else tone="info">{{ roles[m.role] || m.role }}</StatusChip>
      </span>
    </div>
    <p v-if="!members.length" class="faint">Chưa chia sẻ cho người hoặc phòng nào khác.</p>

    <template v-if="table.perm.manage">
      <div class="add">
        <NSelect v-model:value="kind" :options="[{ value: 'user', label: 'Người' }, { value: 'dept', label: 'Phòng' }]" style="width: 110px" @update:value="picked = null" />
        <div class="grow">
          <UserSelect v-if="kind === 'user'" v-model="picked" />
          <DeptSelect v-else v-model="picked" />
        </div>
        <NSelect v-model:value="role" :options="roleOptions" style="width: 130px" />
        <BaseButton variant="secondary" :disabled="!picked" @click="add">Thêm</BaseButton>
      </div>
      <BaseButton :loading="saving" @click="save">Lưu phân quyền</BaseButton>
    </template>
  </StateView>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NSelect } from 'naive-ui';
import { tablesApi } from '@/api/tables';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import { ROLE_LABELS } from './helpers';

const props = defineProps({ table: { type: Object, required: true }, meta: { type: Object, required: true } });
const emit = defineEmits(['changed', 'lost-access']);
const dir = useDirectoryStore();
const toast = useToastStore();

const members = ref([]);
const ownerId = ref(null);
const ownerName = ref('');
const loading = ref(true);
const error = ref('');
const saving = ref(false);
const kind = ref('user');
const picked = ref(null);
const role = ref('viewer');

const roles = computed(() => props.meta.roles || ROLE_LABELS);
const roleOptions = computed(() => Object.entries(roles.value).map(([value, label]) => ({ value, label })));

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await tablesApi.members(props.table.id);
    members.value = res.members || [];
    ownerId.value = res.owner_id;
    ownerName.value = res.owner_name;
  } catch (e) {
    error.value = e.message;
  }
  loading.value = false;
}
function add() {
  const found = members.value.find((m) => m.kind === kind.value && m.ref_id === picked.value);
  if (found) found.role = role.value;
  else {
    const name = kind.value === 'user' ? dir.userName(picked.value) : dir.deptName(picked.value);
    members.value.push({ kind: kind.value, ref_id: picked.value, role: role.value, name });
  }
  picked.value = null;
}
async function save() {
  saving.value = true;
  try {
    const body = { members: members.value.map(({ kind: k, ref_id, role: r }) => ({ kind: k, ref_id, role: r })) };
    if (ownerId.value) body.owner_id = ownerId.value;
    const res = await tablesApi.saveMembers(props.table.id, body);
    toast.push('Đã cập nhật phân quyền', 'ok');
    if (!res.my_role) emit('lost-access');
    else {
      await load();
      emit('changed');
    }
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.item { display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--border); }
.acts { display: flex; gap: 6px; align-items: center; }
.add { display: flex; flex-wrap: wrap; gap: 8px; margin: 14px 0; }
.grow { flex: 1; min-width: 200px; }
</style>
