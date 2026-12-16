<template>
  <div>
    <PageHeader
      title="Bảng tin &amp; Tri thức nội bộ"
      subtitle="Tin tức điều hành, kênh nội bộ, bình chọn, sự kiện, hỏi – đáp, kho tri thức (KB) và thư viện tài liệu"
      badge="news"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton v-if="activeTab === 'feed'" variant="secondary" size="sm" :loading="acting" @click="markAllRead">
          <AppIcon name="check" :size="15" />
          <span>Đọc tất cả</span>
        </BaseButton>
        <BaseButton v-if="activeTab === 'channels' && sidebarMeta.can_create_channel" @click="openChannelCreate">
          <AppIcon name="plus" :size="16" />
          <span>Tạo kênh</span>
        </BaseButton>
        <BaseButton v-else-if="activeTab === 'kb' && (kbManage || auth.previewMode)" @click="openKbCreate">
          <AppIcon name="plus" :size="16" />
          <span>Viết bài KB</span>
        </BaseButton>
        <BaseButton v-else @click="openPostCreate">
          <AppIcon name="plus" :size="16" />
          <span>Đăng bài mới</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Bản tin hiển thị" :value="postsTotal || posts.length" icon="newspaper" tone="accent" hint="Base Inside" />
      <StatTile label="Chờ kiểm duyệt" :value="reviewCount" icon="clock" tone="warn" hint="Hàng đợi duyệt" />
      <StatTile label="Kho tri thức (KB)" :value="kbTotal || kbArticles.length" icon="book" tone="info" hint="Wiki &amp; tài liệu" />
      <StatTile label="Điểm Hỏi – đáp" :value="pointsMe.balance ?? 0" icon="target" tone="ok" hint="Tương tác tri thức" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục bảng tin và tri thức" />

    <!-- TAB: FEED / REVIEW / TRASH -->
    <template v-if="activeTab === 'feed' || activeTab === 'review' || activeTab === 'trash'">
      <FilterBar v-model="search" :placeholder="activeTab === 'trash' ? 'Tìm trong thùng rác...' : 'Tìm tiêu đề, tác giả, nội dung...'">
        <NSelect v-if="activeTab === 'feed'" v-model:value="typeFilter" :options="postTypeFilterOptions" aria-label="Lọc loại bài" class="filter-sel" />
        <NSelect v-if="activeTab === 'feed'" v-model:value="catFilter" :options="catFilterOptions" aria-label="Lọc chuyên mục" class="filter-sel" />
        <NSelect v-if="activeTab === 'feed' && channels.length" v-model:value="channelFilter" :options="channelFilterOptions" aria-label="Lọc kênh" class="filter-sel" />
      </FilterBar>

      <div v-if="loadError" class="error-banner" role="alert">
        <span><strong>Không tải được dữ liệu:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
      </div>

      <SkeletonBlock v-else-if="loading" :count="4" :height="64" />

      <EmptyState
        v-else-if="!filteredPosts.length"
        icon="newspaper"
        :title="activeTab === 'review' ? 'Không có bài viết chờ duyệt' : activeTab === 'trash' ? 'Thùng rác trống' : 'Chưa có bài đăng phù hợp'"
        description="Tạo bài viết, bình chọn, sự kiện hoặc đặt câu hỏi mới cho đơn vị."
      >
        <template #action>
          <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
            <BaseButton v-if="search || catFilter !== 'all' || typeFilter !== 'all' || channelFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
            <BaseButton v-if="activeTab === 'feed'" size="sm" @click="openPostCreate">Đăng bài mới</BaseButton>
          </div>
        </template>
      </EmptyState>

      <DataTable v-else :columns="postCols" :rows="filteredPosts" :selected-key="detail?.id ?? null" @row-click="openPost">
        <template #cell-title="{ row }">
          <div class="cell-primary">{{ row.title }}</div>
          <div class="faint cell-sub">
            {{ postTypeLabel(row.type) }}
            <template v-if="row.channel_name"> · Kênh: {{ row.channel_name }}</template>
            <template v-else-if="row.category_name"> · {{ row.category_name }}</template>
            <template v-if="row.author_name"> · {{ row.author_name }}</template>
          </div>
        </template>
        <template #cell-created_at="{ row }"><span class="mono">{{ formatDate(row.publish_at || row.created_at) }}</span></template>
        <template #cell-status="{ row }">
          <div style="display: flex; gap: 6px; flex-wrap: wrap">
            <StatusChip v-if="row.pinned ?? row.is_pinned" tone="accent">Ghim</StatusChip>
            <StatusChip v-if="row.status === 'review'" tone="warn">Chờ duyệt</StatusChip>
            <StatusChip v-else-if="row.status === 'draft'" tone="todo">Nháp</StatusChip>
            <StatusChip v-if="row.is_read || row.read_at" tone="done">Đã đọc</StatusChip>
            <StatusChip v-else-if="activeTab === 'feed'" tone="review">Chưa đọc</StatusChip>
          </div>
        </template>
      </DataTable>
    </template>

    <!-- TAB: CHANNELS -->
    <template v-else-if="activeTab === 'channels'">
      <FilterBar v-model="search" placeholder="Tìm kênh nội bộ..." />
      <div v-if="loadError" class="error-banner" role="alert">
        <span><strong>Không tải được danh sách kênh:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
      </div>
      <SkeletonBlock v-else-if="loading" :count="3" :height="58" />
      <EmptyState v-else-if="!filteredChannels.length" icon="comment" title="Chưa có kênh nội bộ nào" description="Kênh giúp trao đổi thông tin chuyên biệt theo phòng ban hoặc dự án.">
        <template #action>
          <BaseButton v-if="sidebarMeta.can_create_channel" size="sm" @click="openChannelCreate">Tạo kênh mới</BaseButton>
        </template>
      </EmptyState>
      <DataTable v-else :columns="channelCols" :rows="filteredChannels" :selected-key="channelDetail?.id ?? null" @row-click="openChannelDetail">
        <template #cell-name="{ row }">
          <div class="cell-primary">{{ row.name }}</div>
          <div class="faint cell-sub">{{ row.description || 'Kênh nội bộ' }}</div>
        </template>
        <template #cell-my_role="{ row }">
          <StatusChip :tone="row.my_role === 'owner' ? 'accent' : 'done'">{{ row.my_role === 'owner' ? 'Quản trị kênh' : row.is_member ? 'Thành viên' : 'Công khai' }}</StatusChip>
        </template>
      </DataTable>
    </template>

    <!-- TAB: Q&A + LEADERBOARD -->
    <template v-else-if="activeTab === 'qa'">
      <div class="qa-layout">
        <BaseCard>
          <div class="card-head">
            <div>
              <h3 class="sec-h">Chủ đề Hỏi – đáp</h3>
              <p class="faint" style="margin: 2px 0 0">Theo dõi chủ đề để nhận thông báo câu hỏi mới</p>
            </div>
            <div style="display: flex; gap: 8px">
              <BaseButton size="sm" variant="secondary" @click="filterQuestionsFeed">Xem danh sách Q&amp;A</BaseButton>
              <BaseButton v-if="kbManage || auth.previewMode" size="sm" @click="openTopicCreate">Thêm chủ đề</BaseButton>
            </div>
          </div>
          <SkeletonBlock v-if="loading" :count="3" :height="48" />
          <EmptyState v-else-if="!qaTopics.length" icon="comment" title="Chưa có chủ đề Hỏi – đáp" description="Tạo chủ đề để phân nhóm câu hỏi nghiệp vụ." />
          <div v-else class="topic-list">
            <div v-for="tp in qaTopics" :key="tp.id" class="topic-card">
              <div>
                <div class="cell-primary">{{ tp.name }}</div>
                <div class="faint">{{ tp.question_count ?? 0 }} câu hỏi · {{ tp.follower_count ?? 0 }} theo dõi</div>
              </div>
              <div style="display: flex; gap: 6px; align-items: center">
                <BaseButton size="sm" :variant="tp.following ? 'secondary' : 'primary'" :loading="acting" @click="toggleTopicFollow(tp)">
                  {{ tp.following ? 'Đang theo dõi' : 'Theo dõi' }}
                </BaseButton>
                <BaseButton v-if="kbManage || auth.previewMode" size="sm" variant="ghost" @click="openTopicEdit(tp)">Sửa</BaseButton>
              </div>
            </div>
          </div>
        </BaseCard>

        <BaseCard>
          <div class="card-head">
            <div>
              <h3 class="sec-h">Bảng xếp hạng đóng góp</h3>
              <p class="faint" style="margin: 2px 0 0">Điểm của bạn: <strong class="tabular">{{ pointsMe.balance ?? 0 }}</strong> điểm</p>
            </div>
            <NSelect v-model:value="lbPeriod" :options="[{ label: 'Tháng này', value: 'month' }, { label: 'Năm nay', value: 'year' }]" class="filter-sel" style="width: 140px" @update:value="loadLeaderboard" />
          </div>
          <EmptyState v-if="!leaderboard.length" icon="target" title="Chưa có dữ liệu xếp hạng" description="Tích cực giải đáp và chia sẻ tri thức để tích điểm." />
          <DataTable v-else :columns="lbCols" :rows="leaderboard" :clickable="false">
            <template #cell-full_name="{ row }">
              <div class="cell-primary">{{ row.full_name || row.username || `#${row.user_id}` }}</div>
              <div class="faint cell-sub">{{ row.department_name || 'Đơn vị' }}</div>
            </template>
          </DataTable>
        </BaseCard>
      </div>
    </template>

    <!-- TAB: KB WIKI -->
    <template v-else-if="activeTab === 'kb'">
      <FilterBar v-model="search" placeholder="Tìm bài viết tri thức (wiki), thẻ...">
        <NSelect v-model:value="kbCatFilter" :options="kbCatFilterOptions" aria-label="Lọc chuyên mục KB" class="filter-sel" />
      </FilterBar>
      <div v-if="loadError" class="error-banner" role="alert">
        <span><strong>Không tải được Kho tri thức:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
      </div>
      <SkeletonBlock v-else-if="loading" :count="4" :height="58" />
      <EmptyState v-else-if="!kbArticles.length" icon="book" title="Chưa có bài tri thức nào" description="Đúc kết từ câu hỏi Q&amp;A hoặc viết mới bài hướng dẫn vào Kho tri thức.">
        <template #action>
          <BaseButton v-if="kbManage || auth.previewMode" size="sm" @click="openKbCreate">Viết bài tri thức</BaseButton>
        </template>
      </EmptyState>
      <DataTable v-else :columns="kbCols" :rows="kbArticles" :selected-key="kbDetail?.id ?? null" @row-click="openKbDetail">
        <template #cell-title="{ row }">
          <div class="cell-primary">{{ row.title }}</div>
          <div class="faint cell-sub">{{ row.category_name || 'Tri thức chung' }} · v{{ row.version || 1 }}{{ row.author_name ? ` · ${row.author_name}` : '' }}</div>
        </template>
        <template #cell-updated_at="{ value }"><span class="mono">{{ formatDate(value) }}</span></template>
        <template #cell-status="{ value }">
          <StatusChip :tone="value === 'published' ? 'done' : 'todo'">{{ value === 'published' ? 'Đã xuất bản' : 'Nháp' }}</StatusChip>
        </template>
      </DataTable>
    </template>

    <!-- TAB: LIBRARY -->
    <template v-else-if="activeTab === 'library'">
      <FilterBar v-model="search" placeholder="Tìm tài liệu, quy chế, biểu mẫu...">
        <NSelect v-model:value="libTypeFilter" :options="libTypeOptions" aria-label="Lọc loại tài liệu" class="filter-sel" />
      </FilterBar>
      <div v-if="loadError" class="error-banner" role="alert">
        <span><strong>Không tải được thư viện tài liệu:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
      </div>
      <SkeletonBlock v-else-if="loading" :count="4" :height="58" />
      <EmptyState v-else-if="!libraryItems.length" icon="folder" title="Thư viện chưa có tài liệu" description="Các tài liệu pháp quy, quy chế và biểu mẫu chuẩn sẽ hiển thị tại đây." />
      <DataTable v-else :columns="libCols" :rows="libraryItems" :selected-key="libDetail?.id ?? null" @row-click="openLibDetail">
        <template #cell-title="{ row }">
          <div class="cell-primary">{{ row.title }}</div>
          <div class="faint cell-sub">{{ row.doc_type || 'Tài liệu' }}{{ row.original_name ? ` · ${row.original_name}` : '' }}</div>
        </template>
        <template #cell-issued_date="{ row }"><span class="mono">{{ formatDate(row.issued_date || row.created_at) }}</span></template>
      </DataTable>
    </template>

    <!-- TAB: COMPANY PAGES & CEO LETTER -->
    <template v-else-if="activeTab === 'pages'">
      <div class="pages-layout">
        <BaseCard>
          <div class="sec-kicker">Danh mục trang Đơn vị</div>
          <SkeletonBlock v-if="loading" :count="3" :height="42" />
          <div v-else class="page-nav">
            <button
              v-for="pg in companyPages"
              :key="pg.key"
              type="button"
              :class="['page-btn', { active: activePage?.key === pg.key }]"
              @click="selectPage(pg.key)"
            >
              <span>{{ pg.title }}</span>
              <span class="faint mono" style="font-size: 11px">{{ formatDate(pg.updated_at) }}</span>
            </button>
          </div>
        </BaseCard>
        <BaseCard>
          <div v-if="activePage" class="card-head">
            <div>
              <h3 class="sec-h">{{ activePage.title }}</h3>
              <p class="faint" style="margin: 2px 0 0">Cập nhật: {{ formatDate(activePage.updated_at) }}{{ activePage.updated_by_name ? ` · ${activePage.updated_by_name}` : '' }}</p>
            </div>
            <BaseButton v-if="activePage.can_edit || pagesCanEdit" size="sm" variant="secondary" @click="openPageEdit(activePage)">Chỉnh sửa trang</BaseButton>
          </div>
          <p class="news-body" style="margin-bottom: 0">{{ stripHtml(activePage?.body) || 'Chưa có nội dung trang này.' }}</p>
        </BaseCard>
      </div>
    </template>

    <!-- TAB: CATEGORIES -->
    <template v-else-if="activeTab === 'cats'">
      <FilterBar v-model="search" placeholder="Tìm chuyên mục...">
        <BaseButton v-if="isNewsManager" size="sm" @click="openCatCreate">Thêm chuyên mục</BaseButton>
      </FilterBar>
      <SkeletonBlock v-if="loading" :count="3" :height="54" />
      <EmptyState v-else-if="!categories.length" icon="list" title="Chưa có chuyên mục nào" description="Chuyên mục giúp phân loại thông báo toàn cơ quan." />
      <DataTable v-else :columns="catCols" :rows="categories" :clickable="isNewsManager" @row-click="openCatEdit">
        <template #cell-status="{ value }">
          <StatusChip tone="done">{{ value || 'Hoạt động' }}</StatusChip>
        </template>
      </DataTable>
    </template>

    <!-- DRAWER: POST DETAIL (POLL / EVENT / Q&A / IDEA / REVIEW / EDIT / DELETE) -->
    <DetailDrawer :open="drawerOpen" :title="detail?.title || 'Chi tiết bản tin'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 17px; font-weight: 700; margin: 0">{{ detail?.title || 'Chi tiết bản tin' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap">
            <StatusChip tone="info">{{ postTypeLabel(detail.type) }}</StatusChip>
            <span class="faint">{{ detail.author_name || 'Nội bộ' }} · {{ formatDate(detail.publish_at || detail.created_at) }}</span>
            <StatusChip v-if="detail.pinned ?? detail.is_pinned" tone="accent">Ghim</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail">
        <p class="news-body">{{ stripHtml(detail.body || detail.content || detail.summary) || 'Không có nội dung chi tiết.' }}</p>

        <!-- POLL BLOCK -->
        <div v-if="detail.type === 'poll' && detail.poll" class="sub-panel">
          <div class="sec-kicker">Bình chọn ({{ detail.poll.voter_count ?? 0 }} người tham gia)</div>
          <div v-for="opt in detail.poll.options || []" :key="opt.id" class="poll-opt">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px">
              <label class="poll-label">
                <input
                  v-if="detail.poll.can_vote"
                  :type="detail.poll.multi ? 'checkbox' : 'radio'"
                  :name="'poll-' + detail.id"
                  :checked="pollSelection.includes(opt.id)"
                  @change="togglePollOption(opt.id, detail.poll.multi)"
                />
                <span>{{ opt.label }}</span>
                <StatusChip v-if="opt.mine" tone="accent">Đã chọn</StatusChip>
              </label>
              <span v-if="detail.poll.show_results" class="mono faint">{{ opt.count ?? 0 }} ({{ opt.pct ?? 0 }}%)</span>
            </div>
            <div v-if="detail.poll.show_results" class="poll-bar"><span class="poll-fill" :style="{ width: `${opt.pct ?? 0}%` }"></span></div>
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px">
            <BaseButton v-if="detail.poll.can_vote" size="sm" :loading="acting" @click="submitPollVote">Gửi bình chọn</BaseButton>
            <BaseButton v-if="detail.poll.voted && detail.poll.allow_change" size="sm" variant="secondary" :loading="acting" @click="unvotePoll">Bỏ chọn</BaseButton>
            <BaseButton v-if="detail.poll.can_close" size="sm" variant="warn" :loading="acting" @click="pollCloseReopen('close')">Đóng bình chọn</BaseButton>
            <BaseButton v-if="detail.poll.can_reopen" size="sm" variant="secondary" :loading="acting" @click="pollCloseReopen('reopen')">Mở lại</BaseButton>
          </div>
        </div>

        <!-- EVENT BLOCK -->
        <div v-if="detail.type === 'event' && detail.event" class="sub-panel">
          <div class="sec-kicker">Thông tin sự kiện</div>
          <div class="kv-list">
            <div class="kv"><span class="kv-k">Bắt đầu</span><span class="kv-v mono">{{ formatDateTime(detail.event.start_at) }}</span></div>
            <div v-if="detail.event.end_at" class="kv"><span class="kv-k">Kết thúc</span><span class="kv-v mono">{{ formatDateTime(detail.event.end_at) }}</span></div>
            <div v-if="detail.event.location" class="kv"><span class="kv-k">Địa điểm</span><span class="kv-v">{{ detail.event.location }}</span></div>
            <div v-if="detail.event.counts" class="kv"><span class="kv-k">Đăng ký</span><span class="kv-v">Tham dự: {{ detail.event.counts.going ?? 0 }} · Cân nhắc: {{ detail.event.counts.maybe ?? 0 }}</span></div>
          </div>
          <div v-if="detail.event.can_rsvp" style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px">
            <BaseButton size="sm" :variant="detail.event.my_rsvp === 'going' ? 'ok' : 'secondary'" :loading="acting" @click="sendRsvp('going')">Tham dự</BaseButton>
            <BaseButton size="sm" :variant="detail.event.my_rsvp === 'maybe' ? 'accent' : 'secondary'" :loading="acting" @click="sendRsvp('maybe')">Có thể tham dự</BaseButton>
            <BaseButton size="sm" :variant="detail.event.my_rsvp === 'not_going' ? 'danger' : 'ghost'" :loading="acting" @click="sendRsvp('not_going')">Không tham dự</BaseButton>
          </div>
        </div>

        <!-- QUESTION ANSWERS -->
        <div v-if="detail.type === 'question'" class="sub-panel">
          <div class="sec-kicker">Giải đáp ({{ postAnswers.length }})</div>
          <div v-if="!postAnswers.length" class="faint">Chưa có câu trả lời nào.</div>
          <div v-for="ans in postAnswers" :key="ans.id" class="ans-item">
            <div style="display: flex; justify-content: space-between; gap: 8px">
              <strong>{{ ans.user_name || 'Thành viên' }}</strong>
              <span class="mono faint">Điểm: {{ ans.score ?? 0 }}</span>
            </div>
            <div style="margin-top: 4px; color: var(--ink-soft)">{{ ans.body }}</div>
            <div style="display: flex; gap: 6px; margin-top: 6px; flex-wrap: wrap">
              <BaseButton size="sm" variant="ghost" :loading="acting" @click="voteAnswer(ans, 1)">Hữu ích (+1)</BaseButton>
              <BaseButton v-if="detail.perm?.accept && !ans.accepted" size="sm" variant="ok" :loading="acting" @click="acceptAnswer(ans.id)">Chấp nhận đáp án</BaseButton>
              <StatusChip v-if="ans.accepted" tone="done">Đáp án chuẩn</StatusChip>
            </div>
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px">
            <BaseButton v-if="detail.perm?.to_kb" size="sm" variant="accent" :loading="acting" @click="convertQuestionToKb">Đúc kết vào Kho tri thức (KB)</BaseButton>
          </div>
        </div>

        <div class="news-stats">
          <StatusChip tone="info">{{ detail.like_count || 0 }} lượt thích</StatusChip>
          <StatusChip :tone="detail.is_read || detail.read_at ? 'done' : 'todo'">{{ detail.is_read || detail.read_at ? 'Bạn đã đọc' : 'Chưa xác nhận đọc' }}</StatusChip>
        </div>
      </div>

      <template #footer>
        <template v-if="detail">
          <BaseButton v-if="detail.perm?.like !== false && activeTab !== 'trash'" variant="secondary" size="sm" :loading="acting" @click="toggleLike">
            <span>{{ detail.liked ? 'Bỏ thích' : 'Thích' }}</span>
          </BaseButton>
          <BaseButton v-if="!(detail.is_read || detail.read_at) && activeTab !== 'trash'" variant="ok" size="sm" :loading="acting" @click="confirmRead">
            <AppIcon name="check" :size="15" />
            <span>Xác nhận đọc</span>
          </BaseButton>
          <BaseButton v-if="detail.perm?.review_post" variant="ok" size="sm" :loading="acting" @click="reviewPost('approve')">Duyệt đăng</BaseButton>
          <BaseButton v-if="detail.perm?.review_post" variant="warn" size="sm" :loading="acting" @click="reviewReturnOpen = true">Trả lại sửa</BaseButton>
          <BaseButton v-if="detail.perm?.pin && activeTab !== 'trash'" variant="secondary" size="sm" :loading="acting" @click="pinPost">
            <span>{{ (detail.pinned ?? detail.is_pinned) ? 'Bỏ ghim' : 'Ghim' }}</span>
          </BaseButton>
          <BaseButton v-if="(detail.perm?.edit || detail.can_edit) && activeTab !== 'trash'" variant="secondary" size="sm" :loading="acting" @click="openPostEdit(detail)">Sửa</BaseButton>
          <BaseButton v-if="detail.perm?.delete && activeTab !== 'trash'" variant="danger" size="sm" :loading="acting" @click="confirmPostDeleteOpen = true">Xóa</BaseButton>
          <BaseButton v-if="(detail.can_edit || detail.perm?.manage || isNewsManager) && activeTab === 'trash'" variant="ok" size="sm" :loading="acting" @click="restorePost">Khôi phục</BaseButton>
        </template>
      </template>
    </DetailDrawer>

    <!-- DRAWER: KB DETAIL -->
    <DetailDrawer :open="kbDrawerOpen" :title="kbDetail?.title || 'Chi tiết tri thức'" @close="kbDrawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 17px; font-weight: 700; margin: 0">{{ kbDetail?.title || 'Chi tiết tri thức' }}</h3>
          <div v-if="kbDetail" style="display: flex; gap: 8px; margin-top: 6px; flex-wrap: wrap">
            <StatusChip :tone="kbDetail.status === 'published' ? 'done' : 'todo'">{{ kbDetail.status === 'published' ? 'Đã xuất bản' : 'Nháp' }}</StatusChip>
            <span class="faint">Phiên bản v{{ kbDetail.version || 1 }}</span>
          </div>
        </div>
      </template>
      <div v-if="kbDetail">
        <p class="news-body">{{ stripHtml(kbDetail.body) || 'Không có nội dung.' }}</p>
        <div v-if="kbDetail.versions?.length" class="sub-panel">
          <div class="sec-kicker">Lịch sử phiên bản ({{ kbDetail.versions.length }})</div>
          <div v-for="ver in kbDetail.versions.slice(0, 5)" :key="ver.id" class="faint" style="padding: 4px 0">
            <span class="mono">v{{ ver.version }}</span> · {{ ver.note || ver.title }} ({{ formatDate(ver.created_at) }})
          </div>
        </div>
      </div>
      <template #footer>
        <template v-if="kbDetail">
          <BaseButton size="sm" variant="secondary" :loading="acting" @click="toggleKbFollow">{{ kbDetail.following ? 'Bỏ theo dõi' : 'Theo dõi' }}</BaseButton>
          <BaseButton v-if="kbDetail.perm?.edit" size="sm" variant="secondary" @click="openKbEdit(kbDetail)">Chỉnh sửa</BaseButton>
          <BaseButton v-if="kbDetail.perm?.delete" size="sm" variant="danger" @click="deleteKbArticle">Xóa bài</BaseButton>
        </template>
      </template>
    </DetailDrawer>

    <!-- DRAWER: LIBRARY DETAIL -->
    <DetailDrawer :open="libDrawerOpen" :title="libDetail?.title || 'Chi tiết tài liệu'" @close="libDrawerOpen = false">
      <div v-if="libDetail" class="kv-list">
        <div class="kv"><span class="kv-k">Loại tài liệu</span><span class="kv-v">{{ libDetail.doc_type || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Tệp đính kèm</span><span class="kv-v mono">{{ libDetail.original_name || '—' }}</span></div>
        <div v-if="libDetail.description" class="kv"><span class="kv-k">Mô tả</span><span class="kv-v">{{ libDetail.description }}</span></div>
        <div class="kv"><span class="kv-k">Lượt tải</span><span class="kv-v tabular">{{ libDetail.download_count ?? 0 }}</span></div>
      </div>
      <template #footer>
        <template v-if="libDetail">
          <a v-if="!auth.previewMode && libDetail.file_id" :href="`/api/news/library/${libDetail.id}/download`" target="_blank" rel="noopener" class="dl-link">Tải tài liệu</a>
          <BaseButton v-if="libManage" size="sm" variant="danger" :loading="acting" @click="deleteLibItem">Xóa tài liệu</BaseButton>
        </template>
      </template>
    </DetailDrawer>

    <!-- MODAL: CREATE/EDIT POST (WITH TYPE POLL/EVENT/QA) -->
    <BaseModal :open="createOpen" :title="editingPostId ? 'Chỉnh sửa bài viết' : 'Đăng bản tin / bình chọn / sự kiện'" width="600px" @close="createOpen = false">
      <form id="news-create-form" @submit.prevent="submitCreatePost">
        <div class="field-row">
          <div class="field-group">
            <label for="nw-type">Loại nội dung *</label>
            <NSelect v-model:value="form.type" :disabled="!!editingPostId" :options="postTypeCreateOptions" :input-props="{ id: 'nw-type' }" />
          </div>
          <div class="field-group">
            <label for="nw-cat">Chuyên mục</label>
            <NSelect v-model:value="form.category_id" clearable :options="categories" label-field="name" value-field="id" placeholder="Chọn chuyên mục" />
          </div>
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="nw-chan">Kênh nội bộ (tùy chọn)</label>
            <NSelect v-model:value="form.channel_id" clearable :options="channels" label-field="name" value-field="id" placeholder="Toàn cơ quan" />
          </div>
          <div v-if="form.type === 'question'" class="field-group">
            <label for="nw-topic">Chủ đề Hỏi – đáp</label>
            <NSelect v-model:value="form.qa_topic_id" clearable :options="qaTopics" label-field="name" value-field="id" placeholder="Chọn chủ đề Q&amp;A" />
          </div>
        </div>
        <div class="field-group">
          <label for="nw-title">Tiêu đề *</label>
          <NInput v-model:value="form.title" placeholder="Nhập tiêu đề..." :input-props="{ id: 'nw-title', required: true }" />
        </div>
        <template v-if="form.type === 'poll' && !editingPostId">
          <div class="field-group">
            <label for="nw-poll-opts">Các lựa chọn bình chọn (mỗi dòng 1 phương án, ít nhất 2) *</label>
            <NInput v-model:value="form.pollOptionsText" type="textarea" :autosize="{ minRows: 3, maxRows: 6 }" placeholder="Phương án A&#10;Phương án B" :input-props="{ id: 'nw-poll-opts' }" />
          </div>
        </template>
        <template v-if="form.type === 'event'">
          <div class="field-row">
            <div class="field-group">
              <label for="nw-ev-start">Ngày/giờ bắt đầu *</label>
              <NInput v-model:value="form.eventStart" :input-props="{ id: 'nw-ev-start', type: 'datetime-local' }" />
            </div>
            <div class="field-group">
              <label for="nw-ev-loc">Địa điểm tổ chức</label>
              <NInput v-model:value="form.eventLocation" placeholder="Hội trường tầng 2" :input-props="{ id: 'nw-ev-loc' }" />
            </div>
          </div>
        </template>
        <div class="field-group" style="margin-bottom: 0">
          <label for="nw-content">Nội dung *</label>
          <NInput v-model:value="form.content" type="textarea" :autosize="{ minRows: 4, maxRows: 8 }" placeholder="Nhập nội dung chi tiết..." :input-props="{ id: 'nw-content' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="news-create-form" :loading="creating">{{ editingPostId ? 'Lưu thay đổi' : 'Đăng bài' }}</BaseButton>
      </template>
    </BaseModal>

    <!-- MODAL: RETURN REVIEW NOTE -->
    <BaseModal :open="reviewReturnOpen" title="Trả lại bài viết để chỉnh sửa" width="420px" @close="reviewReturnOpen = false">
      <div class="field-group" style="margin-bottom: 0">
        <label for="nw-rev-note">Ý kiến góp ý / yêu cầu chỉnh sửa *</label>
        <NInput v-model:value="reviewNote" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" :input-props="{ id: 'nw-rev-note' }" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="reviewReturnOpen = false">Đóng</BaseButton>
        <BaseButton variant="warn" :loading="acting" @click="submitReviewReturn">Trả lại tác giả</BaseButton>
      </template>
    </BaseModal>

    <!-- MODAL: CONFIRM DELETE POST -->
    <BaseModal :open="confirmPostDeleteOpen" title="Xác nhận xóa bài viết" width="420px" @close="confirmPostDeleteOpen = false">
      <p style="margin: 0; color: var(--ink-soft)">Bạn có chắc chắn muốn chuyển bài <strong>{{ detail?.title }}</strong> vào thùng rác?</p>
      <template #footer>
        <BaseButton variant="ghost" @click="confirmPostDeleteOpen = false">Đóng</BaseButton>
        <BaseButton variant="danger" :loading="acting" @click="deletePost">Xóa bài viết</BaseButton>
      </template>
    </BaseModal>

    <!-- MODAL: CHANNEL DETAIL & CREATE/EDIT -->
    <DetailDrawer :open="channelDrawerOpen" :title="channelDetail?.name || 'Chi tiết kênh'" @close="channelDrawerOpen = false">
      <div v-if="channelDetail" class="kv-list">
        <div class="kv"><span class="kv-k">Tên kênh</span><span class="kv-v">{{ channelDetail.name }}</span></div>
        <div class="kv"><span class="kv-k">Thành viên</span><span class="kv-v tabular">{{ channelDetail.member_count ?? 0 }}</span></div>
        <div v-if="channelDetail.description" class="kv"><span class="kv-k">Mô tả</span><span class="kv-v">{{ channelDetail.description }}</span></div>
      </div>
      <template #footer>
        <template v-if="channelDetail">
          <BaseButton size="sm" @click="filterByChannel(channelDetail)">Xem tin trong kênh</BaseButton>
          <BaseButton v-if="channelDetail.can_manage" size="sm" variant="secondary" @click="openChannelEdit(channelDetail)">Sửa kênh</BaseButton>
          <BaseButton v-if="channelDetail.can_manage" size="sm" variant="danger" :loading="acting" @click="deleteChannel">Xóa kênh</BaseButton>
          <BaseButton v-else-if="channelDetail.is_member" size="sm" variant="ghost" :loading="acting" @click="leaveChannel">Rời kênh</BaseButton>
        </template>
      </template>
    </DetailDrawer>

    <BaseModal :open="channelModalOpen" :title="editingChannelId ? 'Chỉnh sửa kênh nội bộ' : 'Tạo kênh nội bộ'" width="460px" @close="channelModalOpen = false">
      <form id="nw-chan-form" @submit.prevent="submitChannel">
        <div class="field-group">
          <label for="ch-name">Tên kênh *</label>
          <NInput v-model:value="channelForm.name" :input-props="{ id: 'ch-name', required: true }" />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="ch-desc">Mô tả</label>
          <NInput v-model:value="channelForm.description" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" :input-props="{ id: 'ch-desc' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="channelModalOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="nw-chan-form" :loading="acting">Lưu kênh</BaseButton>
      </template>
    </BaseModal>

    <!-- MODAL: KB CREATE/EDIT -->
    <BaseModal :open="kbModalOpen" :title="editingKbId ? 'Cập nhật bài Kho tri thức' : 'Viết bài Kho tri thức (KB)'" width="560px" @close="kbModalOpen = false">
      <form id="nw-kb-form" @submit.prevent="submitKb">
        <div class="field-group">
          <label for="kb-title">Tiêu đề bài tri thức *</label>
          <NInput v-model:value="kbForm.title" :input-props="{ id: 'kb-title', required: true }" />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="kb-cat">Chuyên mục KB</label>
            <NSelect v-model:value="kbForm.category_id" clearable :options="kbCategories" label-field="name" value-field="id" />
          </div>
          <div class="field-group">
            <label for="kb-st">Trạng thái</label>
            <NSelect v-model:value="kbForm.status" :options="[{ label: 'Xuất bản', value: 'published' }, { label: 'Bản nháp', value: 'draft' }]" :input-props="{ id: 'kb-st' }" />
          </div>
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="kb-body">Nội dung tri thức *</label>
          <NInput v-model:value="kbForm.body" type="textarea" :autosize="{ minRows: 5, maxRows: 9 }" :input-props="{ id: 'kb-body', required: true }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="kbModalOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="nw-kb-form" :loading="acting">Lưu bài KB</BaseButton>
      </template>
    </BaseModal>

    <!-- MODAL: PAGE EDIT / TOPIC / CATEGORY -->
    <BaseModal :open="pageModalOpen" :title="`Chỉnh sửa trang: ${pageForm.title}`" width="560px" @close="pageModalOpen = false">
      <form id="nw-page-form" @submit.prevent="submitPageEdit">
        <div class="field-group">
          <label for="pg-title">Tiêu đề trang *</label>
          <NInput v-model:value="pageForm.title" :input-props="{ id: 'pg-title', required: true }" />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="pg-body">Nội dung *</label>
          <NInput v-model:value="pageForm.body" type="textarea" :autosize="{ minRows: 5, maxRows: 10 }" :input-props="{ id: 'pg-body' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="pageModalOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="nw-page-form" :loading="acting">Lưu trang</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="topicModalOpen" :title="editingTopicId ? 'Sửa chủ đề Hỏi – đáp' : 'Thêm chủ đề Hỏi – đáp'" width="440px" @close="topicModalOpen = false">
      <form id="nw-topic-form" @submit.prevent="submitTopic">
        <div class="field-group">
          <label for="tp-name">Tên chủ đề *</label>
          <NInput v-model:value="topicForm.name" :input-props="{ id: 'tp-name', required: true }" />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="tp-desc">Mô tả</label>
          <NInput v-model:value="topicForm.description" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" :input-props="{ id: 'tp-desc' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="topicModalOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="nw-topic-form" :loading="acting">Lưu chủ đề</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="catModalOpen" :title="editingCatId ? 'Sửa chuyên mục' : 'Thêm chuyên mục mới'" width="420px" @close="catModalOpen = false">
      <form id="nw-cat-form" @submit.prevent="submitCategory">
        <div class="field-group" style="margin-bottom: 0">
          <label for="ct-name">Tên chuyên mục *</label>
          <NInput v-model:value="catForm.name" :input-props="{ id: 'ct-name', required: true }" />
        </div>
      </form>
      <template #footer>
        <BaseButton v-if="editingCatId" variant="danger" :loading="acting" @click="deleteCategory">Xóa</BaseButton>
        <BaseButton variant="ghost" @click="catModalOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="nw-cat-form" :loading="acting">Lưu chuyên mục</BaseButton>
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
import BaseCard from '@/components/ui/BaseCard.vue';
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
const typeFilter = ref('all');
const catFilter = ref('all');
const channelFilter = ref('all');
const kbCatFilter = ref('all');
const libTypeFilter = ref('all');
const lbPeriod = ref('month');
const loading = ref(false);
const loadError = ref('');
const acting = ref(false);

const posts = ref([]);
const postsTotal = ref(0);
const reviewList = ref([]);
const reviewCount = ref(0);
const categories = ref([]);
const channels = ref([]);
const sidebarMeta = ref({ can_create_channel: false });
const qaTopics = ref([]);
const pointsMe = ref({ balance: 0, items: [] });
const leaderboard = ref([]);
const kbArticles = ref([]);
const kbTotal = ref(0);
const kbCategories = ref([]);
const kbManage = ref(false);
const libraryItems = ref([]);
const libTypes = ref([]);
const libManage = ref(false);
const companyPages = ref([]);
const pagesCanEdit = ref(false);
const activePage = ref(null);

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const postAnswers = ref([]);
const pollSelection = ref([]);
const reviewReturnOpen = ref(false);
const reviewNote = ref('');
const confirmPostDeleteOpen = ref(false);

const createOpen = ref(false);
const editingPostId = ref(null);
const creating = ref(false);
const form = reactive({
  type: 'post', title: '', category_id: null, channel_id: null, qa_topic_id: null,
  content: '', pollOptionsText: '', eventStart: '', eventLocation: ''
});

const channelDrawerOpen = ref(false);
const channelDetail = ref(null);
const channelModalOpen = ref(false);
const editingChannelId = ref(null);
const channelForm = reactive({ name: '', description: '' });

const kbDrawerOpen = ref(false);
const kbDetail = ref(null);
const kbModalOpen = ref(false);
const editingKbId = ref(null);
const kbForm = reactive({ title: '', category_id: null, status: 'published', body: '' });

const libDrawerOpen = ref(false);
const libDetail = ref(null);

const pageModalOpen = ref(false);
const pageForm = reactive({ key: '', title: '', body: '' });

const topicModalOpen = ref(false);
const editingTopicId = ref(null);
const topicForm = reactive({ name: '', description: '' });

const catModalOpen = ref(false);
const editingCatId = ref(null);
const catForm = reactive({ name: '' });

const isNewsManager = computed(() => !!(auth.previewMode || auth.user?.is_admin || auth.hasPerm('news.manage')));

const navTabs = computed(() => [
  { key: 'feed', label: 'Bảng tin', count: postsTotal.value || null },
  { key: 'channels', label: 'Kênh nội bộ', count: channels.value.length || null },
  { key: 'qa', label: 'Hỏi – đáp & Điểm' },
  { key: 'kb', label: 'Kho tri thức', count: kbTotal.value || null },
  { key: 'library', label: 'Thư viện' },
  { key: 'pages', label: 'Trang đơn vị' },
  { key: 'review', label: 'Kiểm duyệt', count: reviewCount.value || null },
  { key: 'cats', label: 'Chuyên mục' },
  { key: 'trash', label: 'Thùng rác' }
]);

const POST_TYPES = {
  announcement: 'Thông báo',
  post: 'Tin tức',
  poll: 'Bình chọn',
  event: 'Sự kiện',
  question: 'Hỏi – đáp',
  idea: 'Sáng kiến'
};
const postTypeFilterOptions = [
  { label: 'Mọi loại bài', value: 'all' },
  ...Object.entries(POST_TYPES).map(([value, label]) => ({ value, label }))
];
const postTypeCreateOptions = Object.entries(POST_TYPES).map(([value, label]) => ({ value, label }));

const postCols = [
  { key: 'title', label: 'Tiêu đề / Phân loại' },
  { key: 'created_at', label: 'Ngày đăng' },
  { key: 'like_count', label: 'Thích', align: 'right', width: '80px' },
  { key: 'status', label: 'Trạng thái' }
];
const channelCols = [
  { key: 'name', label: 'Kênh nội bộ' },
  { key: 'member_count', label: 'Thành viên', align: 'right', width: '110px' },
  { key: 'my_role', label: 'Vai trò' }
];
const kbCols = [
  { key: 'title', label: 'Bài viết tri thức' },
  { key: 'updated_at', label: 'Cập nhật' },
  { key: 'status', label: 'Trạng thái' }
];
const libCols = [
  { key: 'title', label: 'Tài liệu' },
  { key: 'issued_date', label: 'Ngày ban hành' },
  { key: 'download_count', label: 'Lượt tải', align: 'right', width: '90px' }
];
const lbCols = [
  { key: 'full_name', label: 'Cán bộ' },
  { key: 'points', label: 'Điểm', align: 'right', width: '90px' }
];
const catCols = [
  { key: 'name', label: 'Tên chuyên mục' },
  { key: 'slug', label: 'Mã' },
  { key: 'status', label: 'Trạng thái' }
];

const catFilterOptions = computed(() => [{ label: 'Mọi chuyên mục', value: 'all' }, ...categories.value.map((c) => ({ label: c.name, value: c.id }))]);
const channelFilterOptions = computed(() => [{ label: 'Mọi kênh', value: 'all' }, ...channels.value.map((c) => ({ label: c.name, value: c.id }))]);
const kbCatFilterOptions = computed(() => [{ label: 'Mọi chuyên mục KB', value: 'all' }, ...kbCategories.value.map((c) => ({ label: c.name, value: c.id }))]);
const libTypeOptions = computed(() => [{ label: 'Mọi loại tài liệu', value: 'all' }, ...libTypes.value.map((t) => ({ label: t, value: t }))]);

const filteredPosts = computed(() => {
  const src = activeTab.value === 'review' ? reviewList.value : posts.value;
  const q = search.value.trim().toLowerCase();
  return src.filter((p) => {
    if (activeTab.value === 'feed') {
      if (typeFilter.value !== 'all' && p.type !== typeFilter.value) return false;
      if (catFilter.value !== 'all' && p.category_id !== catFilter.value) return false;
      if (channelFilter.value !== 'all' && p.channel_id !== channelFilter.value) return false;
    }
    if (!q) return true;
    return `${p.title || ''} ${p.author_name || ''} ${p.excerpt || p.body || ''}`.toLowerCase().includes(q);
  });
});

const filteredChannels = computed(() => {
  const q = search.value.trim().toLowerCase();
  return q ? channels.value.filter((c) => `${c.name || ''} ${c.description || ''}`.toLowerCase().includes(q)) : channels.value;
});

function postTypeLabel(t) { return POST_TYPES[t] || 'Tin tức'; }
function stripHtml(raw) {
  if (!raw) return '';
  return String(raw).replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|h1|h2|h3|li)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim();
}
function formatDate(s) {
  if (!s) return '—';
  const p = String(s).slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s;
}
function formatDateTime(s) {
  if (!s) return '—';
  return String(s).length > 10 ? `${formatDate(s)} ${String(s).slice(11, 16)}` : formatDate(s);
}
function resetFilters() {
  search.value = '';
  typeFilter.value = 'all';
  catFilter.value = 'all';
  channelFilter.value = 'all';
}

function loadSample() {
  categories.value = [{ id: 1, name: 'Thông báo chung', slug: 'thong-bao' }, { id: 2, name: 'Hướng dẫn nghiệp vụ', slug: 'huong-dan' }];
  channels.value = [{ id: 1, name: 'Kênh Phòng HC-TH (mẫu)', description: 'Trao đổi điều hành nội bộ', member_count: 12, is_member: true, my_role: 'owner', can_manage: true }];
  sidebarMeta.value = { can_create_channel: true };
  qaTopics.value = [{ id: 1, name: 'Quy trình văn thư & hồ sơ', question_count: 3, follower_count: 8, following: false }];
  pointsMe.value = { balance: 120, items: [] };
  leaderboard.value = [{ user_id: 1, full_name: 'Thành viên mẫu A (phi-PII)', department_name: 'Phòng HC-TH', points: 120 }];
  kbCategories.value = [{ id: 1, name: 'Hỏi – đáp' }];
  kbManage.value = true;
  kbArticles.value = [{ id: 1, title: 'Sổ tay quy trình phát hành văn bản NĐ 30 (mẫu)', category_name: 'Hỏi – đáp', version: 1, status: 'published', updated_at: '2026-12-14', body: 'Tài liệu hướng dẫn tiêu chuẩn trong đơn vị.' }];
  kbTotal.value = 1;
  libraryItems.value = [{ id: 1, title: 'Quy chế chi tiêu nội bộ 2026 (mẫu)', doc_type: 'Quy chế, quy định nội bộ', original_name: 'quy-che-mau.pdf', issued_date: '2026-12-01', download_count: 5 }];
  companyPages.value = [{ key: 'company', title: 'Giới thiệu đơn vị', body: 'Thông tin cơ cấu tổ chức và chức năng nhiệm vụ (chế độ mẫu).', updated_at: '2026-12-10', can_edit: true }];
  activePage.value = companyPages.value[0];
  postsTotal.value = 2;
  posts.value = [
    { id: 1, type: 'announcement', title: 'Thông báo lịch giao ban đầu tuần (dữ liệu mẫu)', category_id: 1, category_name: 'Thông báo chung', author_name: 'Văn phòng Ban', created_at: '2026-12-14', is_pinned: true, is_read: false, like_count: 4, body: 'Thông báo nội bộ minh họa (phi-PII).', perm: { edit: true, delete: false, pin: true } },
    { id: 2, type: 'poll', title: 'Khảo sát khung giờ họp tổng kết tuần (mẫu)', category_id: 2, category_name: 'Hướng dẫn nghiệp vụ', author_name: 'Tổ Văn thư', created_at: '2026-12-12', is_read: true, like_count: 7, poll: { open: true, can_vote: true, show_results: true, voter_count: 6, options: [{ id: 1, label: 'Thứ Sáu 14:00', count: 4, pct: 67, mine: true }, { id: 2, label: 'Thứ Bảy 08:30', count: 2, pct: 33, mine: false }] } }
  ];
}

async function loadTab() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    if (activeTab.value === 'channels') {
      const r = await api.get('/api/news/channels');
      channels.value = Array.isArray(r) ? r : (r?.items || r?.channels || []);
    } else if (activeTab.value === 'qa') {
      const [tp, pm] = await Promise.allSettled([api.get('/api/news/qa/topics'), api.get('/api/news/points/me')]);
      if (tp.status === 'fulfilled') qaTopics.value = Array.isArray(tp.value) ? tp.value : (tp.value?.items || []);
      if (pm.status === 'fulfilled' && pm.value) pointsMe.value = pm.value;
      await loadLeaderboard();
    } else if (activeTab.value === 'kb') {
      const [kCat, kRes] = await Promise.allSettled([
        api.get('/api/news/kb/categories'),
        api.get(`/api/news/kb${kbCatFilter.value !== 'all' ? `?category_id=${kbCatFilter.value}` : ''}`)
      ]);
      if (kCat.status === 'fulfilled') kbCategories.value = Array.isArray(kCat.value) ? kCat.value : (kCat.value?.items || []);
      if (kRes.status === 'fulfilled' && kRes.value) {
        kbArticles.value = kRes.value.items || [];
        kbTotal.value = kRes.value.total ?? kbArticles.value.length;
        kbManage.value = !!kRes.value.can_manage;
      }
    } else if (activeTab.value === 'library') {
      const qs = libTypeFilter.value !== 'all' ? `?doc_type=${encodeURIComponent(libTypeFilter.value)}` : '';
      const r = await api.get(`/api/news/library${qs}`);
      libraryItems.value = r?.items || [];
      libTypes.value = r?.types || [];
      libManage.value = !!r?.can_manage;
    } else if (activeTab.value === 'pages') {
      const r = await api.get('/api/news/pages');
      companyPages.value = r?.items || [];
      pagesCanEdit.value = !!r?.can_edit;
      if (companyPages.value.length) await selectPage(activePage.value?.key || companyPages.value[0].key);
    } else if (activeTab.value === 'review') {
      const r = await api.get('/api/news/review/queue');
      reviewList.value = Array.isArray(r) ? r : (r?.items || []);
      reviewCount.value = reviewList.value.length;
    } else if (activeTab.value === 'cats') {
      const r = await api.get('/api/news/categories');
      categories.value = Array.isArray(r) ? r : (r?.categories || r?.items || []);
    } else if (activeTab.value === 'trash') {
      const r = await api.get('/api/news/trash');
      posts.value = Array.isArray(r) ? r : (r?.posts || r?.items || []);
    } else {
      const res = await api.get('/api/news');
      posts.value = Array.isArray(res) ? res : (res?.posts || res?.items || []);
      postsTotal.value = res?.total ?? posts.value.length;
    }
  } catch (e) {
    loadError.value = e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không tải được dữ liệu bảng tin');
  } finally {
    loading.value = false;
  }
}

async function loadLeaderboard() {
  if (auth.previewMode) return;
  try {
    const r = await api.get(`/api/news/leaderboard?period=${lbPeriod.value}`);
    leaderboard.value = Array.isArray(r) ? r : (r?.items || []);
  } catch { leaderboard.value = []; }
}

async function loadAll() {
  if (auth.previewMode) { loadSample(); return; }
  api.get('/api/news/categories').then((r) => { categories.value = Array.isArray(r) ? r : (r?.categories || r?.items || []); }).catch(() => {});
  api.get('/api/news/sidebar').then((r) => { if (r) { sidebarMeta.value = r; if (Array.isArray(r.channels)) channels.value = r.channels; } }).catch(() => {});
  api.get('/api/news/review/count').then((r) => { if (r) reviewCount.value = r.count ?? 0; }).catch(() => {});
  api.get('/api/news/points/me').then((r) => { if (r) pointsMe.value = r; }).catch(() => {});
  await loadTab();
}

async function openPost(row) {
  drawerOpen.value = true;
  postAnswers.value = [];
  if (auth.previewMode) {
    detail.value = row;
    pollSelection.value = row.poll?.my_votes || [];
    return;
  }
  detailLoading.value = true;
  try {
    const d = await api.get(`/api/news/${row.id}`);
    detail.value = d;
    pollSelection.value = d?.poll?.my_votes || [];
    if (d?.type === 'question') {
      postAnswers.value = await api.get(`/api/news/${row.id}/answers`).catch(() => []);
    }
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

function togglePollOption(oid, isMulti) {
  if (isMulti) {
    pollSelection.value = pollSelection.value.includes(oid) ? pollSelection.value.filter((x) => x !== oid) : [...pollSelection.value, oid];
  } else {
    pollSelection.value = [oid];
  }
}

async function submitPollVote() {
  if (!detail.value?.id || !pollSelection.value.length) return;
  acting.value = true;
  try {
    detail.value.poll = await api.post(`/api/news/${detail.value.id}/poll/vote`, { option_ids: pollSelection.value });
    toast.push('Đã ghi nhận bình chọn', 'ok');
    loadTab();
  } catch (e) { toast.push(e?.message || 'Không bình chọn được', 'danger'); } finally { acting.value = false; }
}

async function unvotePoll() {
  if (!detail.value?.id) return;
  acting.value = true;
  try {
    detail.value.poll = await api.del(`/api/news/${detail.value.id}/poll/vote`);
    pollSelection.value = [];
    toast.push('Đã thu hồi phiếu bình chọn', 'ok');
  } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}

async function pollCloseReopen(act) {
  if (!detail.value?.id) return;
  acting.value = true;
  try {
    await api.post(`/api/news/${detail.value.id}/poll/${act}`, {});
    detail.value.poll = await api.get(`/api/news/${detail.value.id}/poll`);
    toast.push(act === 'close' ? 'Đã đóng bình chọn' : 'Đã mở lại bình chọn', 'ok');
  } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}

async function sendRsvp(status) {
  if (!detail.value?.id) return;
  acting.value = true;
  try {
    detail.value.event = await api.post(`/api/news/${detail.value.id}/event/rsvp`, { status });
    toast.push('Đã cập nhật đăng ký tham dự', 'ok');
  } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}

async function voteAnswer(ans, value) {
  if (!detail.value?.id) return;
  acting.value = true;
  try {
    const res = await api.post(`/api/news/${detail.value.id}/answers/${ans.id}/vote`, { value });
    ans.score = res?.score ?? ans.score;
    toast.push('Đã đánh giá câu trả lời', 'ok');
  } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}

async function acceptAnswer(aid) {
  if (!detail.value?.id) return;
  acting.value = true;
  try {
    await api.post(`/api/news/${detail.value.id}/accept`, { comment_id: aid });
    postAnswers.value = await api.get(`/api/news/${detail.value.id}/answers`).catch(() => postAnswers.value);
    toast.push('Đã chọn đáp án chuẩn', 'ok');
  } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}

async function convertQuestionToKb() {
  if (!detail.value?.id) return;
  acting.value = true;
  try {
    await api.post(`/api/news/${detail.value.id}/to-kb`, {});
    toast.push('Đã đúc kết vào Kho tri thức (bài nháp KB)', 'ok');
  } catch (e) { toast.push(e?.message || 'Không đúc kết được', 'danger'); } finally { acting.value = false; }
}

async function markAllRead() {
  if (auth.previewMode) return;
  acting.value = true;
  try {
    await api.post('/api/news/read-all', {});
    toast.push('Đã đánh dấu đã đọc tất cả bản tin', 'ok');
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}

async function toggleLike() {
  if (!detail.value) return;
  if (auth.previewMode) { detail.value.liked = !detail.value.liked; return; }
  acting.value = true;
  try {
    if (detail.value.liked) await api.del(`/api/news/${detail.value.id}/like`);
    else await api.post(`/api/news/${detail.value.id}/like`, {});
    detail.value.liked = !detail.value.liked;
    detail.value.like_count = (detail.value.like_count || 0) + (detail.value.liked ? 1 : -1);
    loadTab();
  } catch (e) { toast.push(e?.message || 'Lỗi thao tác', 'danger'); } finally { acting.value = false; }
}

async function confirmRead() {
  if (!detail.value) return;
  if (auth.previewMode) { detail.value.is_read = true; toast.push('Đã xác nhận đọc (mẫu).', 'ok'); return; }
  acting.value = true;
  try {
    await api.post(`/api/news/${detail.value.id}/read`, { confirm: true });
    detail.value.is_read = true;
    toast.push('Đã xác nhận đã đọc', 'ok');
    loadTab();
  } catch (e) { toast.push(e?.message || 'Không xác nhận được', 'danger'); } finally { acting.value = false; }
}

async function pinPost() {
  if (!detail.value || auth.previewMode) return;
  acting.value = true;
  try {
    await api.post(`/api/news/${detail.value.id}/pin`, {});
    toast.push('Đã cập nhật trạng thái ghim', 'ok');
    drawerOpen.value = false;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Không ghim được', 'danger'); } finally { acting.value = false; }
}

async function reviewPost(action, note) {
  if (!detail.value) return;
  acting.value = true;
  try {
    await api.post(`/api/news/${detail.value.id}/review`, { action, note });
    toast.push(action === 'approve' ? 'Đã duyệt bài viết' : 'Đã trả lại bài viết', 'ok');
    drawerOpen.value = false;
    await loadAll();
  } catch (e) { toast.push(e?.message || 'Không duyệt được bài', 'danger'); } finally { acting.value = false; }
}

async function submitReviewReturn() {
  if (!reviewNote.value.trim()) { toast.push('Cần nhập ý kiến trả lại.', 'danger'); return; }
  await reviewPost('return', reviewNote.value.trim());
  reviewReturnOpen.value = false;
}

async function restorePost() {
  if (!detail.value || auth.previewMode) return;
  acting.value = true;
  try {
    await api.post(`/api/news/${detail.value.id}/restore`, {});
    toast.push('Đã khôi phục bài viết', 'ok');
    drawerOpen.value = false;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Không khôi phục được', 'danger'); } finally { acting.value = false; }
}

async function deletePost() {
  if (!detail.value?.id || auth.previewMode) { confirmPostDeleteOpen.value = false; drawerOpen.value = false; return; }
  acting.value = true;
  try {
    await api.del(`/api/news/${detail.value.id}`);
    toast.push('Đã chuyển bài viết vào thùng rác', 'ok');
    confirmPostDeleteOpen.value = false;
    drawerOpen.value = false;
    await loadAll();
  } catch (e) { toast.push(e?.message || 'Không xóa được bài viết', 'danger'); } finally { acting.value = false; }
}

function openPostCreate() {
  editingPostId.value = null;
  form.type = 'post';
  form.title = '';
  form.category_id = null;
  form.channel_id = channelFilter.value !== 'all' ? channelFilter.value : null;
  form.qa_topic_id = null;
  form.content = '';
  form.pollOptionsText = '';
  form.eventStart = '';
  form.eventLocation = '';
  createOpen.value = true;
}

function openPostEdit(row) {
  editingPostId.value = row.id;
  form.type = row.type || 'post';
  form.title = row.title || '';
  form.category_id = row.category_id ?? null;
  form.channel_id = row.channel_id ?? null;
  form.qa_topic_id = row.qa_topic_id ?? null;
  form.content = stripHtml(row.body || row.content || '');
  form.eventStart = row.event?.start_at ? String(row.event.start_at).slice(0, 16).replace(' ', 'T') : '';
  form.eventLocation = row.event?.location || '';
  createOpen.value = true;
}

async function submitCreatePost() {
  if (auth.previewMode) { createOpen.value = false; toast.push('Chế độ xem mẫu: đã đóng.'); return; }
  if (!form.title.trim()) return;
  creating.value = true;
  try {
    const payload = {
      type: form.type,
      title: form.title.trim(),
      body: form.content.trim() || undefined,
      category_id: form.category_id || undefined,
      channel_id: form.channel_id || undefined,
      qa_topic_id: form.type === 'question' ? (form.qa_topic_id || undefined) : undefined
    };
    if (form.type === 'poll' && !editingPostId.value) {
      const opts = form.pollOptionsText.split('\n').map((s) => s.trim()).filter(Boolean);
      payload.poll = { options: opts };
    }
    if (form.type === 'event') {
      payload.event = { start_at: form.eventStart.replace('T', ' '), location: form.eventLocation || undefined, rsvp_enabled: true };
    }
    if (editingPostId.value) {
      await api.put(`/api/news/${editingPostId.value}`, payload);
      toast.push('Đã cập nhật bài viết', 'ok');
      drawerOpen.value = false;
    } else {
      await api.post('/api/news', payload);
      toast.push('Đã đăng bài mới', 'ok');
    }
    createOpen.value = false;
    await loadAll();
  } catch (e) { toast.push(e?.message || 'Không lưu được bài viết', 'danger'); } finally { creating.value = false; }
}

async function openChannelDetail(row) {
  channelDrawerOpen.value = true;
  if (auth.previewMode) { channelDetail.value = row; return; }
  try { channelDetail.value = await api.get(`/api/news/channels/${row.id}`); } catch { channelDetail.value = row; }
}
function filterByChannel(ch) {
  channelFilter.value = ch.id;
  channelDrawerOpen.value = false;
  activeTab.value = 'feed';
}
function openChannelCreate() { editingChannelId.value = null; channelForm.name = ''; channelForm.description = ''; channelModalOpen.value = true; }
function openChannelEdit(ch) { editingChannelId.value = ch.id; channelForm.name = ch.name || ''; channelForm.description = ch.description || ''; channelModalOpen.value = true; }
async function submitChannel() {
  if (!channelForm.name.trim()) return;
  acting.value = true;
  try {
    const body = { name: channelForm.name.trim(), description: channelForm.description || undefined };
    if (editingChannelId.value) await api.put(`/api/news/channels/${editingChannelId.value}`, body);
    else await api.post('/api/news/channels', body);
    toast.push('Đã lưu kênh nội bộ', 'ok');
    channelModalOpen.value = false;
    channelDrawerOpen.value = false;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Không lưu được kênh', 'danger'); } finally { acting.value = false; }
}
async function deleteChannel() {
  if (!channelDetail.value?.id) return;
  acting.value = true;
  try {
    await api.del(`/api/news/channels/${channelDetail.value.id}`);
    toast.push('Đã xóa kênh', 'ok');
    channelDrawerOpen.value = false;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Không xóa được kênh', 'danger'); } finally { acting.value = false; }
}
async function leaveChannel() {
  if (!channelDetail.value?.id) return;
  acting.value = true;
  try {
    await api.post(`/api/news/channels/${channelDetail.value.id}/leave`, {});
    toast.push('Đã rời kênh', 'ok');
    channelDrawerOpen.value = false;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}

function filterQuestionsFeed() { typeFilter.value = 'question'; activeTab.value = 'feed'; }
async function toggleTopicFollow(tp) {
  acting.value = true;
  try {
    const res = await api.post(`/api/news/qa/topics/${tp.id}/follow`, { follow: !tp.following });
    tp.following = res?.following ?? !tp.following;
  } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}
function openTopicCreate() { editingTopicId.value = null; topicForm.name = ''; topicForm.description = ''; topicModalOpen.value = true; }
function openTopicEdit(tp) { editingTopicId.value = tp.id; topicForm.name = tp.name || ''; topicForm.description = tp.description || ''; topicModalOpen.value = true; }
async function submitTopic() {
  if (!topicForm.name.trim()) return;
  acting.value = true;
  try {
    const body = { name: topicForm.name.trim(), description: topicForm.description || undefined };
    if (editingTopicId.value) await api.put(`/api/news/qa/topics/${editingTopicId.value}`, body);
    else await api.post('/api/news/qa/topics', body);
    topicModalOpen.value = false;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Không lưu được chủ đề', 'danger'); } finally { acting.value = false; }
}

async function openKbDetail(row) {
  kbDrawerOpen.value = true;
  if (auth.previewMode) { kbDetail.value = row; return; }
  try { kbDetail.value = await api.get(`/api/news/kb/${row.id}`); } catch { kbDetail.value = row; }
}
function openKbCreate() { editingKbId.value = null; kbForm.title = ''; kbForm.category_id = null; kbForm.status = 'published'; kbForm.body = ''; kbModalOpen.value = true; }
function openKbEdit(row) { editingKbId.value = row.id; kbForm.title = row.title || ''; kbForm.category_id = row.category_id ?? null; kbForm.status = row.status || 'published'; kbForm.body = stripHtml(row.body || ''); kbModalOpen.value = true; }
async function submitKb() {
  if (!kbForm.title.trim()) return;
  acting.value = true;
  try {
    const body = { title: kbForm.title.trim(), category_id: kbForm.category_id || undefined, status: kbForm.status, body: kbForm.body };
    if (editingKbId.value) await api.put(`/api/news/kb/${editingKbId.value}`, body);
    else await api.post('/api/news/kb', body);
    kbModalOpen.value = false;
    kbDrawerOpen.value = false;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Không lưu được bài KB', 'danger'); } finally { acting.value = false; }
}
async function deleteKbArticle() {
  if (!kbDetail.value?.id) return;
  acting.value = true;
  try {
    await api.del(`/api/news/kb/${kbDetail.value.id}`);
    kbDrawerOpen.value = false;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Không xóa được bài KB', 'danger'); } finally { acting.value = false; }
}
async function toggleKbFollow() {
  if (!kbDetail.value?.id) return;
  acting.value = true;
  try {
    const res = await api.post(`/api/news/kb/${kbDetail.value.id}/follow`, { follow: !kbDetail.value.following });
    kbDetail.value.following = res?.following ?? !kbDetail.value.following;
  } catch (e) { toast.push(e?.message || 'Thao tác thất bại', 'danger'); } finally { acting.value = false; }
}

async function openLibDetail(row) {
  libDrawerOpen.value = true;
  if (auth.previewMode) { libDetail.value = row; return; }
  try { libDetail.value = await api.get(`/api/news/library/${row.id}`); } catch { libDetail.value = row; }
}
async function deleteLibItem() {
  if (!libDetail.value?.id) return;
  acting.value = true;
  try {
    await api.del(`/api/news/library/${libDetail.value.id}`);
    libDrawerOpen.value = false;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Không xóa được tài liệu', 'danger'); } finally { acting.value = false; }
}

async function selectPage(key) {
  if (auth.previewMode) { activePage.value = companyPages.value.find((p) => p.key === key) || companyPages.value[0]; return; }
  try { activePage.value = await api.get(`/api/news/pages/${key}`); } catch { activePage.value = companyPages.value.find((p) => p.key === key) || null; }
}
function openPageEdit(pg) { pageForm.key = pg.key; pageForm.title = pg.title || ''; pageForm.body = stripHtml(pg.body || ''); pageModalOpen.value = true; }
async function submitPageEdit() {
  acting.value = true;
  try {
    await api.put(`/api/news/pages/${pageForm.key}`, { title: pageForm.title.trim(), body: pageForm.body });
    toast.push('Đã lưu trang Đơn vị', 'ok');
    pageModalOpen.value = false;
    await selectPage(pageForm.key);
  } catch (e) { toast.push(e?.message || 'Không lưu được trang', 'danger'); } finally { acting.value = false; }
}

function openCatCreate() { editingCatId.value = null; catForm.name = ''; catModalOpen.value = true; }
function openCatEdit(c) { if (!isNewsManager.value) return; editingCatId.value = c.id; catForm.name = c.name || ''; catModalOpen.value = true; }
async function submitCategory() {
  if (!catForm.name.trim()) return;
  acting.value = true;
  try {
    if (editingCatId.value) await api.put(`/api/news/categories/${editingCatId.value}`, { name: catForm.name.trim() });
    else await api.post('/api/news/categories', { name: catForm.name.trim() });
    catModalOpen.value = false;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Không lưu được chuyên mục', 'danger'); } finally { acting.value = false; }
}
async function deleteCategory() {
  if (!editingCatId.value) return;
  acting.value = true;
  try {
    await api.del(`/api/news/categories/${editingCatId.value}`);
    catModalOpen.value = false;
    await loadTab();
  } catch (e) { toast.push(e?.message || 'Không xóa được chuyên mục', 'danger'); } finally { acting.value = false; }
}

watch([activeTab, kbCatFilter, libTypeFilter], loadTab);
onMounted(loadAll);
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.filter-sel { width: 185px; }
.cell-primary { font-weight: 600; color: var(--ink); }
.cell-sub { margin-top: 2px; }
.news-body { margin: 0 0 18px; font-size: 14px; line-height: 1.65; color: var(--ink); white-space: pre-wrap; }
.news-stats { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 14px; }
.sec-kicker { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); margin-bottom: 8px; }
.sec-h { font-size: 15.5px; font-weight: 700; margin: 0; }
.card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
.qa-layout { display: grid; grid-template-columns: 1.2fr 1fr; gap: 16px; }
.pages-layout { display: grid; grid-template-columns: 260px 1fr; gap: 16px; align-items: start; }
.topic-list, .page-nav { display: flex; flex-direction: column; gap: 8px; }
.topic-card { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface-2); }
.page-btn { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--r-sm); background: transparent; color: var(--ink); font: inherit; cursor: pointer; text-align: left; }
.page-btn.active { background: var(--surface-2); border-color: var(--accent); font-weight: 600; }
.sub-panel { margin-top: 16px; padding: 12px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface-2); }
.poll-opt { margin-bottom: 10px; }
.poll-label { display: flex; align-items: center; gap: 8px; cursor: pointer; font-size: 13.5px; }
.poll-bar { height: 6px; border-radius: 99px; background: var(--border); overflow: hidden; margin-top: 5px; }
.poll-fill { display: block; height: 100%; background: var(--accent); }
.ans-item { padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.ans-item:last-child { border-bottom: none; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 120px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); word-break: break-word; }
.dl-link { display: inline-flex; align-items: center; padding: 6px 12px; border-radius: var(--r-sm); background: var(--accent); color: #fff; text-decoration: none; font-size: 13px; font-weight: 600; }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .qa-layout, .pages-layout { grid-template-columns: 1fr; } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>
