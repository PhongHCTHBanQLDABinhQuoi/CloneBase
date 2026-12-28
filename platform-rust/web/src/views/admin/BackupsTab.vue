<template>
  <div class="adm-bar">
    <span class="faint">{{ rows.length }} bản sao lưu</span>
    <div class="adm-row">
      <NInput v-model:value="note" placeholder="Ghi chú bản sao lưu" :maxlength="200" style="width: 220px" />
      <BaseButton :loading="busy" @click="create">Tạo bản sao lưu</BaseButton>
    </div>
  </div>
  <StateView :state="list.state === 'ready' && !rows.length ? 'empty' : list.state" :message="list.message" icon="folder" title="Chưa có bản sao lưu" @retry="list.load">
    <div class="adm-col" style="gap: 8px">
      <div v-for="b in rows" :key="b.name" class="adm-item">
        <div style="min-width: 0">
          <b class="mono" style="word-break: break-all">{{ b.name }}</b>
          <div class="faint">{{ fmtSize(b.size) }} · {{ KINDS[b.kind] || b.kind }} · {{ fmtDateTime(b.created_at) }}{{ b.note ? ` · ${b.note}` : '' }}</div>
        </div>
        <div class="adm-row">
          <BaseButton size="sm" variant="secondary" @click="download(b)">Tải CSDL</BaseButton>
          <BaseButton v-if="isSysadmin" size="sm" variant="warn" @click="openRestore(b)">Phục hồi</BaseButton>
          <BaseButton size="sm" variant="danger" @click="remove(b)">Xóa</BaseButton>
        </div>
      </div>
    </div>
  </StateView>

  <div class="adm-split" style="margin-top: 14px">
    <BaseCard>
      <h3 class="adm-h">Hướng dẫn</h3>
      <ul class="faint" style="margin: 0; padding-left: 18px">
        <li>Bản sao lưu nằm ở thư mục <code>data/backups</code> trên máy chủ; nên chép định kỳ sang ổ đĩa khác.</li>
        <li>Phục hồi thay toàn bộ dữ liệu và tệp hiện tại bằng bản đã chọn.</li>
        <li>Giờ sao lưu và số bản giữ lại chỉnh ở thẻ <RouterLink to="/admin?tab=settings">Cấu hình</RouterLink>.</li>
      </ul>
    </BaseCard>
    <BaseCard>
      <h3 class="adm-h">Tác vụ tự động</h3>
      <p v-if="!(list.data?.jobs || []).length" class="faint">Chưa bật tác vụ sao lưu tự động.</p>
      <div v-for="j in list.data?.jobs || []" :key="j.name" class="adm-kv">
        <span>{{ JOBS[j.name] || j.name }}</span><span>{{ j.kind === 'daily' ? 'Hằng ngày' : j.kind }}{{ j.at ? ` lúc ${j.at}` : '' }}</span>
      </div>
    </BaseCard>
  </div>

  <BaseModal :open="!!restoring" title="Phục hồi dữ liệu" width="480px" @close="restoring = null">
    <div class="adm-note">Toàn bộ dữ liệu và tệp hiện tại sẽ bị thay bằng bản <b>{{ restoring?.name }}</b>. Thay đổi sau thời điểm đó sẽ mất. Máy chủ tự sao lưu trước khi phục hồi.</div>
    <div class="field-group" style="margin-bottom: 0"><label>Gõ <code>PHUC HOI</code> để xác nhận</label><NInput v-model:value="phrase" /></div>
    <template #footer>
      <BaseButton variant="ghost" @click="restoring = null">Hủy</BaseButton>
      <BaseButton variant="danger" :loading="busy" :disabled="phrase !== 'PHUC HOI'" @click="restore">Phục hồi</BaseButton>
    </template>
  </BaseModal>
  <ConfirmModal v-bind="confirm.state" @close="confirm.close" @confirm="confirm.confirm" />
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import BaseCard from '@/components/ui/BaseCard.vue';
import { NInput } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { adminApi } from '@/api/admin';
import { useAuthStore } from '@/stores/auth';
import { fmtDateTime, fmtSize } from '@/utils/format';
import { listOf, useAction, useConfirm, useLoader } from './shared';

const auth = useAuthStore();
const isSysadmin = computed(() => !!auth.user?.is_admin);
const list = useLoader(() => adminApi.backups());
const rows = computed(() => listOf(list.data?.items));
const KINDS = { manual: 'Thủ công', auto: 'Tự động', 'pre-restore': 'Trước phục hồi' };
const JOBS = { 'core.backup': 'Sao lưu dữ liệu' };
const note = ref('');
const { busy, run } = useAction();
const confirm = useConfirm();

async function create() {
  if (await run(() => adminApi.createBackup(note.value.trim()), 'Đã tạo bản sao lưu')) {
    note.value = '';
    list.load();
  }
}
function download(b) {
  confirm.ask({
    title: 'Tải bản sao lưu',
    message: 'Tệp chứa toàn bộ dữ liệu, gồm dữ liệu cá nhân và thông tin đăng nhập đã băm. Chỉ lưu ở thiết bị của đơn vị và xóa khi dùng xong.',
    okText: 'Tải về',
    action: () => run(() => adminApi.downloadBackup(b.name))
  });
}
function remove(b) {
  confirm.ask({
    title: 'Xóa bản sao lưu',
    message: `Xóa vĩnh viễn ${b.name}?`,
    okText: 'Xóa',
    action: async () => {
      const ok = await run(() => adminApi.deleteBackup(b.name), 'Đã xóa bản sao lưu');
      if (ok) list.load();
      return ok;
    }
  });
}

const restoring = ref(null);
const phrase = ref('');
function openRestore(b) {
  phrase.value = '';
  restoring.value = b;
}
async function restore() {
  const ok = await run(() => adminApi.restoreBackup(restoring.value.name, phrase.value), 'Đã phục hồi dữ liệu. Hãy tải lại trang.');
  if (ok) {
    restoring.value = null;
    list.load();
  }
}

onMounted(list.load);
</script>
