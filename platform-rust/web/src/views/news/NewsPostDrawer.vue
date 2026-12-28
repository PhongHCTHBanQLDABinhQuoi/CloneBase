<template>
  <DetailDrawer :open="open" :title="post?.title || 'Chi tiết bài viết'" width="760" @close="$emit('close')">
    <StateView :state="viewState" :title="stateTitle" :message="errorMsg" @retry="load">
      <div v-if="post" class="npd-stack">
        <nav class="npd-crumb" aria-label="Đường dẫn">
          <button type="button" class="npd-crumb-btn" @click="$emit('close')">Bảng tin</button>
          <span aria-hidden="true">›</span>
          <span>{{ post.channel_name || TYPE_TAB[post.type] || 'Bảng tin' }}</span>
        </nav>

        <!-- Badges & meta -->
        <div class="npd-badges">
          <StatusChip v-if="post.pinned" tone="accent">Ghim</StatusChip>
          <StatusChip v-if="post.important" tone="danger">Quan trọng</StatusChip>
          <StatusChip v-if="post.status === 'review'" tone="review">Chờ duyệt</StatusChip>
          <StatusChip v-else-if="post.status === 'draft'" tone="todo">Nháp</StatusChip>
          <StatusChip v-else-if="post.status === 'hidden'" tone="todo">Đã ẩn</StatusChip>
          <StatusChip v-if="post.category_name" tone="info">{{ post.category_name }}</StatusChip>
          <StatusChip v-if="post.channel_name" tone="accent">Kênh: {{ post.channel_name }}</StatusChip>
        </div>
        <dl class="npd-dl" aria-label="Thông tin bài viết">
          <dt>Loại</dt><dd>{{ TYPE_LABEL[post.type] || post.type }}</dd>
          <dt>Người đăng</dt><dd>{{ post.author_name }}</dd>
          <dt>Đối tượng nhận</dt><dd>{{ audienceText }}</dd>
          <dt>Thời gian đăng</dt><dd>{{ fmtDateTime(post.publish_at || post.created_at) }}<template v-if="post.scheduled"> (hẹn giờ)</template></dd>
          <template v-if="post.updated_at && post.updated_at !== post.created_at"><dt>Cập nhật</dt><dd>{{ fmtDateTime(post.updated_at) }}</dd></template>
          <dt>Tương tác</dt><dd>{{ post.comment_count || 0 }} bình luận · {{ post.viewer_count || 0 }} người xem</dd>
        </dl>

        <!-- Chủ đề, điểm thưởng của câu hỏi -->
        <div v-if="post.type === 'question' && (post.topic || post.bounty)" class="npd-topic">
          <span v-if="post.topic">Chủ đề: <b>{{ post.topic.name }}</b><template v-if="post.topic.expert_ids?.length"> · Chuyên gia: {{ post.topic.expert_ids.map((i) => dir.userName(i)).join(', ') }}</template></span>
          <StatusChip v-if="post.bounty && !post.bounty_awarded_name" tone="accent">Treo thưởng {{ post.bounty }} điểm</StatusChip>
          <StatusChip v-else-if="post.bounty" tone="done">{{ post.bounty }} điểm đã trao cho {{ post.bounty_awarded_name }}</StatusChip>
        </div>

        <!-- Review banner -->
        <div v-if="post.status === 'review' || post.review_status === 'returned' || post.review_status === 'approved'" :class="post.review_status === 'approved' && post.status !== 'review' ? 'npd-ok' : 'npd-warn'">
          <div style="flex: 1">
            <b>{{ reviewTitle }}</b>
            <div class="faint">
              <template v-if="post.submitted_at">Gửi duyệt {{ fmtDateTime(post.submitted_at) }}</template>
              <template v-if="post.status !== 'review' && post.reviewed_at"> · {{ post.review_status === 'returned' ? 'Trả lại' : 'Duyệt' }} {{ fmtDateTime(post.reviewed_at) }}<template v-if="post.reviewed_by_name"> bởi {{ post.reviewed_by_name }}</template></template>
              <template v-if="post.status === 'review' && post.review?.name"> · Duyệt theo {{ post.review.source === 'channel' ? 'kênh' : 'chuyên mục' }} {{ post.review.name }}</template>
            </div>
            <div v-if="post.review_note" class="faint">Ý kiến: {{ post.review_note }}</div>
          </div>
          <template v-if="post.perm?.review_post">
            <BaseButton variant="primary" size="sm" @click="approveReview">Duyệt đăng</BaseButton>
            <BaseButton variant="danger" size="sm" @click="returnReviewOpen = true">Trả lại</BaseButton>
          </template>
        </div>

        <!-- Important confirm banner -->
        <div v-if="post.important" class="npd-confirm">
          <span v-if="post.confirmed_at" style="color: var(--ok)">
            <AppIcon name="checkCircle" :size="14" /> Đã xác nhận đã đọc lúc {{ fmtDateTime(post.confirmed_at) }}.
          </span>
          <template v-else-if="post.perm?.confirm">
            <span>Thông báo quan trọng — vui lòng xác nhận đã đọc nội dung này.</span>
            <BaseButton variant="primary" size="sm" @click="doConfirm">Xác nhận đã đọc</BaseButton>
          </template>
        </div>

        <!-- Body HTML -->
        <div class="npd-body" v-html="enrich(post.body)" />

        <div v-if="images.length" class="npd-grid" aria-label="Ảnh đính kèm">
          <a v-for="im in images" :key="im.id" :href="`/api/files/${im.id}?inline=1`" target="_blank" rel="noopener" :title="im.original_name">
            <img :src="`/api/files/${im.id}?inline=1`" :alt="im.original_name" loading="lazy" />
          </a>
        </div>

        <!-- Attachments -->
        <AttachmentsPanel
          v-if="(post.files || []).length || post.perm?.edit"
          entity="news_post"
          :entity-id="post.id"
          :can-upload="Boolean(post.perm?.edit)"
        />

        <!-- Poll interactive card -->
        <section v-if="post.poll" class="npd-card">
          <div class="npd-card-head">
            <h4>Bình chọn ({{ post.poll.voter_count || 0 }} người tham gia)</h4>
            <div style="display: flex; gap: 6px; flex-wrap: wrap">
              <StatusChip :tone="post.poll.open ? 'done' : 'todo'">{{ post.poll.open ? 'Đang mở' : 'Đã đóng' }}</StatusChip>
              <BaseButton v-if="post.poll.can_close" variant="ghost" size="sm" @click="closePoll">Đóng</BaseButton>
              <BaseButton v-if="post.perm?.export" variant="ghost" size="sm" @click="exportPoll">Excel</BaseButton>
            </div>
          </div>
          <p class="faint npd-rules">{{ pollRules }}</p>
          <p v-if="!post.poll.open && (post.poll.closed_at || post.poll.deadline)" class="faint npd-rules">
            <template v-if="post.poll.closed_at">Đã đóng lúc {{ fmtDateTime(post.poll.closed_at) }}<template v-if="post.poll.closed_by_name"> bởi {{ post.poll.closed_by_name }}</template>.</template>
            <template v-else>Hết hạn lúc {{ fmtDateTime(post.poll.deadline) }}.</template>
          </p>
          <div v-if="post.poll.can_reopen" class="npd-reopen">
            <NDatePicker v-model:formatted-value="reopenDeadline" type="datetime" value-format="yyyy-MM-dd HH:mm" format="dd/MM/yyyy HH:mm" clearable placeholder="Hạn mới (để trống = không hạn)" style="width: 240px" />
            <BaseButton variant="secondary" size="sm" @click="reopenPoll">Mở lại bình chọn</BaseButton>
          </div>
          <div v-for="opt in post.poll.options || []" :key="opt.id" class="npd-poll-opt">
            <label v-if="post.poll.can_vote && post.poll.open" class="npd-poll-lbl">
              <input
                :type="post.poll.multi ? 'checkbox' : 'radio'"
                :checked="selectedPollOpts.includes(opt.id)"
                :disabled="pollFull && !selectedPollOpts.includes(opt.id)"
                @change="togglePollOpt(opt.id)"
              />
              <span>{{ opt.label }}</span>
            </label>
            <div v-else class="npd-poll-lbl"><b>{{ opt.label }}</b></div>
            <div v-if="post.poll.show_results" class="npd-bar-wrap">
              <div class="npd-bar"><div class="npd-bar-fill" :style="{ width: `${opt.pct || 0}%` }" /></div>
              <span class="faint tabular">{{ opt.count || 0 }} ({{ opt.pct || 0 }}%)</span>
            </div>
            <details v-if="opt.voter_ids?.length" class="npd-voters">
              <summary>Ai đã chọn ({{ opt.voter_ids.length }})</summary>
              <span>{{ opt.voter_ids.map((i) => dir.userName(i)).join(', ') }}</span>
            </details>
          </div>
          <div v-if="post.poll.can_vote && post.poll.open" style="display: flex; gap: 8px; margin-top: 10px">
            <BaseButton variant="primary" size="sm" :disabled="!selectedPollOpts.length" @click="submitVote">Gửi bình chọn</BaseButton>
            <BaseButton v-if="post.poll.voted && post.poll.allow_change" variant="ghost" size="sm" @click="unvoteOpen = true">Rút lại phiếu</BaseButton>
          </div>
        </section>

        <!-- Event RSVP card -->
        <section v-if="post.event" class="npd-card">
          <div class="npd-card-head">
            <h4>Sự kiện: {{ fmtDateTime(post.event.start_at) }}</h4>
            <div style="display: flex; gap: 6px; flex-wrap: wrap">
              <BaseButton variant="ghost" size="sm" @click="showAttendees">Danh sách đăng ký</BaseButton>
              <BaseButton v-if="post.perm?.export" variant="ghost" size="sm" @click="exportAttendees">Excel tham dự</BaseButton>
            </div>
          </div>
          <dl class="npd-dl">
            <dt>Trạng thái</dt><dd><StatusChip :tone="EVENT_STATE[post.event.state]?.tone || 'todo'">{{ EVENT_STATE[post.event.state]?.label || post.event.state }}</StatusChip></dd>
            <dt>Thời gian</dt><dd>{{ fmtDateTime(post.event.start_at) }}<template v-if="post.event.end_at"> – {{ fmtDateTime(post.event.end_at) }}</template></dd>
            <template v-if="post.event.location"><dt>Địa điểm</dt><dd>{{ post.event.location }}</dd></template>
            <template v-if="post.event.organizer"><dt>Đơn vị tổ chức</dt><dd>{{ post.event.organizer }}</dd></template>
            <template v-if="post.event.organizer_name"><dt>Người tổ chức</dt><dd>{{ post.event.organizer_name }}</dd></template>
            <template v-if="post.event.rsvp_deadline"><dt>Hạn đăng ký</dt><dd>{{ fmtDateTime(post.event.rsvp_deadline) }}</dd></template>
            <dt>Tham gia</dt><dd>{{ post.event.counts?.going || 0 }}<template v-if="post.event.capacity"> / {{ post.event.capacity }} chỗ</template> <StatusChip v-if="post.event.full" tone="danger">Đã đủ</StatusChip></dd>
            <template v-if="post.event.remind_minutes"><dt>Nhắc trước</dt><dd>{{ remindLabel(post.event.remind_minutes) }}</dd></template>
            <template v-if="post.event.cancelled_at"><dt>Đã hủy</dt><dd>{{ fmtDateTime(post.event.cancelled_at) }}<template v-if="post.event.cancel_reason"> — {{ post.event.cancel_reason }}</template></dd></template>
          </dl>
          <div v-if="post.event.can_rsvp" style="display: flex; gap: 6px; flex-wrap: wrap">
            <BaseButton :variant="post.event.my_rsvp === 'going' ? 'primary' : 'secondary'" size="sm" :disabled="post.event.full && post.event.my_rsvp !== 'going'" :title="post.event.full && post.event.my_rsvp !== 'going' ? 'Sự kiện đã đủ chỗ' : undefined" @click="doRsvp('going')">Tham gia</BaseButton>
            <BaseButton :variant="post.event.my_rsvp === 'maybe' ? 'primary' : 'secondary'" size="sm" @click="doRsvp('maybe')">Có thể</BaseButton>
            <BaseButton :variant="post.event.my_rsvp === 'not_going' ? 'danger' : 'secondary'" size="sm" @click="doRsvp('not_going')">Không tham gia</BaseButton>
            <BaseButton v-if="post.event.can_cancel" variant="ghost" size="sm" @click="cancelEvOpen = true">Hủy sự kiện</BaseButton>
          </div>
        </section>

        <!-- Tiến trình xét sáng kiến -->
        <section v-if="post.type === 'idea'" class="npd-card">
          <h4>Xét sáng kiến: {{ ideaLabel(post.idea_status) }}</h4>
          <ol class="npd-steps">
            <li v-for="(s, i) in ideaSteps" :key="i" :class="{ on: s.done }" :aria-current="s.current ? 'step' : undefined">{{ s.label }}</li>
          </ol>
          <dl class="npd-dl">
            <template v-if="post.idea_decided_by_name"><dt>Người xét</dt><dd>{{ post.idea_decided_by_name }}</dd></template>
            <template v-if="post.idea_note"><dt>Kết luận</dt><dd>{{ post.idea_note }}</dd></template>
            <template v-if="post.applied_at"><dt>Ngày áp dụng</dt><dd>{{ fmtDate(post.applied_at) }}</dd></template>
            <template v-if="post.idea_effect"><dt>Hiệu quả</dt><dd>{{ post.idea_effect }}</dd></template>
          </dl>
          <details v-if="post.idea_history?.length" class="npd-voters">
            <summary>Lịch sử xét ({{ post.idea_history.length }})</summary>
            <div v-for="h in post.idea_history" :key="h.id">{{ fmtDateTime(h.created_at) }} · {{ h.user_name }} · {{ ideaLabel(h.to_status) }}<template v-if="h.note"> — {{ h.note }}</template></div>
          </details>
          <template v-if="post.perm?.review">
            <div class="field-row" style="margin-top: 8px">
              <NSelect v-model:value="ideaForm.status" :options="ideaOpts" />
              <NInput v-model:value="ideaForm.note" placeholder="Ý kiến xét duyệt..." />
            </div>
            <div v-if="ideaForm.status === 'applied'" class="field-row">
              <NDatePicker v-model:formatted-value="ideaForm.applied_at" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Ngày áp dụng" style="width: 100%" />
              <NInput v-model:value="ideaForm.effect" placeholder="Hiệu quả áp dụng..." />
            </div>
            <BaseButton variant="primary" size="sm" style="margin-top: 8px" @click="saveIdeaStatus">Cập nhật trạng thái</BaseButton>
          </template>
        </section>

        <!-- Read stats -->
        <section v-if="post.read_stats" class="npd-card">
          <div class="npd-card-head">
            <h4>Tình hình đọc</h4>
            <BaseButton v-if="post.perm?.stats" variant="ghost" size="sm" @click="doRemind">Nhắc chưa đọc</BaseButton>
          </div>
          <div class="faint tabular">
            Đã đọc: <b>{{ post.read_stats.read || 0 }}/{{ post.read_stats.total || 0 }}</b>
            <template v-if="post.important"> · Đã xác nhận: <b>{{ post.read_stats.confirmed || 0 }}</b></template>
          </div>
          <div class="npd-bar-wrap">
            <span class="faint npd-bar-lbl">Đã đọc</span>
            <div class="npd-bar" role="progressbar" aria-label="Đã đọc" :aria-valuenow="pctOf(post.read_stats.read)" aria-valuemin="0" aria-valuemax="100"><div class="npd-bar-fill" :style="{ width: `${pctOf(post.read_stats.read)}%` }" /></div>
            <span class="faint tabular">{{ pctOf(post.read_stats.read) }}%</span>
          </div>
          <div v-if="post.important" class="npd-bar-wrap">
            <span class="faint npd-bar-lbl">Đã xác nhận</span>
            <div class="npd-bar" role="progressbar" aria-label="Đã xác nhận" :aria-valuenow="pctOf(post.read_stats.confirmed)" aria-valuemin="0" aria-valuemax="100"><div class="npd-bar-fill" :style="{ width: `${pctOf(post.read_stats.confirmed)}%` }" /></div>
            <span class="faint tabular">{{ pctOf(post.read_stats.confirmed) }}%</span>
          </div>
          <details v-if="post.perm?.stats" class="npd-voters" @toggle="(e) => e.target.open && loadReads()">
            <summary>Chi tiết theo người</summary>
            <NSelect v-model:value="readFilter" :options="readFilterOpts" style="width: 180px; margin: 6px 0" aria-label="Lọc người đọc" />
            <div class="npd-table">
              <table>
                <thead><tr><th>Người</th><th>Phòng</th><th>Đã đọc</th><th v-if="post.important">Đã xác nhận</th></tr></thead>
                <tbody>
                  <tr v-for="x in readRows" :key="x.id">
                    <td>{{ x.full_name }}</td><td>{{ x.department_name || '—' }}</td>
                    <td class="tabular">{{ x.read_at ? fmtDateTime(x.read_at) : '—' }}</td>
                    <td v-if="post.important" class="tabular">{{ x.confirmed_at ? fmtDateTime(x.confirmed_at) : '—' }}</td>
                  </tr>
                  <tr v-if="!readRows.length"><td colspan="4" class="faint">Không có ai trong nhóm này.</td></tr>
                </tbody>
              </table>
            </div>
          </details>
        </section>

        <!-- Q&A answers summary + actions -->
        <section v-if="post.type === 'question'" class="npd-card">
          <div class="npd-card-head">
            <h4>Câu trả lời ({{ answers.length }})</h4>
            <div style="display: flex; gap: 6px; flex-wrap: wrap">
              <BaseButton v-if="post.perm?.to_kb" variant="secondary" size="sm" @click="toKb">Đúc kết thành Tri thức</BaseButton>
              <BaseButton v-if="post.perm?.accept" variant="ghost" size="sm" @click="toggleResolve">{{ post.resolved ? 'Mở lại' : 'Đã giải đáp' }}</BaseButton>
            </div>
          </div>
          <div v-if="!answers.length" class="faint">Chưa có câu trả lời nào. Gửi câu trả lời ở ô Trao đổi bên dưới.</div>
          <div v-for="ans in answers" :key="ans.id" :class="['npd-ans', { accepted: ans.accepted }]">
            <div class="npd-ans-head">
              <b>{{ ans.user_name }}</b>
              <StatusChip v-if="ans.accepted" tone="done">Được chấp nhận</StatusChip>
              <StatusChip v-if="ans.expert" tone="accent">Chuyên gia</StatusChip>
              <span class="faint" style="margin-left: auto">Điểm: <b class="tabular">{{ ans.score ?? 0 }}</b></span>
            </div>
            <div style="font-size: 13.5px; margin: 4px 0; white-space: pre-wrap">{{ ans.body }}</div>
            <ul v-if="ans.files?.length" class="npd-ans-files">
              <li v-for="fl in ans.files" :key="fl.id"><a :href="`/api/files/${fl.id}`"><AppIcon name="paperclip" :size="12" /> {{ fl.original_name }}</a> <span class="faint">{{ fmtSize(fl.size) }}</span></li>
            </ul>
            <div style="display: flex; gap: 6px">
              <BaseButton variant="ghost" size="sm" @click="voteAns(ans.id, ans.my_vote === 1 ? 0 : 1)">+1</BaseButton>
              <BaseButton variant="ghost" size="sm" @click="voteAns(ans.id, ans.my_vote === -1 ? 0 : -1)">-1</BaseButton>
              <BaseButton v-if="post.perm?.accept" variant="ghost" size="sm" @click="acceptAns(ans.accepted ? null : ans.id)">
                {{ ans.accepted ? 'Bỏ chấp nhận' : 'Chấp nhận' }}
              </BaseButton>
            </div>
          </div>
        </section>

        <!-- Action bar -->
        <div class="npd-acts">
          <BaseButton v-if="post.perm?.like !== false" :variant="post.liked ? 'primary' : 'secondary'" size="sm" @click="toggleLike">
            Thích ({{ post.like_count || 0 }})
          </BaseButton>
          <BaseButton v-if="post.like_count" variant="ghost" size="sm" @click="showLikes">Ai đã thích</BaseButton>
          <template v-if="social && post.status === 'published'">
            <BaseButton
              v-for="r in social.kinds"
              :key="r.kind"
              :variant="social.mine === r.kind ? 'primary' : 'ghost'"
              size="sm"
              :aria-pressed="social.mine === r.kind"
              :title="r.names.join(', ')"
              @click="react(r.kind)"
            >
              {{ r.count ? `${REACTIONS[r.kind]} ${r.count}` : REACTIONS[r.kind] }}
            </BaseButton>
          </template>
          <BaseButton v-if="social" variant="ghost" size="sm" :aria-pressed="social.muted" @click="toggleMute">{{ social.muted ? 'Bật thông báo bài này' : 'Tắt thông báo bài này' }}</BaseButton>
          <BaseButton v-if="post.perm?.viewers" variant="ghost" size="sm" @click="showViewers">Người đã xem</BaseButton>
          <template v-if="post.type === 'question' && post.perm?.star">
            <BaseButton :variant="post.starred ? 'primary' : 'secondary'" size="sm" :aria-pressed="!!post.starred" @click="toggleStar">{{ post.starred ? 'Bỏ sao' : 'Gắn sao' }} ({{ post.star_count || 0 }})</BaseButton>
            <BaseButton :variant="post.following ? 'primary' : 'secondary'" size="sm" :aria-pressed="!!post.following" @click="toggleFollow">{{ post.following ? 'Bỏ theo dõi' : 'Theo dõi' }}</BaseButton>
          </template>
          <BaseButton v-if="canPublishNow" variant="primary" size="sm" @click="setStatus('published')">Đăng ngay</BaseButton>
          <BaseButton v-if="canHide" variant="ghost" size="sm" @click="setStatus('hidden')">Ẩn bài</BaseButton>
          <BaseButton variant="secondary" size="sm" @click="toggleSave">{{ post.saved ? 'Bỏ lưu' : 'Lưu bài' }}</BaseButton>
          <BaseButton v-if="post.perm?.pin" variant="ghost" size="sm" @click="togglePin">{{ post.pinned ? 'Bỏ ghim' : 'Ghim' }}</BaseButton>
          <BaseButton variant="ghost" size="sm" @click="copyLink">Sao chép liên kết</BaseButton>
          <BaseButton v-if="post.perm?.edit" variant="secondary" size="sm" @click="$emit('edit', post)">Sửa</BaseButton>
          <BaseButton v-if="post.perm?.delete" variant="danger" size="sm" @click="delOpen = true">Xóa</BaseButton>
        </div>

        <CommentsPanel
          entity="news_post"
          :entity-id="post.id"
          :title="post.type === 'question' ? 'Trả lời câu hỏi' : 'Bình luận'"
          :can-comment="post.perm?.comment !== false"
          :replies-url="`/api/news/${post.id}/replies`"
          @posted="loadAnswers"
        />
      </div>
    </StateView>

    <NewsPeopleModal v-if="people" :title="people.title" :empty-text="people.emptyText" :loader="people.loader" @close="people = null" />
    <ConfirmModal :open="returnReviewOpen" title="Trả lại bài viết" reason-mode="required" reason-label="Ý kiến trả lại" ok-text="Trả lại" danger @close="returnReviewOpen = false" @confirm="doReturnReview" />
    <ConfirmModal :open="delOpen" title="Xóa bài viết" message="Bài viết sẽ được chuyển vào thùng rác 30 ngày." ok-text="Xóa" danger @close="delOpen = false" @confirm="doDelete" />
    <ConfirmModal :open="unvoteOpen" title="Rút lại bình chọn" message="Bạn muốn rút lại lựa chọn của mình?" ok-text="Rút lại" @close="unvoteOpen = false" @confirm="doUnvote" />
    <ConfirmModal :open="cancelEvOpen" title="Hủy sự kiện" reason-mode="required" reason-label="Lý do hủy" ok-text="Hủy sự kiện" danger @close="cancelEvOpen = false" @confirm="doCancelEvent" />
  </DetailDrawer>
