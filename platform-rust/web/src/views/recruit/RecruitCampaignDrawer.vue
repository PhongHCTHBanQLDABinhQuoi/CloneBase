<template>
  <DetailDrawer :open="rc.ui.campaignDrawer" :title="c?.title || 'Chi tiết đợt tuyển dụng'" :width="700" @close="rc.ui.campaignDrawer = false">
    <template #header>
      <div>
        <h3 style="font-size: 17px; font-weight: 700; margin: 0">{{ c?.title || 'Chi tiết đợt tuyển dụng' }}</h3>
        <div v-if="c" class="rc-chips" style="margin-top: 6px">
          <span class="faint">{{ c.code || '—' }} · {{ c.method_label || rc.labels.methods[c.method] }}</span>
          <StatusChip :tone="CAMPAIGN_TONE[c.status] || 'todo'">{{ c.status_label || rc.labels.status[c.status] }}</StatusChip>
          <StatusChip v-if="c.my_role" tone="accent">{{ rc.labels.roles[c.my_role] || 'Hội đồng' }}</StatusChip>
        </div>
      </div>
    </template>

    <SkeletonBlock v-if="rc.ctxLoading && !c" :count="5" :height="48" />
    <div v-else-if="rc.ctxError && !c" class="error-banner" role="alert">
      <span><strong>Không tải được đợt tuyển dụng:</strong> {{ rc.ctxError }}</span>
      <BaseButton variant="secondary" size="sm" @click="rc.loadCtx()">Thử lại</BaseButton>
    </div>

    <div v-else-if="c">
      <div v-if="c.warnings?.length && !locked" class="rc-warn-banner" role="status">
        <strong>Cần hoàn thiện:</strong>
        <ul>
          <li v-for="(w, i) in c.warnings" :key="i">{{ w }}</li>
        </ul>
      </div>

      <SubNav :model-value="section" :tabs="sections" aria-label="Phần của đợt tuyển dụng" @update:model-value="goSection" />

      <section v-if="section === 'info' && c.approval?.pending" class="rc-sec" aria-label="Chờ phê duyệt">
        <div class="rc-round">
          <div class="rc-round-head"><div class="rc-round-name">Đề xuất trúng tuyển – chờ giám đốc phê duyệt</div></div>
          <div v-if="c.approval.can_approve" class="rc-list">
            <div v-for="x in c.approval.proposed" :key="x.id" class="rc-item">
              <div class="rc-item-main" style="padding: 8px 0">
                <span class="rc-item-title">{{ x.full_name }}</span>
                <span class="faint" style="display: block">{{ x.position_name || '—' }}<template v-if="x.total_score !== null && x.total_score !== undefined"> · {{ x.total_score }} điểm</template></span>
              </div>
            </div>
            <div v-if="!c.approval.proposed.length" class="rc-muted-note">Không có người đủ điều kiện trúng tuyển.</div>
          </div>
        </div>
      </section>
      <template v-if="section === 'info'">
      <div class="rc-kv-list">
        <div class="rc-kv"><span class="rc-kv-k">Năm</span><span class="rc-kv-v tabular">{{ c.year }}</span></div>
        <div v-if="c.plan_title" class="rc-kv"><span class="rc-kv-k">Theo kế hoạch</span><span class="rc-kv-v">{{ c.plan_title }}</span></div>
        <div v-if="c.notice_date" class="rc-kv"><span class="rc-kv-k">Ngày thông báo</span><span class="rc-kv-v tabular">{{ fmtDate(c.notice_date) }}</span></div>
        <div class="rc-kv"><span class="rc-kv-k">Nhận hồ sơ</span><span class="rc-kv-v tabular">{{ applySpan(c) || 'Chưa đặt thời hạn' }}</span></div>
        <div v-if="c.apply_place" class="rc-kv"><span class="rc-kv-k">Nơi nhận hồ sơ</span><span class="rc-kv-v">{{ c.apply_place }}</span></div>
        <div v-if="c.contact" class="rc-kv"><span class="rc-kv-k">Liên hệ</span><span class="rc-kv-v">{{ c.contact }}</span></div>
        <div v-if="c.conditions" class="rc-kv"><span class="rc-kv-k">Điều kiện, tiêu chuẩn</span><span class="rc-kv-v">{{ c.conditions }}</span></div>
        <div v-if="c.description" class="rc-kv"><span class="rc-kv-k">Mô tả, ghi chú</span><span class="rc-kv-v">{{ c.description }}</span></div>
        <div v-if="c.result_decision_no" class="rc-kv"><span class="rc-kv-k">Số QĐ công nhận kết quả</span><span class="rc-kv-v">{{ c.result_decision_no }}</span></div>
        <div v-if="c.cancel_reason" class="rc-kv"><span class="rc-kv-k">Lý do hủy</span><span class="rc-kv-v">{{ c.cancel_reason }}</span></div>
        <div v-if="c.created_by_name" class="rc-kv"><span class="rc-kv-k">Người lập</span><span class="rc-kv-v">{{ c.created_by_name }} · <span class="mono">{{ fmtDateTime(c.created_at) }}</span></span></div>
        <div v-if="c.finalized_at" class="rc-kv"><span class="rc-kv-k">Xác định kết quả</span><span class="rc-kv-v">{{ c.finalized_by_name || '—' }} · <span class="mono">{{ fmtDateTime(c.finalized_at) }}</span></span></div>
        <div v-if="c.announced_at" class="rc-kv"><span class="rc-kv-k">Thông báo kết quả</span><span class="rc-kv-v">{{ c.announced_by_name || '—' }} · <span class="mono">{{ fmtDateTime(c.announced_at) }}</span></span></div>
        <div v-if="c.legal_basis" class="rc-kv"><span class="rc-kv-k">Căn cứ pháp lý</span><span class="rc-kv-v faint">{{ c.legal_basis }}</span></div>
      <div v-if="c.council?.length" class="rc-kv">
        <span class="rc-kv-k">Hội đồng</span>
        <span class="rc-kv-v">{{ c.council.map((m) => `${m.full_name} (${rc.labels.roles[m.role] || m.role})`).join('; ') }}</span>
      </div>
      </div>

      <!-- Vị trí, chỉ tiêu -->
      <section class="rc-sec" aria-label="Vị trí và chỉ tiêu">
        <div class="rc-sec-head">
          <span class="rc-sec-kicker">Vị trí, chỉ tiêu ({{ c.positions?.length || 0 }})</span>
          <div class="rc-sec-actions">
            <BaseButton v-if="canConfig" variant="secondary" size="sm" @click="openPosition(null)">
              <AppIcon name="plus" :size="14" />
              <span>Thêm vị trí</span>
            </BaseButton>
          </div>
        </div>
        <div v-if="c.positions?.length" class="rc-list">
          <div v-for="p in c.positions" :key="p.id" class="rc-item">
            <div class="rc-item-main">
              <div class="rc-item-title">{{ p.position_name }}</div>
              <div class="faint">
                <template v-if="p.department_name">{{ p.department_name }} · </template>Chỉ tiêu {{ p.quota }} · {{ p.candidate_count ?? 0 }} hồ sơ
                <template v-if="p.requirements"> · {{ p.requirements }}</template>
              </div>
            </div>
            <div v-if="canConfig" class="rc-item-side">
              <BaseButton variant="ghost" size="sm" @click="openPosition(p)">Sửa</BaseButton>
              <BaseButton v-if="!p.candidate_count" variant="ghost" size="sm" :loading="busy === `pos-${p.id}`" @click="removePosition(p)">Xóa</BaseButton>
            </div>
          </div>
        </div>
        <div v-else class="rc-muted-note">Đợt chưa có vị trí tuyển dụng. Cần ít nhất một vị trí để mở nhận hồ sơ.</div>
      </section>

      <!-- Nhật ký -->
      <section class="rc-sec" aria-label="Văn bản của đợt">
        <AttachmentsPanel
          entity="rc_campaign"
          :entity-id="c.id"
          :can-upload="!!rc.perms.admin"
          title="Văn bản của đợt (thông báo, quyết định, biên bản)"
          empty-text="Chưa có văn bản đính kèm cho đợt tuyển dụng này."
        />
      </section>

      <section v-if="c.history?.length" class="rc-sec" aria-label="Nhật ký đợt">
        <div class="rc-sec-head"><span class="rc-sec-kicker">Nhật ký đợt</span></div>
        <div class="rc-hist">
          <div v-for="h in c.history" :key="h.id" class="rc-hist-row">
            <span class="rc-hist-dot" aria-hidden="true"></span>
            <div class="rc-hist-actor">
              <b>{{ h.user_name || 'Hệ thống' }}</b>
              <span class="mono">{{ fmtDateTime(h.created_at) }}</span>
            </div>
            <div class="rc-hist-note">{{ h.text }}</div>
          </div>
        </div>
      </section>

      </template>
      <template v-if="section === 'setup'">
      <!-- Hội đồng -->
      <section class="rc-sec" aria-label="Hội đồng tuyển dụng">
        <div class="rc-sec-head">
          <span class="rc-sec-kicker">Hội đồng tuyển dụng ({{ c.council?.length || 0 }})</span>
          <div class="rc-sec-actions">
            <BaseButton v-if="canConfig" variant="secondary" size="sm" @click="rc.ui.councilForm = true">
              <AppIcon name="users" :size="14" />
              <span>Cập nhật hội đồng</span>
            </BaseButton>
          </div>
        </div>
        <div v-if="c.council?.length" class="rc-list">
          <div v-for="m in c.council" :key="m.user_id" class="rc-item">
            <div class="rc-item-main">
              <div class="rc-item-title">{{ m.full_name }}</div>
              <div class="faint">{{ [m.title, m.department_name].filter(Boolean).join(' · ') || '—' }}</div>
            </div>
            <StatusChip :tone="m.role === 'chair' ? 'accent' : 'todo'">{{ rc.labels.roles[m.role] || m.role }}</StatusChip>
          </div>
        </div>
        <div v-else class="rc-muted-note">Chưa phân công hội đồng.</div>
      </section>

      <section class="rc-sec" aria-label="Vòng xét chọn và tiêu chí">
        <div class="rc-sec-head">
          <span class="rc-sec-kicker">Vòng xét chọn ({{ c.rounds?.length || 0 }})</span>
          <div class="rc-sec-actions">
            <BaseButton v-if="canConfig" variant="secondary" size="sm" @click="roundsOpen = true">Vòng, tiêu chí</BaseButton>
          </div>
        </div>
        <div v-if="!c.rounds?.length" class="rc-muted-note">Đợt chưa cấu hình vòng xét chọn.</div>
        <div v-for="r in c.rounds || []" :key="r.id" class="rc-round">
          <div class="rc-round-name">{{ r.seq }}. {{ r.name }}</div>
          <div class="faint">
            {{ rc.meta?.round_kinds?.[r.kind] || r.kind }} · {{ rc.labels.scoring[r.scoring] || r.scoring }}
            <template v-if="r.scoring !== 'pass_fail'"> · đạt từ {{ fmtNum(r.pass_score) }}/{{ fmtNum(r.max_score) }}</template>
            <template v-if="r.is_final"> · vòng tính kết quả</template>
          </div>
          <div v-if="r.description" class="rc-hint">{{ r.description }}</div>
          <div v-if="r.scoring === 'sheet' && r.criteria?.length" style="overflow-x: auto; margin-top: 6px">
            <table class="rc-crit-table">
              <thead><tr><th>Tiêu chí chấm</th><th style="text-align: right">Điểm tối đa</th><th>Hướng dẫn</th></tr></thead>
              <tbody>
                <tr v-for="k in r.criteria" :key="k.id">
                  <td>{{ k.name }}</td>
                  <td class="tabular" style="text-align: right">{{ fmtNum(k.max_score) }}</td>
                  <td class="faint">{{ k.description || '—' }}</td>
                </tr>
              </tbody>
              <tfoot><tr><td><b>Cộng</b></td><td class="tabular" style="text-align: right"><b>{{ fmtNum(sumCriteria(r)) }}</b></td><td /></tr></tfoot>
            </table>
          </div>
        </div>
        <p class="rc-hint">Trúng tuyển: điểm vòng tính kết quả đạt mức của vòng; tổng điểm = điểm vòng đó + điểm ưu tiên (nếu áp dụng); xếp hạng theo chỉ tiêu từng vị trí.</p>
      </section>
      </template>
      <!-- Ứng viên / Chấm điểm: cùng danh sách theo vòng; nút thao tác vòng chỉ ở thẻ Chấm điểm -->
      <section v-if="section === 'candidates' || section === 'scores'" class="rc-sec" aria-label="Ứng viên theo vòng">
        <div class="rc-sec-head">
          <span class="rc-sec-kicker">{{ section === 'scores' ? 'Chấm điểm theo vòng' : 'Ứng viên theo vòng' }}<template v-if="rc.cands"> ({{ items.length }} hồ sơ)</template></span>
          <div v-if="section === 'candidates'" class="rc-sec-actions">
            <a v-if="canAddCandidate" class="rc-link" style="font-size: 12.5px" :href="`/api/recruit/campaigns/${c.id}/import-template`" target="_blank" rel="noopener">Tệp mẫu nhập (CSV)</a>
            <BaseButton v-if="canAddCandidate" variant="secondary" size="sm" @click="importOpen = true">Nhập từ tệp</BaseButton>
            <BaseButton v-if="canAddCandidate" variant="secondary" size="sm" @click="openCandidateForm">
              <AppIcon name="plus" :size="14" />
              <span>Thêm ứng viên</span>
            </BaseButton>
          </div>
        </div>

        <div v-if="section === 'candidates' && !a.manageCandidates" class="info-banner" role="status" style="margin-bottom: 10px">
          <AppIcon name="shield" :size="16" />
          <span>Bạn xem hồ sơ với vai trò thành viên hội đồng; thông tin liên hệ cá nhân được ẩn.</span>
        </div>
        <div v-if="rc.candsDenied" class="info-banner" role="status" style="margin-bottom: 10px">
          <AppIcon name="shield" :size="16" />
          <span>{{ rc.candsDenied }}</span>
        </div>

        <div v-if="!roundsView.length" class="rc-muted-note">Đợt chưa cấu hình vòng xét chọn.</div>
        <div v-for="r in roundsView" :key="r.id" class="rc-round">
          <div class="rc-round-head">
            <div style="min-width: 0; flex: 1 1 240px">
              <div class="rc-round-name">{{ r.name }}</div>
              <div class="faint">
                {{ rc.labels.scoring[r.scoring] || r.scoring }}
                <template v-if="r.scoring !== 'pass_fail'"> · đạt từ {{ fmtNum(r.pass_score) }}/{{ fmtNum(r.max_score) }}</template>
                <template v-if="r.is_final"> · vòng tính kết quả</template>
                <template v-if="rc.cands"> · {{ r.active.length }} ứng viên đang ở vòng</template>
              </div>
            </div>
            <div v-if="section === 'scores'" class="rc-sec-actions">
              <BaseButton v-if="r.scoring === 'sheet' && a.allSheets" variant="ghost" size="sm" @click="openSheets('sheets', r)">Phiếu chấm</BaseButton>
              <BaseButton v-if="r.scoring === 'sheet' && a.secretary && stage && r.active.length" variant="ghost" size="sm" :loading="busy === `agg-${r.id}`" @click="aggregate(r)">
                Tổng hợp điểm
              </BaseButton>
              <BaseButton v-if="a.manageCandidates && stage && r.active.length" variant="secondary" size="sm" :loading="busy === `adv-${r.id}`" @click="advance(r)">
                Chốt vòng
              </BaseButton>
            </div>
          </div>
          <div v-if="r.active.length" class="rc-list">
            <div v-for="x in r.active" :key="x.id" class="rc-item">
              <button type="button" class="rc-item-btn rc-item-main" @click="rc.openCandidate(x.id)">
                <span class="rc-item-title">{{ x.full_name }}</span>
                <span class="faint" style="display: block">{{ x.position_name || '—' }}</span>
              </button>
              <div class="rc-item-side">
                <span v-if="r.scoring === 'sheet' && sheetCount(x, r)" class="faint tabular">{{ sheetCount(x, r) }} phiếu đã nộp</span>
                <StatusChip :tone="resultOf(x, r)[1]">{{ resultOf(x, r)[0] }}</StatusChip>
                <BaseButton v-if="canScore(x, r)" variant="secondary" size="sm" @click="rc.openSheet(x.id, r.id)">
                  <AppIcon name="pen" :size="14" />
                  <span>{{ mySheet(x, r) ? 'Chấm tiếp' : 'Chấm' }}</span>
                </BaseButton>
              </div>
            </div>
          </div>
          <div v-else-if="rc.cands" class="rc-muted-note">Không có ứng viên đang ở vòng này.</div>
        </div>

        <template v-if="section === 'candidates' && rejected.length">
          <div class="rc-sec-kicker" style="margin: 14px 0 8px">Bị loại ({{ rejected.length }})</div>
          <div class="rc-list">
            <div v-for="x in rejected" :key="x.id" class="rc-item">
              <button type="button" class="rc-item-btn rc-item-main" @click="rc.openCandidate(x.id)">
                <span class="rc-item-title">{{ x.full_name }}</span>
                <span class="faint" style="display: block">{{ x.position_name || '—' }}<template v-if="x.reject_reason"> · {{ x.reject_reason }}</template></span>
              </button>
              <StatusChip tone="danger">Bị loại ở vòng {{ x.rejected_round ?? x.round_seq }}</StatusChip>
            </div>
          </div>
        </template>

      </section>
      <template v-if="section === 'schedule'">
      <!-- Lịch -->
      <section v-if="a.candidates" class="rc-sec" aria-label="Lịch kiểm tra, phỏng vấn">
        <div class="rc-sec-head">
          <span class="rc-sec-kicker">Lịch kiểm tra, phỏng vấn ({{ rc.schedules.length }})</span>
          <div class="rc-sec-actions">
            <BaseButton v-if="a.secretary && !locked" variant="secondary" size="sm" @click="rc.ui.scheduleForm = true">
              <AppIcon name="calendar" :size="14" />
              <span>Lập lịch</span>
            </BaseButton>
          </div>
        </div>
        <div v-if="rc.schedules.length" class="rc-list">
          <div v-for="s in rc.schedules" :key="s.id" class="rc-item">
            <div class="rc-item-main">
              <div class="rc-item-title">{{ s.title }}</div>
              <div class="faint">
                <span class="tabular">{{ scheduleSpan(s) }}</span>
                <template v-if="s.location"> · {{ s.location }}</template>
                · {{ s.candidates?.length || 0 }} ứng viên · {{ s.graders?.length || 0 }} người chấm
              </div>
            </div>
          </div>
        </div>
        <div v-else class="rc-muted-note">Chưa có lịch nào.</div>
      </section>

      </template>
      <section v-if="section === 'result'" class="rc-sec" aria-label="Kết quả xét chọn">
        <div class="rc-sec-head">
          <span class="rc-sec-kicker">Kết quả xét chọn</span>
          <div class="rc-sec-actions">
            <BaseButton variant="secondary" size="sm" @click="openSheets('result', null)">Bảng kết quả</BaseButton>
            <BaseButton v-if="a.allSheets" variant="secondary" size="sm" @click="printOpen = true">
              <AppIcon name="printer" :size="14" />
              <span>In biên bản</span>
            </BaseButton>
          </div>
        </div>
        <div v-if="!ranked.length" class="rc-muted-note">Chưa xác định kết quả trúng tuyển.</div>
        <template v-if="ranked.length">
          <div class="rc-list">
            <div v-for="x in ranked" :key="x.id" class="rc-item">
              <button type="button" class="rc-item-btn rc-item-main" @click="rc.openCandidate(x.id)">
                <span class="rc-item-title">{{ x.rank_no ? `${x.rank_no}. ` : '' }}{{ x.full_name }}</span>
                <span class="faint" style="display: block">
                  {{ x.position_name || '—' }}
                  <template v-if="x.total_score !== null && x.total_score !== undefined"> · Tổng điểm {{ fmtNum(x.total_score) }}<template v-if="x.priority_points"> (ưu tiên +{{ fmtNum(x.priority_points) }})</template></template>
                </span>
              </button>
              <StatusChip :tone="candidateState(x)[1]">{{ candidateState(x)[0] }}</StatusChip>
            </div>
          </div>
        </template>
      </section>
    </div>

    <template #footer>
      <template v-if="c">
        <BaseButton v-if="primary" size="sm" :loading="busy === primary.key" @click="handle(primary.key)">
          <AppIcon v-if="primary.icon" :name="primary.icon" :size="15" />
          <span>{{ primary.label }}</span>
        </BaseButton>
        <NDropdown v-if="more.length" trigger="click" :options="more" @select="handle">
          <span>
            <BaseButton variant="secondary" size="sm" :loading="!!busy && more.some((o) => o.key === busy)">
              <AppIcon name="sliders" :size="15" />
              <span>Thao tác khác</span>
            </BaseButton>
          </span>
        </NDropdown>
        <span v-if="!primary && !more.length" class="faint">{{ locked ? 'Đợt đã khóa, chỉ xem' : 'Chỉ xem theo phạm vi quyền' }}</span>
      </template>
    </template>
  </DetailDrawer>

  <RecruitRoundsModal :open="roundsOpen" @close="roundsOpen = false" />
  <RecruitImportModal :open="importOpen" @close="importOpen = false" />
  <RecruitSheetsModal :mode="sheets.mode" :round="sheets.round" @close="sheets.mode = ''" />
  <RecruitResultPrint :open="printOpen" :campaign-id="c?.id" @close="printOpen = false" />

  <!-- Thông báo kết quả -->
  <BaseModal :open="announceOpen" title="Thông báo kết quả tuyển dụng" width="500px" @close="announceOpen = false">
    <form id="rc-announce-form" @submit.prevent="submitAnnounce">
      <div v-if="announceError" class="rc-form-error" role="alert">{{ announceError }}</div>
      <p class="rc-hint" style="margin: 0 0 12px; font-size: 13px">
        Sau khi thông báo, đợt chuyển sang “Đã thông báo kết quả” và bị khóa: không sửa hồ sơ, không xác định lại kết quả được nữa.
      </p>
      <div class="field-group">
        <label for="rc-an-no">Số quyết định công nhận kết quả</label>
        <NInput v-model:value="announceForm.result_decision_no" maxlength="100" placeholder="" :input-props="{ id: 'rc-an-no' }" />
      </div>
      <NCheckbox v-model:checked="announceForm.send_email" :disabled="!rc.meta?.mail_configured">
        Gửi thư thông báo kết quả cho ứng viên có email (theo mẫu thư)
      </NCheckbox>
      <div v-if="!rc.meta?.mail_configured" class="rc-hint" style="margin-top: 4px">Máy chủ thư chưa được cấu hình nên không gửi email được.</div>
    </form>
    <template #footer>
      <BaseButton variant="ghost" @click="announceOpen = false">Hủy</BaseButton>
      <BaseButton type="submit" form="rc-announce-form" :loading="busy === 'announce'">Thông báo kết quả</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { NCheckbox, NDropdown, NInput } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import { CAMPAIGN_TONE, LOCKED, SCORING_OPEN, applySpan, candidateState, fmtDate, fmtDateTime, fmtNum, roundResultState, scheduleSpan, stageOpen } from './recruitShared';
