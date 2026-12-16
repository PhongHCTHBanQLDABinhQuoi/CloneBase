<template>
  <div>
    <PageHeader
      title="Bảng tin nội bộ"
      subtitle="Thông báo điều hành, tin tức cơ quan, bình chọn thích và xác nhận đã đọc"
      badge="news"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="createOpen = true">
          <AppIcon name="plus" :size="16" />
          <span>Đăng bài mới</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Tổng bản tin" :value="posts.length" icon="newspaper" tone="accent" hint="Trong mục đang xem" />
      <StatTile label="Tin ghim nổi bật" :value="pinnedCount" icon="pin" tone="warn" hint="Thông báo quan trọng" />
      <StatTile label="Chuyên mục" :value="categories.length" icon="list" tone="info" hint="Phân loại nội dung" />
      <StatTile label="Đã đọc / xác nhận" :value="readCount" icon="check" tone="ok" hint="Theo dõi tiếp nhận" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục bảng tin" />

    <template v-if="activeTab === 'cats'">
      <div v-if="loadError" class="error-banner" role="alert" style="margin-bottom: 16px">
        <span><strong>Không tải được chuyên mục:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadAll">Thử lại</BaseButton>
      </div>
      <SkeletonBlock v-else-if="loading" :count="3" :height="54" />
      <EmptyState v-else-if="!categories.length" icon="list" title="Chưa có chuyên mục nào" description="Chuyên mục giúp phân loại thông báo toàn cơ quan." />
      <DataTable v-else :columns="catCols" :rows="categories" :clickable="false">
        <template #cell-status="{ value }">
          <StatusChip tone="done">{{ value || 'Hoạt động' }}</StatusChip>
        </template>
      </DataTable>
    </template>

    <template v-else>
      <FilterBar v-model="search" placeholder="Tìm tiêu đề bản tin, người đăng, nội dung...">
        <NSelect v-model:value="catFilter" :options="catFilterOptions" aria-label="Lọc chuyên mục" class="filter-sel" />
      </FilterBar>

      <div v-if="loadError" class="error-banner" role="alert">
        <span><strong>Không tải được bảng tin:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadFeed">Thử lại</BaseButton>
      </div>

      <SkeletonBlock v-else-if="loading" :count="4" :height="64" />

      <EmptyState
        v-else-if="!filteredPosts.length"
        icon="newspaper"
        :title="search || catFilter !== 'all' ? 'Không có bản tin phù hợp' : 'Chưa có bài đăng nào'"
        description="Đăng thông báo mới hoặc đổi bộ lọc tìm kiếm."
      >
        <template #action>
          <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
            <BaseButton v-if="search || catFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
            <BaseButton size="sm" @click="createOpen = true">Đăng bài mới</BaseButton>
          </div>
        </template>
      </EmptyState>

      <DataTable v-else :columns="postCols" :rows="filteredPosts" :selected-key="detail?.id ?? null" @row-click="openPost">
        <template #cell-title="{ row }">
          <div class="cell-primary">{{ row.title }}</div>
          <div class="faint cell-sub">{{ row.category_name || 'Thông báo chung' }} · {{ row.author_name || 'Nội bộ' }}</div>
        </template>
        <template #cell-created_at="{ row }"><span class="mono">{{ formatDate(row.publish_at || row.created_at) }}</span></template>
        <template #cell-status="{ row }">
          <div style="display: flex; gap: 6px; flex-wrap: wrap">
            <StatusChip v-if="row.pinned ?? row.is_pinned" tone="accent">Ghim</StatusChip>
            <StatusChip v-if="row.is_read" tone="done">Đã đọc</StatusChip>
            <StatusChip v-else tone="review">Chưa đọc</StatusChip>
          </div>
        </template>
      </DataTable>
    </template>

    <DetailDrawer :open="drawerOpen" :title="detail?.title || 'Chi tiết bản tin'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 17px; font-weight: 700; margin: 0">{{ detail?.title || 'Chi tiết bản tin' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap">
            <span class="faint">{{ detail.author_name || 'Nội bộ' }} · {{ formatDate(detail.publish_at || detail.created_at) }}</span>
            <StatusChip v-if="detail.pinned ?? detail.is_pinned" tone="accent">Ghim</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail">
        <p class="news-body">{{ detail.body || detail.content || detail.summary || 'Không có nội dung chi tiết.' }}</p>
        <div class="news-stats">
          <StatusChip tone="info">{{ detail.like_count || 0 }} lượt thích</StatusChip>
          <StatusChip :tone="detail.is_read ? 'done' : 'todo'">{{ detail.is_read ? 'Bạn đã xác nhận đọc' : 'Chưa xác nhận đọc' }}</StatusChip>
        </div>
      </div>

      <template #footer>
        <template v-if="detail">
          <BaseButton variant="secondary" size="sm" :loading="acting" @click="toggleLike">
            <span>{{ detail.liked ? 'Bỏ thích' : 'Thích bài viết' }}</span>
          </BaseButton>
          <BaseButton v-if="!detail.is_read" variant="ok" size="sm" :loading="acting" @click="confirmRead">
            <AppIcon name="check" :size="15" />
            <span>Xác nhận đã đọc</span>
          </BaseButton>
          <BaseButton v-if="(detail.can_edit || detail.perm?.manage) && activeTab !== 'trash'" variant="secondary" size="sm" :loading="acting" @click="pinPost">
            <AppIcon name="pin" :size="15" />
            <span>{{ (detail.pinned ?? detail.is_pinned) ? 'Bỏ ghim' : 'Ghim tin' }}</span>
          </BaseButton>
          <BaseButton v-if="(detail.can_edit || detail.perm?.manage) && activeTab === 'trash'" variant="ok" size="sm" :loading="acting" @click="restorePost">
            <span>Khôi phục</span>
          </BaseButton>
        </template>
      </template>
    </DetailDrawer>

    <BaseModal :open="createOpen" title="Đăng bản tin nội bộ" @close="createOpen = false">
      <form id="news-create-form" @submit.prevent="submitCreate">
        <div class="field-group">
          <label for="nw-title">Tiêu đề bản tin *</label>
          <NInput v-model:value="form.title" placeholder="Nhập tiêu đề thông báo..." :input-props="{ id: 'nw-title', required: true }" />
        </div>
        <div class="field-group">
          <label for="nw-cat">Chuyên mục</label>
          <NSelect v-model:value="form.category_id" clearable :options="categories" label-field="name" value-field="id" placeholder="Chọn chuyên mục" />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="nw-content">Nội dung *</label>
          <NInput v-model:value="form.content" type="textarea" :autosize="{ minRows: 4, maxRows: 8 }" placeholder="Nhập nội dung chi tiết..." :input-props="{ id: 'nw-content', required: true }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="news-create-form" :loading="creating">Đăng bản tin</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';

const auth = useAuthStore();
const toast = useToastStore();

const activeTab = ref('feed');
const search = ref('');
const catFilter = ref('all');
const loading = ref(false);
const loadError = ref('');

const posts = ref([]);
const categories = ref([]);
const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);
const createOpen = ref(false);
const creating = ref(false);
const form = reactive({ title: '', category_id: null, content: '' });

const navTabs = [
  { key: 'feed', label: 'Tất cả bản tin' },
  { key: 'pinned', label: 'Tin ghim' },
  { key: 'cats', label: 'Chuyên mục' },
  { key: 'trash', label: 'Thùng rác' }
];

const postCols = [
  { key: 'title', label: 'Tiêu đề / Chuyên mục' },
  { key: 'created_at', label: 'Ngày đăng' },
  { key: 'like_count', label: 'Thích', align: 'right', width: '90px' },
  { key: 'status', label: 'Trạng thái' }
];

const catCols = [
  { key: 'name', label: 'Tên chuyên mục' },
  { key: 'slug', label: 'Mã' },
  { key: 'status', label: 'Trạng thái' }
];

const catFilterOptions = computed(() => [
  { label: 'Mọi chuyên mục', value: 'all' },
  ...categories.value.map((c) => ({ label: c.name, value: c.id }))
]);

const filteredPosts = computed(() => {
  const q = search.value.trim().toLowerCase();
  return posts.value.filter((p) => {
    if (activeTab.value === 'pinned' && !(p.pinned ?? p.is_pinned)) return false;
    if (catFilter.value !== 'all' && p.category_id !== catFilter.value) return false;
    if (!q) return true;
    return `${p.title || ''} ${p.author_name || ''} ${p.body || p.content || ''}`.toLowerCase().includes(q);
  });
});

const pinnedCount = computed(() => posts.value.filter((p) => p.pinned ?? p.is_pinned).length);
const readCount = computed(() => posts.value.filter((p) => p.is_read).length);

function resetFilters() {
  search.value = '';
  catFilter.value = 'all';
}

function formatDate(s) {
  if (!s) return '—';
  const p = String(s).slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s;
}

function loadSample() {
  categories.value = [{ id: 1, name: 'Thông báo chung', slug: 'thong-bao' }, { id: 2, name: 'Hướng dẫn nghiệp vụ', slug: 'huong-dan' }];
  if (activeTab.value === 'trash') { posts.value = []; return; }
  posts.value = [
    { id: 1, title: 'Thông báo lịch họp giao ban đầu tuần (dữ liệu mẫu)', category_id: 1, category_name: 'Thông báo chung', author_name: 'Văn phòng Ban', created_at: '2026-12-14', is_pinned: true, is_read: false, like_count: 4, liked: false, content: 'Thông báo nội bộ minh họa (phi-PII) phục vụ duyệt giao diện /ui.', perm: { manage: false } },
    { id: 2, title: 'Hướng dẫn quy trình trình ký & phát hành văn bản NĐ 30 (mẫu)', category_id: 2, category_name: 'Hướng dẫn nghiệp vụ', author_name: 'Tổ Văn thư', created_at: '2026-12-12', is_pinned: false, is_read: true, like_count: 7, liked: true, content: 'Tóm tắt các bước tiếp nhận văn bản đến và phát hành văn bản đi.', perm: { manage: false } }
  ];
}

async function loadFeed() {
  if (activeTab.value === 'cats') return;
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    const ep = activeTab.value === 'trash' ? '/api/news/trash' : '/api/news';
    const res = await api.get(ep);
    posts.value = Array.isArray(res) ? res : (res?.posts || res?.items || []);
  } catch (e) {
    loadError.value = e?.message || 'Không tải được bảng tin';
    posts.value = [];
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) { loadSample(); return; }
  api.get('/api/news/categories').then((r) => { categories.value = Array.isArray(r) ? r : (r?.categories || r?.items || []); }).catch(() => {});
  await loadFeed();
}

