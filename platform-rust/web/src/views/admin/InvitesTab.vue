<template>
  <BaseCard>
    <h3 class="adm-h">Tạo liên kết mời khách</h3>
    <div class="adm-grid">
      <div class="field-group"><label>Ghi chú (mời ai, việc gì)</label><NInput v-model:value="f.note" :maxlength="200" /></div>
      <div class="field-group"><label>Phân hệ được dùng *</label><NSelect v-model:value="f.modules" multiple :options="moduleOptions" /></div>
      <div class="field-group"><label>Liên kết có hạn (giờ)</label><NInputNumber v-model:value="f.valid_hours" :min="1" :max="720" :precision="0" style="width: 100%" /></div>
      <div class="field-group"><label>Tài khoản có hạn (ngày)</label><NInputNumber v-model:value="f.account_days" :min="1" :max="365" :precision="0" style="width: 100%" /></div>
    </div>
    <BaseButton :loading="busy" :disabled="!f.modules.length" @click="create">Tạo liên kết</BaseButton>
    <template v-if="link">
      <p class="warn" role="alert">Chép ngay: liên kết chỉ hiện một lần, dùng được một lần.</p>
      <pre class="adm-pre link">{{ link }}</pre>
      <BaseButton variant="secondary" size="sm" @click="copy">Sao chép</BaseButton>
    </template>
  </BaseCard>

  <StateView :state="list.state === 'ready' && !list.data.items.length ? 'empty' : list.state" :message="list.message" icon="list" @retry="list.load">
    <DataTable :columns="cols" :rows="list.data?.items || []" :pagination="false" :scroll-x="640">
      <template #cell-expires_at="{ row }">{{ fmtDateTime(row.expires_at) }}</template>
      <template #cell-status="{ row }">
        <StatusChip :tone="row.status === 'open' ? 'accent' : row.status === 'used' ? 'done' : 'danger'">{{ STATUS[row.status] }}</StatusChip>
        <BaseButton v-if="row.status === 'open'" variant="ghost" size="sm" @click="revoke(row.id)">Thu hồi</BaseButton>
      </template>
    </DataTable>
  </StateView>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import { adminApi } from '@/api/admin';
import { api } from '@/api/client';
import { fmtDateTime } from '@/utils/format';
import { useAction, useLoader } from './shared';

const STATUS = { open: 'Còn hiệu lực', used: 'Đã dùng', revoked: 'Đã thu hồi', expired: 'Hết hạn' };
const cols = [{ key: 'note', label: 'Ghi chú', minWidth: 160 }, { key: 'expires_at', label: 'Hạn liên kết', width: 150 }, { key: 'used_username', label: 'Tài khoản tạo', width: 130 }, { key: 'status', label: 'Trạng thái', width: 200 }];
const f = reactive({ note: '', modules: [], valid_hours: 72, account_days: 30 });
const link = ref('');
const modules = ref([]);
const moduleOptions = computed(() => modules.value.filter((m) => m.guest_allowed).map((m) => ({ value: m.id, label: m.name })));
const list = useLoader(() => adminApi.invites());
const { busy, run, toast } = useAction();

async function create() {
  const ok = await run(async () => {
    const r = await adminApi.createInvite({ ...f });
    link.value = `${window.location.origin}${import.meta.env.BASE_URL}invite#${r.token}`;
  });
  if (ok) list.load();
}
async function revoke(id) {
  if (await run(() => adminApi.revokeInvite(id), 'Đã thu hồi')) list.load();
}
async function copy() {
  try { await navigator.clipboard.writeText(link.value); toast.push('Đã sao chép', 'ok'); }
  catch { toast.push('Không sao chép được, hãy bôi đen và chép tay', 'warn'); }
}
onMounted(async () => {
  list.load();
  try { const r = await api.get('/api/admin/modules'); modules.value = Array.isArray(r) ? r : r.items || []; } catch (e) { toast.push(e.message, 'danger'); }
});
</script>

<style scoped>
.warn { color: var(--danger); font-size: 13px; margin-top: 10px; }
.link { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
