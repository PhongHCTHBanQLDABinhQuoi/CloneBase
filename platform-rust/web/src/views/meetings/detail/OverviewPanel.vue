<template>
  <div class="mt-stack">
    <dl class="mt-kv">
      <dt>Địa điểm</dt><dd>{{ m.place || '—' }}</dd>
      <dt>Chủ trì</dt><dd>{{ m.chair_name || m.chair_text || '—' }}</dd>
      <dt>Thư ký</dt><dd>{{ m.secretary_name || '—' }}</dd>
      <dt>Phòng phụ trách</dt><dd>{{ m.department_name || '—' }}</dd>
      <dt>Thành phần</dt><dd>{{ m.participants_label || '—' }}</dd>
      <template v-if="m.guests"><dt>Khách mời</dt><dd class="mt-pre">{{ m.guests }}</dd></template>
      <dt>Lịch công tác tuần</dt><dd>{{ m.in_week_schedule ? 'Có' : 'Không' }}</dd>
      <template v-if="m.series">
        <dt>Lặp lại</dt>
        <dd>
          <button type="button" class="mt-link" @click="$emit('series', m.series.id)">{{ m.series.rule_text }}</button>
          <span v-if="m.series.detached" class="faint"> · lần này đã sửa riêng</span>
        </dd>
      </template>
      <dt>Người tạo</dt><dd>{{ m.created_by_name || '—' }}</dd>
    </dl>
    <template v-if="m.agenda_text">
      <h4 class="mt-h">Nội dung dự kiến</h4>
      <div class="mt-card mt-pre">{{ m.agenda_text }}</div>
    </template>
  </div>
</template>

<script setup>
defineProps({ m: { type: Object, required: true } });
defineEmits(['series']);
</script>
