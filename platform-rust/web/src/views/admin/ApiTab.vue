<template>
  <StateView :state="list.state" :message="list.message" @retry="list.load">
    <div class="adm-col">
      <div>
        <div class="adm-bar">
          <div>
            <h3 class="adm-h" style="margin: 0">Mã truy cập API ({{ tokens.length }})</h3>
            <span class="faint">Giới hạn {{ list.data?.rate }} lượt/phút · chỉ cấp cho tài khoản dịch vụ</span>
          </div>
          <div class="adm-row">
            <BaseButton size="sm" variant="secondary" :loading="busy" @click="showDocs">Tài liệu API</BaseButton>
            <BaseButton size="sm" @click="openToken">Tạo mã</BaseButton>
          </div>
        </div>
        <StateView :state="tokens.length ? 'ready' : 'empty'" icon="key" title="Chưa có mã truy cập">
          <DataTable :columns="tokenCols" :rows="tokens" :scroll-x="980" @row-click="openDetail">
            <template #cell-name="{ row }">
              <b>{{ row.name }}</b> <span class="mono faint">{{ row.prefix }}…</span>
              <div v-if="row.note" class="faint">{{ row.note }}</div>
            </template>
            <template #cell-scope="{ row }">{{ row.scope === 'write' ? 'Đọc và ghi' : 'Chỉ đọc' }}</template>
            <template #cell-modules="{ row }">{{ (row.modules || []).map(moduleName).join(', ') || '—' }}</template>
            <template #cell-expires_at="{ row }">{{ fmtDate(row.expires_at) }}</template>
            <template #cell-last_used_at="{ row }">
              {{ fmtDateTime(row.last_used_at, 'Chưa dùng') }}
              <div v-if="row.last_used_at" class="faint">{{ row.last_used_ip }} · {{ row.use_count ?? 0 }} lượt</div>
            </template>
            <template #cell-state="{ row }"><StatusChip :tone="STATE[row.state]?.tone">{{ STATE[row.state]?.label || row.state }}</StatusChip></template>
          </DataTable>
        </StateView>
      </div>

      <div>
        <div class="adm-bar">
          <h3 class="adm-h" style="margin: 0">Tài khoản dịch vụ ({{ services.length }})</h3>
          <BaseButton v-if="canUsers" size="sm" @click="openSvc">Thêm tài khoản dịch vụ</BaseButton>
        </div>
        <StateView :state="services.length ? 'ready' : 'empty'" icon="shield" title="Chưa có tài khoản dịch vụ">
          <DataTable :columns="svcCols" :rows="services" :clickable="false">
            <template #cell-roles="{ row }">{{ (row.roles || []).join(', ') || '—' }}</template>
            <template #cell-status="{ row }">{{ row.status === 'active' ? 'Hoạt động' : 'Đã khóa' }}</template>
          </DataTable>
        </StateView>
      </div>
    </div>
  </StateView>

  <DetailDrawer :open="!!detail" :title="detail?.name || ''" width="640" @close="detail = null">
    <template v-if="detail">
      <div v-for="[k, v] in detailFields" :key="k" class="adm-kv"><span>{{ k }}</span><span>{{ v }}</span></div>
      <h3 class="adm-h" style="margin-top: 14px">Lượt gọi ({{ logs.data?.total ?? 0 }})</h3>
      <StateView :state="logs.state === 'ready' && !logs.data.items.length ? 'empty' : logs.state" :message="logs.message" @retry="logs.load">
        <div class="adm-list">
          <div v-for="l in logs.data?.items" :key="l.id" class="adm-item">
            <span class="mono">{{ l.method }} {{ l.path }}</span>
            <span class="adm-row"><span class="faint">{{ fmtDateTime(l.created_at) }} · {{ l.ip }} · {{ l.ms }} ms</span><StatusChip :tone="l.status < 400 ? 'done' : 'danger'">{{ l.status }}</StatusChip></span>
          </div>
        </div>
        <div v-if="logs.data?.total > 50" class="adm-pager"><NPagination v-model:page="logPage" :page-size="50" :item-count="logs.data.total" @update:page="logs.load" /></div>
      </StateView>
    </template>
    <template v-if="detail && !detail.revoked_at" #footer>
      <BaseButton variant="danger" @click="revoke">Thu hồi mã</BaseButton>
    </template>
  </DetailDrawer>

  <BaseModal :open="tokenOpen" title="Tạo mã truy cập API" width="560px" @close="tokenOpen = false">
    <div class="adm-grid">
      <div class="field-group"><label>Tên mã *</label><NInput v-model:value="t.name" :maxlength="120" /></div>
      <div class="field-group"><label>Tài khoản dịch vụ *</label><NSelect v-model:value="t.user_id" :options="serviceOptions" /></div>
      <div class="field-group"><label>Phạm vi *</label><NSelect v-model:value="t.scope" :options="scopeOptions" /></div>
      <div class="field-group"><label>Hạn dùng * (tối đa 3 năm)</label><NDatePicker v-model:formatted-value="t.expires_at" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
    </div>
    <div class="field-group"><label>Chức năng được gọi *</label><NSelect v-model:value="t.modules" multiple filterable :options="moduleOptions" /></div>
    <div class="field-group" style="margin-bottom: 0"><label>Ghi chú</label><NInput v-model:value="t.note" :maxlength="500" /></div>
    <template #footer>
      <BaseButton variant="ghost" @click="tokenOpen = false">Hủy</BaseButton>
      <BaseButton :loading="busy" @click="createToken">Cấp mã</BaseButton>
    </template>
  </BaseModal>

  <BaseModal :open="svcOpen" title="Thêm tài khoản dịch vụ" width="460px" @close="svcOpen = false">
    <div class="field-group"><label>Tên đăng nhập *</label><NInput v-model:value="s.username" :maxlength="50" /></div>
    <div class="field-group"><label>Tên hiển thị *</label><NInput v-model:value="s.full_name" :maxlength="120" /></div>
    <div v-if="canRoles" class="field-group"><label>Vai trò (không gồm quản trị)</label><NSelect v-model:value="s.roles" multiple :options="roleOptions" /></div>
    <div class="field-group" style="margin-bottom: 0"><label>Ghi chú</label><NInput v-model:value="s.note" :maxlength="500" /></div>
    <template #footer>
      <BaseButton variant="ghost" @click="svcOpen = false">Hủy</BaseButton>
      <BaseButton :loading="busy" @click="createSvc">Tạo</BaseButton>
    </template>
  </BaseModal>

  <DetailDrawer :open="!!docs" title="Tài liệu API" width="720" @close="docs = null">
    <template v-if="docs">
      <p class="faint">Địa chỉ gốc: <code>{{ docs.base_url }}</code></p>

      <h3 class="adm-h">Các bước kết nối</h3>
      <ol class="adm-doc">
        <li>Tạo <b>tài khoản dịch vụ</b> và gán vai trò vừa đủ.</li>
        <li>Tạo <b>mã truy cập</b> cho tài khoản đó: chọn phạm vi đọc hay ghi, chức năng được gọi và hạn dùng.</li>
        <li>Gửi mã ở header <code>Authorization: Bearer &lt;mã&gt;</code>.</li>
        <li>Giới hạn {{ docs.rate_per_minute }} lượt/phút. Lỗi: <code>401</code> mã sai hoặc hết hạn, <code>403</code> ngoài quyền hoặc phạm vi, <code>429</code> gọi quá giới hạn.</li>
        <li>Ngày dạng <code>YYYY-MM-DD</code>, thời điểm dạng <code>YYYY-MM-DD HH:MM:SS</code> theo giờ máy chủ.</li>
      </ol>
      <pre class="adm-pre">curl -H "Authorization: Bearer &lt;mã&gt;" {{ docs.base_url }}/api/directory/departments</pre>

      <h3 class="adm-h">Webhook ra</h3>
      <p>Hệ thống gửi <code>POST</code> với thân JSON tới địa chỉ đã khai, kèm 4 header:
        <code>X-QTDH-Event</code>, <code>X-QTDH-Delivery</code>, <code>X-QTDH-Timestamp</code>, <code>X-QTDH-Signature</code>.
        Chữ ký là <code>sha256=</code> cộng HMAC-SHA256 (khóa ký, thân gốc) dạng hex.</p>
      <pre class="adm-pre">expected = "sha256=" + hex(hmac_sha256(khoa_ky, than_goc))
