<template>
  <BaseModal open :title="ruleId ? 'Sửa luật tự động' : 'Tạo luật tự động'" width="900px" :mask-closable="false" @close="$emit('close')">
    <div v-if="ruleId" class="info-banner au-gap">Khi lưu, luật chạy dưới danh nghĩa của bạn và từng hành động được kiểm theo quyền của bạn.</div>

    <div class="field-group"><label>Tên luật *</label><NInput v-model:value="st.name" :maxlength="200" placeholder="VD: Giao việc mua sắm sau khi đề xuất được duyệt" /></div>
    <div class="field-group"><label>Mô tả</label><NInput v-model:value="st.description" :maxlength="1000" /></div>
    <NCheckbox v-model:checked="st.enabled">Bật luật sau khi lưu</NCheckbox>

    <h4>Khi</h4>
    <NSelect v-model:value="st.event" :options="eventOptions" filterable aria-label="Sự kiện" />
    <ScheduleFields v-if="timed" :model-value="st.schedule" :event="st.event" :tables="meta.scheduleTables || []" />
    <p v-else class="faint">{{ objectLabel ? `Đối tượng đọc lại: ${objectLabel}` : 'Sự kiện này chỉ có dữ liệu đi kèm (không đọc lại đối tượng)' }}</p>

    <h4>Và</h4>
    <p v-if="!st.conditions.groups.length" class="muted">Không có điều kiện: chạy với mọi sự kiện.</p>
    <NSelect v-else v-model:value="st.conditions.match" class="au-gap" :options="groupMatchOptions" />
    <div v-for="(g, gi) in st.conditions.groups" :key="g._k" class="au-box">
      <div class="au-boxhead">
        <b>Nhóm {{ gi + 1 }}</b>
        <NSelect v-model:value="g.match" class="au-match" :options="itemMatchOptions" />
        <BaseButton variant="ghost" size="sm" aria-label="Bỏ nhóm" @click="st.conditions.groups.splice(gi, 1)"><AppIcon name="trash" :size="14" /></BaseButton>
      </div>
      <div v-for="(it, ii) in g.items" :key="it._k" class="au-item">
        <NSelect v-model:value="it.source" :options="sourceOptions" />
        <FieldInput v-model="it.field" :suggestions="it.source === 'object' ? objectFields : payloadFields" />
        <NSelect v-model:value="it.op" :options="opOptions" />
        <NInput v-if="!['empty', 'not_empty'].includes(it.op)" v-model:value="it.value" :maxlength="500" placeholder="Giá trị" />
        <span v-else />
        <BaseButton variant="ghost" size="sm" aria-label="Bỏ điều kiện" @click="g.items.splice(ii, 1)"><AppIcon name="x" :size="14" /></BaseButton>
      </div>
      <BaseButton variant="secondary" size="sm" :disabled="g.items.length >= 20" @click="g.items.push(newItem('', 'eq'))">Thêm điều kiện</BaseButton>
    </div>
    <BaseButton variant="secondary" size="sm" :disabled="st.conditions.groups.length >= 10" @click="addGroup">Thêm nhóm điều kiện</BaseButton>
    <p class="faint">So sánh không phân biệt hoa thường, có dấu hay không dấu. Trường của đối tượng chỉ đọc được khi người lưu luật có quyền xem đối tượng.</p>

    <h4>Thì</h4>
    <p class="faint">Các hành động chạy lần lượt; hành động lỗi được ghi nhật ký và có thể chạy lại.</p>
    <div v-for="(a, i) in st.actions" :key="a._k" class="au-box">
      <div class="au-boxhead">
        <b>{{ i + 1 }}.</b>
        <NSelect class="au-match" :value="a.type" :options="actionOptions" aria-label="Loại hành động" @update:value="(t) => changeType(i, t)" />
        <BaseButton variant="ghost" size="sm" :disabled="i === 0" aria-label="Chuyển lên" @click="move(i, -1)"><AppIcon name="arrowUp" :size="14" /></BaseButton>
        <BaseButton variant="ghost" size="sm" :disabled="i === st.actions.length - 1" aria-label="Chuyển xuống" @click="move(i, 1)"><AppIcon name="arrowDown" :size="14" /></BaseButton>
        <BaseButton variant="ghost" size="sm" aria-label="Bỏ hành động" @click="st.actions.splice(i, 1)"><AppIcon name="trash" :size="14" /></BaseButton>
      </div>
      <ActionEditor :action="a" :meta="meta" :all-fields="allFields" :rule-id="ruleId" />
    </div>
    <BaseButton variant="secondary" size="sm" :disabled="st.actions.length >= 10" @click="st.actions.push(keyed(blankAction('notify')))">Thêm hành động</BaseButton>

    <details class="au-vars">
      <summary>Biến dùng trong tiêu đề, nội dung</summary>
      <p v-pre><code>{{id}}</code>, <code>{{title}}</code>, <code>{{actor_id}}</code>, <code>{{actor_name}}</code>, <code>{{event_label}}</code>, <code>{{rule_name}}</code>, <code>{{link}}</code>, <code>{{today}}</code>, <code>{{now}}</code>.</p>
      <p>Trường của dữ liệu sự kiện: <code v-for="f in payloadFields" :key="f">{{ wrap(f) }} </code></p>
      <p v-pre>Kết quả bước trước (dùng từ hành động thứ hai): <code>{{step1.id}}</code>, <code>{{step1.link}}</code>, <code>{{step1.message}}</code>; đổi số theo thứ tự hành động.</p>
      <p v-if="objectFields.length">Trường của đối tượng: <code v-for="f in objectFields" :key="f">{{ wrap(`obj.${f}`) }} </code></p>
      <p v-pre>Bộ lọc: <code>{{requester_id|name}}</code> đổi mã người thành họ tên; <code>{{obj.due_date|date}}</code> định dạng ngày/tháng/năm.</p>
    </details>

    <template #footer>
      <BaseButton variant="secondary" @click="tryTest">Chạy thử</BaseButton>
      <BaseButton variant="ghost" :disabled="saving" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="saving" @click="save">Lưu luật</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { automationApi } from '@/api/automation';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import ActionEditor from './ActionEditor.vue';
