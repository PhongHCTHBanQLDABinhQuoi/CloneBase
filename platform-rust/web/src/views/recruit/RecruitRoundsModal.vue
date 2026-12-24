<template>
  <BaseModal :open="open" title="Vòng xét chọn và tiêu chí chấm" width="680px" @close="$emit('close')">
    <div v-if="error" class="rc-form-error" role="alert">{{ error }}</div>

    <template v-if="!form && !crit">
      <div class="rc-list">
        <div v-for="r in rounds" :key="r.id" class="rc-item">
          <div class="rc-item-main">
            <div class="rc-item-title">{{ r.seq }}. {{ r.name }}</div>
            <div class="faint">
              {{ rc.meta?.round_kinds?.[r.kind] || r.kind }} · {{ rc.labels.scoring[r.scoring] || r.scoring }}
              <template v-if="r.scoring !== 'pass_fail'"> · đạt {{ fmtNum(r.pass_score) }}/{{ fmtNum(r.max_score) }}</template>
              <template v-if="r.is_final"> · vòng tính kết quả</template>
              <template v-if="r.scoring === 'sheet'"> · {{ r.criteria?.length || 0 }} tiêu chí</template>
            </div>
          </div>
          <div class="rc-item-side">
            <BaseButton v-if="r.scoring === 'sheet'" size="sm" variant="secondary" @click="editCriteria(r)">Tiêu chí</BaseButton>
            <BaseButton size="sm" variant="ghost" @click="editRound(r)">Sửa</BaseButton>
            <BaseButton size="sm" variant="ghost" @click="removeRound(r)">Xóa</BaseButton>
          </div>
        </div>
      </div>
      <div v-if="!rounds.length" class="rc-muted-note">Chưa có vòng xét chọn.</div>
    </template>

    <template v-else-if="form">
      <div class="field-group"><label>Tên vòng *</label><NInput v-model:value="form.name" maxlength="300" /></div>
      <div class="field-row">
        <div class="field-group"><label>Nội dung *</label><NSelect v-model:value="form.kind" :options="optionsOf(rc.meta?.round_kinds)" /></div>
        <div class="field-group"><label>Cách đánh giá *</label><NSelect v-model:value="form.scoring" :options="optionsOf(rc.labels.scoring)" /></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Thang điểm</label><NInputNumber v-model:value="form.max_score" :min="1" :max="1000" /></div>
        <div class="field-group"><label>Điểm đạt</label><NInputNumber v-model:value="form.pass_score" :min="0" :max="1000" /></div>
      </div>
      <NCheckbox v-model:checked="form.is_final">Vòng dùng để tính kết quả trúng tuyển</NCheckbox>
      <div class="field-group" style="margin-top: 10px"><label>Mô tả</label><NInput v-model:value="form.description" type="textarea" :rows="2" maxlength="3000" /></div>
    </template>

    <template v-else>
      <p class="rc-hint">{{ crit.round.name }} — tổng điểm tiêu chí phải bằng thang điểm {{ fmtNum(crit.round.max_score) }}. Hiện tại: <b>{{ fmtNum(critSum) }}</b>.</p>
      <div class="rc-list">
        <div v-for="(x, i) in crit.items" :key="i" class="rc-item">
          <NInput v-model:value="x.name" placeholder="Tiêu chí" maxlength="300" class="rc-item-main" />
          <NInputNumber v-model:value="x.max_score" :min="0.5" :max="1000" :show-button="false" style="width: 90px" />
          <BaseButton size="sm" variant="ghost" @click="crit.items.splice(i, 1)">Bỏ</BaseButton>
          <NInput v-model:value="x.description" placeholder="Mô tả" maxlength="1000" style="flex-basis: 100%" />
        </div>
      </div>
      <BaseButton size="sm" variant="secondary" style="margin-top: 8px" @click="crit.items.push({ id: 0, name: '', max_score: 10, description: '' })">Thêm tiêu chí</BaseButton>
    </template>

    <template #footer>
      <template v-if="form || crit">
        <BaseButton variant="ghost" @click="reset">Quay lại</BaseButton>
        <BaseButton :loading="busy" @click="form ? saveRound() : saveCriteria()">Lưu</BaseButton>
      </template>
      <template v-else>
        <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
        <BaseButton variant="secondary" :loading="busy" @click="useDefaults">Dùng bộ vòng mặc định</BaseButton>
        <BaseButton @click="editRound(null)">Thêm vòng</BaseButton>
      </template>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { fmtNum, optionsOf } from './recruitShared';
import { useRecruit } from './useRecruit';

const props = defineProps({ open: { type: Boolean, default: false } });
defineEmits(['close']);
const rc = useRecruit();

const form = ref(null);
const crit = ref(null);
const busy = ref(false);
const error = ref('');
const rounds = computed(() => rc.ctx?.rounds || []);
const critSum = computed(() => (crit.value?.items || []).reduce((s, x) => s + (Number(x.max_score) || 0), 0));
const base = () => `/api/recruit/campaigns/${rc.ctx.id}/rounds`;

function reset() {
  form.value = null;
  crit.value = null;
  error.value = '';
}
function editRound(r) {
  error.value = '';
  form.value = {
    id: r?.id || null, name: r?.name || '', kind: r?.kind || 'interview', scoring: r?.scoring || 'sheet', max_score: r?.max_score ?? 100,
    pass_score: r?.pass_score ?? 50, is_final: !!r?.is_final, description: r?.description || ''
  };
}
function editCriteria(r) {
  error.value = '';
  crit.value = { round: r, items: (r.criteria || []).map((x) => ({ id: x.id, name: x.name, max_score: x.max_score, description: x.description || '' })) };
}
async function send(req) {
  busy.value = true;
  error.value = '';
  const r = await rc.mutate(req);
  busy.value = false;
  if (r.error) error.value = r.message;
  if (r.ok) await rc.refresh();
  return r;
}
async function saveRound() {
  if (!form.value.name.trim()) { error.value = 'Nhập tên vòng.'; return; }
  const { id, ...body } = form.value;
  const r = await send(id ? { method: 'put', url: `${base()}/${id}`, body, ok: 'Đã lưu vòng' } : { url: base(), body, ok: 'Đã thêm vòng' });
  if (r.ok) reset();
}
async function removeRound(x) {
  if (!(await rc.confirm({ title: 'Xóa vòng xét chọn?', message: x.name, label: 'Xóa', variant: 'danger' }))) return;
  await send({ method: 'del', url: `${base()}/${x.id}`, ok: 'Đã xóa vòng' });
}
async function useDefaults() {
  if (!(await rc.confirm({ title: 'Thay bằng bộ vòng mặc định?', message: 'Các vòng và tiêu chí hiện tại của đợt sẽ bị thay theo hình thức tuyển dụng.', label: 'Thay bộ vòng', variant: 'warn' }))) return;
  await send({ url: `${base()}/defaults`, ok: 'Đã áp dụng bộ vòng mặc định' });
}
async function saveCriteria() {
  const items = crit.value.items;
  if (items.some((x) => !x.name.trim() || !x.max_score)) { error.value = 'Mỗi tiêu chí cần tên và điểm tối đa.'; return; }
  const r = await send({ method: 'put', url: `${base()}/${crit.value.round.id}/criteria`, body: { criteria: items }, ok: 'Đã lưu tiêu chí' });
  if (r.ok) reset();
}

watch(() => props.open, (v) => { if (v) reset(); });
</script>
