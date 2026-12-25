<template>
  <div class="au-sched">
    <label v-if="!event.startsWith('schedule.on.')">Giờ chạy *<input v-model="modelValue.time" type="time" class="au-time" required /></label>
    <label v-if="event === 'schedule.weekly'">Thứ *
      <NSelect v-model:value="modelValue.weekday" :options="weekdays" />
    </label>
    <label v-if="event === 'schedule.monthly'">Ngày trong tháng *
      <NSelect v-model:value="modelValue.day" :options="monthDays" />
    </label>
    <label v-if="event === 'schedule.on.request_overdue'">Chờ duyệt quá (số ngày) *
      <NInputNumber v-model:value="modelValue.days_before" :min="1" :max="365" />
    </label>
    <template v-if="event === 'schedule.date_reminder'">
      <label>Nhắc trước (số ngày) *
        <NInputNumber v-model:value="modelValue.days_before" :min="0" :max="365" />
      </label>
      <label>Theo ngày của *
        <NSelect v-model:value="modelValue.source" :options="sources" />
      </label>
      <template v-if="modelValue.source === 'table'">
        <label>Bảng dữ liệu *
          <NSelect v-model:value="modelValue.table_id" :options="tableOptions" placeholder="Chọn bảng có cột ngày" @update:value="modelValue.column_id = null" />
        </label>
        <label>Cột ngày *
          <NSelect v-model:value="modelValue.column_id" :options="columnOptions" placeholder="Chọn cột" />
        </label>
      </template>
    </template>
  </div>
  <p class="faint">{{ event === 'schedule.on.webhook' ? 'Sau khi lưu, mở chi tiết luật để tạo khóa gọi.' : event.startsWith('schedule.on.') ? 'Quét mỗi phút; mỗi mục chỉ chạy một lần, tính từ lúc lưu luật.' : 'Chạy theo giờ máy chủ.' }} Chạy dưới quyền của người lưu luật, chỉ với mục người đó xem được.</p>
</template>

<script setup>
import { computed } from 'vue';
import { NInputNumber, NSelect } from 'naive-ui';

const props = defineProps({
  modelValue: { type: Object, required: true },
  event: { type: String, required: true },
  tables: { type: Array, default: () => [] }
});

const weekdays = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'].map((label, i) => ({ label, value: i + 1 }));
const monthDays = [...Array.from({ length: 28 }, (_, i) => ({ label: `Ngày ${i + 1}`, value: i + 1 })), { label: 'Ngày cuối tháng', value: 'last' }];
const sources = [{ label: 'Hạn công việc', value: 'task' }, { label: 'Cột ngày của bảng dữ liệu', value: 'table' }];
const tableOptions = computed(() => props.tables.map((t) => ({ label: t.name, value: t.id })));
const columnOptions = computed(() => (props.tables.find((t) => t.id === props.modelValue.table_id)?.columns || []).map((c) => ({ label: c.name, value: c.id })));
</script>

<style scoped>
.au-sched { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin-top: 10px; }
.au-sched label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
.au-time { height: 34px; border: 1px solid var(--border); border-radius: var(--r); padding: 0 10px; background: transparent; color: inherit; font: inherit; }
</style>
