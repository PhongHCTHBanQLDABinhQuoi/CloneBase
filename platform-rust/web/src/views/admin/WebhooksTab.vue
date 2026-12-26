<template>
  <div class="adm-bar">
    <span class="faint">Đẩy sự kiện tới hệ thống ngoài · thử tối đa {{ list.data?.max_attempts ?? '—' }} lần</span>
    <div class="adm-row">
      <BaseButton size="sm" variant="secondary" :loading="busy" @click="processQueue">Gửi hàng đợi ngay</BaseButton>
      <BaseButton size="sm" :disabled="!list.data" @click="openForm(null)">Thêm webhook</BaseButton>
    </div>
  </div>
  <StateView :state="list.state === 'ready' && !hooks.length ? 'empty' : list.state" :message="list.message" icon="zap" title="" @retry="list.load">
    <DataTable :columns="cols" :rows="hooks" :scroll-x="980" @row-click="openDetail">
      <template #cell-name="{ row }"><b>{{ row.name }}</b><div class="mono faint">{{ row.secret_hint }}</div></template>
      <template #cell-events="{ row }">{{ row.events.map(eventLabel).join(', ') }}</template>
      <template #cell-last_status="{ row }">
        {{ row.last_status || 'Chưa gửi' }}
        <div v-if="row.last_delivery_at" class="faint">{{ fmtDateTime(row.last_delivery_at) }}</div>
      </template>
      <template #cell-url="{ row }"><span class="mono" style="word-break: break-all">{{ row.url }}</span></template>
      <template #cell-stats="{ row }">{{ row.stats.ok24h }} / {{ row.stats.pending }} / {{ row.stats.failed }}</template>
      <template #cell-enabled="{ row }">
        <div class="adm-row" style="flex-wrap: nowrap" data-stop-row>
          <NSwitch :value="row.enabled" :loading="toggling === row.id" :aria-label="`Bật hoặc tắt webhook ${row.name}`" @update:value="(v) => toggle(row, v)" />
          <span class="faint">{{ row.enabled ? 'Đang bật' : 'Tạm tắt' }}</span>
        </div>
      </template>
    </DataTable>
  </StateView>

  <DetailDrawer :open="!!detail" :title="detail?.name || ''" width="660" @close="detail = null">
    <template v-if="detail">
      <div class="adm-kv"><span>Địa chỉ nhận</span><span class="mono">{{ detail.url }}</span></div>
      <div class="adm-kv"><span>Sự kiện</span><span>{{ detail.events.map(eventLabel).join(', ') }}</span></div>
      <div class="adm-kv"><span>Gợi ý khóa ký</span><span class="mono">{{ detail.secret_hint }}</span></div>
      <div class="adm-bar" style="margin-top: 14px">
        <h3 class="adm-h" style="margin: 0">Lượt gửi ({{ dl.data?.total ?? 0 }})</h3>
        <NSelect v-model:value="dlStatus" clearable placeholder="Trạng thái" :options="statusOptions" class="adm-sel" @update:value="reloadDeliveries" />
      </div>
      <StateView :state="dl.state === 'ready' && !dl.data.items.length ? 'empty' : dl.state" :message="dl.message" @retry="dl.load">
        <div class="adm-col" style="gap: 8px">
          <div v-for="d in dl.data?.items" :key="d.id" class="adm-item">
            <div style="min-width: 0; flex: 1">
              <b>{{ eventLabel(d.event) }}</b>
              <div class="faint">{{ fmtDateTime(d.created_at) }} · {{ d.attempts }} lần{{ d.http_status ? ` · HTTP ${d.http_status}` : '' }}</div>
              <div v-if="d.last_error" class="faint">{{ d.last_error }}</div>
              <details v-if="d.payload"><summary class="faint">Nội dung gửi</summary><pre class="adm-pre">{{ d.payload }}</pre></details>
            </div>
            <StatusChip :tone="d.status === 'success' ? 'done' : d.status === 'failed' ? 'danger' : 'review'">{{ STATUS[d.status] || d.status }}</StatusChip>
            <BaseButton size="sm" variant="secondary" @click="resend(d)">Gửi lại</BaseButton>
          </div>
        </div>
        <div v-if="dl.data?.total > 30" class="adm-pager"><NPagination v-model:page="dlPage" :page-size="30" :item-count="dl.data.total" @update:page="dl.load" /></div>
      </StateView>
    </template>
    <template v-if="detail" #footer>
      <BaseButton size="sm" @click="openForm(detail)">Sửa</BaseButton>
      <BaseButton size="sm" variant="secondary" :loading="busy" @click="test">Gửi thử</BaseButton>
      <BaseButton size="sm" variant="warn" @click="rotate">Đổi khóa ký</BaseButton>
      <BaseButton size="sm" variant="danger" @click="remove">Xóa</BaseButton>
    </template>
  </DetailDrawer>

  <BaseModal :open="open" :title="editing ? 'Sửa webhook' : 'Thêm webhook'" width="520px" @close="open = false">
    <div class="field-group"><label>Tên *</label><NInput v-model:value="f.name" :maxlength="120" /></div>
    <div class="field-group"><label>URL nhận *</label><NInput v-model:value="f.url" :maxlength="500" placeholder="https://..." /></div>
    <div class="field-group"><label>Sự kiện *</label><NSelect v-model:value="f.events" multiple filterable tag :options="eventOptions" /></div>
    <NCheckbox v-model:checked="f.enabled">Đang bật</NCheckbox>
    <template #footer>
      <BaseButton variant="ghost" @click="open = false">Hủy</BaseButton>
      <BaseButton :loading="busy" @click="submit">Lưu</BaseButton>
    </template>
  </BaseModal>

  <ConfirmModal v-bind="confirm.state" @close="confirm.close" @confirm="confirm.confirm" />
  <SecretModal :items="secrets" title="Khóa ký webhook" @close="secrets = []" />
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NCheckbox, NInput, NPagination, NSelect, NSwitch } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import SecretModal from './SecretModal.vue';
import { adminApi } from '@/api/admin';
import { fmtDateTime } from '@/utils/format';
import { listOf, toOptions, useAction, useConfirm, useLoader } from './shared';