import FieldInput from './FieldInput.vue';
import ScheduleFields from './ScheduleFields.vue';
import { blankAction, toOptions } from './meta';

const props = defineProps({
  meta: { type: Object, required: true },
  ruleId: { type: Number, default: null },
  initial: { type: Object, default: null }
});
const emit = defineEmits(['close', 'saved', 'test']);
const toast = useToastStore();

let seq = 0;
const keyed = (o) => ({ ...o, _k: ++seq });

function buildState() {
  const src = JSON.parse(JSON.stringify(props.initial || {}));
  const actions = (src.actions?.length ? src.actions : [blankAction('notify')]).map((a) => {
    const blank = blankAction(a.type)?.config || {};
    return keyed({ id: a.id, type: a.type, config: { ...blank, ...(a.config || {}) } });
  });
  return {
    name: src.name || '',
    description: src.description || '',
    event: src.event || 'request.approved',
    enabled: src.enabled !== false,
    template_key: src.template_key || undefined,
    schedule: { time: '08:00', weekday: 1, day: 'last', days_before: 1, source: 'task', table_id: null, column_id: null, ...(src.schedule || {}) },
    conditions: {
      match: src.conditions?.match === 'any' ? 'any' : 'all',
      groups: (src.conditions?.groups || []).map((g) => keyed({ match: g.match === 'any' ? 'any' : 'all', items: (g.items || []).map((it) => keyed(it)) }))
    },
    actions
  };
}
const st = reactive(buildState());
const saving = ref(false);