async function openPost(row) {
  drawerOpen.value = true;
  if (auth.previewMode) { detail.value = row; return; }
  detailLoading.value = true;
  try {
    detail.value = await api.get(`/api/news/${row.id}`);
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

async function toggleLike() {
  if (!detail.value) return;
  if (auth.previewMode) {
    detail.value.liked = !detail.value.liked;
    detail.value.like_count = (detail.value.like_count || 0) + (detail.value.liked ? 1 : -1);
    return;
  }
  acting.value = true;
  try {
    if (detail.value.liked) await api.delete(`/api/news/${detail.value.id}/like`);
    else await api.post(`/api/news/${detail.value.id}/like`, {});
    detail.value.liked = !detail.value.liked;
    await loadFeed();
  } catch (e) {
    toast.push(e?.message || 'Lỗi thao tác', 'danger');
  } finally {
    acting.value = false;
  }
}

async function confirmRead() {
  if (!detail.value) return;
  if (auth.previewMode) { detail.value.is_read = true; toast.push('Đã xác nhận đọc (mẫu).', 'ok'); return; }
  acting.value = true;
  try {
    await api.post(`/api/news/${detail.value.id}/read`, { confirm: true });
    detail.value.is_read = true;
    toast.push('Đã xác nhận đã đọc', 'ok');
    await loadFeed();
  } catch (e) {
    toast.push(e?.message || 'Không xác nhận được', 'danger');
  } finally {
    acting.value = false;
  }
}

async function pinPost() {
  if (!detail.value || auth.previewMode) return;
  acting.value = true;
  try {
    await api.post(`/api/news/${detail.value.id}/pin`, {});
    toast.push('Đã cập nhật trạng thái ghim', 'ok');
    drawerOpen.value = false;
    await loadFeed();
  } catch (e) {
    toast.push(e?.message || 'Không ghim được', 'danger');
  } finally {
    acting.value = false;
  }
}

async function restorePost() {
  if (!detail.value || auth.previewMode) return;
  acting.value = true;
  try {
    await api.post(`/api/news/${detail.value.id}/restore`, {});
    toast.push('Đã khôi phục bài viết', 'ok');
    drawerOpen.value = false;
    await loadFeed();
  } catch (e) {
    toast.push(e?.message || 'Không khôi phục được', 'danger');
  } finally {
    acting.value = false;
  }
}

async function submitCreate() {
  if (auth.previewMode) { createOpen.value = false; toast.push('Chế độ xem mẫu: đã đóng.'); return; }
  if (!form.title.trim() || !form.content.trim()) return;
  creating.value = true;
  try {
    await api.post('/api/news', { title: form.title.trim(), category_id: form.category_id || undefined, body: form.content.trim() });
    toast.push('Đã đăng bài mới', 'ok');
    createOpen.value = false;
    form.title = '';
    form.content = '';
    await loadFeed();
  } catch (e) {
    toast.push(e?.message || 'Không đăng được bài', 'danger');
  } finally {
    creating.value = false;
  }
}

watch(activeTab, loadFeed);
onMounted(loadAll);
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.filter-sel { width: 200px; }
.cell-primary { font-weight: 600; color: var(--ink); }
.cell-sub { margin-top: 2px; }
.news-body { margin: 0 0 18px; font-size: 14px; line-height: 1.65; color: var(--ink); white-space: pre-wrap; }
.news-stats { display: flex; gap: 8px; flex-wrap: wrap; }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>