import { useRecruit } from './useRecruit';
import RecruitImportModal from './RecruitImportModal.vue';
import RecruitRoundsModal from './RecruitRoundsModal.vue';
import RecruitSheetsModal from './RecruitSheetsModal.vue';
import RecruitResultPrint from './RecruitResultPrint.vue';

const rc = useRecruit();

const busy = ref('');
const roundsOpen = ref(false);
const importOpen = ref(false);
const printOpen = ref(false);
const sheets = reactive({ mode: '', round: null });
function openSheets(mode, round) {
  sheets.round = round;
  sheets.mode = mode;
}
const announceOpen = ref(false);
const announceError = ref('');
const announceForm = reactive({ result_decision_no: '', send_email: false });

const c = computed(() => rc.ctx);
const a = computed(() => rc.ctx?.access || {});
const status = computed(() => rc.ctx?.status || '');
const locked = computed(() => LOCKED.includes(status.value));
const stage = computed(() => stageOpen(status.value));
const canConfig = computed(() => !!a.value.config && !locked.value);
const canAddCandidate = computed(() => !!a.value.manageCandidates && stage.value && (rc.ctx?.positions || []).length > 0);

const items = computed(() => rc.cands?.items || []);
const roundsView = computed(() => (rc.ctx?.rounds || []).map((r) => ({ ...r, active: items.value.filter((x) => x.status === 'active' && x.round_seq === r.seq) })));
const rejected = computed(() => items.value.filter((x) => x.status === 'rejected'));
const ranked = computed(() => items.value.filter((x) => x.result).sort((x, y) => (x.cpos_id - y.cpos_id) || ((x.rank_no ?? 1e9) - (y.rank_no ?? 1e9)) || String(x.full_name).localeCompare(String(y.full_name), 'vi')));

