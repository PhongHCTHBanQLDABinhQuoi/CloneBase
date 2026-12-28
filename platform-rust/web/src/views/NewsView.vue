<template>
  <div>
    <PageHeader title="Bảng tin – Tri thức" subtitle="Tin tức điều hành, thông báo, bình chọn, sự kiện, hỏi – đáp, sáng kiến và kho tri thức">
      <template #actions>
        <BaseButton v-if="reviewCount > 0 || isManage" variant="secondary" size="sm" @click="adminModal = 'review'">
          Chờ duyệt <span v-if="reviewCount" class="tabular">({{ reviewCount }})</span>
        </BaseButton>
        <BaseButton v-if="canReport" variant="secondary" size="sm" @click="adminModal = 'report'">Báo cáo</BaseButton>
        <BaseButton v-if="isManage" variant="ghost" size="sm" @click="adminModal = 'trash'">Thùng rác</BaseButton>
        <BaseButton v-if="isManage" variant="ghost" size="sm" @click="adminModal = 'categories'">Chuyên mục</BaseButton>
        <BaseButton v-if="area === 'feed'" variant="ghost" size="sm" @click="readAll">Đọc hết</BaseButton>
        <BaseButton variant="primary" size="sm" @click="openNewPost">
          <AppIcon name="plus" :size="14" />
          <span>{{ postBtnLabel }}</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="nw-areas" role="tablist">
      <button v-for="a in areas" :key="a.key" type="button" role="tab" :class="['nw-area', { active: area === a.key }]" @click="selectArea(a.key)">
        {{ a.label }}
      </button>
    </div>

    <!-- Main Feed Area -->
    <template v-if="area === 'feed'">
      <div class="nw-tabs">
        <button v-for="t in feedTabs" :key="t.key" type="button" :class="['nw-tab', { active: feedTab === t.key && !activeChannelId }]" @click="selectFeedTab(t.key)">
          <span>{{ t.label }}</span>
          <span v-if="counts[t.key]" class="nw-cnt tabular">{{ counts[t.key] }}</span>
        </button>
      </div>

      <div v-if="(counts.unconfirmed || 0) > 0" class="info-banner">
        <AppIcon name="alertTriangle" :size="15" />
        <span>Bạn có <b>{{ counts.unconfirmed }}</b> thông báo quan trọng chưa xác nhận đã đọc.</span>
        <BaseButton variant="secondary" size="sm" @click="filters.unconfirmed = true; loadPosts(1)">Xem ngay</BaseButton>
      </div>

      <div class="nw-layout">
        <div class="nw-main">
          <section v-if="activeChannelId && channelHead" class="nw-channel" aria-label="Thông tin kênh">
            <h2>{{ channelHead.name }}</h2>
            <p v-if="channelHead.description" class="faint">{{ channelHead.description }}</p>
            <div class="nw-members">
              <UserAvatar v-for="m in (channelHead.members || []).slice(0, 8)" :key="m.user_id" :name="m.full_name" :color="m.avatar_color" :size="26" :title="m.full_name" />
              <span class="faint">{{ channelHead.member_count }} thành viên</span>
            </div>
          </section>

          <div v-if="activeChannelId && channelLocked" class="nw-locked" role="alert">
            <AppIcon name="lock" :size="22" />
            <b>Bạn không phải thành viên kênh này</b>
            <span class="faint">Liên hệ người quản lý kênh để được thêm vào.</span>
          </div>

          <template v-else>
          <FilterBar v-model="q" placeholder="Tìm tiêu đề, nội dung..." @update:model-value="debouncedLoad">
            <NSelect v-model:value="filters.category_id" :options="categories.map((c) => ({ value: c.id, label: c.name }))" clearable placeholder="Chuyên mục" style="width: 155px" @update:value="loadPosts(1)" />
            <NSelect v-model:value="filters.status" :options="statusOpts" clearable placeholder="Trạng thái" style="width: 145px" @update:value="loadPosts(1)" />
            <NSelect v-model:value="filters.sort" :options="[{ value: '', label: 'Mới nhất' }, { value: 'popular', label: 'Nhiều tương tác' }]" aria-label="Sắp xếp" style="width: 150px" @update:value="loadPosts(1)" />
            <NCheckbox v-model:checked="filters.unread" @update:checked="loadPosts(1)">Chưa đọc</NCheckbox>
            <NCheckbox v-model:checked="filters.mine" @update:checked="loadPosts(1)">Của tôi</NCheckbox>
            <NCheckbox v-model:checked="filters.saved" @update:checked="loadPosts(1)">Đã lưu</NCheckbox>
            <NCheckbox v-model:checked="filters.unconfirmed" @update:checked="loadPosts(1)">Quan trọng chưa xác nhận</NCheckbox>
          </FilterBar>

          <template v-if="feedTab === 'qa' && !activeChannelId">
            <NewsTopicsPanel :topics="topics" :selected="filters.topic_id" :can-manage="canKb" @select="(id) => { filters.topic_id = id; loadPosts(1); }" @changed="loadMeta" />
            <div class="nw-qa">
              <NSelect v-model:value="filters.topic_id" :options="topics.map((t) => ({ value: t.id, label: t.name }))" clearable placeholder="Chủ đề" style="width: 180px" @update:value="loadPosts(1)" />
              <NSelect v-model:value="filters.resolved" :options="[{ value: '0', label: 'Chưa giải đáp' }, { value: '1', label: 'Đã giải đáp' }]" clearable placeholder="Giải đáp" style="width: 150px" @update:value="loadPosts(1)" />
              <NCheckbox v-model:checked="filters.following" @update:checked="loadPosts(1)">Đang theo dõi</NCheckbox>
              <NCheckbox v-model:checked="filters.starred" @update:checked="loadPosts(1)">Đã gắn sao</NCheckbox>
              <NCheckbox v-model:checked="filters.bounty" @update:checked="loadPosts(1)">Có điểm thưởng</NCheckbox>
            </div>
          </template>
          <div v-if="feedTab === 'ideas' && !activeChannelId" class="nw-qa">
            <NSelect v-model:value="filters.idea_status" :options="ideaStatusOpts" clearable placeholder="Trạng thái xét" style="width: 180px" @update:value="loadPosts(1)" />
          </div>

          <StateView :state="viewState" icon="newspaper" title="Chưa có bài viết phù hợp" :message="errorMsg" @retry="loadPosts(page)">
            <div class="nw-feed">
              <article v-for="p in posts" :key="p.id" :class="['nw-card', { unread: p.unread }]" @click="activePostId = p.id">
                <div class="nw-card-badges">
                  <StatusChip v-if="p.pinned" tone="accent">Ghim</StatusChip>
                  <StatusChip v-if="p.important" tone="danger">Quan trọng</StatusChip>
                  <StatusChip tone="todo">{{ typeLabel(p.type) }}</StatusChip>
                  <StatusChip v-if="p.category_name" tone="info">{{ p.category_name }}</StatusChip>
                  <StatusChip v-if="p.channel_name" tone="accent">{{ p.channel_name }}</StatusChip>
                  <StatusChip v-if="p.status === 'draft'" tone="todo">Nháp</StatusChip>
                  <StatusChip v-else-if="p.status === 'review'" tone="review">Chờ duyệt</StatusChip>
                </div>
                <img v-if="p.cover_file_id" class="nw-cover" :src="`/api/files/${p.cover_file_id}?inline=1`" alt="" loading="lazy" />
                <h3 class="nw-title"><button type="button" class="nw-open" @click.stop="activePostId = p.id">{{ p.title }}</button></h3>
                <p v-if="p.excerpt" class="nw-excerpt">{{ p.excerpt }}</p>

                <!-- Inline poll summary -->
                <div v-if="p.poll" class="nw-inline-box">
                  <div v-for="o in (p.poll.options || []).slice(0, 4)" :key="o.id" class="nw-opt">
                    <span class="nw-opt-lbl">{{ o.label }}</span>
                    <template v-if="p.poll.show_results">
                      <span class="nw-bar"><span class="nw-bar-fill" :style="{ width: `${o.pct || 0}%` }" /></span>
                      <span class="faint tabular">{{ o.pct || 0 }}%</span>
                    </template>
                  </div>
                  <div class="faint">
                    <template v-if="(p.poll.options || []).length > 4">+{{ p.poll.options.length - 4 }} lựa chọn · </template>
                    {{ p.poll.voter_count || 0 }} người · {{ p.poll.voted ? 'Đã chọn' : 'Chưa bình chọn' }}
                    <template v-if="!p.poll.open"> · Đã đóng</template>
                    <template v-else-if="p.poll.deadline"> · Hạn {{ fmtDateTime(p.poll.deadline) }}</template>
                  </div>
                </div>
                <!-- Inline event summary -->
                <div v-if="p.event" class="nw-inline-box">
                  <span class="faint">Sự kiện: {{ fmtDateTime(p.event.start_at) }}<template v-if="p.event.end_at"> – {{ fmtDateTime(p.event.end_at) }}</template> · {{ p.event.location || '—' }} · {{ p.event.counts?.going || 0 }} tham gia<template v-if="p.event.my_rsvp"> · Bạn: <b>{{ RSVP_LABEL[p.event.my_rsvp] }}</b></template><template v-if="p.event.state === 'cancelled'"> · Đã hủy</template></span>
                </div>
                <div v-if="p.file_count" class="faint nw-files"><AppIcon name="paperclip" :size="12" /> {{ p.file_count }} tệp đính kèm</div>

                <div class="nw-foot faint">
                  <span><b>{{ p.author_name }}</b> · {{ relTime(p.publish_at || p.created_at) }}</span>
                  <span class="tabular">{{ p.like_count || 0 }} thích · {{ p.comment_count || 0 }} bình luận · {{ p.viewer_count || 0 }} xem</span>
                </div>
              </article>
            </div>

            <div v-if="totalPages > 1" class="nw-pager">
              <span class="faint tabular">Trang {{ page }} / {{ totalPages }} ({{ total }} bài)</span>
              <div style="display: flex; gap: 6px">
                <BaseButton variant="secondary" size="sm" :disabled="page <= 1" @click="loadPosts(page - 1)">Trước</BaseButton>
                <BaseButton variant="secondary" size="sm" :disabled="page >= totalPages" @click="loadPosts(page + 1)">Sau</BaseButton>
              </div>
            </div>
          </StateView>
          </template>
        </div>

        <NewsSidebar
          :sidebar="sidebar"
          :pages="unitPages"
          :active-channel-id="activeChannelId"
          @open-unit="(k) => { unitKey = k; selectArea('unit'); }"
          @select-channel="selectChannel"
          @create-channel="selectArea('channels')"
          @manage-channels="selectArea('channels')"
          @open-post="(id) => activePostId = id"
          @prefs-changed="loadMeta"
        />
      </div>
    </template>

    <NewsChannelsTab v-else-if="area === 'channels'" :channels="channels" :can-create="Boolean(sidebar?.can_create_channel)" @changed="loadMeta" @select="(cid) => { selectArea('feed'); selectChannel(cid); }" />
    <NewsKbTab v-else-if="area === 'kb'" :initial-kb-id="initialKbId" />
    <NewsUnitTab v-else-if="area === 'unit'" :pages="unitPages" :initial-key="unitKey" @updated="loadMeta" />

    <NewsPostModal
      :open="postModalOpen"
      :edit-post="editPost"
      :default-type="defaultPostType"
      :default-channel-id="activeChannelId"
      :channels="channels"
      :categories="categories"
      :topics="topics"
      :roles="roles"
      :points-balance="pointsMe?.balance ?? 0"
      :max-bounty="pointsMe?.max_bounty ?? 100"
      @close="postModalOpen = false"
      @saved="onPostSaved"
    />

    <NewsPostDrawer
      :open="!!activePostId"
      :post-id="activePostId"
      @close="activePostId = null"
      @changed="reloadAll"
      @edit="onEditFromDrawer"
      @open-kb="(kid) => { activePostId = null; initialKbId = kid; selectArea('kb'); }"
    />

    <NewsAdminModals :mode="adminModal" :categories="categories" @close="adminModal = ''" @changed="reloadAll" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { NCheckbox, NSelect } from 'naive-ui';