hợp lệ khi so sánh thời gian cố định expected == header X-QTDH-Signature</pre>
      <p v-if="listOf(docs.events).length" class="faint">Sự kiện chuẩn: {{ listOf(docs.events).map((e) => `${e.label} (${e.name})`).join('; ') }}.</p>

      <template v-for="s in docSections" :key="s.title">
        <h3 class="adm-h" style="margin-top: 14px">{{ s.title }}</h3>
        <NCollapse>
          <NCollapseItem v-for="m in s.items" :key="m.id" :name="m.id" :title="`${m.name} (${m.endpoints.length})`">
            <p v-if="m.token_allowed === false" class="adm-note">Phân hệ này không gọi được bằng mã truy cập.</p>
            <div v-for="(e, i) in m.endpoints" :key="i" class="mono" style="padding: 2px 0; word-break: break-all">{{ String(e.method || '').toUpperCase() }} {{ e.path }}</div>
          </NCollapseItem>
        </NCollapse>
      </template>
    </template>
  </DetailDrawer>

  <ConfirmModal v-bind="confirm.state" @close="confirm.close" @confirm="confirm.confirm" />
  <SecretModal :items="secrets" title="Mã truy cập API" @close="secrets = []" />
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NCollapse, NCollapseItem, NDatePicker, NInput, NPagination, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import SecretModal from './SecretModal.vue';
import { adminApi } from '@/api/admin';
import { useAuthStore } from '@/stores/auth';
import { fmtDate, fmtDateTime } from '@/utils/format';
import { listOf, useAction, useConfirm, useLoader } from './shared';

