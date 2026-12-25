<template>
  <PrintSheet :open="open" title="Hồ sơ nhân sự" doc-title="HỒ SƠ NHÂN SỰ" :doc-subtitle="detail?.user?.full_name || ''" @close="$emit('close')">
    <template v-if="detail">
      <template v-for="g in groups" :key="g.key">
        <h4>{{ g.label }}</h4>
        <table class="ps-table">
          <tbody>
            <tr v-for="[label, value] in profileRows(detail, g)" :key="label"><td style="width: 38%">{{ label }}</td><td>{{ value }}</td></tr>
          </tbody>
        </table>
      </template>
      <template v-for="[name, list] in customGroups(detail.custom)" :key="name">
        <h4>{{ name }}</h4>
        <table class="ps-table">
          <tbody>
            <tr v-for="c in list" :key="c.id"><td style="width: 38%">{{ c.label }}</td><td>{{ show(c.value, c.field_type) }}</td></tr>
          </tbody>
        </table>
      </template>
      <template v-for="(def, key) in SUB_DEFS" :key="key">
        <template v-if="detail[key]?.length">
          <h4>{{ def.label }}</h4>
          <table class="ps-table">
            <thead><tr><th v-for="c in def.cols" :key="c.key">{{ c.label }}</th></tr></thead>
            <tbody>
              <tr v-for="row in detail[key]" :key="row.id"><td v-for="c in def.cols" :key="c.key">{{ cell(c, row) }}</td></tr>
            </tbody>
          </table>
        </template>
      </template>
      <p class="ps-italic">{{ stamp }} · Tài liệu có dữ liệu cá nhân, quản lý theo quy định.</p>
    </template>
  </PrintSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { PrintSheet } from '@/components/print';
import { useAuthStore } from '@/stores/auth';
import { PROFILE_GROUPS, SUB_DEFS, customGroups, printStamp, profileRows, show } from './hrmShared';

const props = defineProps({ open: { type: Boolean, default: false }, detail: { type: Object, default: null } });
defineEmits(['close']);
const auth = useAuthStore();
const stamp = ref('');
watch(() => props.open, (v) => { if (v) stamp.value = printStamp(auth.user?.full_name || auth.user?.username); }, { immediate: true });

// Khối nhạy cảm chỉ có trong bản in khi máy chủ cho người in xem (chính chủ hoặc đúng quyền quản lý hồ sơ).
const groups = computed(() => PROFILE_GROUPS.filter((g) => !g.sensitive || props.detail?.perm?.sensitive));
const cell = (c, row) => (c.chip ? c.chip(row).label : c.format ? c.format(row) : show(row[c.key], c.type));
</script>