import { newsApi } from '@/api/news';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime, relTime } from '@/utils/format';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import UserAvatar from '@/components/ui/UserAvatar.vue';
import StateView from '@/components/shared/StateView.vue';
import NewsSidebar from './news/NewsSidebar.vue';
import NewsPostModal from './news/NewsPostModal.vue';
import NewsPostDrawer from './news/NewsPostDrawer.vue';
import NewsChannelsTab from './news/NewsChannelsTab.vue';
import NewsKbTab from './news/NewsKbTab.vue';
import NewsUnitTab from './news/NewsUnitTab.vue';
import NewsAdminModals from './news/NewsAdminModals.vue';
import NewsTopicsPanel from './news/NewsTopicsPanel.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const toast = useToastStore();

const isManage = computed(() => auth.hasPerm('news.manage') || auth.user?.is_admin);
const canReport = computed(() => auth.hasPerm('news.report') || isManage.value);

const areas = [
  { key: 'feed', label: 'Bảng tin' },
  { key: 'channels', label: 'Kênh nội bộ' },
  { key: 'kb', label: 'Kho tri thức' },
  { key: 'unit', label: 'Đơn vị' }
];
const area = ref('feed');
const RSVP_LABEL = { going: 'Tham gia', maybe: 'Có thể', not_going: 'Không tham gia' };
const channelHead = ref(null);
const channelLocked = ref(false);
// Khu vực nằm trong `?tab=` để tải lại trang và chép liên kết vẫn đúng chỗ.
function selectArea(k) {
  area.value = k;
  const { tab, article, unconfirmed, post, channel, ...rest } = route.query;
  router.replace({ path: route.path, query: k === 'feed' ? rest : { ...rest, tab: k } });
}
async function selectChannel(cid) {
  activeChannelId.value = cid;
  channelHead.value = null; channelLocked.value = false;
  if (cid) {
    try {
      const d = await newsApi.channelDetail(cid);
      if (activeChannelId.value === cid) channelHead.value = d;
    } catch (e) {
      if (e.status === 403 && activeChannelId.value === cid) channelLocked.value = true;
      else toast.push(e.message, 'error');
    }
  }
  loadPosts(1);
}
const feedTabs = [
  { key: 'feed', label: 'Bảng tin' },
  { key: 'announce', label: 'Thông báo' },
  { key: 'events', label: 'Sự kiện' },
  { key: 'polls', label: 'Bình chọn' },
  { key: 'qa', label: 'Hỏi – đáp' },
  { key: 'ideas', label: 'Sáng kiến' }
];
const statusOpts = [
  { value: 'draft', label: 'Nháp của tôi' },
  { value: 'review', label: 'Chờ duyệt' },
  { value: 'scheduled', label: 'Hẹn giờ đăng' },
  { value: 'hidden', label: 'Đã ẩn' }
];

