<template>
  <DetailDrawer :open="open" :title="s?.title || 'Cuộc họp lặp lại'" :width="720" @close="$emit('close')">
    <StateView :state="state" :message="error" @retry="load">
      <div v-if="s" class="mt-stack">
        <div class="mt-row">
          <StatusChip :tone="SERIES_TONE[s.status]">{{ s.status_name }}</StatusChip>
          <span class="faint">{{ s.rule_text }}</span>
        </div>
        <dl class="mt-kv">
          <dt>Loại</dt><dd>{{ s.kind_name }}</dd>
          <dt>Địa điểm</dt><dd>{{ s.place || '—' }}</dd>
          <dt>Chủ trì</dt><dd>{{ s.chair_name || s.chair_text || '—' }}</dd>
          <dt>Thư ký</dt><dd>{{ s.secretary_name || '—' }}</dd>
          <dt>Thành phần</dt>
          <dd>
            {{ s.member_count }} người
            <template v-if="s.all_staff"> · toàn cơ quan</template>
            <template v-if="s.role_names?.length"> · vai trò: {{ s.role_names.join(', ') }}</template>
            <template v-if="s.dept_names?.length"> · phòng: {{ s.dept_names.join(', ') }}</template>
          </dd>
          <dt>Người tạo</dt><dd>{{ s.created_by_name || '—' }}</dd>
          <template v-if="s.pause_reason"><dt>Lý do tạm dừng</dt><dd>{{ s.pause_reason }}</dd></template>
          <template v-if="s.end_reason"><dt>Lý do kết thúc</dt><dd>{{ s.end_reason }}</dd></template>
        </dl>

        <template v-if="s.issues?.length">
          <h4 class="mt-h">Lần họp chưa bố trí được phòng</h4>
          <div v-for="i in s.issues" :key="i.id" class="mt-warn">
            <button type="button" class="mt-link" @click="$emit('open', i.meeting_id)">{{ fmtDateTime(i.start_at) }}</button>
            — {{ i.detail }}<template v-if="i.conflict_title"> ({{ i.conflict_title }})</template>
          </div>
        </template>

        <template v-for="g in groups" :key="g.key">
          <h4 class="mt-h">{{ g.label }} ({{ (s[g.key] || []).length }})</h4>
          <p v-if="!(s[g.key] || []).length" class="faint">Không có.</p>
          <div v-for="m in s[g.key] || []" :key="m.id" class="mt-card mt-between">
            <div>
              <button type="button" class="mt-link" @click="$emit('open', m.id)">{{ whenText(m) }}</button>
              <div class="faint">{{ m.room_name || m.location || '—' }}</div>
            </div>
            <div class="mt-row">
              <StatusChip v-if="m.status === 'cancelled'" tone="cancelled">Đã hủy</StatusChip>
              <StatusChip v-if="m.series_detached" tone="info">Sửa riêng</StatusChip>
              <StatusChip v-if="m.issue_open" tone="review">Chưa có phòng</StatusChip>
              <span v-if="g.key === 'past'" class="faint">
                Có mặt {{ m.present_count }} · muộn {{ m.late_count }} · vắng {{ m.absent_count }} · {{ m.conclusion_count }} kết luận<template v-if="m.has_minutes"> · có biên bản</template>
              </span>
              <span v-else class="faint">{{ m.member_count }} người · {{ m.decline_count }} báo vắng</span>
            </div>
          </div>
        </template>
      </div>
    </StateView>

    <template v-if="s && (s.perm?.edit || s.perm?.pause || s.perm?.resume || s.perm?.end)" #footer>
      <BaseButton v-if="s.perm.edit" variant="secondary" size="sm" @click="$emit('edit', s)">Sửa quy tắc / mẫu</BaseButton>
      <BaseButton v-if="s.perm.pause" variant="warn" size="sm" @click="pause">Tạm dừng</BaseButton>
      <BaseButton v-if="s.perm.resume" variant="ok" size="sm" :loading="busy" @click="resume">Tiếp tục</BaseButton>
      <BaseButton v-if="s.perm.end" variant="danger" size="sm" @click="openEnd">Kết thúc chuỗi</BaseButton>
    </template>
  </DetailDrawer>

  <ConfirmModal v-bind="confirm.bind.value" @close="confirm.close" @confirm="confirm.confirm" />
  <ConfirmModal :open="endOpen" title="Kết thúc cuộc họp lặp lại" ok-text="Kết thúc và hủy các lần sau" danger reason-mode="required" :loading="busy" @close="endOpen = false" @confirm="doEnd">
    <div class="field-group">
      <label for="se-from">Hủy các lần họp từ ngày</label>
      <input id="se-from" v-model="endFrom" type="date" class="mt-input" :min="todayIso()" />
    </div>
  </ConfirmModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { meetingsApi } from '@/api/meetings';
import { fmtDateTime, todayIso } from '@/utils/format';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { SERIES_TONE, useAct, useConfirm, whenText } from './util';

const props = defineProps({
  open: { type: Boolean, default: false },
  seriesId: { type: Number, default: null },
  version: { type: Number, default: 0 }
});
const emit = defineEmits(['close', 'changed', 'edit', 'open']);
const { busy, run } = useAct();
const confirm = useConfirm();

const groups = [{ key: 'upcoming', label: 'Các lần sắp tới' }, { key: 'past', label: 'Các lần đã qua' }];
const s = ref(null);
const loading = ref(false);
const error = ref('');
const errorStatus = ref(0);
const endOpen = ref(false);
const endFrom = ref(todayIso());

const state = computed(() => {
  if (loading.value && !s.value) return 'loading';
  if (errorStatus.value === 403) return 'forbidden';
  if (errorStatus.value === 404) return 'not-found';
  return error.value ? 'error' : 'ready';
});

async function load() {
  const id = props.seriesId;
  if (!id) return;
  loading.value = true;
  error.value = '';
  errorStatus.value = 0;
  if (s.value?.id !== id) s.value = null;
  try {
    const r = await meetingsApi.seriesDetail(id);
    if (props.seriesId === id) s.value = r;
  } catch (e) {
    if (props.seriesId !== id) return;
    s.value = null;
    error.value = e.message;
    errorStatus.value = e.status;
  } finally {
    loading.value = false;
  }
}
watch(() => [props.seriesId, props.version], load, { immediate: true });

function pause() {
  const id = s.value.id;
  confirm.ask({ title: 'Tạm dừng cuộc họp lặp lại', message: 'Các lần chưa diễn ra sẽ được gỡ khỏi lịch.', okText: 'Tạm dừng', reasonMode: 'optional' }, async (reason) => {
    const ok = await run(() => meetingsApi.pauseSeries(id, reason), 'Đã tạm dừng');
    if (ok) emit('changed');
    return ok;
  });
}
async function resume() {
  if (await run(() => meetingsApi.resumeSeries(s.value.id), 'Đã tiếp tục và sinh lại lịch')) emit('changed');
}
function openEnd() { endFrom.value = todayIso(); endOpen.value = true; }
async function doEnd(reason) {
  const ok = await run(() => meetingsApi.endSeries(s.value.id, { from_date: endFrom.value, reason }), 'Đã kết thúc cuộc họp lặp lại');
  if (!ok) return;
  endOpen.value = false;
  emit('changed');
}
</script>
