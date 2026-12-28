<template>
  <div class="mt-stack">
    <div class="mt-between">
      <div class="mt-row">
        <BaseButton variant="secondary" size="sm" aria-label="7 ngày trước" @click="shift(-7)"><AppIcon name="chevronLeft" :size="15" /></BaseButton>
        <input v-model="from" type="date" class="mt-input" aria-label="Xem lịch phòng từ ngày" @change="load" />
        <BaseButton variant="secondary" size="sm" aria-label="7 ngày sau" @click="shift(7)"><AppIcon name="chevronRight" :size="15" /></BaseButton>
      </div>
      <BaseButton v-if="meta.perms.rooms" size="sm" @click="openRoom(null)"><AppIcon name="plus" :size="14" /><span>Thêm phòng</span></BaseButton>
    </div>

    <StateView :state="state" :message="error" title="" icon="building" @retry="load">
      <div class="table-wrap">
        <table class="mt-table rm-table">
          <thead>
            <tr>
              <th>Phòng</th>
              <th v-for="d in days" :key="d">{{ fmtDate(d) }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in rooms.filter((x) => x.active)" :key="r.id">
              <td>
                <div class="mt-title-cell">{{ r.name }}</div>
                <div class="faint">{{ [r.capacity ? `${r.capacity} chỗ` : '', r.location, r.equipment].filter(Boolean).join(' · ') }}</div>
                <div class="faint">{{ r.upcoming }} lịch sắp tới</div>
                <div class="mt-row">
                  <template v-if="meta.perms.rooms">
                    <button type="button" class="mt-link" @click="openRoom(r)">Sửa</button>
                    <button type="button" class="mt-link" @click="removeRoom(r)">Xóa</button>
                  </template>
                </div>
              </td>
              <td v-for="d in days" :key="d">
                <template v-for="(s, i) in slots(r.id, d)" :key="i">
                  <button v-if="s.can_view" type="button" class="rm-slot" @click="$emit('open', s.id)">
                    <strong class="tabular">{{ hm(s.start_at) }}–{{ hm(s.end_at) }}</strong>
                    <span>{{ s.title }}</span>
                  </button>
                  <div v-else class="rm-slot hidden">
                    <strong class="tabular">{{ hm(s.start_at) }}–{{ hm(s.end_at) }}</strong>
                    <span>Đã có lịch</span>
                  </div>
                </template>
                <button type="button" class="rm-add" :aria-label="`Đặt ${r.name} ngày ${fmtDate(d)}`" @click="$emit('create', { date: d, room_id: r.id })">
                  <AppIcon name="plus" :size="13" />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="meta.perms.rooms && rooms.some((x) => !x.active)" class="mt-stack" style="margin-top: 10px">
        <h4 class="mt-h">Phòng ngừng sử dụng</h4>
        <div v-for="r in rooms.filter((x) => !x.active)" :key="r.id" class="mt-card mt-between">
          <div>
            <div class="mt-title-cell">{{ r.name }}</div>
            <div class="faint">{{ [r.capacity ? `${r.capacity} chỗ` : '', r.location, r.equipment, `${r.upcoming} lịch sắp tới`].filter(Boolean).join(' · ') }}</div>
          </div>
          <div class="mt-row">
            <StatusChip tone="cancelled">Ngừng sử dụng</StatusChip>
            <button type="button" class="mt-link" @click="openRoom(r)">Sửa</button>
            <button type="button" class="mt-link" @click="removeRoom(r)">Xóa</button>
          </div>
        </div>
      </div>
    </StateView>

    <BaseModal :open="edit.open" :title="edit.id ? 'Sửa phòng họp' : 'Thêm phòng họp'" @close="edit.open = false">
      <div class="field-group"><label>Tên phòng *</label><NInput v-model:value="edit.name" maxlength="120" /></div>
      <div class="field-row">
        <div class="field-group"><label>Sức chứa</label><NInputNumber v-model:value="edit.capacity" :min="0" :max="10000" clearable /></div>
        <div class="field-group"><label>Thứ tự hiển thị</label><NInputNumber v-model:value="edit.sort_order" /></div>
      </div>
      <div class="field-group"><label>Vị trí</label><NInput v-model:value="edit.location" maxlength="300" /></div>
      <div class="field-group"><label>Thiết bị</label><NInput v-model:value="edit.equipment" type="textarea" :rows="2" maxlength="1000" /></div>
      <NCheckbox v-model:checked="edit.active">Đang sử dụng</NCheckbox>
      <template #footer>
        <BaseButton variant="ghost" @click="edit.open = false">Hủy</BaseButton>
        <BaseButton :loading="busy" :disabled="!edit.name.trim()" @click="saveRoom">Lưu</BaseButton>
      </template>
    </BaseModal>
    <ConfirmModal v-bind="confirm.bind.value" @close="confirm.close" @confirm="confirm.confirm" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NCheckbox, NInput, NInputNumber } from 'naive-ui';