const feedTab = ref('feed');
const activeChannelId = ref(null);
const q = ref('');
const filters = reactive({ category_id: null, status: null, unread: false, unconfirmed: false, mine: false, saved: false, topic_id: null, resolved: null, following: false, starred: false, bounty: false, idea_status: null, sort: '' });
const canKb = computed(() => auth.hasPerm('news.kb') || isManage.value);
const ideaStatusOpts = [
  { value: 'new', label: 'Mới' },
  { value: 'reviewing', label: 'Đang xem xét' },
  { value: 'applied', label: 'Được áp dụng' },
  { value: 'rejected', label: 'Không áp dụng' }
];
const page = ref(1);
const PAGE_SIZE = 15;
const total = ref(0);
const posts = ref([]);
const loading = ref(true);
const errorMsg = ref('');

const counts = ref({});
const sidebar = ref({});
const categories = ref([]);
const channels = ref([]);
const topics = ref([]);
const roles = ref([]);
const unitPages = ref([]);
const reviewCount = ref(0);
const pointsMe = ref(null);

const postModalOpen = ref(false);
const editPost = ref(null);
const activePostId = ref(null);
const adminModal = ref('');
const unitKey = ref('');
const initialKbId = ref(null);
let timer = null;

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)));
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !posts.value.length ? 'empty' : 'ready'));
const defaultPostType = computed(() => ({ announce: 'announcement', events: 'event', polls: 'poll', qa: 'question', ideas: 'idea' }[feedTab.value] || 'post'));
const postBtnLabel = computed(() => ({ announce: 'Đăng thông báo', events: 'Tạo sự kiện', polls: 'Tạo bình chọn', qa: 'Đặt câu hỏi', ideas: 'Gửi sáng kiến' }[feedTab.value] || 'Đăng bài'));
const typeLabel = (t) => ({ post: 'Tin tức', announcement: 'Thông báo', event: 'Sự kiện', poll: 'Bình chọn', question: 'Hỏi – đáp', idea: 'Sáng kiến' }[t] || t);