function resultOf(x, r) {
  return roundResultState((x.results || []).find((res) => res.round_id === r.id), r);
}
function sheetCount(x, r) {
  return (x.sheet_counts || []).find((s) => s.round_id === r.id)?.n || 0;
}
function mySheet(x, r) {
  return (x.my_sheets || []).find((s) => s.round_id === r.id) || null;
}
function canScore(x, r) {
  return r.scoring === 'sheet' && !!a.value.score && SCORING_OPEN.includes(status.value) && mySheet(x, r)?.status !== 'submitted';
}

const primary = computed(() => {
  const acc = a.value;
  switch (status.value) {
    case 'draft': return acc.config ? { key: 'open', label: 'Mở nhận hồ sơ', icon: 'check' } : null;
    case 'open': return acc.config ? { key: 'in_progress', label: 'Chuyển sang xét chọn', icon: 'chevronRight' } : null;
    case 'in_progress': return acc.manageCandidates ? { key: 'finalize', label: 'Xác định kết quả', icon: 'flag' } : null;
    case 'finalized':
      if (c.value?.approval?.pending) return c.value.approval.can_approve ? { key: 'approve', label: 'Phê duyệt kết quả', icon: 'check' } : null;
      return acc.manageCandidates ? { key: 'announce', label: 'Thông báo kết quả', icon: 'send' } : null;
    case 'announced': return acc.config ? { key: 'closed', label: 'Kết thúc đợt', icon: 'check' } : null;
    default: return null;
  }
});
const more = computed(() => {
  const acc = a.value;
  const st = status.value;
  const o = [];
  if (acc.config && !locked.value) o.push({ key: 'edit', label: 'Sửa thông tin đợt' });
  if (acc.config && st === 'open') o.push({ key: 'draft', label: 'Đưa về “Đang chuẩn bị”' });
  if (acc.config && st === 'in_progress') o.push({ key: 'reopen', label: 'Mở lại nhận hồ sơ' });
  if (acc.manageCandidates && st === 'open') o.push({ key: 'finalize', label: 'Xác định kết quả' });
  if (acc.manageCandidates && st === 'finalized') o.push({ key: 'finalize', label: 'Xác định lại kết quả' });
  if (acc.config && st === 'finalized') o.push({ key: 'unfinalize', label: 'Mở lại xét chọn (bỏ kết quả đã xác định)' });
  if (acc.config && ['draft', 'open', 'in_progress', 'finalized'].includes(st)) o.push({ key: 'cancel', label: 'Hủy đợt' });
  if (acc.config && st === 'draft') o.push({ key: 'delete', label: 'Xóa đợt' });
  return o;
});

