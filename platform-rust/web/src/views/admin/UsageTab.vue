<template>
  <div class="adm-bar">
    <div class="adm-row">
      <NDatePicker v-model:formatted-value="f.from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Từ ngày" class="adm-sel" />
      <NDatePicker v-model:formatted-value="f.to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Đến ngày" class="adm-sel" />
      <NSelect v-model:value="f.group" :options="groupOptions" class="adm-sel" />
      <NInputNumber v-model:value="f.inactive_days" :min="1" :max="3650" :precision="0" class="adm-sel"><template #suffix>ngày vắng</template></NInputNumber>
      <BaseButton size="sm" @click="list.load">Xem</BaseButton>
    </div>
    <BaseButton size="sm" variant="secondary" :loading="busy" @click="exportXlsx">Xuất Excel</BaseButton>
  </div>
  <StateView :state="list.state" :message="list.message" @retry="list.load">
    <div v-if="u" class="adm-col">
      <div class="adm-tiles">
        <StatTile label="Lượt đăng nhập" :value="u.totals.logins" :hint="`Thất bại: ${u.totals.failed}`" />
        <StatTile label="Người hoạt động" :value="`${u.totals.active_users}/${u.totals.total_users}`" />
        <StatTile label="Không hoạt động" :value="u.totals.inactive" tone="warn" />
        <StatTile label="Dung lượng tệp" :value="fmtSize(u.storage.size)" :hint="`${u.storage.files} tệp`" />
      </div>
      <div class="adm-split">
        <BaseCard>
          <h3 class="adm-h">Đăng nhập theo {{ u.range.group === 'week' ? 'tuần' : 'ngày' }}</h3>
          <BarList :items="u.logins.map((r) => ({ label: fmtDate(r.period), value: r.logins, note: `${r.logins} lượt · ${r.users} người${r.failed ? ` · ${r.failed} lỗi` : ''}` }))" />
        </BaseCard>
        <BaseCard>
          <h3 class="adm-h">Người dùng hoạt động theo phân hệ</h3>
          <BarList :items="u.modules.map((m) => ({ label: m.label, value: m.users, note: `${m.users} người · ${m.actions} thao tác` }))" />
        </BaseCard>
      </div>
      <div>
        <h3 class="adm-h">Tài khoản không đăng nhập quá {{ u.range.inactive_days }} ngày</h3>
        <StateView :state="u.inactive.length ? 'ready' : 'empty'">
          <div v-if="canManage && checked.length" class="adm-row" style="margin-bottom: 8px">
            <b>Đã chọn {{ checked.length }}</b>
            <BaseButton size="sm" variant="warn" @click="disableChecked">Vô hiệu các tài khoản đã chọn</BaseButton>
          </div>
          <DataTable v-model:checked-keys="checked" :columns="inactiveCols" :rows="u.inactive" :checkable="canManage" :clickable="false">
            <template #cell-last_login_at="{ row }">{{ fmtDateTime(row.last_login_at, 'Chưa đăng nhập') }}</template>
          </DataTable>
        </StateView>
      </div>
      <BaseCard>
        <h3 class="adm-h">Lưu trữ</h3>
        <div class="adm-kv"><span>Cơ sở dữ liệu</span><span>{{ fmtSize(u.storage.db_size) }}</span></div>
        <div class="adm-kv"><span>Bản sao lưu</span><span>{{ fmtSize(u.storage.backup_size) }}</span></div>
        <div class="adm-kv"><span>Tệp đã xóa chờ dọn</span><span>{{ u.storage.deleted_files }} tệp · {{ fmtSize(u.storage.deleted_size) }}</span></div>
        <h3 class="adm-h" style="margin-top: 14px">Dung lượng tệp theo phân hệ</h3>
        <BarList :items="u.storage.by_module.map((m) => ({ label: m.label, value: m.size, note: `${m.files} tệp · ${fmtSize(m.size)}` }))" />
        <h3 class="adm-h" style="margin-top: 14px">Người tải lên nhiều nhất</h3>
        <div v-for="(t, i) in u.storage.top_uploaders" :key="i" class="adm-kv"><span>{{ t.full_name || '—' }}</span><span>{{ t.files }} tệp · {{ fmtSize(t.size) }}</span></div>
      </BaseCard>
    </div>
  </StateView>
  <ConfirmModal v-bind="confirm.state" @close="confirm.close" @confirm="confirm.confirm" />
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import BarList from './BarList.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { useAuthStore } from '@/stores/auth';
import { NDatePicker, NInputNumber, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StateView from '@/components/shared/StateView.vue';
import { adminApi } from '@/api/admin';
import { fmtDate, fmtDateTime, fmtSize } from '@/utils/format';
import { useAction, useConfirm, useLoader } from './shared';

const f = reactive({ from: null, to: null, group: 'day', inactive_days: 60 });
const groupOptions = [{ value: 'day', label: 'Theo ngày' }, { value: 'week', label: 'Theo tuần' }];
const list = useLoader(() => adminApi.usage({ ...f }));
const u = computed(() => list.data);
const inactiveCols = [{ key: 'full_name', label: 'Họ và tên' }, { key: 'username', label: 'Tài khoản' }, { key: 'department_name', label: 'Phòng ban' }, { key: 'last_login_at', label: 'Đăng nhập gần nhất' }, { key: 'days', label: 'Số ngày', width: 90, align: 'right' }];
const { busy, run, toast } = useAction();
function exportXlsx() {
  run(() => adminApi.exportUsage({ ...f }));
}
const auth = useAuthStore();
const canManage = computed(() => auth.hasPerm('admin.users.manage'));
const checked = ref([]);
const confirm = useConfirm();
watch(u, () => { checked.value = []; });
function disableChecked() {
  const names = checked.value.map((id) => u.value.inactive.find((x) => x.id === id)?.full_name || `#${id}`);
  const shown = names.slice(0, 5).join(', ') + (names.length > 5 ? ` và ${names.length - 5} người khác` : '');
  const ids = [...checked.value];
  confirm.ask({
    title: 'Vô hiệu tài khoản bỏ quên',
    message: `Vô hiệu ${ids.length} tài khoản: ${shown}?`,
    okText: 'Vô hiệu',
    action: () => run(async () => {
      const out = await adminApi.bulkUsers({ action: 'disable', ids });
      if (out?.skipped?.length) toast.push(`Bỏ qua: ${out.skipped.join('; ')}`, 'warn', 8000);
      list.load();
    }, 'Đã vô hiệu các tài khoản đã chọn')
  });
}
onMounted(list.load);
</script>
