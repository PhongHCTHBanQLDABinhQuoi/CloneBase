import { defineStore } from 'pinia';
import { ref } from 'vue';

export const useToastStore = defineStore('toast', () => {
  const items = ref([]);
  let nextId = 1;

  function push(message, tone = 'default', duration = 2800) {
    const id = nextId++;
    items.value.push({ id, message, tone });
    setTimeout(() => {
      dismiss(id);
    }, duration);
  }

  function dismiss(id) {
    items.value = items.value.filter((t) => t.id !== id);
  }

  return { items, push, dismiss };
});
