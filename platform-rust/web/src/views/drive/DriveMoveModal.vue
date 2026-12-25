<template>
  <BaseModal :open="!!job" :title="`${isCopy ? 'Sao chép' : 'Di chuyển'} ${job?.items.length || 0} mục`" width="600px" @close="close">
    <p class="faint">
      {{ isCopy
        ? 'Sao chép thư mục gồm toàn bộ thư mục con và tệp bên trong (phiên bản hiện hành). Bản sao do bạn tạo, không mang theo chia sẻ cũ; dung lượng tính vào hạn mức nơi nhận.'
        : 'Chuyển sang không gian khác (ví dụ từ Tài liệu của tôi sang Tài liệu phòng) cần quyền quản lý đối với tài liệu.' }}
    </p>
    <StateView :state="state" icon="folder" :title="state === 'empty' ? 'Không có vị trí nào bạn được phép chuyển tới' : ''" :message="error" @retry="load">
      <div class="field-group" style="margin-bottom: 0">
        <label>{{ isCopy ? 'Sao chép tới' : 'Chuyển tới' }}</label>
        <NSelect v-model:value="key" :options="options" filterable :filter="viFilter" placeholder="Chọn vị trí đích..." />
      </div>
    </StateView>
    <template #footer>
      <BaseButton variant="ghost" :disabled="busy" @click="close">Hủy</BaseButton>
      <BaseButton :loading="busy" :disabled="!key" @click="submit">{{ isCopy ? 'Sao chép' : 'Di chuyển' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import { driveApi } from '@/api/drive';
import { useToastStore } from '@/stores/toast';
import { normText } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StateView from '@/components/shared/StateView.vue';

const props = defineProps({ job: { type: Object, default: null } }); // { mode: 'move'|'copy', items: [{type,id}] }
const emit = defineEmits(['close', 'done']);
const toast = useToastStore();

const targets = ref([]);
const key = ref(null);
const state = ref('loading');
const error = ref('');
const busy = ref(false);
const isCopy = computed(() => props.job?.mode === 'copy');
const options = computed(() => targets.value.map((t) => ({ value: t.key, label: t.label })));
const viFilter = (pattern, option) => normText(option.label).includes(normText(pattern));

async function load() {
  state.value = 'loading';
  try {
    targets.value = await driveApi.targets();
    state.value = targets.value.length ? 'ready' : 'empty';
  } catch (e) {
    error.value = e.message;
    state.value = 'error';
  }
}

watch(() => props.job, (j) => {
  key.value = null;
  if (j) load();
});

function close() {
  if (!busy.value) emit('close');
}

async function submit() {
  const t = targets.value.find((x) => x.key === key.value);
  if (!t) return;
  busy.value = true;
  try {
    const body = { items: props.job.items, folder_id: t.folder_id, space: t.space, dept_id: t.dept_id };
    if (isCopy.value) {
      const r = await driveApi.copy(body);
      toast.push(`Đã sao chép ${r.folders ? `${r.folders} thư mục, ` : ''}${r.files} tệp`, 'ok');
    } else {
      const r = await driveApi.move(body);
      toast.push(r.moved ? `Đã di chuyển ${r.moved} mục` : 'Tài liệu đã ở vị trí này', 'ok');
    }
    emit('done');
  } catch (e) {
    toast.push(e.message, 'danger', 6000);
  } finally {
    busy.value = false;
  }
}
</script>
