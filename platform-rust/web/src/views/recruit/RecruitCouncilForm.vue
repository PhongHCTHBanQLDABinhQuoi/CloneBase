<template>
  <BaseModal :open="rc.ui.councilForm" title="Cập nhật hội đồng tuyển dụng" width="640px" @close="close">
    <form id="rc-council-form" @submit.prevent="submit">
      <div v-if="error" class="rc-form-error" role="alert">{{ error }}</div>
      <SkeletonBlock v-if="loadingUsers" :count="2" :height="38" />
      <template v-else>
        <p class="rc-hint" style="margin: 0 0 12px">
          Mỗi người giữ một vai trò; hội đồng chỉ có một Chủ tịch. Người bị đưa ra khỏi hội đồng sẽ không còn là người chấm trong các lịch của đợt.
        </p>
        <div v-for="(m, i) in members" :key="m.key" class="rc-council-row">
          <NSelect
            v-model:value="m.user_id"
            :options="userOptions"
            filterable
            placeholder="Chọn thành viên"
            :aria-label="`Thành viên thứ ${i + 1}`"
          />
          <NSelect v-model:value="m.role" :options="roleOptions" :aria-label="`Vai trò của thành viên thứ ${i + 1}`" />
          <NInput v-model:value="m.note" placeholder="Ghi chú (tùy chọn)" maxlength="300" :aria-label="`Ghi chú thành viên thứ ${i + 1}`" />
          <BaseButton variant="ghost" size="sm" :aria-label="`Bỏ thành viên thứ ${i + 1}`" @click="members.splice(i, 1)">
            <AppIcon name="x" :size="15" />
            <span>Bỏ</span>
          </BaseButton>
        </div>
        <div v-if="!members.length" class="rc-muted-note">Hội đồng chưa có thành viên.</div>
        <BaseButton variant="secondary" size="sm" @click="addRow">
          <AppIcon name="plus" :size="15" />
          <span>Thêm thành viên</span>
        </BaseButton>
      </template>
    </form>
    <template #footer>
      <BaseButton variant="ghost" @click="close">Hủy</BaseButton>
      <BaseButton type="submit" form="rc-council-form" :loading="saving" :disabled="loadingUsers">Lưu hội đồng</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import { errText, optionsOf } from './recruitShared';
import { useRecruit } from './useRecruit';

const rc = useRecruit();

const users = ref([]);
const loadingUsers = ref(false);
const members = ref([]);
const error = ref('');
const saving = ref(false);
let rowKey = 0;

const roleOptions = computed(() => optionsOf(rc.labels.roles));
const userOptions = computed(() => {
  const list = users.value
    .filter((u) => !u.is_guest && (!u.status || u.status === 'active'))
    .map((u) => ({ value: u.id, label: u.department_name ? `${u.full_name} — ${u.department_name}` : (u.full_name || u.username) }));
  // Thành viên hiện tại luôn có trong lựa chọn, kể cả khi danh sách tài khoản không trả về họ.
  for (const m of rc.ctx?.council || []) {
    if (!list.some((u) => u.value === m.user_id)) list.push({ value: m.user_id, label: m.full_name });
  }
  return list;
});

watch(() => rc.ui.councilForm, async (open) => {
  if (!open) return;
  error.value = '';
  members.value = (rc.ctx?.council || []).map((m) => ({ key: ++rowKey, user_id: m.user_id, role: m.role, note: m.note || '' }));
  loadingUsers.value = true;
  try {
    // Danh bạ dùng chung: mọi người dùng xem được (tuyến `/api/_platform/users` đòi quyền admin.users.view nên người chỉ có recruit.manage bị 403).
    const res = await rc.get('/api/directory/users');
    users.value = Array.isArray(res) ? res : (res?.users || res?.items || []);
  } catch (e) {
    users.value = [];
    error.value = errText(e, 'Không tải được danh sách tài khoản để chọn thành viên');
  } finally {
    loadingUsers.value = false;
  }
});

function addRow() {
  members.value.push({ key: ++rowKey, user_id: null, role: members.value.some((m) => m.role === 'chair') ? 'member' : 'chair', note: '' });
}
function close() {
  rc.ui.councilForm = false;
}

async function submit() {
  error.value = '';
  const list = members.value;
  if (list.some((m) => !m.user_id)) { error.value = 'Vui lòng chọn người cho từng dòng hoặc bỏ dòng trống.'; return; }
  if (new Set(list.map((m) => m.user_id)).size !== list.length) { error.value = 'Một người chỉ giữ một vai trò trong hội đồng.'; return; }
  if (list.filter((m) => m.role === 'chair').length > 1) { error.value = 'Hội đồng chỉ có một Chủ tịch.'; return; }
  const cid = rc.selectedId;
  if (!cid) return;
  if (!list.length) {
    const yes = await rc.confirm({ title: 'Giải thể hội đồng của đợt?', message: 'Danh sách thành viên đang trống. Lưu sẽ đưa toàn bộ thành viên ra khỏi hội đồng.', label: 'Lưu hội đồng trống', variant: 'danger' });
    if (!yes) return;
  }
  saving.value = true;
  const r = await rc.mutate({
    method: 'put',
    url: `/api/recruit/campaigns/${cid}/council`,
    body: { members: list.map((m) => ({ user_id: m.user_id, role: m.role, ...(m.note ? { note: m.note } : {}) })) },
    ok: `Đã cập nhật hội đồng: ${list.length} thành viên`,
    fail: 'Chưa cập nhật được hội đồng'
  });
  saving.value = false;
  if (r.error) { error.value = r.message; return; }
  close();
  if (r.ok) await rc.refresh();
}
</script>
