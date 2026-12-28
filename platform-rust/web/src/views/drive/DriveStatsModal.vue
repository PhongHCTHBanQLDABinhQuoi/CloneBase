<template>
  <BaseModal :open="open" title="Thống kê dung lượng lưu trữ" width="760px" @close="$emit('close')">
    <StateView :state="state" :message="error" @retry="load">
      <div v-if="quota" class="drv-quotas">
        <DriveQuotaBar :info="quota.user" label="Tài liệu của tôi" />
        <DriveQuotaBar v-for="d in quota.depts" :key="d.id" :info="d" :label="`Tài liệu phòng ${d.name}`" />
      </div>
      <div class="drv-scroll">
        <table class="drv-table">
          <thead>
            <tr><th>Không gian</th><th class="drv-bar-col">So sánh dung lượng</th><th>Số tệp</th><th>Bản hiện hành</th><th>Gồm phiên bản cũ</th><th>Thùng rác</th></tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.label">
              <td>{{ r.label }}</td>
              <td class="drv-bar-col">
                <div v-if="!totals.has(r)" class="drv-bar" role="img" :aria-label="`${r.label}: ${fmtSize(r.all_size)}`" :title="fmtSize(r.all_size)">
                  <span :style="{ width: barWidth(r) }" />
                </div>
              </td>
              <td class="tabular">{{ r.files }}</td>
              <td class="tabular">{{ fmtSize(r.size) }}</td>
              <td class="tabular">{{ fmtSize(r.all_size) }}</td>
              <td class="tabular">{{ r.trash_files ? `${r.trash_files} tệp, ${fmtSize(r.trash_size)}` : '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="faint">Dung lượng tính cả phiên bản cũ và mục trong thùng rác (đến khi xóa vĩnh viễn). Mục trong thùng rác tự xóa vĩnh viễn sau 30 ngày.</p>
    </StateView>
    <template #footer>
      <BaseButton @click="$emit('close')">Đóng</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { driveApi } from '@/api/drive';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StateView from '@/components/shared/StateView.vue';
import DriveQuotaBar from './DriveQuotaBar.vue';
import { fmtSize } from './driveUtils';

const props = defineProps({ open: { type: Boolean, default: false } });
defineEmits(['close']);

const stats = ref(null);
const quota = ref(null);
const state = ref('loading');
const error = ref('');
const rows = computed(() => (stats.value ? [...stats.value.items, stats.value.personal_total, stats.value.total].filter(Boolean) : []));
// Dòng tổng không vẽ thanh; độ dài tính theo không gian lớn nhất.
const totals = computed(() => new Set([stats.value?.personal_total, stats.value?.total].filter(Boolean)));
const peak = computed(() => Math.max(0, ...(stats.value?.items || []).map((r) => Number(r.all_size) || 0)));
const barWidth = (r) => {
  const size = Number(r.all_size) || 0;
  return peak.value && size ? `${Math.max(2, Math.round((size / peak.value) * 100))}%` : '0';
};

async function load() {
  state.value = 'loading';
  try {
    const [s, q] = await Promise.all([driveApi.stats(), driveApi.quota().catch(() => null)]);
    stats.value = s;
    quota.value = q;
    state.value = 'ready';
  } catch (e) {
    error.value = e.message;
    state.value = 'error';
  }
}

watch(() => props.open, (o) => { if (o) load(); });
</script>

<style scoped>
.drv-quotas { display: flex; flex-direction: column; gap: 8px; margin-bottom: 14px; }
.drv-scroll { overflow-x: auto; }
.drv-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.drv-table th, .drv-table td { text-align: left; padding: 7px 8px; border-bottom: 1px solid var(--border); }
.drv-bar-col { min-width: 140px; width: 28%; }
.drv-bar { height: 8px; border-radius: 4px; background: var(--border); overflow: hidden; }
.drv-bar span { display: block; height: 100%; background: var(--accent); }
</style>
