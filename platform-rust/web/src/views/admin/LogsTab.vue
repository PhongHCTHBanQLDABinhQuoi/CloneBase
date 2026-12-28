<template>
  <FilterBar v-model="f.q" :placeholder="isAudit ? 'Tìm nội dung, hành động...' : 'Tìm tài khoản, họ tên...'" @update:model-value="debounced">
    <NDatePicker v-model:formatted-value="f.from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Từ ngày" class="adm-sel" @update:formatted-value="apply" />
    <NDatePicker v-model:formatted-value="f.to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Đến ngày" class="adm-sel" @update:formatted-value="apply" />
    <UserSelect v-model="f.user_id" include-inactive placeholder="Người dùng" class="adm-sel" @update:model-value="apply" />
    <template v-if="isAudit">
      <NInput v-model:value="f.action" clearable placeholder="Hành động (vd user.)" class="adm-sel" @update:value="debounced" />
      <NInput v-model:value="f.entity" clearable placeholder="Loại đối tượng" class="adm-sel" @update:value="debounced" />
    </template>
    <template v-else>
      <NSelect v-model:value="f.success" clearable placeholder="Kết quả" :options="successOptions" class="adm-sel" @update:value="apply" />
      <NInput v-model:value="f.ip" clearable placeholder="Địa chỉ IP" class="adm-sel" @update:value="debounced" />
    </template>
    <BaseButton size="sm" variant="secondary" :loading="busy" @click="exportCsv">Xuất CSV</BaseButton>
  </FilterBar>

  <StateView :state="list.state === 'ready' && !list.data.items.length ? 'empty' : list.state" :message="list.message" icon="list" @retry="list.load">
    <DataTable :columns="isAudit ? auditCols : loginCols" :rows="list.data?.items || []" :clickable="isAudit" :pagination="false" :loading="list.loading" @row-click="(r) => setQuery({ id: r.id })">
      <template #cell-created_at="{ row }">{{ fmtDateTime(row.created_at) }}</template>
      <template #cell-action="{ row }">
        <span class="mono">{{ row.action }}</span>
        <div v-if="row.entity" class="faint">{{ row.entity }}{{ row.entity_id ? ` #${row.entity_id}` : '' }}</div>
      </template>
      <template #cell-method="{ row }">{{ METHODS[row.method] || row.method || '—' }}</template>
      <template #cell-success="{ row }"><StatusChip :tone="row.success ? 'done' : 'danger'">{{ row.success ? 'Thành công' : 'Thất bại' }}</StatusChip></template>
    </DataTable>
    <div class="adm-pager">
      <NPagination v-model:page="page" :page-size="50" :item-count="list.data?.total || 0" @update:page="onPage"><template #prefix>{{ list.data?.total }} dòng</template></NPagination>
    </div>
  </StateView>

  <DetailDrawer v-if="isAudit" :open="!!getParam('id')" title="Chi tiết nhật ký" @close="setQuery({ id: '' })">
    <StateView :state="one.state" :message="one.message" @retry="one.load">
      <template v-if="one.data">
        <div class="adm-kv"><span>Thời điểm</span><span>{{ fmtDateTime(one.data.created_at) }}</span></div>
        <div class="adm-kv"><span>Hành động</span><span class="mono">{{ one.data.action }}</span></div>
        <div class="adm-kv"><span>Đối tượng</span><span>{{ one.data.entity || '—' }}{{ one.data.entity_id ? ` #${one.data.entity_id}` : '' }}</span></div>
        <div class="adm-kv"><span>Nội dung</span><span>{{ one.data.summary }}</span></div>
        <div class="adm-kv"><span>IP</span><span>{{ one.data.ip || '—' }}</span></div>
        <pre v-if="one.data.data" class="adm-pre">{{ pretty(one.data.data) }}</pre>
      </template>
    </StateView>
  </DetailDrawer>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { NDatePicker, NInput, NPagination, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { adminApi } from '@/api/admin';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { useUrlState } from '@/composables/useUrlState';
import { fmtDateTime } from '@/utils/format';
import { useAction, useLoader } from './shared';

const props = defineProps({ kind: { type: String, required: true } }); // audit | logins
const isAudit = computed(() => props.kind === 'audit');
const { setQuery, getParam } = useUrlQuery();
const { state: urlState, sync: syncUrl } = useUrlState(
  { q: '', from: '', to: '', user_id: '', action: '', entity: '', success: '', ip: '', page: 1 },
  { types: { from: 'date', to: 'date', page: 'number' }, validators: { page: (v) => v >= 1 } }
);
const f = reactive({
  q: urlState.q || '',
  from: urlState.from || null,
  to: urlState.to || null,
  user_id: urlState.user_id ? Number(urlState.user_id) || null : null,
  action: urlState.action || '',
  entity: urlState.entity || '',
  success: urlState.success || null,
  ip: urlState.ip || ''
});
const page = ref(urlState.page || 1);
const METHODS = { password: 'Mật khẩu', totp: 'Mật khẩu và mã xác thực', backup_code: 'Mật khẩu và mã dự phòng' };
const successOptions = [{ value: '1', label: 'Thành công' }, { value: '0', label: 'Thất bại' }];
const auditCols = [{ key: 'created_at', label: 'Thời điểm', width: 140 }, { key: 'user_name', label: 'Người thực hiện', width: 160 }, { key: 'action', label: 'Hành động', width: 170 }, { key: 'summary', label: 'Nội dung', minWidth: 240 }, { key: 'ip', label: 'IP', width: 120 }];
const loginCols = [{ key: 'created_at', label: 'Thời điểm', width: 140 }, { key: 'username', label: 'Tài khoản', width: 130 }, { key: 'full_name', label: 'Họ tên', width: 150 }, { key: 'success', label: 'Kết quả', width: 110 }, { key: 'reason', label: 'Lý do', width: 150 }, { key: 'method', label: 'Phương thức', width: 170 }, { key: 'ip', label: 'IP', width: 120 }, { key: 'browser', label: 'Trình duyệt', width: 140 }];

function params() {
  const base = { q: f.q.trim(), from: f.from, to: f.to, user_id: f.user_id };
  return isAudit.value ? { ...base, action: f.action, entity: f.entity } : { ...base, success: f.success, ip: f.ip };
}
const list = useLoader(() => (isAudit.value ? adminApi.audit : adminApi.loginHistory)({ ...params(), page: page.value, size: 50 }));
function syncState() {
  syncUrl({
    q: f.q.trim(),
    from: f.from || '',
    to: f.to || '',
    user_id: f.user_id ? String(f.user_id) : '',
    action: isAudit.value ? f.action.trim() : '',
    entity: isAudit.value ? f.entity.trim() : '',
    success: isAudit.value ? '' : (f.success || ''),
    ip: isAudit.value ? '' : f.ip.trim(),
    page: page.value > 1 ? page.value : 1
  });
}
function apply() {
  page.value = 1;
  syncState();
  list.load();
}
function onPage(p) {
  page.value = p;
  syncState();
  list.load();
}
let timer = null;
function debounced() {
  clearTimeout(timer);
  timer = setTimeout(apply, 300);
}
onBeforeUnmount(() => clearTimeout(timer));

const one = useLoader(() => adminApi.auditOne(getParam('id')));
watch(() => (isAudit.value ? getParam('id') : ''), (id) => {
  if (!id) return;
  one.data = null;
  one.load();
}, { immediate: true });
function pretty(s) {
  try {
    return JSON.stringify(JSON.parse(s), null, 2);
  } catch {
    return s;
  }
}
const { busy, run } = useAction();
function exportCsv() {
  run(() => (isAudit.value ? adminApi.exportAudit : adminApi.exportLoginHistory)(params()));
}
onMounted(list.load);
</script>