const STATUS = { pending: 'Đang chờ', success: 'Thành công', failed: 'Thất bại' };
const statusOptions = toOptions(STATUS);
const list = useLoader(() => adminApi.webhooks());
const hooks = computed(() => listOf(list.data?.items));
const eventOptions = computed(() => [{ value: '*', label: 'Mọi sự kiện' }, ...listOf(list.data?.events).map((e) => ({ value: e.name, label: e.label }))]);
const eventLabel = (name) => eventOptions.value.find((e) => e.value === name)?.label || name;
const cols = [
  { key: 'name', label: 'Tên', width: 160 },
  { key: 'url', label: 'Địa chỉ nhận', minWidth: 200 },
  { key: 'events', label: 'Sự kiện', minWidth: 160, sortable: false },
  { key: 'last_status', label: 'Kết quả gần nhất', width: 150 },
  { key: 'stats', label: 'OK 24h / chờ / lỗi', width: 130, sortable: false },
  { key: 'enabled', label: 'Trạng thái', width: 130 }
];
const toggling = ref(null);
async function toggle(row, enabled) {
  toggling.value = row.id;
  await run(async () => {
    await adminApi.updateWebhook(row.id, { enabled });
    await refresh();
  }, enabled ? 'Đã bật webhook' : 'Đã tắt webhook');
  toggling.value = null;
}

const { busy, run, toast } = useAction();
const confirm = useConfirm();
const secrets = ref([]);

const detail = ref(null);
const dlStatus = ref(null);
const dlPage = ref(1);
const dl = useLoader(() => adminApi.deliveries(detail.value.id, { status: dlStatus.value, page: dlPage.value, size: 30 }));
function reloadDeliveries() {
  dlPage.value = 1;
  dl.load();
}
function openDetail(row) {
  detail.value = row;
  dlStatus.value = null;
  dl.data = null;
  reloadDeliveries();
}
async function refresh() {
  await list.load();
  if (detail.value) {
    detail.value = hooks.value.find((h) => h.id === detail.value.id) || null;
    if (detail.value) dl.load();
  }
}

function processQueue() {
  run(async () => {
    const out = await adminApi.processWebhooks();
    toast.push(`Đã xử lý ${out?.processed ?? 0} lượt gửi`, 'ok');
    refresh();
  });
}
function reportDelivery(out) {
  if (out?.status === 'success') toast.push(`Gửi thành công (HTTP ${out.http_status})`, 'ok');
  else toast.push(`Gửi chưa thành công: ${out?.last_error || out?.status || 'không rõ'}`, 'warn');
}
function test() {
  run(async () => {
    reportDelivery(await adminApi.testWebhook(detail.value.id));
    refresh();
  });
}
function resend(d) {
  confirm.ask({
    title: 'Gửi lại sự kiện',
    message: `Gửi lại "${eventLabel(d.event)}" tới ${detail.value.url}?`,
    danger: false,
    action: () => run(async () => {
      reportDelivery(await adminApi.resendDelivery(d.id));
      refresh();
    })
  });
}
function rotate() {
  const h = detail.value;
  confirm.ask({
    title: 'Đổi khóa ký',
    message: `Khóa cũ của "${h.name}" hết hiệu lực ngay; hệ thống nhận phải cập nhật khóa mới.`,
    okText: 'Đổi khóa',
    action: () => run(async () => {
      const out = await adminApi.rotateSecret(h.id);
      if (out?.secret) secrets.value = [{ label: h.name, value: out.secret }];
      refresh();
    }, 'Đã đổi khóa')
  });
}
function remove() {
  const h = detail.value;
  confirm.ask({
    title: 'Xóa webhook',
    message: `Xóa "${h.name}"? Các lượt đang chờ sẽ bị hủy.`,
    okText: 'Xóa',
    action: async () => {
      const ok = await run(() => adminApi.deleteWebhook(h.id), 'Đã xóa webhook');
      if (ok) {
        detail.value = null;
        list.load();
      }
      return ok;
    }
  });
}

const open = ref(false);
const editing = ref(null);
const f = reactive({ name: '', url: '', events: [], enabled: true });
function openForm(h) {
  editing.value = h;
  Object.assign(f, { name: h?.name || '', url: h?.url || '', events: [...(h?.events || [])], enabled: h ? h.enabled : true });
  open.value = true;
}
async function submit() {
  if (!f.name.trim() || !f.url.trim() || !f.events.length) return toast.push('Điền tên, URL và ít nhất một sự kiện', 'warn');
  const body = { name: f.name.trim(), url: f.url.trim(), events: f.events, enabled: f.enabled };
  await run(async () => {
    if (editing.value) await adminApi.updateWebhook(editing.value.id, body);
    else {
      const out = await adminApi.createWebhook(body);
      if (out?.secret) secrets.value = [{ label: body.name, value: out.secret }];
    }
    open.value = false;
    refresh();
  }, 'Đã lưu webhook');
}

onMounted(list.load);
</script>
