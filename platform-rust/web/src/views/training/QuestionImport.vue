<template>
  <details class="qi">
    <summary>Nhập câu hỏi từ Excel</summary>
    <div class="qi-row">
      <BaseButton size="sm" variant="secondary" @click="template">Tải tệp mẫu</BaseButton>
      <input type="file" accept=".xlsx" aria-label="Tệp Excel câu hỏi" :disabled="busy" @change="pick" />
    </div>
    <template v-if="result">
      <p>{{ result.valid }} câu hợp lệ<template v-if="result.errors.length">, {{ result.errors.length }} dòng lỗi (sửa tệp rồi chọn lại)</template></p>
      <ul class="qi-err"><li v-for="e in result.errors" :key="e.row">Dòng {{ e.row }}: {{ e.error }}</li></ul>
      <BaseButton size="sm" :loading="busy" :disabled="!result.valid || !!result.errors.length" @click="send(true)">Nhập {{ result.valid }} câu</BaseButton>
    </template>
  </details>
</template>

<script setup>
import { ref, watch } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import { trainingApi } from '@/api/training';
import { useToastStore } from '@/stores/toast';

const props = defineProps({ quizId: { type: Number, required: true } });
const emit = defineEmits(['imported']);
const toast = useToastStore();
const busy = ref(false);
const result = ref(null);
let data = '';

watch(() => props.quizId, () => { result.value = null; data = ''; });

async function template() {
  try { await trainingApi.questionTemplate(); } catch (e) { toast.push(e.message, 'danger'); }
}
function pick(ev) {
  const f = ev.target.files?.[0];
  result.value = null;
  if (!f) return;
  if (f.size > 1024 * 1024) { toast.push('Tệp quá lớn (tối đa 1 MB)', 'warn'); return; }
  const rd = new FileReader();
  rd.onload = () => { data = String(rd.result).split(',')[1] || ''; send(false); };
  rd.readAsDataURL(f);
}
async function send(commit) {
  busy.value = true;
  try {
    const r = await trainingApi.importQuestions(props.quizId, { data_base64: data, commit });
    if (commit) {
      toast.push(`Đã nhập ${r.imported} câu hỏi`, 'ok');
      result.value = null;
      emit('imported');
    } else result.value = r;
  } catch (e) { toast.push(e.message, 'danger'); }
  finally { busy.value = false; }
}
</script>

<style scoped>
.qi { margin-bottom: 10px; }
.qi-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 8px 0; }
.qi-err { color: var(--danger); font-size: 13px; max-height: 180px; overflow: auto; }
</style>