</template>

<script setup>
import { onMounted, computed, reactive, ref, watch } from 'vue';
import { NDatePicker, NInput, NSelect } from 'naive-ui';
import { newsApi } from '@/api/news';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard, fmtDate, fmtDateTime, fmtSize, sanitizeHtml } from '@/utils/format';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import { useDirectoryStore } from '@/stores/directory';
import NewsPeopleModal from './NewsPeopleModal.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  postId: { type: [Number, String], default: null }
});
const emit = defineEmits(['close', 'changed', 'edit', 'open-kb']);
const toast = useToastStore();

const post = ref(null);
const social = ref(null);
const REACTIONS = { tim: 'Tâm đắc', vui: 'Vui', ngac_nhien: 'Ngạc nhiên', buon: 'Chia buồn', ung_ho: 'Ủng hộ' };
async function react(kind) {
  try { social.value = await newsApi.react(post.value.id, social.value.mine === kind ? null : kind); }
  catch (e) { toast.push(e.message, 'error'); }
}
async function toggleMute() {
  try {
    const r = await newsApi.mute(post.value.id, !social.value.muted);
    social.value = { ...social.value, muted: r.muted };
  } catch (e) { toast.push(e.message, 'error'); }
}
const answers = ref([]);
const loading = ref(false);
const errorMsg = ref('');
const selectedPollOpts = ref([]);
const returnReviewOpen = ref(false);
const delOpen = ref(false);
const unvoteOpen = ref(false);
const cancelEvOpen = ref(false);
const ideaForm = reactive({ status: 'reviewing', note: '', effect: '', applied_at: null });
const errorStatus = ref(0);
const reads = ref([]);
const readFilter = ref('all');
const reopenDeadline = ref(null);
const readFilterOpts = [
  { value: 'all', label: 'Tất cả' }, { value: 'read', label: 'Đã đọc' }, { value: 'unread', label: 'Chưa đọc' },
  { value: 'confirmed', label: 'Đã xác nhận' }, { value: 'unconfirmed', label: 'Chưa xác nhận' }
];
const TYPE_LABEL = { post: 'Tin tức', announcement: 'Thông báo', event: 'Sự kiện', poll: 'Bình chọn', question: 'Hỏi – đáp', idea: 'Sáng kiến' };
const TYPE_TAB = { post: 'Bảng tin', announcement: 'Thông báo', event: 'Sự kiện', poll: 'Bình chọn', question: 'Hỏi – đáp', idea: 'Sáng kiến' };
const EVENT_STATE = { upcoming: { label: 'Sắp diễn ra', tone: 'info' }, ongoing: { label: 'Đang diễn ra', tone: 'accent' }, ended: { label: 'Đã kết thúc', tone: 'todo' }, cancelled: { label: 'Đã hủy', tone: 'danger' } };
const remindLabel = (m) => (m >= 1440 && m % 1440 === 0 ? `${m / 1440} ngày` : m >= 60 && m % 60 === 0 ? `${m / 60} giờ` : `${m} phút`);
const dir = useDirectoryStore();
const people = ref(null);
const ideaOpts = [
  { value: 'new', label: 'Mới' },
  { value: 'reviewing', label: 'Đang xem xét' },
  { value: 'applied', label: 'Được áp dụng' },
  { value: 'rejected', label: 'Không áp dụng' }
];
const viewState = computed(() => (loading.value ? 'loading' : errorStatus.value === 403 ? 'forbidden' : errorStatus.value === 404 ? 'not-found' : errorMsg.value ? 'error' : 'ready'));
const stateTitle = computed(() => ({ forbidden: 'Bạn không được xem bài viết này', 'not-found': 'Không tìm thấy bài viết' }[viewState.value] || ''));
const images = computed(() => (post.value?.files || []).filter((x) => String(x.mime || '').startsWith('image/')));
const audienceText = computed(() => {
  const p = post.value;
  if (p.channel_id) return `Thành viên kênh ${p.channel_name || ''}`.trim();
  if (p.audience !== 'depts') return 'Toàn cơ quan';
  return [...(p.dept_names || []), ...(p.user_names || []), ...(p.role_names || [])].join(', ') || 'Theo danh sách chọn';
});
const reviewTitle = computed(() => (post.value.status === 'review' ? 'Bài viết đang chờ kiểm duyệt.' : post.value.review_status === 'returned' ? 'Bài viết bị trả lại.' : 'Bài viết đã được duyệt.'));
const pctOf = (n) => (post.value?.read_stats?.total ? Math.round(((n || 0) * 100) / post.value.read_stats.total) : 0);
const readRows = computed(() => reads.value.filter((x) => ({ all: true, read: !!x.read_at, unread: !x.read_at, confirmed: !!x.confirmed_at, unconfirmed: !x.confirmed_at })[readFilter.value]));
const pollFull = computed(() => { const p = post.value?.poll; return Boolean(p?.multi && p.max_choices && selectedPollOpts.value.length >= p.max_choices); });
const pollRules = computed(() => {
  const p = post.value?.poll;
  if (!p) return '';
  return [
    p.multi ? (p.max_choices ? `Chọn tối đa ${p.max_choices}` : 'Chọn nhiều') : 'Chọn một',
    p.anonymous ? 'Ẩn danh' : 'Công khai người chọn',
    p.allow_change ? 'Được đổi lựa chọn' : 'Không đổi được sau khi gửi',
    p.open && p.deadline ? `Hạn ${fmtDateTime(p.deadline)}` : ''
  ].filter(Boolean).join(' · ');
});
// Tô @tên-đăng-nhập và biến địa chỉ web thành liên kết; chỉ đụng phần chữ, không đụng thẻ, không lồng trong thẻ <a>.
function enrich(html) {
  let inLink = 0;
  return sanitizeHtml(html || '').split(/(<[^>]+>)/).map((part) => {
    if (part.startsWith('<')) {
      if (/^<a[\s>]/i.test(part)) inLink += 1; else if (/^<\/a>/i.test(part)) inLink -= 1;
      return part;
    }
    const text = inLink ? part : part.replace(/https?:\/\/[^\s<"']+[^\s<"'.,;:!?)]/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
    return text.replace(/(^|[\s(])@([A-Za-z0-9_.-]*[A-Za-z0-9_])/g, '$1<span class="npd-mention">@$2</span>');
  }).join('');
}
async function loadReads() {
  try { reads.value = (await newsApi.reads(post.value.id)).items || []; } catch (e) { toast.push(e.message, 'error'); }
}
async function reopenPoll() {
  try { await newsApi.pollReopen(post.value.id, reopenDeadline.value); reopenDeadline.value = null; toast.push('Đã mở lại bình chọn.', 'success'); await load(); emit('changed'); }
  catch (e) { toast.push(e.message, 'error'); }
}
const ideaLabel = (k) => ideaOpts.find((o) => o.value === k)?.label || 'Mới';
const ideaSteps = computed(() => {
  const st = post.value?.idea_status || 'new';
  const at = st === 'new' ? 0 : st === 'reviewing' ? 1 : 2;
  return ['Gửi sáng kiến', 'Đang xem xét', st === 'rejected' ? 'Không áp dụng' : 'Được áp dụng']
    .map((label, i) => ({ label, done: i <= at, current: i === at }));
});
const canPublishNow = computed(() => post.value?.perm?.edit && post.value.status !== 'review' && (['draft', 'hidden'].includes(post.value.status) || post.value.scheduled));
const canHide = computed(() => post.value?.perm?.edit && post.value.status === 'published' && !post.value.scheduled);

const person = (x, info) => ({ id: x.user_id, name: x.full_name, dept: x.department_name, info });
function showLikes() {
  const id = post.value.id;
  people.value = { title: 'Người đã thích', emptyText: 'Chưa có lượt thích', loader: async () => [{ label: '', people: (await newsApi.likes(id)).map((x) => person(x, fmtDateTime(x.created_at))) }] };
}
function showViewers() {
  const id = post.value.id;
  people.value = {
    title: 'Người đã xem', emptyText: 'Chưa có người xem',
    loader: async () => {
      const r = await newsApi.viewers(id);
      return [{ label: 'Đã xem', people: (r.items || []).map((x) => person(x, `Lần đầu ${fmtDateTime(x.first_at)} · gần nhất ${fmtDateTime(x.last_at)} · ${x.view_count} lần`)) }];
    }
  };
}
function showAttendees() {
  const id = post.value.id;
  people.value = {
    title: 'Danh sách đăng ký', emptyText: 'Chưa có ai đăng ký',
    loader: async () => {
      const items = (await newsApi.attendees(id)).items || [];
      return [['going', 'Tham gia'], ['maybe', 'Có thể'], ['not_going', 'Không tham gia']].map(([k, label]) => ({
        label,
        people: items.filter((x) => x.status === k).map((x) => person(x, [fmtDateTime(x.updated_at), x.note].filter(Boolean).join(' · ')))
      }));
    }
  };
}
async function toggleStar() { try { await newsApi.star(post.value.id, !post.value.starred); await load(); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
async function toggleFollow() { try { await newsApi.follow(post.value.id, !post.value.following); await load(); } catch (e) { toast.push(e.message, 'error'); } }
async function setStatus(status) {
  try {
    const r = await newsApi.setStatus(post.value.id, status);
    toast.push(r?.status === 'review' ? 'Đã gửi duyệt.' : status === 'published' ? 'Đã đăng bài.' : 'Đã ẩn bài.', 'success');
    await load(); emit('changed');
  } catch (e) { toast.push(e.message, 'error'); }
}

async function load() {
  if (!props.postId) return;
  dir.load();
  people.value = null;
  loading.value = true; errorMsg.value = ''; errorStatus.value = 0; reads.value = []; readFilter.value = 'all';
  try {
    post.value = await newsApi.detail(props.postId);
    social.value = null;
    newsApi.reactions(props.postId).then((r) => { social.value = r; }).catch(() => {});
    if (post.value?.poll) {
      selectedPollOpts.value = (post.value.poll.options || []).filter((o) => o.mine).map((o) => o.id);
    }
    if (post.value?.type === 'idea') {
      Object.assign(ideaForm, { status: post.value.idea_status || 'reviewing', note: post.value.idea_note || '', effect: post.value.idea_effect || '', applied_at: post.value.applied_at ? String(post.value.applied_at).slice(0, 10) : null });
    }
    if (post.value?.type === 'question') await loadAnswers();
  } catch (e) { post.value = null; errorStatus.value = e.status || 0; errorMsg.value = e.message || 'Không tải được bài viết.'; }
  finally { loading.value = false; }
}
async function loadAnswers() {
  if (post.value?.type !== 'question') return;
  try { const r = await newsApi.answers(post.value.id); answers.value = Array.isArray(r) ? r : (r?.items || []); } catch { answers.value = []; }
}
async function toggleLike() {
  try {
    if (post.value.liked) await newsApi.unlike(post.value.id);
    else await newsApi.like(post.value.id);
    await load(); emit('changed');
  } catch (e) { toast.push(e.message, 'error'); }
}
async function toggleSave() { try { await newsApi.save(post.value.id, !post.value.saved); post.value.saved = !post.value.saved; } catch (e) { toast.push(e.message, 'error'); } }
async function togglePin() { try { await newsApi.pin(post.value.id, !post.value.pinned); await load(); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
async function doConfirm() { try { await newsApi.confirm(post.value.id); toast.push('Đã xác nhận đã đọc.', 'success'); await load(); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
async function doRemind() { try { const r = await newsApi.remind(post.value.id); toast.push(`Đã nhắc ${r?.count || 0} người chưa đọc.`, 'success'); } catch (e) { toast.push(e.message, 'error'); } }
async function approveReview() { try { await newsApi.reviewPost(post.value.id, 'approve', ''); toast.push('Đã duyệt bài.', 'success'); await load(); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
async function doReturnReview(note) { try { await newsApi.reviewPost(post.value.id, 'return', note); returnReviewOpen.value = false; toast.push('Đã trả lại bài viết.', 'success'); await load(); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
async function doDelete() { try { await newsApi.remove(post.value.id); delOpen.value = false; toast.push('Đã chuyển bài vào thùng rác.', 'success'); emit('close'); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }

function togglePollOpt(oid) {
  if (!post.value?.poll?.multi) { selectedPollOpts.value = [oid]; return; }
  const set = new Set(selectedPollOpts.value);
  if (set.has(oid)) set.delete(oid); else if (!pollFull.value) set.add(oid);
  selectedPollOpts.value = Array.from(set);
}
async function submitVote() { try { await newsApi.pollVote(post.value.id, selectedPollOpts.value); toast.push('Đã bình chọn.', 'success'); await load(); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
async function doUnvote() { try { await newsApi.pollUnvote(post.value.id); unvoteOpen.value = false; await load(); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
async function closePoll() { try { await newsApi.pollClose(post.value.id); await load(); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
async function exportPoll() { try { await newsApi.pollExport(post.value.id); } catch (e) { toast.push(e.message, 'error'); } }
async function doRsvp(status) { try { await newsApi.rsvp(post.value.id, status); await load(); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
async function doCancelEvent(reason) { try { await newsApi.eventCancel(post.value.id, reason); cancelEvOpen.value = false; await load(); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
async function exportAttendees() { try { await newsApi.attendeesExport(post.value.id); } catch (e) { toast.push(e.message, 'error'); } }
async function voteAns(aid, val) { try { await newsApi.voteAnswer(post.value.id, aid, val); loadAnswers(); } catch (e) { toast.push(e.message, 'error'); } }
async function acceptAns(cid) { try { await newsApi.accept(post.value.id, cid); await load(); } catch (e) { toast.push(e.message, 'error'); } }
async function toggleResolve() { try { await newsApi.resolve(post.value.id, !post.value.resolved); await load(); } catch (e) { toast.push(e.message, 'error'); } }
async function toKb() { try { const r = await newsApi.toKb(post.value.id); toast.push('Đã đúc kết thành bài tri thức nháp.', 'success'); if (r?.id) emit('open-kb', r.id); } catch (e) { toast.push(e.message, 'error'); } }
async function saveIdeaStatus() { try { await newsApi.ideaStatus(post.value.id, { ...ideaForm }); toast.push('Đã cập nhật trạng thái sáng kiến.', 'success'); await load(); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
async function copyLink() {
  const url = `${window.location.origin}/ui/news?post=${post.value.id}`;
  const ok = await copyToClipboard(url);
  toast.push(ok ? 'Đã sao chép liên kết bài viết.' : 'Không sao chép được.', ok ? 'success' : 'error');
}

watch(() => [props.open, props.postId], ([o]) => { if (o) load(); });
// Mở thẳng bằng liên kết ?post= thì ngăn đã mở sẵn lúc gắn vào trang, `watch` ở trên không chạy.
onMounted(() => { if (props.open) load(); });
</script>

<style scoped>
.npd-stack { display: flex; flex-direction: column; gap: 12px; }
.npd-badges { display: flex; gap: 6px; flex-wrap: wrap; }
.npd-topic { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 13px; }
.npd-voters { font-size: 12.5px; margin-top: 3px; overflow-wrap: anywhere; }
.npd-voters summary { cursor: pointer; color: var(--accent-strong); }
.npd-steps { display: flex; flex-wrap: wrap; gap: 6px; list-style: none; margin: 8px 0; padding: 0; }
.npd-steps li { padding: 3px 10px; border-radius: var(--r-pill); border: 1px solid var(--border); font-size: 12px; color: var(--ink-soft); }
.npd-steps li.on { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); font-weight: 600; }
.npd-dl { display: grid; grid-template-columns: minmax(90px, 30%) 1fr; gap: 3px 10px; margin: 0 0 6px; font-size: 13px; }
.npd-dl dt { color: var(--ink-soft); }
.npd-dl dd { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.npd-warn { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 12px; border-radius: var(--r-sm); background: var(--warn-soft); border: 1px solid var(--warn-border); color: var(--warn); font-size: 13px; }
.npd-confirm { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 10px 12px; border-radius: var(--r-sm); background: var(--danger-soft); border: 1px solid var(--danger-border); font-size: 13px; }
.npd-crumb { display: flex; flex-wrap: wrap; gap: 6px; font-size: 12.5px; color: var(--ink-soft); }
.npd-crumb-btn { border: none; background: none; padding: 0; color: var(--accent-strong); font: inherit; cursor: pointer; }
.npd-ok { padding: 10px 12px; border-radius: var(--r-sm); background: var(--ok-soft); border: 1px solid var(--ok-border); font-size: 13px; }
.npd-body :deep(.npd-mention) { color: var(--accent-strong); font-weight: 600; }
.npd-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 8px; }
.npd-grid img { width: 100%; height: 110px; object-fit: cover; border-radius: var(--r-sm); border: 1px solid var(--border); }
.npd-rules { margin: 0 0 8px; font-size: 12.5px; }
.npd-reopen { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
.npd-bar-lbl { min-width: 88px; font-size: 12px; }
.npd-table { overflow-x: auto; }
.npd-table table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.npd-table th, .npd-table td { text-align: left; padding: 4px 8px 4px 0; border-bottom: 1px solid var(--border); }
.npd-ans-files { list-style: none; margin: 0 0 6px; padding: 0; font-size: 12.5px; }
.npd-body { font-size: 14px; line-height: 1.65; color: var(--ink); word-break: break-word; }
.npd-card { background: var(--surface-2); border: 1px solid var(--border); border-radius: var(--r); padding: 12px 14px; }
.npd-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
.npd-card-head h4 { margin: 0; font-size: 13.5px; }
.npd-poll-opt { margin-bottom: 8px; }
.npd-poll-lbl { display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer; }
.npd-bar-wrap { display: flex; align-items: center; gap: 8px; margin-top: 3px; }
.npd-bar { flex: 1; height: 7px; border-radius: 7px; background: var(--surface-3); overflow: hidden; }
.npd-bar-fill { height: 100%; background: var(--accent); }
.npd-ans { padding: 8px 10px; border-radius: var(--r-sm); background: var(--surface); border: 1px solid var(--border); margin-top: 8px; }
.npd-ans.accepted { border-color: var(--ok-border); background: var(--ok-soft); }
.npd-ans-head { display: flex; align-items: center; gap: 6px; font-size: 12.5px; }
.npd-acts { display: flex; flex-wrap: wrap; gap: 6px; padding-top: 6px; border-top: 1px solid var(--border); }
</style>