/* Sáu thẻ của đợt, địa chỉ riêng: /recruit?tab=campaigns&id={đợt}&sec={thẻ}. */
const route = useRoute();
const router = useRouter();
const SECTIONS = ['info', 'setup', 'candidates', 'schedule', 'scores', 'result'];
const picked = ref('info');
const sections = computed(() => {
  const total = (rc.ctx?.counts || []).reduce((n, x) => n + (Number(x.n) || 0), 0);
  return [
    { key: 'info', label: 'Thông tin chung' },
    { key: 'setup', label: 'Hội đồng và các vòng' },
    ...(a.value.candidates ? [
      { key: 'candidates', label: 'Ứng viên', count: total },
      { key: 'schedule', label: 'Lịch' },
      { key: 'scores', label: 'Chấm điểm' },
      { key: 'result', label: 'Kết quả' }
    ] : [])
  ];
});
const section = computed(() => (sections.value.some((t) => t.key === picked.value) ? picked.value : 'info'));
function goSection(key) {
  picked.value = key;
  router.replace({ path: '/recruit', query: { tab: 'campaigns', id: String(rc.selectedId), sec: key } });
}
watch(() => rc.selectedId, (id) => {
  const fromUrl = Number(route.query.id) === id && SECTIONS.includes(route.query.sec);
  picked.value = fromUrl ? route.query.sec : 'info';
}, { immediate: true });
watch(() => route.query.sec, (sec) => {
  if (route.path === '/recruit' && SECTIONS.includes(sec)) picked.value = sec;
});
watch(() => rc.ui.campaignDrawer, (open) => {
  if (open || route.path !== '/recruit' || !(route.query.id || route.query.sec)) return;
  router.replace({ path: '/recruit', query: route.query.tab ? { tab: route.query.tab } : {} });
});
const sumCriteria = (r) => (r.criteria || []).reduce((n, k) => n + (Number(k.max_score) || 0), 0);