const STATE = {
  active: { label: 'Đang dùng', tone: 'done' },
  revoked: { label: 'Đã thu hồi', tone: 'cancelled' },
  expired: { label: 'Hết hạn', tone: 'review' },
  disabled: { label: 'Tài khoản bị khóa', tone: 'review' }
};
const auth = useAuthStore();
const canUsers = computed(() => auth.hasPerm('admin.users.manage'));
const canRoles = computed(() => auth.hasPerm('admin.roles.manage'));

const list = useLoader(async () => {
  const [tk, sv] = await Promise.all([adminApi.tokens(), adminApi.serviceAccounts()]);
  return { tokens: listOf(tk?.items), modules: listOf(tk?.modules), rate: tk?.rate_per_minute, services: listOf(sv) };
});
const tokens = computed(() => list.data?.tokens || []);
const services = computed(() => list.data?.services || []);
const tokenCols = [
  { key: 'name', label: 'Tên mã', minWidth: 180 },
  { key: 'username', label: 'Tài khoản', width: 130 },
  { key: 'scope', label: 'Phạm vi', width: 100 },
  { key: 'modules', label: 'Chức năng được gọi', minWidth: 160, sortable: false },
  { key: 'expires_at', label: 'Hạn dùng', width: 100 },
  { key: 'last_used_at', label: 'Dùng gần nhất', width: 150 },
  { key: 'state', label: 'Trạng thái', width: 120 }
];
const moduleName = (id) => (list.data?.modules || []).find((m) => m.id === id)?.name || id;
const svcCols = [{ key: 'username', label: 'Tài khoản' }, { key: 'full_name', label: 'Tên hiển thị' }, { key: 'roles', label: 'Vai trò' }, { key: 'status', label: 'Trạng thái', width: 110 }, { key: 'tokens', label: 'Mã', width: 70, align: 'right' }];
const serviceOptions = computed(() => services.value.filter((x) => x.status === 'active').map((x) => ({ value: x.id, label: `${x.full_name} (${x.username})` })));
const moduleOptions = computed(() => (list.data?.modules || []).map((m) => ({ value: m.id, label: m.name })));
const scopeOptions = [{ value: 'read', label: 'Chỉ đọc' }, { value: 'write', label: 'Đọc và ghi' }];

const { busy, run, toast } = useAction();
const confirm = useConfirm();
const secrets = ref([]);

