<template>
  <div>
    <label class="bx-watch">
      <input type="checkbox" :checked="watching" :disabled="saving" @change="toggle($event.target.checked)" />
      Theo dõi tài nguyên này (nhận thông báo mọi lượt đặt)
    </label>

    <template v-if="data">
      <p v-if="data.sla_due_at" class="faint">Hạn duyệt: {{ fmtDateTime(data.sla_due_at) }}</p>
      <dl v-if="data.custom.length" class="bx-kv">
        <template v-for="c in data.custom" :key="c.field_id"><dt>{{ c.label }}</dt><dd>{{ c.value }}</dd></template>
      </dl>

      <template v-if="data.tasks.length || data.can_create_task">
        <h4 class="bx-h">Công việc chuẩn bị</h4>
        <ul v-if="data.tasks.length" class="bx-tasks">
          <li v-for="t in data.tasks" :key="t.id">
            <RouterLink :to="`/tasks/${t.id}`">{{ t.title }}</RouterLink>
            <span class="faint"> · {{ t.assignee_name }} · {{ TASK_STATUS[t.status]?.label || t.status }}</span>
          </li>
        </ul>
        <template v-if="data.can_create_task">
          <BaseButton v-if="!adding" variant="secondary" size="sm" @click="adding = true">Giao việc chuẩn bị</BaseButton>
          <form v-else class="bx-form" @submit.prevent="create">
            <NInput v-model:value="form.title" :maxlength="480" placeholder="VD: Đổ xăng, chuẩn bị máy chiếu" aria-label="Tên công việc" />
            <UserSelect v-model="form.assignee_id" placeholder="Người thực hiện" />
            <input v-model="form.due_date" type="date" aria-label="Hạn hoàn thành" />
            <BaseButton type="submit" size="sm" :loading="saving">Giao việc</BaseButton>
          </form>
        </template>
      </template>
    </template>
  </div>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { NInput } from 'naive-ui';
import { bookingApi } from '@/api/booking';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime } from '@/utils/format';
import { TASK_STATUS } from '@/utils/status';
import BaseButton from '@/components/ui/BaseButton.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

const props = defineProps({ booking: { type: Object, required: true } });
const toast = useToastStore();
const data = ref(null);
const watching = ref(false);
const saving = ref(false);
const adding = ref(false);
const form = reactive({ title: '', assignee_id: null, due_date: '' });

let seq = 0;
async function load() {
  const my = ++seq;
  const b = props.booking;
  // Người không liên quan tới lượt đặt bị máy chủ từ chối phần thêm, vẫn theo dõi được tài nguyên.
  const [x, w] = await Promise.all([
    bookingApi.extras(b.id).catch(() => null),
    bookingApi.watching(b.resource_kind, b.resource_id).catch(() => null)
  ]);
  if (my !== seq) return;
  data.value = x;
  watching.value = !!w?.watching;
}
watch(() => [props.booking.id, props.booking.updated_at], () => { adding.value = false; data.value = null; load(); }, { immediate: true });

async function toggle(on) {
  saving.value = true;
  try {
    await bookingApi.watch(props.booking.resource_kind, props.booking.resource_id, on);
    watching.value = on;
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
}

async function create() {
  if (!form.title.trim() || !form.assignee_id) return toast.push('Nhập tên việc và người thực hiện', 'danger');
  saving.value = true;
  try {
    await bookingApi.createTask(props.booking.id, { ...form, title: form.title.trim() });
    toast.push('Đã giao việc chuẩn bị', 'ok');
    Object.assign(form, { title: '', assignee_id: null, due_date: '' });
    adding.value = false;
    await load();
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.bx-watch { display: flex; gap: 8px; align-items: center; margin: 10px 0; font-size: 13px; cursor: pointer; }
.bx-kv { display: grid; grid-template-columns: 160px minmax(0, 1fr); gap: 6px 12px; margin: 0 0 10px; font-size: 13.5px; }
.bx-kv dt { color: var(--ink-faint); font-weight: 600; }
.bx-kv dd { margin: 0; white-space: pre-wrap; word-break: break-word; }
.bx-h { margin: 12px 0 6px; font-size: 13.5px; }
.bx-tasks { margin: 0 0 8px; padding-left: 18px; }
.bx-form { display: flex; flex-direction: column; gap: 8px; max-width: 420px; }
@media (max-width: 540px) { .bx-kv { grid-template-columns: 1fr; gap: 2px; } }
</style>
