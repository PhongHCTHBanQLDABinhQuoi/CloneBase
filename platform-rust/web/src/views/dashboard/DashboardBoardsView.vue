<template>
  <div>
    <PageHeader title="Bảng tùy chỉnh" subtitle="Tự chọn ô số liệu, sắp xếp và chia sẻ">
      <template #actions>
        <BaseButton variant="primary" size="sm" :disabled="!!errorMsg" @click="editorOpen = true">
          <AppIcon name="plus" :size="14" /><span>Tạo bảng</span>
        </BaseButton>
      </template>
    </PageHeader>

    <DashboardTabs active="boards" :count="loading || errorMsg ? null : boards.length" />

    <StateView :state="loading ? 'loading' : errorMsg ? 'error' : 'ready'" :message="errorMsg" @retry="load">
      <section v-for="g in groups" :key="g.title" class="bl-sec">
        <h3>{{ g.title }} ({{ g.list.length }})</h3>
        <div v-if="!g.list.length" class="faint">{{ g.empty }}</div>
        <div v-else class="bl-cards">
          <RouterLink v-for="b in g.list" :key="b.id" :to="`/dashboard/boards/${b.id}`" class="bl-card">
            <b>{{ b.name }}</b>
            <span v-if="b.description" class="faint">{{ b.description }}</span>
            <span class="faint">
              <template v-if="!b.can_edit">{{ b.owner_name }} · </template>{{ b.widgets.length }} widget<template v-if="b.can_edit"> · {{ shareText(b) }}</template>
            </span>
          </RouterLink>
        </div>
      </section>
    </StateView>

    <DashboardBoardEditor :open="editorOpen" :library="library" :sources="sources" @close="editorOpen = false" @saved="onSaved" />
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { dashboardApi } from '@/api/dashboard';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import DashboardTabs from './DashboardTabs.vue';
import DashboardBoardEditor from './DashboardBoardEditor.vue';

const router = useRouter();
const boards = ref([]);
const library = ref([]);
const sources = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const editorOpen = ref(false);

const groups = computed(() => [
  { title: 'Bảng của tôi', list: boards.value.filter((b) => b.can_edit), empty: 'Bạn chưa tạo bảng nào. Bấm “Tạo bảng” để chọn widget theo dõi.' },
  { title: 'Được chia sẻ với tôi', list: boards.value.filter((b) => !b.can_edit), empty: 'Chưa có bảng nào được chia sẻ với bạn.' }
]);

function shareText(b) {
  const parts = [];
  if (b.share_users.length) parts.push(`${b.share_users.length} người`);
  if (b.share_depts.length) parts.push(`${b.share_depts.length} phòng`);
  return parts.length ? `chia sẻ cho ${parts.join(', ')}` : 'chưa chia sẻ';
}

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try {
    const [list, lib, extra] = await Promise.all([dashboardApi.boards(), dashboardApi.widgets(), dashboardApi.extraWidgets().catch(() => null)]);
    sources.value = extra?.sources || [];
    boards.value = list;
    library.value = [...lib, ...(extra?.widgets || [])];
  } catch (e) {
    errorMsg.value = e.message || 'Không tải được danh sách bảng.';
  } finally {
    loading.value = false;
  }
}

function onSaved(id) {
  editorOpen.value = false;
  if (id) router.push(`/dashboard/boards/${id}`);
  else load();
}

onMounted(load);
</script>

<style scoped>
.bl-sec { margin-bottom: 18px; }
.bl-sec h3 { margin: 0 0 10px; font-size: 15px; }
.bl-cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.bl-card { display: flex; flex-direction: column; gap: 6px; padding: 14px 16px; border-radius: var(--r-lg); border: 1px solid var(--border); background: var(--surface); box-shadow: var(--sh-1); color: inherit; font-size: 13px; min-width: 0; overflow-wrap: anywhere; }
.bl-card:hover { border-color: var(--accent); }
@media (max-width: 960px) { .bl-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 600px) { .bl-cards { grid-template-columns: 1fr; } }
</style>