const eventDef = computed(() => props.meta.events.find((e) => e.name === st.event));
const payloadFields = computed(() => eventDef.value?.fields || []);
const objectFields = computed(() => eventDef.value?.object?.fields || []);
const objectLabel = computed(() => eventDef.value?.object?.label || '');
const allFields = computed(() => [...payloadFields.value, ...objectFields.value.map((f) => `obj.${f}`)]);
const wrap = (f) => `{{${f}}}`;
const timed = computed(() => st.event.startsWith('schedule.'));

const eventOptions = computed(() => {
  const groups = [...new Set(props.meta.events.map((e) => e.group))];
  return groups.map((g) => ({
    type: 'group',
    label: g,
    key: g,
    children: props.meta.events.filter((e) => e.group === g).map((e) => ({ value: e.name, label: e.label }))
  }));
});
const opOptions = computed(() => toOptions(props.meta.ops));
const actionOptions = computed(() => toOptions(props.meta.actions));
const sourceOptions = computed(() => [
  { value: 'payload', label: 'Dữ liệu sự kiện' },
  { value: 'object', label: 'Đối tượng đọc lại', disabled: !objectLabel.value }
]);
const groupMatchOptions = [{ value: 'all', label: 'Tất cả nhóm điều kiện đúng (VÀ)' }, { value: 'any', label: 'Một nhóm bất kỳ đúng (HOẶC)' }];
const itemMatchOptions = [{ value: 'all', label: 'Tất cả điều kiện đúng (VÀ)' }, { value: 'any', label: 'Một điều kiện bất kỳ đúng (HOẶC)' }];

const newItem = (field, op) => keyed({ source: 'payload', field, op, value: '' });
function addGroup() { st.conditions.groups.push(keyed({ match: 'all', items: [newItem('title', 'contains')] })); }
function changeType(i, type) { st.actions[i] = keyed(blankAction(type)); }
function move(i, d) { const [a] = st.actions.splice(i, 1); st.actions.splice(i + d, 0, a); }

function body() {
  return {
    name: st.name,
    description: st.description,
    event: st.event,
    enabled: st.enabled,
    template_key: st.template_key,
    schedule: timed.value ? { ...st.schedule } : undefined,
    conditions: {
      match: st.conditions.match,
      groups: st.conditions.groups.map((g) => ({ match: g.match, items: g.items.map(({ source, field, op, value }) => ({ source, field, op, value })) }))
    },
    actions: st.actions.map((a) => ({ id: a.id, type: a.type, config: JSON.parse(JSON.stringify(a.config)) }))
  };
}
function tryTest() {
  const r = body();
  if (!r.name.trim()) r.name = 'Luật đang soạn';
  emit('test', { id: props.ruleId || 0, name: r.name, event: r.event }, r);
}
async function save() {
  if (!st.name.trim()) { toast.push('Vui lòng nhập tên luật', 'warn'); return; }
  if (!st.actions.length) { toast.push('Cần ít nhất một hành động', 'warn'); return; }
  saving.value = true;
  try {
    let id = props.ruleId;
    if (id) await automationApi.updateRule(id, body());
    else id = (await automationApi.createRule(body())).id;
    toast.push('Đã lưu luật', 'ok');
    emit('saved', id);
  } catch (e) {
    toast.push(e.message, 'danger', 6000);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
h4 { margin: 18px 0 8px; font-size: 14px; }
.au-gap { margin-bottom: 10px; }
.au-box { border: 1px solid var(--border); border-radius: var(--r); padding: 12px; margin-bottom: 10px; }
.au-boxhead { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; }
.au-match { flex: 1; min-width: 0; }
.au-item { display: grid; grid-template-columns: 1.1fr 1.2fr 1fr 1.2fr auto; gap: 6px; margin-bottom: 6px; }
.au-vars { margin-top: 14px; font-size: 13px; overflow-wrap: anywhere; }
@media (max-width: 720px) { .au-item { grid-template-columns: 1fr; } }
</style>