async function loadMeta() {
  const [c, sb, cat, ch, tp, rl, pg, rv, pm] = await Promise.allSettled([
    newsApi.counts(), newsApi.sidebar(), newsApi.categories(), newsApi.channels(),
    newsApi.topics(), newsApi.roles(), newsApi.pages(), newsApi.reviewCount(), newsApi.pointsMe()
  ]);
  if (c.status === 'fulfilled') counts.value = c.value || {};
  if (sb.status === 'fulfilled') sidebar.value = sb.value || {};
  if (cat.status === 'fulfilled') categories.value = Array.isArray(cat.value) ? cat.value : [];
  if (ch.status === 'fulfilled') channels.value = Array.isArray(ch.value) ? ch.value : [];
  if (tp.status === 'fulfilled') topics.value = Array.isArray(tp.value) ? tp.value : [];
  if (rl.status === 'fulfilled') roles.value = Array.isArray(rl.value) ? rl.value : [];
  if (pg.status === 'fulfilled') unitPages.value = Array.isArray(pg.value) ? pg.value : [];
  if (rv.status === 'fulfilled') reviewCount.value = rv.value?.count ?? rv.value ?? 0;
  if (pm.status === 'fulfilled') pointsMe.value = pm.value;
}

// Bộ lọc riêng của thẻ Hỏi – đáp / Sáng kiến; thẻ khác không gửi.
function tabFilters() {
  if (activeChannelId.value) return {};
  if (feedTab.value === 'ideas') return { idea_status: filters.idea_status || '' };
  if (feedTab.value !== 'qa') return {};
  return { topic_id: filters.topic_id || '', resolved: filters.resolved ?? '', following: filters.following ? 1 : '', starred: filters.starred ? 1 : '', bounty: filters.bounty ? 1 : '' };
}
async function loadPosts(p = 1) {
  page.value = p;
  loading.value = true; errorMsg.value = '';
  try {
    const r = await newsApi.list({
      tab: activeChannelId.value ? '' : feedTab.value,
      channel_id: activeChannelId.value || '',
      q: q.value.trim(),
      category_id: filters.category_id || '',
      status: filters.status || '',
      unread: filters.unread ? 1 : '',
      unconfirmed: filters.unconfirmed ? 1 : '',
      mine: filters.mine ? 1 : '',
      saved: filters.saved ? 1 : '',
      sort: filters.sort || '',
      ...tabFilters(),
      page: p,
      size: PAGE_SIZE
    });
    posts.value = r?.items || (Array.isArray(r) ? r : []);
    total.value = r?.total ?? posts.value.length;
  } catch (e) { errorMsg.value = e.message || 'Không tải được bảng tin.'; }
  finally { loading.value = false; }
}

