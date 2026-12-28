<template>
  <div>
    <div class="field-row">
      <div class="field-group"><label>Tên bước *</label><NInput v-model:value="step.name" :maxlength="200" /></div>
      <div class="field-group"><label>Thời hạn (ngày làm việc)</label><NInputNumber v-model:value="step.duration_days" :min="0" :max="365" clearable style="width: 100%" /></div>
    </div>
    <div class="field-group"><label>Hướng dẫn</label><NInput v-model:value="step.description" type="textarea" :maxlength="2000" /></div>
    <div class="field-row">
      <div class="field-group"><label>Người phụ trách</label><NSelect v-model:value="step.assignee_type" :options="opts(meta.assigneeTypes)" /></div>
      <WfTarget :target="step" :roles="meta.roles || []" />
    </div>
    <div class="field-group"><NCheckbox :checked="!!step.is_final" @update:checked="step.is_final = $event">Là bước kết thúc (được chọn “Hoàn thành”)</NCheckbox></div>
    <div class="field-row">
      <div class="field-group"><label>Người theo dõi thêm ở bước</label><UserSelect v-model="step.followers" multiple /></div>
      <div class="field-group"><label>Phòng theo dõi</label><DeptSelect v-model="step.follower_depts" multiple /></div>
    </div>

    <div class="field-group"><label>Cách giao việc</label><NSelect :value="step.config.assign_kind || 'default'" :options="opts(meta.assignKinds)" @update:value="step.config.assign_kind = $event" /></div>
    <div v-if="['random', 'least_busy'].includes(step.config.assign_kind)" class="field-row">
      <div class="field-group"><label>Nhóm người</label><UserSelect v-model="step.config.pool_users" multiple /></div>
      <div class="field-group"><label>Nhóm phòng</label><DeptSelect v-model="step.config.pool_depts" multiple /></div>
    </div>
    <div class="field-group"><label>Việc cần làm mặc định (mỗi dòng một việc)</label><NInput v-model:value="step.checklistText" type="textarea" :autosize="{ minRows: 2, maxRows: 8 }" /></div>
    <div class="field-group">
      <NCheckbox :checked="!!step.config.checklist_required" @update:checked="step.config.checklist_required = $event">Phải hoàn thành việc cần làm mới được chuyển bước</NCheckbox>
      <NCheckbox :checked="!!step.config.esign || !!step.config.require_sign" :disabled="!!step.config.require_sign" @update:checked="step.config.esign = $event">Cho phép trình ký điện tử ở bước này</NCheckbox>
      <NCheckbox :checked="!!step.config.require_sign" @update:checked="step.config.require_sign = $event">Bắt buộc ký điện tử trước khi chuyển bước</NCheckbox>
    </div>

    <h5>Giao người theo điều kiện</h5>
    <div v-for="(r, i) in step.config.assign_rules" :key="i" class="ws-rule">
      <WfCondEditor :cond="r.cond" :fields="fields" :ops="meta.condOps" />
      <div class="field-row">
        <div class="field-group"><label>Giao cho</label><NSelect v-model:value="r.assignee_type" :options="opts(meta.assigneeTypes)" /></div>
        <WfTarget :target="r" :roles="meta.roles || []" />
      </div>
      <BaseButton variant="ghost" size="sm" @click="step.config.assign_rules.splice(i, 1)">Xóa quy tắc</BaseButton>
    </div>
    <BaseButton variant="secondary" size="sm" @click="step.config.assign_rules.push({ cond: newCond(), assignee_type: 'user' })">Thêm quy tắc giao người</BaseButton>

    <h5>Tự chuyển bước theo điều kiện</h5>
    <div v-for="(r, i) in step.config.jumps" :key="i" class="ws-rule">
      <WfCondEditor :cond="r.cond" :fields="fields" :ops="meta.condOps" />
      <div class="field-group"><label>Chuyển tới</label><NSelect v-model:value="r.to" :options="laterSteps" /></div>
      <BaseButton variant="ghost" size="sm" @click="step.config.jumps.splice(i, 1)">Xóa quy tắc</BaseButton>
    </div>
    <BaseButton variant="secondary" size="sm" :disabled="!laterSteps.length" @click="step.config.jumps.push({ cond: newCond(), to: laterSteps[0]?.value })">Thêm quy tắc tự chuyển</BaseButton>

    <h5>Thời hạn theo điều kiện</h5>
    <div v-for="(r, i) in step.config.sla_rules" :key="i" class="ws-rule">
      <WfCondEditor :cond="r.cond" :fields="fields" :ops="meta.condOps" />
      <div class="field-group"><label>Số ngày làm việc</label><NInputNumber v-model:value="r.days" :min="0" :max="365" /></div>
      <BaseButton variant="ghost" size="sm" @click="step.config.sla_rules.splice(i, 1)">Xóa quy tắc</BaseButton>
    </div>
    <BaseButton variant="secondary" size="sm" @click="step.config.sla_rules.push({ cond: newCond(), days: 1 })">Thêm thời hạn theo điều kiện</BaseButton>
  </div>
</template>

<script setup>
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import WfCondEditor from './WfCondEditor.vue';
import WfTarget from './WfTarget.vue';

defineProps({
  /** Bước trong bản nháp — sửa tại chỗ. */
  step: { type: Object, required: true },
  fields: { type: Array, default: () => [] },
  laterSteps: { type: Array, default: () => [] },
  meta: { type: Object, default: () => ({}) }
});
const opts = (o) => Object.entries(o || {}).map(([value, label]) => ({ value, label }));
const newCond = () => ({ match: 'all', groups: [{ match: 'all', items: [{ kind: 'field', field: null, op: '=', value: null }] }] });
</script>

<style scoped>
h5 { margin: 16px 0 6px; font-size: 13px; }
.ws-rule { border: 1px solid var(--border); border-radius: var(--r-sm); padding: 8px; margin-bottom: 8px; }
</style>