const detail = ref(null);
const logPage = ref(1);
const logs = useLoader(() => adminApi.tokenLogs(detail.value.id, { page: logPage.value, size: 50 }));
function openDetail(row) {
  detail.value = row;
  logPage.value = 1;
  logs.data = null;
  logs.load();
}
const detailFields = computed(() => {
  const k = detail.value;
  return [
    ['Tiền tố', `${k.prefix}…`],
    ['Tài khoản', `${k.user_name} (${k.username})`],
    ['Phạm vi', k.scope === 'write' ? 'Đọc và ghi' : 'Chỉ đọc'],
    ['Chức năng', (k.modules || []).join(', ')],
    ['Trạng thái', STATE[k.state]?.label || k.state],
    ['Hết hạn', fmtDate(k.expires_at)],
    ['Dùng gần nhất', `${fmtDateTime(k.last_used_at)}${k.last_used_ip ? ` · ${k.last_used_ip}` : ''}`],
    ['Số lượt', k.use_count ?? 0],
    ['Tạo bởi', `${k.created_by_name || '—'} · ${fmtDateTime(k.created_at)}`],
    ['Ghi chú', k.note || '—']
  ];
});
function revoke() {
  const k = detail.value;
  confirm.ask({
    title: 'Thu hồi mã truy cập',
    message: `Thu hồi "${k.name}"? Hệ thống tích hợp đang dùng mã này sẽ ngừng hoạt động ngay.`,
    okText: 'Thu hồi',
    action: async () => {
      const ok = await run(() => adminApi.revokeToken(k.id), 'Đã thu hồi mã');
      if (ok) {
        detail.value = null;
        list.load();
      }
      return ok;
    }
  });
}

const tokenOpen = ref(false);
const t = reactive({ name: '', user_id: null, scope: 'read', modules: [], expires_at: null, note: '' });
function openToken() {
  if (!serviceOptions.value.length) {
    if (!canUsers.value) return toast.push('Chưa có tài khoản dịch vụ. Nhờ người quản lý tài khoản tạo trước.', 'warn');
    return confirm.ask({
      title: 'Chưa có tài khoản dịch vụ',
      message: 'Mã truy cập chỉ cấp cho tài khoản dịch vụ (tài khoản này không đăng nhập được vào giao diện). Tạo tài khoản dịch vụ trước?',
      okText: 'Tạo tài khoản',
      danger: false,
      action: () => { openSvc(); }
    });
  }
  Object.assign(t, { name: '', user_id: null, scope: 'read', modules: [], expires_at: null, note: '' });
  tokenOpen.value = true;
}
async function createToken() {
  if (!t.name.trim() || !t.user_id || !t.modules.length || !t.expires_at) return toast.push('Điền đủ các trường bắt buộc', 'warn');
  await run(async () => {
    const out = await adminApi.createToken({ ...t, name: t.name.trim() });
    tokenOpen.value = false;
    if (out?.token) secrets.value = [{ label: t.name, value: out.token }];
    list.load();
  }, 'Đã cấp mã truy cập');
}

const svcOpen = ref(false);
const roleOptions = ref([]);
const s = reactive({ username: '', full_name: '', roles: [], note: '' });
async function openSvc() {
  Object.assign(s, { username: '', full_name: '', roles: canRoles.value ? ['staff'] : [], note: '' });
  svcOpen.value = true;
  if (!canRoles.value) return;
  try {
    roleOptions.value = listOf(await adminApi.roles()).filter((r) => r.code !== 'admin').map((r) => ({ value: r.code, label: r.name }));
  } catch {
    roleOptions.value = [{ value: 'staff', label: 'staff' }];
  }
}
async function createSvc() {
  if (!s.username.trim() || !s.full_name.trim()) return toast.push('Điền tên đăng nhập và tên hiển thị', 'warn');
  const body = { username: s.username.trim(), full_name: s.full_name.trim(), roles: s.roles, note: s.note };
  const ok = await run(() => adminApi.createServiceAccount(body), 'Đã tạo tài khoản dịch vụ');
  if (ok) {
    svcOpen.value = false;
    list.load();
  }
}

const docs = ref(null);
const docSections = computed(() => [
  { title: 'Lõi', items: listOf(docs.value?.core) },
  { title: 'Phân hệ', items: listOf(docs.value?.modules) },
  { title: 'Công khai — không cần đăng nhập', items: listOf(docs.value?.public) }
].filter((s) => s.items.length));
function showDocs() {
  run(async () => { docs.value = { ...(await adminApi.apiDocs()), base_url: window.location.origin }; });
}

onMounted(list.load);
</script>
