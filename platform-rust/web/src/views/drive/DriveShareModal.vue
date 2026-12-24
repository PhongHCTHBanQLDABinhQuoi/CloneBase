<template>
  <BaseModal :open="!!target" :title="title" width="640px" @close="$emit('close')">
    <StateView :state="state" :message="error" @retry="load">
      <template v-if="data">
        <div class="drv-sec">Chia sẻ thêm cho người dùng / phòng ban</div>
        <div class="field-group">
          <label>Người dùng</label>
          <UserSelect v-model="userIds" multiple :exclude-ids="excludeIds" />
        </div>
        <div class="field-group">
          <label>Phòng ban (mọi thành viên phòng)</label>
          <DeptSelect v-model="deptIds" multiple />
        </div>
        <div class="drv-row">
          <NRadioGroup v-model:value="permission">
            <NRadio value="view">Xem</NRadio>
            <NRadio value="edit">Chỉnh sửa</NRadio>
          </NRadioGroup>
          <BaseButton :loading="busy" :disabled="!userIds.length && !deptIds.length" @click="add">
            <AppIcon name="send" :size="14" /><span>Chia sẻ</span>
          </BaseButton>
        </div>

        <div class="drv-sec">Đang được chia sẻ</div>
        <div v-if="!data.direct.length && !data.inherited.length" class="faint">Chưa chia sẻ riêng cho ai.</div>
        <div v-for="s in data.direct" :key="s.id" class="drv-share">
          <AppIcon :name="s.target_type === 'user' ? 'user' : 'users'" :size="15" />
          <div class="drv-share-main">
            <div>{{ s.target_name }}</div>
            <div class="faint">{{ s.created_by_name || '' }} · {{ relTime(s.created_at) }}</div>
          </div>
          <NSelect :value="s.permission" :options="PERMS" size="small" style="width: 130px" @update:value="(v) => change(s, v)" />
          <BaseButton variant="ghost" size="sm" @click="removing = s"><AppIcon name="x" :size="14" /><span>Ngừng</span></BaseButton>
        </div>
        <div v-for="s in data.inherited" :key="`i${s.id}`" class="drv-share">
          <AppIcon :name="s.target_type === 'user' ? 'user' : 'users'" :size="15" />
          <div class="drv-share-main">
            <div>{{ s.target_name }}</div>
            <div class="faint">Kế thừa từ thư mục "{{ s.from_folder_name }}"</div>
          </div>
          <StatusChip :tone="s.permission === 'edit' ? 'review' : 'info'">{{ s.permission === 'edit' ? 'Chỉnh sửa' : 'Xem' }}</StatusChip>
        </div>
        <p class="faint">
          Xem: xem, tải xuống. Chỉnh sửa: thêm tệp/thư mục con, đổi tên, tải phiên bản mới, soạn thảo, di chuyển, xóa vào thùng rác.
          Chia sẻ một thư mục áp dụng cho toàn bộ tài liệu bên trong.
        </p>
      </template>
    </StateView>
    <template #footer>
      <BaseButton @click="$emit('close')">Xong</BaseButton>
    </template>
  </BaseModal>

  <ConfirmModal
    :open="!!removing"
    title="Ngừng chia sẻ"
    :message="`Ngừng chia sẻ với ${removing?.target_name || ''}?`"
    ok-text="Ngừng chia sẻ"
    danger
    :loading="busy"
    @close="removing = null"
    @confirm="remove"
  />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NRadio, NRadioGroup, NSelect } from 'naive-ui';
import { driveApi } from '@/api/drive';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { relTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';

const props = defineProps({ target: { type: Object, default: null } });
defineEmits(['close']);
const auth = useAuthStore();
const toast = useToastStore();

const PERMS = [{ value: 'view', label: 'Xem' }, { value: 'edit', label: 'Chỉnh sửa' }];
const data = ref(null);
const state = ref('loading');
const error = ref('');
const busy = ref(false);
const userIds = ref([]);
const deptIds = ref([]);
const permission = ref('view');
const removing = ref(null);

const title = computed(() => `Chia sẻ ${props.target?.type === 'folder' ? 'thư mục' : 'tệp'}: ${data.value?.item?.name || props.target?.name || ''}`);
const excludeIds = computed(() => [auth.user?.id, data.value?.item?.owner_id].filter(Boolean));

async function load() {
  const t = props.target;
  if (!t) return;
  try {
    const res = await driveApi.shares(t.type, t.id);
    if (props.target !== t) return;
    data.value = res;
    state.value = 'ready';
  } catch (e) {
    error.value = e.message;
    state.value = e.status === 403 ? 'forbidden' : 'error';
  }
}

watch(() => props.target, () => {
  data.value = null;
  state.value = 'loading';
  userIds.value = [];
  deptIds.value = [];
  permission.value = 'view';
  load();
});

async function run(fn) {
  busy.value = true;
  try {
    await fn();
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
    await load();
  }
}

const add = () => run(async () => {
  const r = await driveApi.addShares({
    item_type: props.target.type,
    item_id: props.target.id,
    user_ids: userIds.value,
    dept_ids: deptIds.value,
    permission: permission.value
  });
  toast.push(`Đã chia sẻ cho ${r.count} người/phòng`, 'ok');
  userIds.value = [];
  deptIds.value = [];
});

const change = (s, v) => run(async () => {
  await driveApi.updateShare(s.id, v);
  toast.push('Đã cập nhật quyền', 'ok');
});

const remove = () => run(async () => {
  await driveApi.removeShare(removing.value.id);
  removing.value = null;
  toast.push('Đã ngừng chia sẻ', 'ok');
});
</script>

<style scoped>
.drv-sec { font-weight: 700; margin: 4px 0 10px; }
.drv-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 18px; }
.drv-share { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--border); flex-wrap: wrap; }
.drv-share-main { flex: 1; min-width: 140px; font-size: 13.5px; }
</style>
