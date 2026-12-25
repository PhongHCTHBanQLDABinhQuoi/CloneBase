<template>
  <DetailDrawer :open="!!runId" :width="640" :title="run ? `Lần chạy #${run.id}: ${run.rule_name}` : 'Chi tiết lần chạy'" @close="$emit('close')">
    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <template v-if="run">
        <div class="au-head">
          <StatusChip :tone="runStatus(run.status).tone">{{ runStatus(run.status).label }}</StatusChip>
          <span class="muted">{{ run.event_label }}, {{ fmtDateTime(run.started_at) }}</span>
        </div>

        <h4>Kết quả từng hành động</h4>
        <ul v-if="run.results?.length" class="au-results">
          <li v-for="r in run.results" :key="r.index">
            <span :class="r.ok ? 'au-ok' : 'au-err'"><AppIcon :name="r.ok ? 'check' : 'x'" :size="15" /></span>
            <div class="au-grow">
              <b>{{ meta?.actions?.[r.type] || r.type }}</b><small v-if="r.ms != null" class="faint tabular"> · {{ fmtNumber(r.ms) }} ms</small>
              <div :class="r.ok ? 'faint' : 'au-err'">{{ r.message }}</div>
            </div>
            <BaseButton v-if="!r.ok && retryable" variant="secondary" size="sm" :disabled="busy" @click="retry(r.index)">Chạy lại bước này</BaseButton>
            <BaseButton v-if="r.ref?.link && canOpen(router, r.ref.link)" variant="secondary" size="sm" @click="router.push(r.ref.link)">Mở</BaseButton>
          </li>
        </ul>
        <p v-else class="muted">{{ run.reason || 'Không có hành động nào được chạy' }}</p>

        <dl class="au-kv">
          <dt>Luật</dt><dd>{{ run.rule_name }}</dd>
          <dt>Sự kiện</dt><dd>{{ run.event_label }}<div class="mono">{{ run.event }}</div></dd>
          <dt>Kích hoạt</dt><dd>{{ TRIGGER[run.trigger] || run.trigger }}<template v-if="run.triggered_by_name">, bởi {{ run.triggered_by_name }}</template></dd>
          <dt>Chạy dưới danh nghĩa</dt><dd>{{ run.run_as_name || '—' }}</dd>
          <dt>Cấp trong chuỗi</dt><dd>{{ run.depth }}<div v-if="run.chain_names?.length" class="faint">Sau luật: {{ run.chain_names.join(', ') }}</div></dd>
          <dt>Kết thúc</dt><dd>{{ fmtDateTime(run.finished_at) }}<template v-if="run.duration_ms != null">, {{ fmtNumber(run.duration_ms) }} ms</template></dd>
          <template v-if="run.reason"><dt>Lý do</dt><dd class="au-err">{{ run.reason }}</dd></template>
          <template v-if="run.retry_of">
            <dt>Chạy lại của</dt><dd><button type="button" class="au-link" @click="$emit('open-run', run.retry_of)">Lần chạy #{{ run.retry_of }}</button></dd>
          </template>
          <template v-if="run.retries?.length">
            <dt>Đã chạy lại</dt>
            <dd>
              <div v-for="x in run.retries" :key="x.id">
                <button type="button" class="au-link" @click="$emit('open-run', x.id)">#{{ x.id }}</button>
                <StatusChip :tone="runStatus(x.status).tone">{{ runStatus(x.status).label }}</StatusChip>
              </div>
            </dd>
          </template>
        </dl>

        <div class="au-payhead">
          <h4>Dữ liệu sự kiện (đã rút gọn, bỏ trường nhạy cảm)</h4>
          <BaseButton variant="ghost" size="sm" @click="copy"><AppIcon name="copy" :size="14" /><span>Sao chép</span></BaseButton>
        </div>
        <pre class="au-pre">{{ JSON.stringify(run.payload, null, 2) }}</pre>
      </template>
    </StateView>

    <template v-if="run && run.rule_exists" #footer>
      <BaseButton variant="secondary" size="sm" @click="$emit('open-rule', run.rule_id)">Xem luật</BaseButton>
      <BaseButton v-if="retryable" size="sm" :loading="busy" @click="retry()">Chạy lại hành động lỗi</BaseButton>
    </template>
  </DetailDrawer>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { automationApi } from '@/api/automation';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard, fmtDateTime, fmtNumber } from '@/utils/format';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import { canOpen, runStatus, TRIGGER } from './meta';

const props = defineProps({
  runId: { type: Number, default: null },
  meta: { type: Object, default: null }
});
const emit = defineEmits(['close', 'changed', 'open-rule', 'open-run']);
const router = useRouter();
const toast = useToastStore();

const run = ref(null);
const errorMsg = ref('');
const errorStatus = ref(0);
const busy = ref(false);
let seq = 0;

const viewState = computed(() => {
  if (errorMsg.value) return errorStatus.value === 404 ? 'not-found' : errorStatus.value === 403 ? 'forbidden' : 'error';
  return run.value ? 'ready' : 'loading';
});
const retryable = computed(() => ['failed', 'partial'].includes(run.value?.status) && !run.value?.retried_at);

async function load() {
  const my = ++seq;
  run.value = null;
  errorMsg.value = '';
  if (!props.runId) return;
  try {
    const r = await automationApi.run(props.runId);
    if (my === seq) run.value = r;
  } catch (e) {
    if (my === seq) { errorMsg.value = e.message; errorStatus.value = e.status; }
  }
}

async function retry(step) {
  busy.value = true;
  try {
    const r = await automationApi.retryRun(run.value.id, step);
    toast.push(r.status === 'success' ? 'Chạy lại thành công' : 'Chạy lại vẫn lỗi', r.status === 'success' ? 'ok' : 'danger');
    emit('changed');
    emit('open-run', r.runId);
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}

async function copy() {
  const ok = await copyToClipboard(JSON.stringify(run.value.payload, null, 2));
  toast.push(ok ? 'Đã sao chép' : 'Không sao chép được', ok ? 'ok' : 'danger');
}

watch(() => props.runId, load, { immediate: true });
</script>

<style scoped>
.au-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
h4 { margin: 16px 0 8px; font-size: 14px; }
.au-results { list-style: none; margin: 0 0 14px; padding: 0; }
.au-results li { display: flex; gap: 10px; align-items: flex-start; padding: 9px 0; border-bottom: 1px solid var(--border); }
.au-grow { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.au-ok { color: var(--ok); }
.au-err { color: var(--danger); }
.au-kv { display: grid; grid-template-columns: 160px minmax(0, 1fr); gap: 8px 12px; margin: 0; font-size: 13.5px; }
.au-kv dt { color: var(--ink-faint); }
.au-kv dd { margin: 0; overflow-wrap: anywhere; }
.au-link { border: none; background: none; padding: 0; margin-right: 6px; color: var(--accent); font: inherit; cursor: pointer; text-decoration: underline; }
.au-payhead { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.au-pre { background: var(--surface-3); border-radius: var(--r); padding: 12px; font-family: var(--mono); font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 560px) { .au-kv { grid-template-columns: 1fr; gap: 2px; } }
</style>
