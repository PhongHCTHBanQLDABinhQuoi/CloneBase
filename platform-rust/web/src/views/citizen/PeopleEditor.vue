<template>
  <div class="pe">
    <div v-for="(x, i) in modelValue" :key="i" class="pe-row">
      <div class="pe-head">
        <span class="pe-idx tabular">{{ i + 1 }}</span>
        <NCheckbox v-if="withRep" v-model:checked="x.is_representative">Người đại diện</NCheckbox>
        <span class="pe-spacer"></span>
        <BaseButton v-if="i >= lockedCount" variant="ghost" size="sm" :aria-label="`Bỏ người thứ ${i + 1}`" @click="remove(i)">
          <AppIcon name="x" :size="14" />
          <span>Bỏ</span>
        </BaseButton>
      </div>
      <div class="field-row">
        <div class="field-group">
          <label :for="`${idPrefix}-n-${i}`">Họ và tên{{ nameRequired ? ' *' : '' }}</label>
          <NInput v-model:value="x.full_name" :maxlength="200" placeholder="" :input-props="{ id: `${idPrefix}-n-${i}`, autocomplete: 'off' }" />
        </div>
        <div class="field-group">
          <label :for="`${idPrefix}-c-${i}`">Số CCCD, giấy tờ tùy thân</label>
          <NInput v-model:value="x.id_number" :maxlength="20" placeholder="" :input-props="{ id: `${idPrefix}-c-${i}`, autocomplete: 'off' }" />
          <div v-if="String(x.id_number || '').includes('*')" class="faint">Số đang được che: để nguyên nếu không đổi.</div>
        </div>
      </div>
      <div class="field-row">
        <div class="field-group">
          <label :for="`${idPrefix}-a-${i}`">Địa chỉ</label>
          <NInput v-model:value="x.address" :maxlength="500" placeholder="" :input-props="{ id: `${idPrefix}-a-${i}`, autocomplete: 'off' }" />
        </div>
        <div class="field-group">
          <label :for="`${idPrefix}-p-${i}`">Số điện thoại</label>
          <NInput v-model:value="x.phone" :maxlength="30" placeholder="" :input-props="{ id: `${idPrefix}-p-${i}`, autocomplete: 'off' }" />
        </div>
      </div>
    </div>
    <BaseButton variant="secondary" size="sm" @click="add">
      <AppIcon name="plus" :size="14" />
      <span>{{ addLabel }}</span>
    </BaseButton>
  </div>
</template>

<script setup>
// Soạn danh sách người đứng đơn / người đại diện. Dữ liệu chỉ nằm trong bộ nhớ của biểu mẫu.
import { NCheckbox, NInput } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import { personRow } from './shared';

const props = defineProps({
  modelValue: { type: Array, required: true },
  withRep: { type: Boolean, default: false },
  nameRequired: { type: Boolean, default: true },
  addLabel: { type: String, default: 'Thêm người' },
  idPrefix: { type: String, default: 'ct-person' },
  // Số dòng đầu không được bỏ (khi số CCCD đang che: máy chủ khôi phục số cũ theo THỨ TỰ dòng).
  lockedCount: { type: Number, default: 0 }
});
const emit = defineEmits(['update:modelValue']);

function add() {
  emit('update:modelValue', [...props.modelValue, personRow()]);
}
function remove(i) {
  emit('update:modelValue', props.modelValue.filter((_, k) => k !== i));
}
</script>

<style scoped>
.pe {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 14px;
}
.pe-row {
  padding: 10px 12px 0;
  border: 1px solid var(--border);
  border-radius: var(--r-sm);
  background: var(--surface-2);
}
.pe-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}
.pe-idx {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--surface-3);
  color: var(--ink-soft);
  font-size: 12px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.pe-spacer {
  flex: 1;
}
</style>