import { meetingsApi } from '@/api/meetings';
import { fmtDate, todayIso } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { addDays, hm, useAct, useConfirm } from './util';

defineProps({ meta: { type: Object, required: true } });
const emit = defineEmits(['open', 'create', 'changed']);
const { busy, run } = useAct();
const confirm = useConfirm();

const from = ref(todayIso());
const days = computed(() => Array.from({ length: 7 }, (_, i) => addDays(from.value, i)));
const rooms = ref([]);
const items = ref([]);
const loading = ref(true);
const error = ref('');
const edit = reactive({ open: false, id: null, name: '', capacity: null, sort_order: 0, location: '', equipment: '', active: true });
let seq = 0;

const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : !rooms.value.length ? 'empty' : 'ready'));
const slots = (rid, d) => items.value.filter((s) => s.room_id === rid && s.start_at.slice(0, 10) <= d && s.end_at.slice(0, 10) >= d);

async function load() {
  if (!from.value) from.value = todayIso();
  const my = ++seq;
  loading.value = true;
  error.value = '';
  try {
    const [r, s] = await Promise.all([
      meetingsApi.rooms(),
      meetingsApi.roomSchedule({ from: from.value, to: addDays(from.value, 6) })
    ]);
    if (my !== seq) return;
    rooms.value = Array.isArray(r) ? r : [];
    items.value = s?.items || [];
  } catch (e) {
    if (my === seq) error.value = e.message;
  } finally {
    if (my === seq) loading.value = false;
  }
}
function shift(n) { from.value = addDays(from.value, n); load(); }

function openRoom(r) {
  Object.assign(edit, {
    open: true,
    id: r?.id || null,
    name: r?.name || '',
    capacity: r?.capacity ?? null,
    sort_order: r?.sort_order ?? 0,
    location: r?.location || '',
    equipment: r?.equipment || '',
    active: r ? !!r.active : true
  });
}
async function saveRoom() {
  const body = {
    name: edit.name.trim(), capacity: edit.capacity, sort_order: edit.sort_order ?? 0,
    location: edit.location, equipment: edit.equipment, active: edit.active
  };
  const ok = await run(() => (edit.id ? meetingsApi.updateRoom(edit.id, body) : meetingsApi.createRoom(body)), 'Đã lưu phòng họp');
  if (!ok) return;
  edit.open = false;
  emit('changed');
  load();
}
function removeRoom(r) {
  confirm.ask({ title: 'Xóa phòng họp', message: `Xóa phòng “${r.name}”?`, okText: 'Xóa', danger: true }, async () => {
    const ok = await run(() => meetingsApi.deleteRoom(r.id), 'Đã xóa phòng họp');
    if (ok) { emit('changed'); load(); }
    return ok;
  });
}

onMounted(load);
</script>

<style scoped>
.rm-table { min-width: 960px; table-layout: fixed; }
.rm-table th:first-child { width: 200px; }
.rm-slot { display: flex; flex-direction: column; width: 100%; text-align: left; margin-bottom: 4px; padding: 4px 6px; font-size: 12px; border: 1px solid var(--info-border); background: var(--info-soft); color: var(--ink); border-radius: var(--r-xs); overflow-wrap: anywhere; }
.rm-slot.hidden { border-color: var(--border); background: var(--surface-3); color: var(--ink-faint); }
.rm-add { border: 1px dashed var(--border-strong); background: transparent; border-radius: var(--r-xs); color: var(--ink-faint); padding: 2px 8px; }
</style>