function selectFeedTab(k) { activeChannelId.value = null; channelHead.value = null; channelLocked.value = false; feedTab.value = k; filters.unconfirmed = false; loadPosts(1); }
function debouncedLoad() { clearTimeout(timer); timer = setTimeout(() => loadPosts(1), 300); }
function openNewPost() { editPost.value = null; postModalOpen.value = true; }
function onEditFromDrawer(p) { activePostId.value = null; editPost.value = p; postModalOpen.value = true; }
async function reloadAll() { await Promise.all([loadMeta(), loadPosts(page.value)]); }
function onPostSaved(id) { postModalOpen.value = false; reloadAll(); if (id) activePostId.value = id; }
async function readAll() {
  try { const r = await newsApi.readAll(feedTab.value); toast.push(`Đã đánh dấu đọc ${r?.count || 0} bài.`, 'success'); reloadAll(); }
  catch (e) { toast.push(e.message, 'error'); }
}

// Liên kết từ thông báo: ?post= / ?tab= / ?article= / ?channel= / ?unconfirmed=1, kể cả khi đang đứng sẵn ở trang này.
let ready = false;
watch(() => [route.query.post, route.query.tab, route.query.article, route.query.unconfirmed, route.query.channel], ([post, tab, article, unconfirmed, channel]) => {
  if (route.path !== '/news') return;
  if (post) activePostId.value = post;
  area.value = ['channels', 'kb', 'unit'].includes(tab) ? tab : 'feed';
  if (tab === 'kb' && article) initialKbId.value = article;
  if (channel && Number(channel) !== Number(activeChannelId.value)) selectChannel(Number(channel));
  if (unconfirmed === '1' && !filters.unconfirmed) { filters.unconfirmed = true; if (ready) loadPosts(1); }
}, { immediate: true });

