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
        <div>
          <h3 class="adm-h">Đăng nhập theo {{ u.range.group === 'week' ? 'tuần' : 'ngày' }}</h3>
          <DataTable :columns="loginCols" :rows="u.logins" row-key="period" :clickable="false" :scroll-x="420">
            <template #cell-period="{ row }">{{ fmtDate(row.period) }}</template>
          </DataTable>
        </div>
        <div>
          <h3 class="adm-h">Theo phân hệ</h3>
          <DataTable :columns="modCols" :rows="u.modules" row-key="key" :clickable="false" :scroll-x="420" />
        </div>
      </div>
      <div>
        <h3 class="adm-h">Tài khoản không đăng nhập quá {{ u.range.inactive_days }} ngày</h3>
        <StateView :state="u.inactive.length ? 'ready' : 'empty'">
          <DataTable :columns="inactiveCols" :rows="u.inactive" :clickable="false">
            <template #cell-last_login_at="{ row }">{{ fmtDateTime(row.last_login_at, 'Chưa đăng nhập') }}</template>
          </DataTable>
        </StateView>
      </div>
      <BaseCard>
        <h3 class="adm-h">Lưu trữ</h3>
        <div class="adm-kv"><span>Cơ sở dữ liệu</span><span>{{ fmtSize(u.storage.db_size) }}</span></div>
        <div class="adm-kv"><span>Bản sao lưu</span><span>{{ fmtSize(u.storage.backup_size) }}</span></div>
        <div class="adm-kv"><span>Tệp đã xóa chờ dọn</span><span>{{ u.storage.deleted_files }} tệp · {{ fmtSize(u.storage.deleted_size) }}</span></div>
        <div v-for="m in u.storage.by_module" :key="m.key" class="adm-kv"><span>{{ m.label }}</span><span>{{ m.files }} tệp · {{ fmtSize(m.size) }}</span></div>
        <h3 class="adm-h" style="margin-top: 14px">Người tải lên nhiều nhất</h3>
        <div v-for="(t, i) in u.storage.top_uploaders" :key="i" class="adm-kv"><span>{{ t.full_name || '—' }}</span><span>{{ t.files }} tệp · {{ fmtSize(t.size) }}</span></div>
      </BaseCard>
    </div>
  </StateView>
</template>

<script setup>
import { computed, onMounted, reactive } from 'vue';
import { NDatePicker, NInputNumber, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StateView from '@/components/shared/StateView.vue';
import { adminApi } from '@/api/admin';
import { fmtDate, fmtDateTime, fmtSize } from '@/utils/format';
import { useAction, useLoader } from './shared';

const f = reactive({ from: null, to: null, group: 'day', inactive_days: 60 });
const groupOptions = [{ value: 'day', label: 'Theo ngày' }, { value: 'week', label: 'Theo tuần' }];
const list = useLoader(() => adminApi.usage({ ...f }));
const u = computed(() => list.data);
const loginCols = [{ key: 'period', label: 'Từ ngày' }, { key: 'logins', label: 'Thành công', align: 'right' }, { key: 'failed', label: 'Thất bại', align: 'right' }, { key: 'users', label: 'Số người', align: 'right' }];
const modCols = [{ key: 'label', label: 'Phân hệ' }, { key: 'users', label: 'Số người', width: 100, align: 'right' }, { key: 'actions', label: 'Thao tác', width: 100, align: 'right' }];
const inactiveCols = [{ key: 'full_name', label: 'Họ và tên' }, { key: 'username', label: 'Tài khoản' }, { key: 'department_name', label: 'Phòng ban' }, { key: 'last_login_at', label: 'Đăng nhập gần nhất' }, { key: 'days', label: 'Số ngày', width: 90, align: 'right' }];
const { busy, run } = useAction();
function exportXlsx() {
  run(() => adminApi.exportUsage({ ...f }));
}
onMounted(list.load);
</script>
