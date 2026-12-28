<template>
  <BaseModal :open="true" :title="title" width="520px" @close="emit('close')">
    <StateView :state="state" icon="users" :title="emptyText" :message="error" @retry="load">
      <section v-for="g in groups" :key="g.label" class="npm-group">
        <h4 v-if="g.label">{{ g.label }} ({{ g.people.length }})</h4>
        <ul>
          <li v-for="p in g.people" :key="p.id">
            <b>{{ p.name }}</b><span v-if="p.dept" class="faint"> · {{ p.dept }}</span>
            <div v-if="p.info" class="faint">{{ p.info }}</div>
          </li>
        </ul>
      </section>
    </StateView>
  </BaseModal>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StateView from '@/components/shared/StateView.vue';

// `loader` trả [{ label, people: [{ id, name, dept, info }] }].
const props = defineProps({
  title: { type: String, required: true },
  emptyText: { type: String, default: 'Chưa có ai' },
  loader: { type: Function, required: true }
});
const emit = defineEmits(['close']);
const groups = ref([]);
const state = ref('loading');
const error = ref('');

async function load() {
  state.value = 'loading';
  try {
    groups.value = (await props.loader()).filter((g) => g.people.length);
    state.value = groups.value.length ? 'ready' : 'empty';
  } catch (e) { error.value = e.message; state.value = 'error'; }
}
onMounted(load);
</script>

<style scoped>
.npm-group h4 { margin: 8px 0 4px; font-size: 13px; }
.npm-group ul { list-style: none; margin: 0; padding: 0; }
.npm-group li { padding: 6px 0; border-bottom: 1px solid var(--border); font-size: 13px; overflow-wrap: anywhere; }
</style>
