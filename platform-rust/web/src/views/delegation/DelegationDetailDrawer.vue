<template>
  <DetailDrawer :open="!!delegationId" title="Chi tiết ủy quyền" @close="$emit('close')">
    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <template v-if="item">
        <div class="dl-chips">
          <StatusChip :tone="STATE_TONES[item.state] || 'todo'">{{ stateLabels[item.state] || item.state }}</StatusChip>
        </div>
        <dl class="dl-kv">
          <dt>Người ủy quyền</dt>
          <dd>{{ item.principal_name || '—' }}<div v-if="item.principal_department_name" class="faint">{{ item.principal_department_name }}</div></dd>
          <dt>Người nhận</dt>
          <dd>{{ item.delegate_name || '—' }}<div v-if="item.delegate_department_name" class="faint">{{ item.delegate_department_name }}</div></dd>
          <dt>Phạm vi</dt>
          <dd class="dl-chips">
            <StatusChip v-for="c in item.scopes || []" :key="c" tone="accent">{{ scopeLabels[c] || c }}</StatusChip>
          </dd>
          <template v-if="item.limit_names?.request_types?.length">
            <dt>Chỉ loại đề xuất</dt>
            <dd>{{ item.limit_names.request_types.join(', ') }}</dd>
          </template>
          <template v-if="item.limit_names?.workflow_templates?.length">
            <dt>Chỉ quy trình</dt>
            <dd>{{ item.limit_names.workflow_templates.join(', ') }}</dd>
          </template>
          <dt>Bắt đầu</dt>
          <dd class="tabular">{{ fmtDateTime(item.start_at) }}</dd>
          <dt>Kết thúc</dt>
          <dd class="tabular">{{ fmtDateTime(item.end_at) }}</dd>
          <dt>Ghi chú</dt>
          <dd class="dl-pre">{{ item.note || '—' }}</dd>
          <dt>Người tạo</dt>
          <dd>{{ item.created_by_name || '—' }}<div class="faint">{{ fmtDateTime(item.created_at) }}</div></dd>
          <template v-if="item.state === 'cancelled'">
            <dt>Người hủy</dt>
            <dd>{{ item.cancelled_by_name || '—' }}<div class="faint">{{ fmtDateTime(item.cancelled_at) }}</div></dd>
            <dt>Lý do hủy</dt>
            <dd class="dl-pre">{{ item.cancel_reason || '—' }}</dd>
          </template>
        </dl>

        <h3 class="dl-log-title">Đã xử lý thay mặt<span v-if="log.length" class="faint tabular"> · {{ log.length }}</span></h3>
        <p v-if="logError" class="error-banner" role="alert">{{ logError }}</p>
        <p v-else-if="!log.length" class="faint">Người nhận chưa xử lý thay việc nào theo ủy quyền này.</p>
        <ul v-else class="dl-log">
          <li v-for="a in log" :key="a.id">
            <div><b>{{ a.action_name }}</b> · {{ a.module_name }}</div>
            <RouterLink v-if="a.link" :to="a.link">{{ a.title }}</RouterLink>
            <span v-else class="faint">Phiếu #{{ a.object_id }} — bạn không có quyền xem nội dung</span>
            <div class="faint tabular">{{ a.actor_name }} · {{ fmtDateTime(a.created_at) }}</div>
          </li>
        </ul>
      </template>
    </StateView>

    <template v-if="item?.can_cancel || item?.can_edit" #footer>
      <BaseButton v-if="item.can_edit" variant="secondary" size="sm" @click="$emit('edit', item)">Gia hạn / sửa phạm vi</BaseButton>
      <BaseButton v-if="item.can_cancel" variant="danger" size="sm" @click="confirmOpen = true">
        {{ item.state === 'active' ? 'Hủy trước hạn' : 'Hủy ủy quyền' }}
      </BaseButton>
    </template>
  </DetailDrawer>

  <ConfirmModal
    :open="confirmOpen"
    title="Hủy ủy quyền"
    message="Người được ủy quyền sẽ không còn xử lý thay được nữa. Thao tác này không hoàn tác được."
    ok-text="Xác nhận hủy"
    cancel-text="Đóng"
    reason-mode="optional"
    reason-label="Lý do hủy"
    danger
    :loading="acting"
    @close="confirmOpen = false"
    @confirm="doCancel"
  />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { delegationApi } from '@/api/delegation';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { STATE_TONES } from './delegationState';

const props = defineProps({
  delegationId: { type: Number, default: null },
  scopeLabels: { type: Object, default: () => ({}) },
  stateLabels: { type: Object, default: () => ({}) }
});
const emit = defineEmits(['close', 'changed', 'edit']);
const log = ref([]);
const logError = ref('');
const toast = useToastStore();

const item = ref(null);
const loading = ref(false);
const errorStatus = ref(0);
const errorMsg = ref('');
const confirmOpen = ref(false);
const acting = ref(false);
let seq = 0;

const viewState = computed(() => {
  if (loading.value) return 'loading';
  if (errorStatus.value === 403) return 'forbidden';
  if (errorStatus.value === 404) return 'not-found';
  return errorMsg.value ? 'error' : 'ready';
});

async function load() {
  const current = ++seq;
  item.value = null;
  errorStatus.value = 0;
  errorMsg.value = '';
  log.value = [];
  logError.value = '';
  if (!props.delegationId) return;
  loading.value = true;
  try {
    const res = await delegationApi.detail(props.delegationId);
    if (current === seq) {
      item.value = res;
      delegationApi.actions(props.delegationId)
        .then((r) => { if (current === seq) log.value = r; })
        .catch((e) => { if (current === seq) logError.value = `Không tải được nhật ký: ${e.message}`; });
    }
  } catch (e) {
    if (current === seq) {
      errorStatus.value = e.status || 0;
      errorMsg.value = e.message || 'Không tải được ủy quyền.';
    }
  } finally {
    if (current === seq) loading.value = false;
  }
}

async function doCancel(reason) {
  if (reason.length > 2000) {
    toast.push('Lý do hủy tối đa 2000 ký tự.', 'danger');
    return;
  }
  acting.value = true;
  try {
    await delegationApi.cancel(props.delegationId, reason);
    toast.push('Đã hủy ủy quyền.', 'ok');
    confirmOpen.value = false;
    emit('changed');
    await load();
  } catch (e) {
    toast.push(e.message || 'Không hủy được ủy quyền.', 'danger');
    confirmOpen.value = false;
    await load();
  } finally {
    acting.value = false;
  }
}

defineExpose({ reload: load });

watch(() => props.delegationId, () => {
  confirmOpen.value = false;
  load();
}, { immediate: true });
</script>

<style scoped>
.dl-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.dl-kv { display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: 0 14px; margin: 12px 0 0; font-size: 13.5px; }
.dl-kv dt, .dl-kv dd { margin: 0; padding: 10px 0; border-bottom: 1px solid var(--border); }
.dl-kv dt { color: var(--ink-faint); font-weight: 500; }
.dl-pre { white-space: pre-wrap; overflow-wrap: anywhere; }
.dl-log-title { font-size: 14px; margin: 18px 0 8px; }
.dl-log { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; font-size: 13px; }
.dl-log li { padding-bottom: 10px; border-bottom: 1px solid var(--border); overflow-wrap: anywhere; }
@media (max-width: 480px) { .dl-kv { grid-template-columns: 1fr; } .dl-kv dt { border-bottom: none; padding-bottom: 0; } }
</style>
