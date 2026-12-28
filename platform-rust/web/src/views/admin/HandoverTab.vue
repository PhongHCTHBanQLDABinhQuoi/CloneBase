<template>
  <div class="adm-col">
    <BaseCard>
      <h3 class="adm-h">Bàn giao công việc</h3>
      <div class="adm-grid">
        <div class="field-group"><label>Người bàn giao *</label><UserSelect v-model="f.from" include-inactive @update:model-value="preview = null" /></div>
        <div class="field-group"><label>Người nhận *</label><UserSelect v-model="f.to" :exclude-ids="f.from ? [f.from] : []" @update:model-value="preview = null" /></div>
      </div>
      <BaseButton variant="secondary" :loading="busy" :disabled="!f.from || !f.to" @click="runPreview">Xem trước</BaseButton>

      <div v-if="preview" style="margin-top: 14px">
        <h3 class="adm-h">{{ preview.from.full_name }} → {{ preview.to.full_name }}: {{ preview.total }} mục</h3>
        <NCheckboxGroup v-model:value="picked">
          <div v-for="m in previewModules" :key="m.id" style="padding: 4px 0">
            <NCheckbox :value="m.id">{{ m.name }}: {{ m.items.map((x) => `${x.label} (${x.count})`).join(', ') }}</NCheckbox>
            <div v-for="x in m.items.filter((i) => i.error)" :key="x.label" class="faint" style="color: var(--danger)">{{ x.error }}</div>
          </div>
        </NCheckboxGroup>
        <div class="field-group" style="margin-top: 10px"><label>Ghi chú</label><NInput v-model:value="f.note" type="textarea" :rows="2" :maxlength="1000" /></div>
        <div class="adm-bar" style="margin: 0">
          <NCheckbox v-model:checked="f.disable">Vô hiệu hóa tài khoản người bàn giao sau khi xong</NCheckbox>
          <BaseButton variant="warn" :disabled="!picked.length" @click="execute">Thực hiện bàn giao</BaseButton>
        </div>
      </div>
      <div v-if="done" class="adm-note" style="margin-top: 12px">
        Đã bàn giao {{ done.total }} mục{{ done.disabled_account ? ' và vô hiệu hóa tài khoản' : '' }}.
        <div v-for="(r, i) in done.results.filter((x) => x.error)" :key="i">Lỗi {{ r.module_name }}: {{ r.error }}</div>
      </div>
    </BaseCard>

    <BaseCard v-if="hooks.length">
      <h3 class="adm-h">Phân hệ hỗ trợ bàn giao</h3>
      <div class="adm-row"><span v-for="m in hooks" :key="m.id" class="adm-tag">{{ m.name }}</span></div>
      <p class="faint" style="margin-bottom: 0">Phân hệ không có trong danh sách này phải chuyển việc bằng tay.</p>
    </BaseCard>

    <div>
      <h3 class="adm-h">Nhật ký bàn giao</h3>
      <StateView :state="logs.state === 'ready' && !logs.data.items.length ? 'empty' : logs.state" :message="logs.message" icon="send" @retry="logs.load">
        <DataTable :columns="cols" :rows="logs.data?.items || []" :clickable="false" :pagination="false">
          <template #cell-created_at="{ row }">{{ fmtDateTime(row.created_at) }}</template>
          <template #cell-results="{ row }">{{ row.results.filter((x) => x.count).map((x) => `${x.label}: ${x.count}`).join('; ') || '—' }}</template>
        </DataTable>
        <div v-if="logs.data?.total > 30" class="adm-pager"><NPagination v-model:page="page" :page-size="30" :item-count="logs.data.total" @update:page="logs.load" /></div>
      </StateView>
    </div>
  </div>
  <ConfirmModal v-bind="confirm.state" @close="confirm.close" @confirm="confirm.confirm" />
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NCheckbox, NCheckboxGroup, NInput, NPagination } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { adminApi } from '@/api/admin';
import { fmtDateTime } from '@/utils/format';
import { useAction, useConfirm, useLoader } from './shared';

const f = reactive({ from: null, to: null, note: '', disable: false });
const preview = ref(null);
const picked = ref([]);
const done = ref(null);
const previewModules = computed(() => {
  const m = new Map();
  for (const r of preview.value?.results || []) {
    if (!m.has(r.module)) m.set(r.module, { id: r.module, name: r.module_name, items: [] });
    m.get(r.module).items.push(r);
  }
  return [...m.values()];
});
const page = ref(1);
const logs = useLoader(() => adminApi.handoverLogs({ page: page.value, size: 30 }));
const cols = [
  { key: 'created_at', label: 'Thời điểm', width: 140 },
  { key: 'from_name', label: 'Người giao', width: 150 },
  { key: 'to_name', label: 'Người nhận', width: 150 },
  { key: 'total', label: 'Số mục', width: 80, align: 'right' },
  { key: 'results', label: 'Chi tiết', minWidth: 200, sortable: false },
  { key: 'actor_name', label: 'Thực hiện', width: 140 }
];
const { busy, run } = useAction();
const confirm = useConfirm();

async function runPreview() {
  done.value = null;
  preview.value = null;
  await run(async () => {
    const out = await adminApi.handoverPreview({ from_user_id: f.from, to_user_id: f.to });
    preview.value = out;
    picked.value = [...new Set(out.results.filter((x) => x.count > 0).map((x) => x.module))];
  });
}
function execute() {
  const body = { from_user_id: f.from, to_user_id: f.to, modules: [...picked.value], note: f.note, disable_account: f.disable };
  confirm.ask({
    title: 'Thực hiện bàn giao',
    message: `Chuyển công việc từ ${preview.value.from.full_name} sang ${preview.value.to.full_name}${f.disable ? ' và vô hiệu hóa tài khoản người bàn giao' : ''}? Không hoàn tác tự động được.`,
    okText: 'Bàn giao',
    action: () => run(async () => {
      done.value = await adminApi.handover(body);
      preview.value = null;
      f.note = '';
      f.disable = false;
      page.value = 1;
      logs.load();
    }, 'Đã bàn giao')
  });
}

const hooks = ref([]);
onMounted(async () => {
  logs.load();
  hooks.value = await adminApi.handoverHooks().catch(() => []);
});
</script>
