<template>
  <StateView :state="t.s.state" :message="t.s.message" @retry="t.load">
    <div v-if="t.s.data" class="att-grid2">
      <div class="att-card">
        <h3>Chấm công hôm nay — {{ fmtDate(day.date) }}</h3>
        <dl class="att-kv">
          <dt>Ca làm việc</dt><dd>{{ day.shift ? `${day.shift.name} (${day.shift.start_time}–${day.shift.end_time})` : 'Không có ca' }}</dd>
          <dt>Giờ vào / ra</dt><dd>{{ hm(day.check_in) }} / {{ hm(day.check_out) }}</dd>
          <dt>Trạng thái</dt><dd><StatusChip :tone="DAY_TONE[day.status] || 'todo'">{{ meta.day_status[day.status] || day.status || '—' }}</StatusChip></dd>
          <dt v-if="day.late_minutes">Đi muộn</dt><dd v-if="day.late_minutes">{{ day.late_minutes }} phút</dd>
          <dt v-if="day.early_minutes">Về sớm</dt><dd v-if="day.early_minutes">{{ day.early_minutes }} phút</dd>
          <dt>Cách kiểm tra</dt><dd>{{ d.policy?.mode_label || '—' }} <span class="faint">{{ d.policy?.source_label }}</span></dd>
          <dt v-if="d.ip">Địa chỉ IP</dt><dd v-if="d.ip" class="mono">{{ d.ip }}{{ d.ip_required && !d.ip_allowed ? ' — ngoài mạng cơ quan' : '' }}</dd>
        </dl>
        <div v-if="d.locked" class="info-banner">Bảng công tháng này đã chốt.</div>
        <input v-model="note" class="att-inp" style="width: 100%; margin-bottom: 10px" maxlength="300" placeholder="Ghi chú (không bắt buộc)" aria-label="Ghi chú chấm công" />
        <div class="att-acts">
          <BaseButton v-if="d.can_in" :loading="r.state.busy" :disabled="d.locked || (d.ip_required && !d.ip_allowed)" @click="punch('in')">Chấm vào</BaseButton>
          <BaseButton v-if="d.can_out" variant="secondary" :loading="r.state.busy" :disabled="d.locked" @click="punch('out')">Chấm ra</BaseButton>
        </div>
        <p v-if="d.needs_gps" class="faint">Cách kiểm tra này cần vị trí thiết bị; trình duyệt sẽ xin quyền khi bạn chấm.</p>
      </div>
      <div class="att-card">
        <h3>Lần chấm trong ca</h3>
        <div v-for="(p, i) in day.punches || []" :key="i" class="att-row">
          <span>{{ dmhm(p.ts) }}</span><span class="faint">{{ p.kind === 'in' ? 'Vào' : p.kind === 'out' ? 'Ra' : '' }} {{ p.source }}</span>
        </div>
        <p v-if="!day.punches?.length" class="faint">Chưa có lần chấm nào.</p>
        <template v-if="d.policy?.locations?.length">
          <h3 style="margin-top: 14px">Địa điểm chấm công</h3>
          <div v-for="l in d.policy.locations" :key="l.id" class="att-row"><span>{{ l.name }}</span><span class="faint">bán kính {{ l.radius }} m</span></div>
        </template>
        <div class="att-acts" style="margin-top: 12px">
          <BaseButton variant="ghost" size="sm" @click="$emit('go', 'requests')">Quên chấm? Tự đề xuất chấm công</BaseButton>
        </div>
      </div>
    </div>
  </StateView>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import { att } from '@/api/attendance';
import { fmtDate } from '@/utils/format';
import { DAY_TONE, dmhm, hm, useLoader, useRunner } from './shared';

defineProps({ meta: { type: Object, required: true } });
const emit = defineEmits(['changed', 'go']);
const t = useLoader(() => att.today());
const r = useRunner();
const note = ref('');
const d = computed(() => t.s.data || {});
const day = computed(() => d.value.day || {});

const GEO_ERR = {
  1: 'Trình duyệt đang chặn quyền định vị. Hãy cho phép trang này dùng vị trí rồi chấm lại.',
  2: 'Không xác định được vị trí. Hãy bật định vị (GPS) trên thiết bị.',
  3: 'Hết giờ chờ định vị. Hãy ra chỗ thoáng hơn rồi chấm lại.'
};
function position() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve({ error: 'Trình duyệt này không hỗ trợ định vị (cần HTTPS).' });
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => resolve({ error: GEO_ERR[e.code] || 'Không lấy được vị trí thiết bị.' }),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  });
}
async function punch(kind) {
  const res = await r.run(async () => {
    // Chỉ lấy vị trí khi chính sách chấm công yêu cầu.
    const { error, ...geo } = d.value.needs_gps ? await position() : {};
    // "IP hoặc vị trí" mà IP hợp lệ thì lỗi định vị không chặn.
    if (error && !(d.value.policy?.mode === 'ip_or_gps' && d.value.ip_allowed)) throw new Error(error);
    return att.punch({ kind, note: note.value.trim(), ...geo });
  });
  if (!res) return;
  r.toast.push(res.message || 'Đã ghi nhận', 'ok', 5000);
  note.value = '';
  t.s.data = res;
  emit('changed');
}
onMounted(t.load);
</script>
