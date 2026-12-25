<template>
  <DetailDrawer :open="!!ruleId" :width="860" :title="rule?.name || 'Chi tiết luật'" @close="$emit('close')">
    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <template v-if="rule">
        <div class="au-head">
          <StatusChip :tone="rule.enabled ? 'done' : 'todo'">{{ rule.enabled ? 'Đang bật' : 'Đang tắt' }}</StatusChip>
          <span class="muted">{{ rule.description }}</span>
        </div>
        <div v-if="!rule.run_as_ok" class="error-banner au-block" role="alert">
          <span>{{ rule.run_as_error }}. Mở “Sửa luật” và lưu lại để luật chạy dưới danh nghĩa của bạn.</span>
        </div>

        <h4>Nội dung luật</h4>
        <dl class="au-kv">
          <dt>Khi</dt><dd>{{ rule.event_label }}<template v-if="rule.schedule"> — {{ scheduleText(rule.schedule, rule.event) }}</template></dd>
          <dt>Và</dt><dd>{{ conditionText(meta, rule.conditions) }}</dd>
          <dt>Thì</dt>
          <dd><div v-for="(a, i) in rule.actions" :key="a.id || i">{{ i + 1 }}. {{ actionText(meta, dir, a) }}</div></dd>
        </dl>

        <h4>Thông tin</h4>
        <dl class="au-kv">
          <dt>Chạy dưới danh nghĩa</dt><dd>{{ rule.run_as_name || '—' }}<div class="faint">Người lưu luật gần nhất; hành động được kiểm quyền theo người này</div></dd>
          <dt>Số lần chạy</dt><dd class="tabular">{{ rule.run_count || 0 }} (thành công {{ rule.success_count || 0 }}, lỗi {{ rule.fail_count || 0 }})</dd>
          <dt>Không khớp điều kiện</dt><dd class="tabular">{{ rule.nomatch_count || 0 }}</dd>
          <dt>Bỏ qua do không có quyền xem</dt><dd class="tabular">{{ rule.denied_count || 0 }}</dd>
          <dt>Bỏ qua chống vòng lặp</dt><dd class="tabular">{{ rule.loop_skip_count || 0 }}</dd>
          <dt>Sự kiện gần nhất</dt><dd>{{ fmtDateTime(rule.last_event_at, 'Chưa có') }}</dd>
          <dt>Tạo</dt><dd>{{ rule.created_by_name || '—' }}, {{ fmtDateTime(rule.created_at) }}</dd>
          <dt>Sửa lần cuối</dt><dd>{{ rule.updated_by_name || '—' }}, {{ fmtDateTime(rule.updated_at) }}</dd>
        </dl>

        <HookPanel v-if="rule.event === 'schedule.on.webhook'" :rule-id="rule.id" />
        <h4>Nhật ký thực thi</h4>
        <RunsList :key="`${rule.id}-${version}`" :meta="meta" :rule-id="rule.id" @open="(id) => $emit('open-run', id)" />
      </template>
    </StateView>

    <template v-if="rule" #footer>
      <BaseButton variant="danger" size="sm" @click="confirmDelete = true">Xóa luật</BaseButton>
      <BaseButton variant="secondary" size="sm" :loading="busy === 'duplicate'" @click="duplicate">Nhân bản</BaseButton>
      <BaseButton variant="secondary" size="sm" :loading="busy === 'toggle'" @click="toggle">{{ rule.enabled ? 'Tắt luật' : 'Bật luật' }}</BaseButton>
      <BaseButton variant="secondary" size="sm" @click="$emit('test', rule)">Chạy thử</BaseButton>
      <BaseButton size="sm" @click="$emit('edit', rule)">Sửa luật</BaseButton>
    </template>
  </DetailDrawer>

  <ConfirmModal
    :open="confirmDelete"
    title="Xóa luật tự động"
    :message="`Xóa luật “${rule?.name || ''}”? Nhật ký thực thi vẫn được giữ.`"
    ok-text="Xóa luật"
    danger
    :loading="busy === 'delete'"
    @close="confirmDelete = false"
    @confirm="remove"
  />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { automationApi } from '@/api/automation';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime } from '@/utils/format';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import RunsList from './RunsList.vue';
import HookPanel from './HookPanel.vue';
import { actionText, conditionText, scheduleText } from './meta';

const props = defineProps({
  ruleId: { type: Number, default: null },
  meta: { type: Object, default: null },
  version: { type: Number, default: 0 }
});
const emit = defineEmits(['close', 'edit', 'test', 'changed', 'open-rule', 'open-run']);
const dir = useDirectoryStore();
const toast = useToastStore();

const rule = ref(null);
const loading = ref(false);
const errorMsg = ref('');
const errorStatus = ref(0);
const busy = ref('');
const confirmDelete = ref(false);
let seq = 0;

const viewState = computed(() => {
  if (errorMsg.value) return errorStatus.value === 404 ? 'not-found' : errorStatus.value === 403 ? 'forbidden' : 'error';
  return loading.value || !rule.value || !props.meta ? 'loading' : 'ready';
});

async function load() {
  const my = ++seq;
  errorMsg.value = '';
  if (!props.ruleId) { rule.value = null; return; }
  if (rule.value?.id !== props.ruleId) { rule.value = null; loading.value = true; }
  try {
    const r = await automationApi.rule(props.ruleId);
    if (my === seq) rule.value = r;
  } catch (e) {
    if (my === seq) { rule.value = null; errorMsg.value = e.message; errorStatus.value = e.status; }
  } finally {
    if (my === seq) loading.value = false;
  }
}

async function act(name, fn) {
  busy.value = name;
  try { await fn(); } catch (e) { toast.push(e.message, 'danger'); } finally { busy.value = ''; }
}
const toggle = () => act('toggle', async () => {
  await automationApi.toggleRule(rule.value.id, !rule.value.enabled);
  toast.push('Đã đổi trạng thái luật', 'ok');
  emit('changed');
});
const duplicate = () => act('duplicate', async () => {
  const r = await automationApi.duplicateRule(rule.value.id);
  toast.push('Đã nhân bản (bản sao đang tắt để xem lại)', 'ok');
  emit('changed');
  emit('open-rule', r.id);
});
const remove = () => act('delete', async () => {
  await automationApi.deleteRule(rule.value.id);
  confirmDelete.value = false;
  toast.push('Đã xóa luật', 'ok');
  emit('close');
  emit('changed');
});

watch(() => [props.ruleId, props.version], load, { immediate: true });
</script>

<style scoped>
.au-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 10px; }
.au-block { margin-bottom: 10px; }
h4 { margin: 16px 0 8px; font-size: 14px; }
.au-kv { display: grid; grid-template-columns: 190px minmax(0, 1fr); gap: 8px 12px; margin: 0; font-size: 13.5px; }
.au-kv dt { color: var(--ink-faint); }
.au-kv dd { margin: 0; overflow-wrap: anywhere; }
@media (max-width: 560px) { .au-kv { grid-template-columns: 1fr; gap: 2px; } }
</style>
