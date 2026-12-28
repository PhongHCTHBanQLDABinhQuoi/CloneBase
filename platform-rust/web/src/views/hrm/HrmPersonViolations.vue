<template>
  <div>
    <div class="hv-head">
      <h4>Vi phạm nội quy ({{ rows.length }})</h4>
      <BaseButton v-if="canManage" size="sm" variant="secondary" @click="openForm">Lập biên bản</BaseButton>
    </div>
    <p class="faint">Chỉ chính chủ và cán bộ được cấp quyền quản lý hồ sơ xem được.</p>
    <p v-if="error" class="faint" role="alert">{{ error }}</p>
    <p v-else-if="!rows.length" class="faint">Không có biên bản.</p>
    <article v-for="v in rows" :key="v.id" class="hv-row">
      <div>
        <b>{{ v.group_name }} · {{ v.rule_name }}</b>
        <div class="faint">{{ fmtDate(v.occurred_on) }}<template v-if="v.record_no"> · biên bản {{ v.record_no }}</template> · {{ v.created_by_name || '—' }}</div>
        <div v-if="v.description" class="hv-text">{{ v.description }}</div>
        <div v-if="v.handling" class="hv-text">Xử lý: {{ v.handling }}</div>
      </div>
      <BaseButton v-if="canManage" size="sm" variant="ghost" @click="removing = v">Xóa</BaseButton>
    </article>

    <BaseModal :open="!!form" title="Biên bản vi phạm" @close="form = null">
      <template v-if="form">
        <div class="field-group">
          <label>Quy định bị vi phạm *</label>
          <NSelect v-model:value="form.rule_id" :options="ruleOptions" filterable placeholder="Chọn quy định" />
        </div>
        <details class="hv-new">
          <summary>Thêm quy định mới vào danh mục</summary>
          <NInput v-model:value="rule.group_name" placeholder="Nhóm quy định" maxlength="200" />
          <NInput v-model:value="rule.name" placeholder="Nội dung quy định" maxlength="300" />
          <BaseButton size="sm" variant="secondary" :disabled="!rule.group_name.trim() || !rule.name.trim()" @click="addRule">Thêm quy định</BaseButton>
        </details>
        <div class="field-group"><label>Ngày vi phạm *</label><NInput v-model:value="form.occurred_on" placeholder="" :input-props="{ type: 'date' }" /></div>
        <div class="field-group"><label>Số biên bản</label><NInput v-model:value="form.record_no" maxlength="100" /></div>
        <div class="field-group"><label>Diễn biến</label><NInput v-model:value="form.description" type="textarea" maxlength="3000" /></div>
        <div class="field-group"><label>Hình thức xử lý</label><NInput v-model:value="form.handling" maxlength="1000" /></div>
      </template>
      <template #footer>
        <BaseButton variant="ghost" @click="form = null">Hủy</BaseButton>
        <BaseButton :loading="busy" :disabled="!form?.rule_id || !form?.occurred_on" @click="save">Lưu</BaseButton>
      </template>
    </BaseModal>
    <ConfirmModal :open="!!removing" title="Xóa biên bản vi phạm" message="Bạn chắc chắn muốn xóa biên bản này?" ok-text="Xóa" danger :loading="busy" @close="removing = null" @confirm="remove" />
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { hrmApi } from '@/api/hrm';
import { fmtDate } from '@/utils/format';
import { useAction } from './hrmShared';

const props = defineProps({ uid: { type: Number, required: true } });
const { busy, run } = useAction();
const rows = ref([]);
const canManage = ref(false);
const error = ref('');
const rules = ref([]);
const form = ref(null);
const removing = ref(null);
const rule = reactive({ group_name: '', name: '' });
const ruleOptions = computed(() => rules.value.map((r) => ({ value: r.id, label: `${r.group_name} · ${r.name}` })));

async function load() {
  error.value = '';
  try {
    const r = await hrmApi.violations(props.uid);
    rows.value = r.rows || [];
    canManage.value = !!r.can_manage;
  } catch (e) { rows.value = []; error.value = e.message; }
}
async function loadRules() { rules.value = await hrmApi.violationRules().catch(() => []); }
function openForm() {
  form.value = { rule_id: null, occurred_on: '', record_no: '', description: '', handling: '' };
  loadRules();
}
async function addRule() {
  const ok = await run(() => hrmApi.addViolationRule({ ...rule }), 'Đã thêm quy định.');
  if (ok) { rule.group_name = ''; rule.name = ''; loadRules(); }
}
async function save() {
  const ok = await run(() => hrmApi.addViolation(props.uid, form.value), 'Đã lập biên bản.');
  if (ok) { form.value = null; load(); }
}
async function remove() {
  const ok = await run(() => hrmApi.deleteViolation(removing.value.id), 'Đã xóa.');
  if (ok) { removing.value = null; load(); }
}
watch(() => props.uid, load, { immediate: true });
</script>

<style scoped>
.hv-head { display: flex; justify-content: space-between; gap: 8px; align-items: center; flex-wrap: wrap; }
.hv-row { display: flex; justify-content: space-between; gap: 8px; padding: 8px 0; border-top: 1px solid var(--border); }
.hv-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.hv-new { margin-bottom: 10px; display: grid; gap: 6px; }
.hv-new > :not(summary) { margin-top: 6px; }
</style>
