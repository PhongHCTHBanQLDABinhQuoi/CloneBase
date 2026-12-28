<template>
  <BaseModal :open="seriesResult.open" :title="seriesResult.title" width="720px" @close="close">
    <div class="mt-stack">
      <p v-if="seriesResult.summary">{{ seriesResult.summary }}</p>

      <div v-if="seriesResult.groups.length" class="table-wrap">
        <table class="mt-table">
          <thead><tr><th>Kết quả</th><th>Lịch họp</th></tr></thead>
          <tbody>
            <tr v-for="(g, i) in seriesResult.groups" :key="i"><td>{{ g.state }}</td><td>{{ g.title }}<span v-if="g.note" class="faint"> · {{ g.note }}</span></td></tr>
          </tbody>
        </table>
      </div>

      <template v-if="seriesResult.conflicts.length">
        <h4 class="mt-h">Trùng phòng họp — {{ seriesResult.conflicts.length }} lần</h4>
        <p class="faint">Các lần này vẫn được tạo nhưng chưa bố trí phòng. Mở từng lần, chọn “Sửa” (chỉ lần này) để đổi phòng hoặc giờ.</p>
        <div class="table-wrap">
          <table class="mt-table">
            <thead><tr><th>Ngày</th><th>Giờ</th><th>Trùng với</th><th>Xử lý</th></tr></thead>
            <tbody>
              <tr v-for="(c, i) in seriesResult.conflicts" :key="i">
                <td class="tabular">{{ fmtDate(c.date) }}</td>
                <td class="tabular">{{ hm(c.start_at) }}–{{ hm(c.end_at) }}</td>
                <td>{{ c.conflict_title || c.detail || 'Đã có lịch' }}<span v-if="c.conflict_start" class="faint"> ({{ hm(c.conflict_start) }}–{{ hm(c.conflict_end) }})</span></td>
                <td><button v-if="c.meeting_id" type="button" class="mt-link" @click="openMeeting(c.meeting_id)">Mở lần họp</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <template v-if="seriesResult.warnings.length">
        <h4 class="mt-h">Thành viên trùng lịch — {{ seriesResult.warnings.length }}</h4>
        <ul>
          <li v-for="(w, i) in seriesResult.warnings.slice(0, 30)" :key="i">{{ w.user_name }} · {{ fmtDate(w.start_at) }} {{ hm(w.start_at) }}–{{ hm(w.end_at) }}<template v-if="w.title"> · {{ w.title }}</template></li>
        </ul>
      </template>
    </div>
    <template #footer>
      <BaseButton @click="close">Đóng</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { useRouter } from 'vue-router';
import { fmtDate } from '@/utils/format';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import { hm, seriesResult } from './util';

const router = useRouter();
const close = () => { seriesResult.open = false; };
function openMeeting(id) {
  close();
  router.push(`/meetings/${id}`);
}
</script>