function openPosition(p) {
  rc.ui.positionForm.position = p;
  rc.ui.positionForm.open = true;
}
function openCandidateForm() {
  rc.ui.candidateForm.candidate = null;
  rc.ui.candidateForm.open = true;
}

/** Chạy một thao tác ghi của ngăn này; lỗi hiện toast; thành công thì tải lại. */
async function run(key, req) {
  busy.value = key;
  const r = await rc.mutate(req);
  busy.value = '';
  rc.toastError(r);
  if (r.ok) await rc.refresh();
  return r;
}

async function removePosition(p) {
  const yes = await rc.confirm({ title: 'Xóa vị trí tuyển dụng?', message: `Vị trí “${p.position_name}” sẽ bị bỏ khỏi đợt.`, label: 'Xóa vị trí', variant: 'danger' });
  if (!yes) return;
  await run(`pos-${p.id}`, { method: 'del', url: `/api/recruit/campaigns/${c.value.id}/positions/${p.id}`, ok: 'Đã xóa vị trí', fail: 'Chưa xóa được vị trí' });
}

async function aggregate(r) {
  await run(`agg-${r.id}`, {
    url: `/api/recruit/campaigns/${c.value.id}/rounds/${r.id}/aggregate`,
    ok: (d) => `Đã tổng hợp điểm: cập nhật ${d?.updated ?? 0} ứng viên`,
    fail: 'Chưa tổng hợp được điểm'
  });
}

