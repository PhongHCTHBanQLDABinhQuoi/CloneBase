<template>
  <DetailDrawer :open="open" :title="detail?.name || 'Chi tiết dự án'" :width="700" @close="$emit('close')">
    <template #header>
      <div>
        <h3 class="ipm-drawer-title">{{ detail?.name || 'Chi tiết dự án' }}</h3>
        <div v-if="detail" class="ipm-chips" style="margin-top: 6px">
          <span class="mono">{{ detail.code }}</span>
          <StatusChip :tone="tone('project', detail.status)">{{ detail.status_name || '—' }}</StatusChip>
          <StatusChip :tone="tone('phase', detail.phase)">{{ detail.phase_name || '—' }}</StatusChip>
          <StatusChip v-if="detail.finance && detail.finance.late" tone="danger">Chậm giải ngân</StatusChip>
        </div>
      </div>
    </template>

    <SkeletonBlock v-if="loading" :count="4" :height="48" />

    <div v-else-if="error" class="error-banner" role="alert">
      <span>{{ error }}</span>
      <BaseButton variant="secondary" size="sm" @click="load">Thử lại</BaseButton>
    </div>

    <div v-else-if="detail">
      <SubNav v-model="sub" :tabs="subTabs" aria-label="Phân mục chi tiết dự án" />

      <!-- Tổng quan -->
      <template v-if="sub === 'overview'">
        <div class="ipm-sec">
          <div class="ipm-sec-head">
            <span class="ipm-sec-kicker">Khối lượng hoàn thành</span>
            <span class="faint">{{ detail.progress_date ? `Cập nhật ${fmtDate(detail.progress_date)}` : 'Chưa cập nhật' }}</span>
          </div>
          <div class="ipm-progress-cell">
            <div class="ipm-bar" aria-hidden="true">
              <div class="ipm-bar-fill" :style="{ width: `${clampPct(detail.progress_pct)}%` }"></div>
            </div>
            <strong class="tabular">{{ fmtPct(detail.progress_pct) }}</strong>
          </div>
        </div>

        <div class="ipm-sec">
          <div class="ipm-sec-kicker" style="margin-bottom: 10px">Tóm tắt</div>
          <div class="ipm-item-list">
            <button v-for="s in summaryRows" :key="s.label" type="button" class="ipm-item" @click="sub = s.tab">
              <span class="ipm-item-top">
                <span class="ipm-item-title">{{ s.label }}</span>
                <span class="ipm-item-side">
                  <StatusChip v-if="s.warn" tone="danger">{{ s.warn }}</StatusChip>
                  <strong class="tabular">{{ s.value }}</strong>
                </span>
              </span>
            </button>
          </div>
        </div>

        <div class="ipm-sec">
          <div class="ipm-sec-kicker" style="margin-bottom: 4px">Thông tin dự án</div>
          <div class="ipm-kv-list">
            <div class="ipm-kv"><span class="ipm-kv-k">Nhóm dự án</span><span class="ipm-kv-v">{{ detail.group_name || '—' }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Loại, cấp công trình</span><span class="ipm-kv-v">{{ [detail.work_type_name, detail.work_level_name].filter(Boolean).join(' · ') || '—' }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Địa điểm xây dựng</span><span class="ipm-kv-v">{{ detail.location || '—' }}</span></div>
            <div v-if="detail.scale" class="ipm-kv"><span class="ipm-kv-k">Quy mô đầu tư</span><span class="ipm-kv-v">{{ detail.scale }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Chủ đầu tư</span><span class="ipm-kv-v">{{ detail.investor || '—' }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Cấp quyết định đầu tư</span><span class="ipm-kv-v">{{ detail.decision_level_name || '—' }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Thời gian thực hiện</span><span class="ipm-kv-v tabular">{{ yearSpan }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Nguồn vốn</span><span class="ipm-kv-v">{{ detail.sources_text || '—' }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">QĐ chủ trương đầu tư</span><span class="ipm-kv-v">{{ docRef(detail.policy_no, detail.policy_date) }}</span></div>
            <div class="ipm-kv">
              <span class="ipm-kv-k">QĐ phê duyệt dự án</span>
              <span class="ipm-kv-v">{{ docRef(detail.decision_no, detail.decision_date) }}<span v-if="detail.adjust_count" class="faint"> · đã điều chỉnh {{ detail.adjust_count }} lần</span></span>
            </div>
            <div class="ipm-kv"><span class="ipm-kv-k">Tổng mức đầu tư</span><span class="ipm-kv-v ipm-money"><strong>{{ money(detail.total, detail) }}</strong></span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Phòng phụ trách</span><span class="ipm-kv-v">{{ detail.department_name || '—' }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Cán bộ phụ trách</span><span class="ipm-kv-v">{{ detail.officer_name || '—' }}</span></div>
            <div v-if="detail.task_project" class="ipm-kv">
              <span class="ipm-kv-k">Dự án bên Công việc</span>
              <span class="ipm-kv-v">
                <RouterLink v-if="detail.task_project.name" class="ipm-link" :to="`/tasks/projects/${detail.task_project.id}`">{{ detail.task_project.name }}</RouterLink>
                <template v-else>Đã liên kết (bạn không có quyền xem dự án này bên Công việc)</template>
              </span>
            </div>
            <div v-if="detail.description" class="ipm-kv"><span class="ipm-kv-k">Ghi chú</span><span class="ipm-kv-v">{{ detail.description }}</span></div>
          </div>
          <p v-if="detail.values_hidden" class="faint" style="margin: 8px 0 0">
            Số liệu giá trị (tổng mức đầu tư, giá gói thầu, giá trị hợp đồng) chỉ hiển thị với người được cấp quyền quản lý hoặc tài chính dự án.
          </p>
        </div>

        <div v-if="costRows.length" class="ipm-sec">
          <div class="ipm-sec-kicker" style="margin-bottom: 10px">Cơ cấu tổng mức đầu tư</div>
          <div v-for="c in costRows" :key="c.key" class="ipm-meter">
            <div class="ipm-meter-top">
              <span>{{ c.label }}</span>
              <span class="ipm-money">{{ fmtMoney(c.value) }}<template v-if="c.share !== null"> · {{ fmtPct(c.share) }}</template></span>
            </div>
            <div v-if="c.share !== null" class="ipm-bar" aria-hidden="true"><div class="ipm-bar-fill" :style="{ width: `${clampPct(c.share)}%` }"></div></div>
          </div>
        </div>

        <div v-if="detail.finance" class="ipm-sec">
          <div class="ipm-sec-head">
            <span class="ipm-sec-kicker">Vốn và giải ngân năm {{ detail.finance.year }}</span>
            <StatusChip v-if="detail.finance.late" tone="danger">Chậm so với chỉ tiêu {{ fmtPct(detail.finance.target) }}</StatusChip>
          </div>
          <div class="ipm-fig-grid">
            <div class="ipm-fig"><div class="ipm-fig-label">Kế hoạch vốn năm</div><div class="ipm-fig-val">{{ fmtMoney(detail.finance.plan) }}</div></div>
            <div class="ipm-fig"><div class="ipm-fig-label">Đã giải ngân trong năm</div><div class="ipm-fig-val">{{ fmtMoney(detail.finance.disbursed) }}</div></div>
            <div class="ipm-fig"><div class="ipm-fig-label">Tỷ lệ so với kế hoạch</div><div class="ipm-fig-val">{{ fmtPct(detail.finance.rate) }}</div></div>
            <div class="ipm-fig"><div class="ipm-fig-label">Lũy kế từ khởi công</div><div class="ipm-fig-val">{{ fmtMoney(detail.finance.cumulative) }}</div></div>
          </div>
        </div>

        <div class="ipm-sec">
          <div class="ipm-sec-head">
            <span class="ipm-sec-kicker">Quyết định đầu tư</span>
            <BaseButton v-if="can.manage" variant="secondary" size="sm" @click="ipm.actions.addDecision(detail)">
              <AppIcon name="plus" :size="14" />
              <span>Thêm quyết định</span>
            </BaseButton>
          </div>
          <div v-if="detail.decisions && detail.decisions.length" class="ipm-item-list">
            <div v-for="d in detail.decisions" :key="d.id" class="ipm-item">
              <div class="ipm-item-top">
                <span class="ipm-item-title">{{ d.kind_name }}</span>
                <span class="ipm-item-side ipm-money">{{ money(d.total, d) }}</span>
              </div>
              <div class="ipm-item-meta">Số {{ d.number || '—' }}, ngày {{ fmtDate(d.date) }}<template v-if="d.authority"> · {{ d.authority }}</template></div>
              <div v-if="d.content" class="ipm-item-meta">{{ d.content }}</div>
              <div v-if="can.manage" class="ipm-row-actions">
                <BaseButton variant="ghost" size="sm" @click="ipm.actions.editDecision(d, detail)">Sửa</BaseButton>
                <BaseButton variant="ghost" size="sm" @click="ipm.actions.deleteDecision(d)">Xóa</BaseButton>
              </div>
            </div>
          </div>
          <div v-else class="ipm-empty-line">Chưa nhập quyết định chủ trương, phê duyệt dự án.</div>
        </div>

        <div v-if="detail.gpmb" class="ipm-sec">
          <div class="ipm-sec-head">
            <span class="ipm-sec-kicker">Bồi thường, giải phóng mặt bằng (số tổng hợp)</span>
            <RouterLink v-if="auth.hasPerm('gpmb.view')" class="ipm-link" :to="{ path: '/gpmb', query: { project_id: detail.id } }">Mở hồ sơ GPMB</RouterLink>
          </div>
          <template v-if="detail.gpmb.total > 0">
            <div v-for="m in gpmbRows" :key="m.label" class="ipm-meter">
              <div class="ipm-meter-top"><span>{{ m.label }}</span><span class="tabular">{{ m.text }}</span></div>
              <div class="ipm-bar" aria-hidden="true"><div class="ipm-bar-fill" :style="{ width: `${clampPct(m.pct)}%` }"></div></div>
            </div>
            <StatusChip v-if="detail.gpmb.blocked" tone="danger">{{ detail.gpmb.blocked }} hồ sơ vướng mắc</StatusChip>
          </template>
          <div v-else class="ipm-empty-line">Dự án chưa có hồ sơ bồi thường, GPMB.</div>
        </div>
      </template>

      <!-- Pháp lý & tiến độ -->
      <template v-else-if="sub === 'legal'">
        <SkeletonBlock v-if="subLoading" :count="3" :height="52" />
        <div v-else-if="subError" class="error-banner" role="alert">
          <span>{{ subError }}</span>
          <BaseButton variant="secondary" size="sm" @click="loadSub">Thử lại</BaseButton>
        </div>
        <template v-else>
          <div class="ipm-sec">
            <div class="ipm-sec-head">
              <span class="ipm-sec-kicker">Hồ sơ pháp lý · {{ detail.counts?.legal_done ?? 0 }}/{{ detail.counts?.legal ?? 0 }} hoàn thành</span>
              <div class="ipm-sec-actions">
                <StatusChip v-if="detail.counts && detail.counts.legal_overdue" tone="danger">{{ detail.counts.legal_overdue }} quá hạn</StatusChip>
                <BaseButton v-if="can.manage" variant="secondary" size="sm" @click="ipm.actions.loadLegalTemplate(detail)">Nạp thủ tục mẫu</BaseButton>
                <BaseButton v-if="can.manage" variant="secondary" size="sm" @click="ipm.actions.addLegal(detail)">Thêm thủ tục</BaseButton>
              </div>
            </div>
            <template v-if="legal.length">
              <template v-for="grp in legalGroups" :key="grp.phase">
                <div class="ipm-group-label">{{ grp.name }} <span class="faint tabular">· {{ grp.done }}/{{ grp.total }} hoàn thành</span></div>
                <div class="ipm-item-list">
                  <div v-for="l in grp.items" :key="l.id" class="ipm-item">
                    <div class="ipm-item-top">
                      <span class="ipm-item-title">{{ l.name }}</span>
                      <span class="ipm-item-side">
                        <StatusChip v-if="l.overdue" tone="danger">Quá hạn</StatusChip>
                        <NSelect
                          v-if="can.manage"
                          :value="l.status"
                          :options="legalOptions"
                          size="small"
                          :disabled="legalBusy === l.id"
                          :aria-label="`Trạng thái: ${l.name}`"
                          style="width: 168px"
                          @update:value="(val) => changeLegal(l, val)"
                        />
                        <StatusChip v-else :tone="tone('legal', l.status)">{{ l.status_name }}</StatusChip>
                      </span>
                    </div>
                    <div class="ipm-item-meta">
                      <template v-if="l.doc_no || l.doc_date">Văn bản {{ docRef(l.doc_no, l.doc_date) }} · </template>
                      <template v-if="l.due_date">Hạn {{ fmtDate(l.due_date) }} · </template>
                      {{ l.basis || 'Chưa ghi căn cứ' }}
                    </div>
                    <div v-if="l.issuer || l.note" class="ipm-item-meta">{{ [l.issuer, l.note].filter(Boolean).join(' · ') }}</div>
                    <div class="ipm-row-actions">
                      <BaseButton variant="ghost" size="sm" @click="openFiles = openFiles === l.id ? null : l.id">Tệp ({{ l.file_count || 0 }})</BaseButton>
                      <template v-if="can.manage">
                        <BaseButton variant="ghost" size="sm" @click="ipm.actions.editLegal(l)">Sửa</BaseButton>
                        <BaseButton variant="ghost" size="sm" @click="ipm.actions.deleteLegal(l)">Xóa</BaseButton>
                      </template>
                    </div>
                    <AttachmentsPanel v-if="openFiles === l.id" entity="ipm_legal" :entity-id="l.id" :can-upload="!!can.manage" @change="loadSub(true)" />
                  </div>
                </div>
              </template>
            </template>
            <div v-else class="ipm-empty-line">Chưa có hồ sơ pháp lý. {{ can.manage ? 'Dùng “Nạp thủ tục mẫu” để tạo danh mục theo giai đoạn.' : '' }}</div>
          </div>

          <div class="ipm-sec">
            <div class="ipm-sec-head">
              <span class="ipm-sec-kicker">Mốc tiến độ</span>
              <BaseButton v-if="can.manage" variant="secondary" size="sm" @click="ipm.actions.addMilestone(detail)">
                <AppIcon name="plus" :size="14" />
                <span>Thêm mốc</span>
              </BaseButton>
            </div>
            <IpmGantt :milestones="progress.milestones || []" :today="ipm.meta.value?.today || new Date().toLocaleDateString('sv-SE')" />
            <div v-if="progress.milestones && progress.milestones.length" class="ipm-item-list">
              <div v-for="m in progress.milestones" :key="m.id" class="ipm-item">
                <div class="ipm-item-top">
                  <span class="ipm-item-title">{{ m.name }}</span>
                  <span class="ipm-item-side">
                    <StatusChip v-if="m.late && m.actual_date" tone="review">Hoàn thành trễ {{ m.delay_days }} ngày</StatusChip>
                    <StatusChip v-else-if="m.late" tone="danger">Quá hạn {{ m.delay_days }} ngày</StatusChip>
                    <StatusChip v-else-if="m.actual_date" tone="done">Đạt đúng hạn</StatusChip>
                    <StatusChip v-else tone="todo">Chưa đến hạn</StatusChip>
                  </span>
                </div>
                <div class="ipm-item-meta tabular">{{ m.kind_name }} · Kế hoạch {{ fmtDate(m.planned_date) }} · Thực tế {{ fmtDate(m.actual_date) }}<template v-if="m.percent !== null && m.percent !== undefined"> · Hạng mục {{ fmtPct(m.percent) }}</template></div>
                <div v-if="m.note" class="ipm-item-meta">{{ m.note }}</div>
                <div v-if="can.manage" class="ipm-row-actions">
                  <BaseButton variant="ghost" size="sm" @click="ipm.actions.editMilestone(m)">Sửa</BaseButton>
                  <BaseButton variant="ghost" size="sm" @click="ipm.actions.deleteMilestone(m)">Xóa</BaseButton>
                </div>
              </div>
            </div>
            <div v-else class="ipm-empty-line">Chưa có mốc tiến độ.</div>
          </div>

          <div v-if="progress.log && progress.log.length" class="ipm-sec">
            <div class="ipm-sec-kicker" style="margin-bottom: 10px">Nhật ký khối lượng hoàn thành</div>
            <div class="ipm-item-list">
              <div v-for="g in progress.log" :key="g.id" class="ipm-item">
                <div class="ipm-item-top">
                  <span class="ipm-item-title tabular">{{ fmtDate(g.log_date) }}</span>
                  <span class="ipm-item-side"><strong class="tabular">{{ fmtPct(g.percent) }}</strong></span>
                </div>
                <div class="ipm-item-meta">{{ g.user_name || 'Hệ thống' }}<template v-if="g.note"> · {{ g.note }}</template></div>
              </div>
            </div>
          </div>
        </template>
      </template>

      <!-- Gói thầu & hợp đồng -->
      <template v-else-if="sub === 'procure'">
        <SkeletonBlock v-if="subLoading" :count="3" :height="52" />
        <div v-else-if="subError" class="error-banner" role="alert">
          <span>{{ subError }}</span>
          <BaseButton variant="secondary" size="sm" @click="loadSub">Thử lại</BaseButton>
        </div>
        <template v-else>
          <div class="ipm-sec">
            <div class="ipm-sec-head">
              <span class="ipm-sec-kicker">Gói thầu</span>
              <BaseButton v-if="can.procure" variant="secondary" size="sm" @click="ipm.actions.addPackage({ project_id: detail.id })">
                <AppIcon name="plus" :size="14" />
                <span>Thêm gói thầu</span>
              </BaseButton>
            </div>
            <div v-if="packages.length" class="ipm-item-list">
              <button v-for="g in packages" :key="g.id" type="button" class="ipm-item" @click="ipm.openRecord('package', g.id)">
                <div class="ipm-item-top">
                  <span class="ipm-item-title">{{ g.name }}</span>
                  <span class="ipm-item-side">
                    <span v-if="moneyOrNull(g.price) !== null" class="ipm-money">{{ fmtMoney(g.price) }}</span>
                    <StatusChip :tone="tone('package', g.status)">{{ g.status_name }}</StatusChip>
                  </span>
                </div>
                <div class="ipm-item-meta">{{ [g.field_name, g.method_name, g.contractor_name].filter(Boolean).join(' · ') || 'Chưa có thông tin lựa chọn nhà thầu' }}</div>
              </button>
            </div>
            <div v-else class="ipm-empty-line">Dự án chưa có gói thầu.</div>
          </div>

          <div class="ipm-sec">
            <div class="ipm-sec-head">
              <span class="ipm-sec-kicker">Hợp đồng</span>
              <BaseButton v-if="can.procure" variant="secondary" size="sm" @click="ipm.actions.addContract({ project_id: detail.id })">
                <AppIcon name="plus" :size="14" />
                <span>Thêm hợp đồng</span>
              </BaseButton>
            </div>
            <div v-if="contracts.length" class="ipm-item-list">
              <button v-for="c in contracts" :key="c.id" type="button" class="ipm-item" @click="ipm.openRecord('contract', c.id)">
                <div class="ipm-item-top">
                  <span class="ipm-item-title">HĐ {{ c.number }}<template v-if="c.name"> — {{ c.name }}</template></span>
                  <span class="ipm-item-side">
                    <span v-if="contractValue(c) !== null" class="ipm-money">{{ fmtMoney(contractValue(c)) }}</span>
                    <StatusChip :tone="tone('contract', c.status)">{{ c.status_name }}</StatusChip>
                  </span>
                </div>
                <div class="ipm-item-meta">
                  {{ c.contractor_name || 'Chưa rõ nhà thầu' }} · Ký ngày {{ fmtDate(c.sign_date) }}
                  <template v-if="c.paid_pct !== undefined && c.paid_pct !== null"> · Đã giải ngân {{ fmtPct(c.paid_pct) }}</template>
                </div>
              </button>
            </div>
            <div v-else class="ipm-empty-line">Dự án chưa có hợp đồng.</div>
          </div>
        </template>
      </template>

      <!-- Trao đổi & tệp -->
      <template v-else-if="sub === 'files'">
        <div class="ipm-sec">
          <AttachmentsPanel entity="ipm_project" :entity-id="detail.id" :can-upload="!!can.manage" />
        </div>
        <div class="ipm-sec">
          <CommentsPanel entity="ipm_project" :entity-id="detail.id" />
          <IpmHistory kind="projects" :record-id="detail.id" />
        </div>
      </template>

      <!-- Vốn & giải ngân -->
      <template v-else-if="sub === 'finance'">
        <SkeletonBlock v-if="subLoading" :count="3" :height="52" />
        <div v-else-if="subError" class="error-banner" role="alert">
          <span>{{ subError }}</span>
          <BaseButton variant="secondary" size="sm" @click="loadSub">Thử lại</BaseButton>
        </div>
        <template v-else>
          <IpmProjectFinance v-if="can.finance" :project-id="detail.id" />

          <div class="ipm-sec">
            <div class="ipm-sec-head">
              <span class="ipm-sec-kicker">Kế hoạch vốn</span>
              <BaseButton variant="secondary" size="sm" @click="ipm.actions.addPlan({ project_id: detail.id })">
                <AppIcon name="plus" :size="14" />
                <span>Thêm kế hoạch vốn</span>
              </BaseButton>
            </div>
            <div v-if="plans.length" class="ipm-item-list">
              <div v-for="x in plans" :key="x.id" class="ipm-item">
                <div class="ipm-item-top">
                  <span class="ipm-item-title">Năm {{ x.year }} · {{ x.source_name || 'Chưa xác định nguồn' }}</span>
                  <span class="ipm-item-side ipm-money"><strong>{{ fmtMoney(x.amount) }}</strong></span>
                </div>
                <div class="ipm-item-meta">{{ x.kind_name }}<template v-if="x.decision_no || x.decision_date"> · QĐ {{ docRef(x.decision_no, x.decision_date) }}</template></div>
                <div class="ipm-row-actions">
                  <BaseButton variant="ghost" size="sm" @click="ipm.actions.editPlan(x)">Sửa</BaseButton>
                  <BaseButton variant="ghost" size="sm" @click="ipm.actions.deletePlan(x)">Xóa</BaseButton>
                </div>
              </div>
            </div>
            <div v-else class="ipm-empty-line">Chưa giao kế hoạch vốn cho dự án.</div>
          </div>

          <div class="ipm-sec">
            <div class="ipm-sec-head">
              <span class="ipm-sec-kicker">Giải ngân từng lần</span>
              <BaseButton variant="secondary" size="sm" @click="ipm.actions.addDisbursement({ project_id: detail.id })">
                <AppIcon name="plus" :size="14" />
                <span>Ghi nhận giải ngân</span>
              </BaseButton>
            </div>
            <div v-if="disbursements.length" class="ipm-item-list">
              <div v-for="d in disbursements" :key="d.id" class="ipm-item">
                <div class="ipm-item-top">
                  <span class="ipm-item-title"><span class="tabular">{{ fmtDate(d.pay_date) }}</span> · {{ d.kind_name }}</span>
                  <span class="ipm-item-side ipm-money"><strong>{{ fmtMoney(d.amount) }}</strong></span>
                </div>
                <div class="ipm-item-meta">
                  {{ [d.contract_number ? `HĐ ${d.contract_number}` : '', d.source_name, d.voucher_no ? `Chứng từ ${d.voucher_no}` : ''].filter(Boolean).join(' · ') || 'Không gắn hợp đồng' }}
                  <template v-if="d.advance_recovered"> · Thu hồi tạm ứng {{ fmtMoney(d.advance_recovered) }}</template>
                </div>
                <div v-if="d.content" class="ipm-item-meta">{{ d.content }}</div>
                <div class="ipm-row-actions">
                  <BaseButton variant="ghost" size="sm" @click="ipm.actions.editDisbursement(d)">Sửa</BaseButton>
                  <BaseButton variant="ghost" size="sm" @click="ipm.actions.deleteDisbursement(d)">Xóa</BaseButton>
                </div>
              </div>
            </div>
            <div v-else class="ipm-empty-line">Chưa có lần giải ngân nào.</div>
          </div>
        </template>
      </template>
    </div>

    <template #footer>
      <template v-if="detail && !loading && !error">
        <template v-if="can.manage">
          <BaseButton size="sm" @click="ipm.actions.editProject(detail)">Sửa dự án</BaseButton>
          <BaseButton variant="secondary" size="sm" @click="ipm.actions.changeStage(detail)">Chuyển giai đoạn</BaseButton>
          <BaseButton variant="secondary" size="sm" @click="ipm.actions.updateProgress(detail)">Cập nhật tiến độ</BaseButton>
          <BaseButton variant="danger" size="sm" @click="ipm.actions.deleteProject(detail)">Xóa</BaseButton>
        </template>
        <span v-else class="faint">Chỉ xem — việc cập nhật dự án cần quyền quản lý dự án đầu tư (ipm.manage).</span>
      </template>
    </template>
  </DetailDrawer>
</template>

<script setup>
import IpmGantt from './IpmGantt.vue';
import IpmHistory from './IpmHistory.vue';
import { computed, inject, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import { RouterLink } from 'vue-router';
import { ipmApi } from '@/api/ipm';
import { useAuthStore } from '@/stores/auth';
import IpmProjectFinance from './IpmProjectFinance.vue';
import { clampPct, docRef, enumOptions, errText, fmtDate, fmtMoney, fmtPct, money, moneyOrNull, tone } from './ipmUtil';

const props = defineProps({
  open: { type: Boolean, default: false },
  projectId: { type: Number, default: null },
  tab: { type: String, default: 'overview' } // thẻ con, lấy từ đường dẫn
});
const emit = defineEmits(['close', 'update:tab']);
const auth = useAuthStore();

const ipm = inject('ipmCtx');

const detail = ref(null);
const loading = ref(false);
const error = ref('');
const SUBS = ['overview', 'legal', 'procure', 'finance', 'files'];
const sub = computed({
  get: () => (SUBS.includes(props.tab) ? props.tab : 'overview'),
  set: (v) => emit('update:tab', v)
});
const subLoading = ref(false);
const subError = ref('');
const legal = ref([]);
const progress = ref({ milestones: [], log: [] });
const packages = ref([]);
const contracts = ref([]);
const plans = ref([]);
const disbursements = ref([]);
const legalBusy = ref(null);
const openFiles = ref(null);
let seq = 0;
let subSeq = 0;

// Quyền theo đúng cờ máy chủ trả trong chi tiết dự án (`perms`).
const can = computed(() => (detail.value && detail.value.perms) || {});

const subTabs = computed(() => {
  const c = (detail.value && detail.value.counts) || {};
  const tabs = [
    { key: 'overview', label: 'Tổng quan' },
    { key: 'legal', label: 'Pháp lý & tiến độ', count: c.legal || null },
    { key: 'procure', label: 'Gói thầu & hợp đồng', count: (c.packages || 0) + (c.contracts || 0) || null }
  ];
  if (can.value.finance) tabs.push({ key: 'finance', label: 'Vốn & giải ngân' });
  tabs.push({ key: 'files', label: 'Trao đổi & tệp' });
  return tabs;
});

const yearSpan = computed(() => {
  const d = detail.value;
  if (!d || (!d.start_year && !d.end_year)) return '—';
  return `${d.start_year || '…'} – ${d.end_year || '…'}`;
});

const costRows = computed(() => {
  const d = detail.value;
  if (!d || !d.costs) return [];
  const fields = (ipm.meta.value && ipm.meta.value.cost_fields) || [];
  const total = moneyOrNull(d.total);
  return fields
    .map((f) => ({ key: f.key, label: f.label, value: moneyOrNull(d.costs[f.key]) }))
    .filter((r) => r.value !== null)
    .map((r) => ({ ...r, share: total ? (r.value / total) * 100 : null }));
});

// Khối tóm tắt: mỗi dòng nhảy sang thẻ con tương ứng. Khóa `finance` vắng mặt khi không có quyền tài chính.
const summaryRows = computed(() => {
  const d = detail.value;
  if (!d) return [];
  const c = d.counts || {};
  const out = [
    { label: 'Hồ sơ pháp lý hoàn thành', value: `${c.legal_done ?? 0}/${c.legal ?? 0}`, warn: c.legal_overdue ? `${c.legal_overdue} quá hạn` : '', tab: 'legal' },
    { label: 'Gói thầu', value: c.packages ?? 0, tab: 'procure' },
    { label: 'Hợp đồng', value: c.contracts ?? 0, tab: 'procure' },
    { label: 'Khối lượng hoàn thành', value: fmtPct(d.progress_pct), tab: 'legal' }
  ];
  if (d.finance) {
    out.push({ label: `Giải ngân năm ${d.finance.year}`, value: d.finance.plan ? fmtPct(d.finance.rate) : 'Chưa giao vốn', warn: d.finance.late ? 'Chậm' : '', tab: 'finance' });
    out.push({ label: 'Lũy kế giải ngân từ khởi công', value: fmtMoney(d.finance.cumulative), tab: 'finance' });
  }
  if (d.gpmb && d.gpmb.total > 0) out.push({ label: 'GPMB đã bàn giao mặt bằng', value: `${d.gpmb.handed}/${d.gpmb.total}`, tab: 'overview' });
  return out;
});

const gpmbRows = computed(() => {
  const g = detail.value && detail.value.gpmb;
  if (!g || !g.total) return [];
  const rows = [['Đã kiểm đếm', g.counted], ['Đã niêm yết phương án', g.listed], ['Đã phê duyệt phương án', g.approved], ['Đã chi trả', g.paid], ['Đã bàn giao mặt bằng', g.handed]]
    .map(([label, n]) => ({ label, text: `${n}/${g.total}`, pct: (n / g.total) * 100 }));
  const num = (v) => Number(v || 0).toLocaleString('vi-VN');
  rows.push({ label: 'Diện tích đã bàn giao', text: `${num(g.area_handed)}/${num(g.area_total)} m²`, pct: g.area_total ? (g.area_handed / g.area_total) * 100 : 0 });
  return rows;
});

const legalOptions = computed(() => enumOptions(ipm.meta.value, 'legal_status'));

const legalGroups = computed(() => {
  const groups = [];
  legal.value.forEach((l) => {
    let g = groups.find((x) => x.phase === l.phase);
    if (!g) {
      g = { phase: l.phase, name: l.phase_name || l.phase, items: [] };
      groups.push(g);
    }
    g.items.push(l);
  });
  // Thủ tục “Không áp dụng” không tính vào mẫu số (giống máy chủ).
  return groups.map((g) => ({ ...g, done: g.items.filter((x) => x.status === 'done').length, total: g.items.filter((x) => x.status !== 'na').length }));
});

function contractValue(c) {
  const cur = moneyOrNull(c.current_value);
  return cur !== null ? cur : moneyOrNull(c.value);
}

async function loadSub(quiet) {
  const id = props.projectId;
  if (!id || detail.value?.id !== id || sub.value === 'overview' || sub.value === 'files') return;
  if (sub.value === 'finance' && !can.value.finance) return;
  subSeq += 1;
  const my = subSeq;
  subError.value = '';
  subLoading.value = quiet !== true;
  try {
    if (sub.value === 'legal') {
      const [l, p] = await Promise.all([ipmApi.legal(id), ipmApi.progress(id)]);
      if (my !== subSeq) return;
      legal.value = Array.isArray(l) ? l : [];
      progress.value = p || { milestones: [], log: [] };
    } else if (sub.value === 'procure') {
      const [g, c] = await Promise.all([ipmApi.packages({ project_id: id }), ipmApi.contracts({ project_id: id })]);
      if (my !== subSeq) return;
      packages.value = Array.isArray(g) ? g : [];
      contracts.value = Array.isArray(c) ? c : [];
    } else if (sub.value === 'finance') {
      const [k, d] = await Promise.all([ipmApi.plans({ project_id: id }), ipmApi.disbursements({ project_id: id })]);
      if (my !== subSeq) return;
      plans.value = Array.isArray(k) ? k : [];
      disbursements.value = Array.isArray(d) ? d : [];
    }
  } catch (e) {
    if (my === subSeq) subError.value = errText(e, 'Không tải được dữ liệu');
  } finally {
    if (my === subSeq) subLoading.value = false;
  }
}

async function load(soft = false) {
  const keepSub = soft === true; // nút “Thử lại” truyền sự kiện click → coi như tải mới
  const id = props.projectId;
  if (!id) return;
  seq += 1;
  const my = seq;
  error.value = '';
  if (!keepSub) {
    subSeq += 1;
    subLoading.value = false;
    detail.value = null;
    loading.value = true;
  }
  try {
    const d = await ipmApi.project(id);
    if (my !== seq) return;
    detail.value = d;
    if (sub.value === 'finance' && !(d.perms && d.perms.finance)) sub.value = 'overview';
  } catch (e) {
    if (my !== seq) return;
    detail.value = null;
    error.value = errText(e, 'Không tải được chi tiết dự án');
  } finally {
    if (my === seq) loading.value = false;
  }
  if (my === seq && detail.value) await loadSub(keepSub);
}

async function changeLegal(item, status) {
  if (!status || status === item.status) return;
  legalBusy.value = item.id;
  try {
    await ipm.actions.setLegalStatus(item, status);
  } finally {
    legalBusy.value = null;
  }
}

watch(
  () => [props.open, props.projectId],
  ([isOpen, id], old) => {
    if (isOpen && id && (!old || !old[0] || old[1] !== id)) load();
  },
  { immediate: true }
);
watch(sub, () => loadSub());
// Sau mỗi thao tác ghi thành công, trang cha tăng `version` → tải lại tại chỗ, giữ nguyên phân mục đang xem.
watch(
  () => ipm.version.value,
  () => {
    if (props.open && props.projectId) load(true);
  }
);
</script>
