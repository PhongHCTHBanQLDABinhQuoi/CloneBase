<template>
  <div>
    <PageHeader
      title="Tự động hóa"
      subtitle="Khi một sự kiện xảy ra và thỏa điều kiện thì hệ thống tự thực hiện hành động. Luật chạy dưới danh nghĩa người lưu luật, không vượt quyền của người đó."
    >
      <template v-if="state === 'ready'" #actions>
        <BaseButton variant="secondary" @click="reload">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="openEditor(null, null)">
          <AppIcon name="plus" :size="15" />
          <span>Tạo luật</span>
        </BaseButton>
      </template>
    </PageHeader>

    <StateView :state="state" :message="errorMsg" @retry="reload">
      <div v-if="meta?.listen_mode === 'none'" class="info-banner au-banner">
        Cầu nối sự kiện đang tắt: sự kiện phát sinh trên hệ thống chưa được chuyển tới bộ nghe, luật có thể không tự chạy.
      </div>

      <SubNav :model-value="tab" :tabs="navTabs" aria-label="Phân mục tự động hóa" @update:model-value="switchTab" />

      <div class="au-tiles">
        <StatTile label="Tổng số luật" :value="rules.length" icon="zap" />
        <StatTile label="Đang bật" :value="rules.filter((r) => r.enabled).length" icon="check" tone="ok" />
        <StatTile label="Lần chạy được lưu" :value="runTotal" icon="history" tone="info" />
        <StatTile label="Lần chạy có lỗi" :value="errorCount" icon="alertTriangle" tone="danger" />
      </div>

      <RulesTab
        v-if="tab === 'rules'"
        :rules="rules"
        :meta="meta"
        @open="openRule"
        @changed="reload"
        @create="openEditor(null, null)"
      />
      <RunsList v-else-if="tab === 'runs'" :key="`runs-${version}`" :meta="meta" :rules="rules" @open="openRun" />
      <TemplatesTab v-else :meta="meta" @use="(preset) => openEditor(null, preset)" />
    </StateView>

    <RuleDrawer
      :rule-id="ruleId"
      :meta="meta"
      :version="version"
      @close="closeRule"
      @edit="(rule) => openEditor(rule.id, rule)"
      @test="(rule) => openTest(rule)"
      @changed="reload"
      @open-rule="openRule"
      @open-run="openRun"
    />

    <RunDrawer :run-id="runId" :meta="meta" @close="closeRun" @changed="reload" @open-rule="onRunOpenRule" @open-run="openRun" />

    <RuleEditor
      v-if="editor"
      :meta="meta"
      :rule-id="editor.ruleId"
      :initial="editor.initial"
      @close="editor = null"
      @saved="onSaved"
      @test="openTest"
    />

    <TestModal v-if="test" :meta="meta" :rule="test.rule" :unsaved="test.unsaved" @close="test = null" @ran="reload" @open-run="onTestOpenRun" />
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { automationApi } from '@/api/automation';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatTile from '@/components/ui/StatTile.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import RulesTab from './automation/RulesTab.vue';
import RunsList from './automation/RunsList.vue';
import TemplatesTab from './automation/TemplatesTab.vue';
import RuleDrawer from './automation/RuleDrawer.vue';
import RunDrawer from './automation/RunDrawer.vue';
import RuleEditor from './automation/RuleEditor.vue';
import TestModal from './automation/TestModal.vue';

const dir = useDirectoryStore();
const toast = useToastStore();
const { route, setQuery, getParam } = useUrlQuery();

const TABS = ['rules', 'runs', 'templates'];
const tab = ref(TABS.includes(getParam('tab')) ? getParam('tab') : 'rules');
const ruleId = ref(Number(getParam('rule')) || null);
const runId = ref(Number(getParam('run')) || null);

const meta = ref(null);
const rules = ref([]);
const runCounts = ref({});
const state = ref('loading');
const errorMsg = ref('');
const version = ref(0);
const editor = ref(null);
const test = ref(null);

const runTotal = computed(() => Object.values(runCounts.value).reduce((a, b) => a + Number(b || 0), 0));
const errorCount = computed(() => Number(runCounts.value.failed || 0) + Number(runCounts.value.partial || 0));
const navTabs = computed(() => [
  { key: 'rules', label: 'Luật', count: rules.value.length },
  { key: 'runs', label: 'Nhật ký thực thi', count: errorCount.value },
  { key: 'templates', label: 'Mẫu luật dựng sẵn' }
]);

// Mọi tuyến đều yêu cầu automation.manage: backend trả 403 thì ẩn toàn bộ thao tác.
async function load() {
  errorMsg.value = '';
  try {
    const [m, list, runs] = await Promise.all([automationApi.meta(), automationApi.rules(), automationApi.runs({ size: 1 })]);
    // Sự kiện theo lịch do máy chủ khai riêng; không tải được thì vẫn dùng được các sự kiện khác.
    const s = await automationApi.scheduleMeta().catch(() => null);
    if (s) { m.events = [...m.events, ...s.events]; m.scheduleTables = s.tables; }
    meta.value = m;
    rules.value = Array.isArray(list) ? list : [];
    runCounts.value = runs?.counts || {};
    state.value = 'ready';
  } catch (e) {
    if (e.status === 403) state.value = 'forbidden';
    else if (state.value === 'ready') toast.push(e.message, 'danger');
    else state.value = 'error';
    errorMsg.value = e.message;
  }
}
async function reload() {
  if (state.value !== 'ready') state.value = 'loading';
  await load();
  version.value += 1;
}

function switchTab(next) {
  tab.value = next;
  setQuery({ tab: next === 'rules' ? '' : next });
}
function openRule(id) { ruleId.value = id; setQuery({ rule: id }); }
function closeRule() { ruleId.value = null; setQuery({ rule: '' }); }
function openRun(id) { runId.value = id; setQuery({ run: id }); }
function closeRun() { runId.value = null; setQuery({ run: '' }); }
function onRunOpenRule(id) { runId.value = null; ruleId.value = id; setQuery({ run: '', rule: id }); }
function onTestOpenRun(id) { test.value = null; openRun(id); }

function openEditor(id, initial) { editor.value = { ruleId: id, initial }; }
function openTest(rule, unsaved = null) { test.value = { rule, unsaved }; }
async function onSaved(id) {
  editor.value = null;
  await reload();
  openRule(id);
}

watch(() => [route.query.rule, route.query.run], ([r, x]) => {
  ruleId.value = Number(r) || null;
  runId.value = Number(x) || null;
});

onMounted(() => {
  dir.load();
  load();
  // Mở từ trình thiết kế quy trình: soạn sẵn luật cho đúng sự kiện và đúng quy trình.
  const event = getParam('newEvent');
  if (event) {
    const tpl = Number(getParam('template'));
    setQuery({ newEvent: '', template: '' });
    openEditor(null, {
      event,
      conditions: tpl ? { match: 'all', groups: [{ match: 'all', items: [{ source: 'payload', field: 'template_id', op: 'eq', value: String(tpl) }] }] } : undefined
    });
  }
});
</script>

<style scoped>
.au-banner { margin-bottom: 12px; }
.au-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin: 14px 0; }
@media (max-width: 900px) { .au-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