async function advance(r) {
  const yes = await rc.confirm({
    title: `Chốt ${r.name}?`,
    message: 'Ứng viên đạt sẽ chuyển sang vòng kế tiếp; ứng viên không đạt bị loại khỏi đợt. Ứng viên chưa có kết quả được giữ nguyên ở vòng này.',
    label: 'Chốt vòng'
  });
  if (!yes) return;
  await run(`adv-${r.id}`, {
    url: `/api/recruit/campaigns/${c.value.id}/rounds/${r.id}/advance`,
    ok: (d) => `Đã chốt vòng: ${d?.advanced ?? 0} chuyển vòng, ${d?.rejected ?? 0} bị loại, ${d?.pending ?? 0} chưa có kết quả`,
    fail: 'Chưa chốt được vòng'
  });
}

async function setStatus(key, to, okMsg, reason) {
  return run(key, { url: `/api/recruit/campaigns/${c.value.id}/status`, body: reason ? { status: to, reason } : { status: to }, ok: okMsg, fail: 'Chưa chuyển được trạng thái đợt' });
}

async function handle(key) {
  const camp = c.value;
  if (!camp || busy.value) return;
  if (key === 'edit') {
    rc.ui.campaignForm.campaign = camp;
    rc.ui.campaignForm.open = true;
  } else if (key === 'open') {
    await setStatus(key, 'open', 'Đợt đã mở nhận hồ sơ');
  } else if (key === 'reopen') {
    await setStatus(key, 'open', 'Đã mở lại nhận hồ sơ');
  } else if (key === 'in_progress') {
    await setStatus(key, 'in_progress', 'Đợt chuyển sang tổ chức xét chọn');
  } else if (key === 'draft') {
    await setStatus(key, 'draft', 'Đã đưa đợt về trạng thái chuẩn bị');
  } else if (key === 'unfinalize') {
    const yes = await rc.confirm({ title: 'Mở lại xét chọn?', message: 'Kết quả đã xác định (xếp hạng, tổng điểm, trúng tuyển) của toàn bộ ứng viên trong đợt sẽ bị xóa để xét lại.', label: 'Mở lại xét chọn', variant: 'warn' });
    if (yes) await setStatus(key, 'in_progress', 'Đã mở lại xét chọn, kết quả cũ đã được xóa');
  } else if (key === 'closed') {
    const yes = await rc.confirm({ title: 'Kết thúc đợt tuyển dụng?', message: 'Đợt đã kết thúc không mở lại được.', label: 'Kết thúc đợt' });
    if (yes) await setStatus(key, 'closed', 'Đã kết thúc đợt tuyển dụng');
  } else if (key === 'cancel') {
    const yes = await rc.confirm({
      title: 'Hủy đợt tuyển dụng?', message: `Đợt “${camp.title}” sẽ bị hủy và khóa; thao tác này không hoàn tác được.`, label: 'Hủy đợt', variant: 'danger',
      reason: { label: 'Lý do hủy', required: true, maxlength: 2000 }
    });
    if (yes) await setStatus(key, 'cancelled', 'Đã hủy đợt tuyển dụng', yes.reason);
  } else if (key === 'delete') {
    const yes = await rc.confirm({ title: 'Xóa đợt tuyển dụng?', message: `Đợt “${camp.title}” đang chuẩn bị sẽ bị xóa khỏi danh sách.`, label: 'Xóa đợt', variant: 'danger' });
    if (!yes) return;
    busy.value = key;
    const r = await rc.mutate({ method: 'del', url: `/api/recruit/campaigns/${camp.id}`, ok: 'Đã xóa đợt tuyển dụng', fail: 'Chưa xóa được đợt' });
    busy.value = '';
    rc.toastError(r);
    if (r.error) return;
    rc.ui.campaignDrawer = false;
    if (r.ok) {
      await rc.selectCampaign(null);
      await rc.refresh();
    }
  } else if (key === 'finalize') {
    const yes = await rc.confirm({
      title: 'Xác định kết quả trúng tuyển?',
      message: 'Hệ thống tổng hợp điểm vòng cuối, cộng điểm ưu tiên và xếp hạng theo chỉ tiêu từng vị trí. Đợt chuyển sang “Đã xác định kết quả”; có thể mở lại xét chọn trước khi thông báo.',
      label: 'Xác định kết quả'
    });
    if (!yes) return;
    await run(key, {
      url: `/api/recruit/campaigns/${camp.id}/finalize`,
      ok: (d) => `Đã xác định kết quả: ${(d?.summary || []).map((s) => `${s.position} ${s.passed}/${s.quota}${s.ties ? `, ${s.ties} đồng điểm` : ''}`).join('; ') || 'không có vị trí'}`,
      fail: 'Chưa xác định được kết quả'
    });
  } else if (key === 'approve') {
    const yes = await rc.confirm({ title: 'Phê duyệt kết quả trúng tuyển?', message: 'Sau khi phê duyệt, người quản lý tuyển dụng mới thông báo được kết quả. Xác định lại kết quả sẽ phải phê duyệt lại.', label: 'Phê duyệt' });
    if (yes) await run(key, { url: `/api/recruit/campaigns/${camp.id}/approve-result`, ok: 'Đã phê duyệt kết quả', fail: 'Chưa phê duyệt được' });
  } else if (key === 'announce') {
    announceError.value = '';
    announceForm.result_decision_no = camp.result_decision_no || '';
    announceForm.send_email = false;
    announceOpen.value = true;
  }
}

async function submitAnnounce() {
  announceError.value = '';
  busy.value = 'announce';
  const r = await rc.mutate({
    url: `/api/recruit/campaigns/${c.value.id}/announce`,
    body: { result_decision_no: (announceForm.result_decision_no || '').trim(), send_email: !!announceForm.send_email && !!rc.meta?.mail_configured },
    ok: (d) => `Đã thông báo kết quả: ${d?.passed ?? 0} người trúng tuyển${d?.mailed ? `, gửi ${d.mailed} email` : ''}`,
    fail: 'Chưa thông báo được kết quả'
  });
  busy.value = '';
  if (r.error) { announceError.value = r.message; return; }
  announceOpen.value = false;
  if (r.ok) await rc.refresh();
}
</script>
