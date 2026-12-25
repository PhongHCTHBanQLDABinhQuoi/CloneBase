<template>
  <!-- Chỉ hiện khi văn bản mật: thời hạn bảo vệ và chỉ dẫn phạm vi lưu hành. -->
  <div class="field-row">
    <div class="field-group">
      <label>Bảo vệ bí mật đến ngày</label>
      <NDatePicker :formatted-value="until || null" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" @update:formatted-value="(v) => emit('update:until', v)" />
      <small v-if="termYears" class="faint">Để trống: tự tính {{ termYears }} năm kể từ ngày văn bản.</small>
    </div>
    <div class="field-group">
      <label>Chỉ dẫn phạm vi lưu hành</label>
      <NSelect :value="marks" multiple :options="markOptions(meta)" @update:value="(v) => emit('update:marks', v)" />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { NDatePicker, NSelect } from 'naive-ui';
import { markOptions } from './docsFields';

const props = defineProps({
  meta: { type: Object, default: null },
  secrecy: { type: String, default: 'normal' },
  until: { type: String, default: null },
  marks: { type: Array, default: () => [] }
});
const emit = defineEmits(['update:until', 'update:marks']);
const termYears = computed(() => props.meta?.secretTermYears?.[props.secrecy]);
</script>