onMounted(async () => {
  // Liên kết từ Cổng thông tin: /news?tab=feed&unconfirmed=1
  if (route.query.unconfirmed === '1') filters.unconfirmed = true;
  await loadMeta();
  if (!activeChannelId.value) await loadPosts(1);
  ready = true;
});
</script>

<style scoped>
.nw-areas { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; border-bottom: 1px solid var(--border); padding-bottom: 10px; }
.nw-area { padding: 7px 15px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 13px; font-weight: 600; }
.nw-area.active { background: var(--accent); border-color: var(--accent); color: #fff; }
.nw-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.nw-tab { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 12.5px; font-weight: 600; }
.nw-tab.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
.nw-cnt { font-size: 11px; padding: 0 5px; border-radius: var(--r-pill); background: var(--danger); color: #fff; }
.nw-qa { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 12px; }
.nw-layout { display: grid; grid-template-columns: minmax(0, 1fr) 280px; gap: 16px; align-items: start; }
.nw-main { min-width: 0; }
.nw-feed { display: flex; flex-direction: column; gap: 10px; }
.nw-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px 16px; cursor: pointer; transition: border-color var(--t-fast); }
.nw-card:hover { border-color: var(--accent); }
.nw-card.unread { border-left: 4px solid var(--accent); }
.nw-card-badges { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 6px; }
.nw-title { margin: 0 0 4px; font-size: 15.5px; color: var(--ink); }
.nw-excerpt { margin: 0 0 8px; font-size: 13px; color: var(--ink-soft); }
.nw-channel { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 12px 16px; margin-bottom: 12px; }
.nw-channel h2 { margin: 0; font-size: 16px; }
.nw-channel p { margin: 4px 0 0; }
.nw-members { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; margin-top: 8px; }
.nw-locked { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 36px 16px; text-align: center; border: 1px dashed var(--border-strong); border-radius: var(--r-lg); }
.nw-cover { width: 100%; max-height: 190px; object-fit: cover; border-radius: var(--r-sm); margin-bottom: 8px; }
.nw-open { border: none; background: none; padding: 0; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.nw-opt { display: flex; align-items: center; gap: 8px; font-size: 12.5px; margin-bottom: 4px; }
.nw-opt-lbl { flex: 1 1 40%; min-width: 0; overflow-wrap: anywhere; }
.nw-bar { flex: 1 1 40%; height: 6px; border-radius: 6px; background: var(--surface-3); overflow: hidden; }
.nw-bar-fill { display: block; height: 100%; background: var(--accent); }
.nw-files { font-size: 12px; margin-bottom: 8px; }
.nw-inline-box { padding: 6px 10px; border-radius: var(--r-sm); background: var(--surface-2); margin-bottom: 8px; }
.nw-foot { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; font-size: 12px; }
.nw-pager { display: flex; justify-content: space-between; align-items: center; margin-top: 14px; }
@media (max-width: 960px) { .nw-layout { grid-template-columns: 1fr; } }
</style>
