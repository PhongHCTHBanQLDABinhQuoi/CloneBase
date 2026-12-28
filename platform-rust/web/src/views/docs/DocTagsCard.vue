<template>
  <section v-if="data && (data.can_tag || data.can_manage || data.tags.length || filled.length)" class="dtc">
    <div class="dtc-head">
      <h3>Nhãn và thông tin bổ sung</h3>
      <BaseButton v-if="(data.can_tag || (data.can_manage && data.fields.length)) && !editing" variant="ghost" size="sm" @click="startEdit">Sửa</BaseButton>
    </div>
    <template v-if="!editing">
      <div v-if="data.tags.length" class="dtc-tags"><span v-for="t in data.tags" :key="t.id" class="dtc-tag" :style="labelColorStyle(t.color)">{{ t.name }}</span></div>
      <p v-else class="faint">Chưa gắn nhãn.</p>
      <dl v-if="filled.length">
        <template v-for="f in filled" :key="f.code"><dt>{{ f.label }}</dt><dd>{{ f.field_type === 'date' ? fmtDate(data.custom[f.code]) : data.custom[f.code] }}</dd></template>
      </dl>
    </template>
    <form v-else @submit.prevent="save">
      <div v-if="data.can_tag" class="field-group"><label>Nhãn</label><NSelect v-model:value="tagIds" multiple filterable :options="tagOptions(meta)" /></div>
      <CustomFieldInputs v-if="data.can_manage" v-model="custom" :fields="data.fields" />
      <div class="dtc-actions">
        <BaseButton type="submit" size="sm" variant="primary" :loading="saving">Lưu</BaseButton>
        <BaseButton variant="ghost" size="sm" @click="editing = false">Hủy</BaseButton>
      </div>
    </form>
  </section>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';
import { labelColorStyle } from '@/utils/status';
import BaseButton from '@/components/ui/BaseButton.vue';
import CustomFieldInputs from './CustomFieldInputs.vue';
import { tagOptions } from './docsFields';

const props = defineProps({
  kind: { type: String, required: true },
  docId: { type: [Number, String], required: true }
});
const toast = useToastStore();
const data = ref(null);
const meta = ref(null);
const editing = ref(false);
const saving = ref(false);
const tagIds = ref([]);
const custom = ref({});
const filled = computed(() => (data.value?.fields || []).filter((f) => (data.value.custom?.[f.code] ?? '') !== ''));

async function load() {
  try {
    const d = await docsApi.links(props.kind, props.docId);
    data.value = { ...d, tags: d.tags || [], fields: d.fields || [], custom: d.custom || {} };
  } catch { data.value = null; }
}
async function startEdit() {
  try { meta.value = await docsApi.meta(); } catch (e) { toast.push(e.message, 'error'); return; }
  tagIds.value = data.value.tags.map((t) => t.id);
  custom.value = { ...data.value.custom };
  editing.value = true;
}
async function save() {
  saving.value = true;
  try {
    if (data.value.can_tag) await docsApi.setTagsOf(props.kind, props.docId, tagIds.value);
    if (data.value.can_manage && data.value.fields.length) await docsApi.setCustom(props.kind, props.docId, custom.value);
    editing.value = false;
    toast.push('Đã lưu.', 'success');
    await load();
  } catch (e) { toast.push(e.message, 'error'); }
  finally { saving.value = false; }
}
watch(() => props.docId, () => { editing.value = false; load(); });
onMounted(load);
</script>

<style scoped>
.dtc { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px; }
.dtc-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.dtc h3 { margin: 0 0 8px; font-size: 14px; }
.dtc-tags { display: flex; flex-wrap: wrap; gap: 6px; }
.dtc-tag { padding: 2px 9px; border-radius: var(--r-pill); font-size: 12px; font-weight: 600; }
.dtc dl { display: grid; grid-template-columns: minmax(90px, 40%) 1fr; gap: 4px 10px; margin: 10px 0 0; font-size: 13px; }
.dtc dt { color: var(--ink-soft); }
.dtc dd { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
.dtc-actions { display: flex; gap: 8px; }
</style>
