<template>
  <section class="ch" role="alert">
    <h4>Trùng lịch — chưa đặt được</h4>
    <p v-if="message">{{ message }}</p>
    <p v-if="loading" class="faint">Đang tìm giờ và tài nguyên còn trống…</p>
    <template v-else>
      <div v-if="slots.length">
        <b>Đổi giờ</b>
        <div class="ch-opts">
          <BaseButton v-for="s in slots" :key="s.start_at" variant="secondary" size="sm" @click="$emit('time', s)">{{ fmtRange(s.start_at, s.end_at) }}</BaseButton>
        </div>
      </div>
      <div v-if="others.length">
        <b>Đổi tài nguyên (cùng giờ còn trống)</b>
        <div class="ch-opts">
          <BaseButton v-for="r in others" :key="r.id" variant="secondary" size="sm" @click="$emit('resource', `${kind}:${r.id}`)">{{ r.label }}</BaseButton>
        </div>
      </div>
      <p v-if="!slots.length && !others.length" class="faint">Không tìm thấy phương án trong tuần này. Hãy chọn ngày khác.</p>
    </template>
  </section>
</template>

<script setup>
import { ref, watch } from 'vue';
import { bookingApi } from '@/api/booking';
import BaseButton from '@/components/ui/BaseButton.vue';
import { fmtRange, localStamp } from './bookingShared';

const props = defineProps({
  kind: { type: String, required: true },
  resourceId: { type: Number, required: true },
  start: { type: String, required: true },
  end: { type: String, required: true },
  exclude: { type: Number, default: null },
  message: { type: String, default: '' }
});
defineEmits(['time', 'resource']);

const loading = ref(true);
const slots = ref([]);
const others = ref([]);
const at = (s) => new Date(s.replace(' ', 'T')).getTime();

let seq = 0;
async function load() {
  const my = ++seq;
  loading.value = true;
  slots.value = [];
  others.value = [];
  try {
    const cal = await bookingApi.calendar({ kind: props.kind, date: props.start.slice(0, 10) });
    if (my !== seq) return;
    const busy = (rid, a, b) => cal.items.some((x) => x.resource_id === rid && !(x.source === 'booking' && x.id === props.exclude)
      && at(x.start_at) < b && at(x.end_at) > a);
    const a = at(props.start);
    const len = at(props.end) - a;
    others.value = cal.resources.filter((r) => r.id !== props.resourceId && !busy(r.id, a, a + len)).slice(0, 6);
    // Khung cùng độ dài, bước 30 phút, trong giờ 7–18 của các ngày còn lại trong tuần.
    const found = [];
    for (const day of cal.days.filter((d) => d >= props.start.slice(0, 10))) {
      for (let m = 7 * 60; m < 18 * 60 && found.length < 3; m += 30) {
        const s = at(`${day} 00:00:00`) + m * 60000;
        const sameDayEnd = new Date(s + len).getHours() * 60 + new Date(s + len).getMinutes() <= 18 * 60;
        if (s > Date.now() && s !== a && (len > 86400000 || sameDayEnd) && !busy(props.resourceId, s, s + len)
          && (!found.length || s >= at(found[found.length - 1].end_at))) {
          found.push({ start_at: localStamp(new Date(s)), end_at: localStamp(new Date(s + len)) });
        }
      }
      if (found.length >= 3) break;
    }
    slots.value = found;
  } catch {
    // Không gợi ý được thì vẫn giữ thông báo trùng lịch ở trên.
  } finally {
    if (my === seq) loading.value = false;
  }
}
watch(() => [props.kind, props.resourceId, props.start, props.end], load, { immediate: true });
</script>

<style scoped>
.ch { border: 1px solid var(--danger); border-radius: var(--r-sm); padding: 10px 12px; margin-bottom: 14px; background: var(--surface-2); font-size: 13px; }
.ch h4 { margin: 0 0 6px; color: var(--danger); }
.ch-opts { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 8px; }
</style>
