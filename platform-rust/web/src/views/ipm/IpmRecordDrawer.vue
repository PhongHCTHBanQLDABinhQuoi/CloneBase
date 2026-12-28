<template>
  <DetailDrawer :open="open" :title="headTitle" :width="660" @close="$emit('close')">
    <template #header>
      <div>
        <h3 class="ipm-drawer-title">{{ headTitle }}</h3>
        <div v-if="rec" class="ipm-chips" style="margin-top: 6px">
          <template v-if="kind === 'package'">
            <StatusChip :tone="tone('package', rec.status)">{{ rec.status_name || '—' }}</StatusChip>
            <StatusChip v-if="rec.online" tone="info">Qua mạng</StatusChip>
          </template>
          <template v-else-if="kind === 'contract'">
            <StatusChip :tone="tone('contract', rec.status)">{{ rec.status_name || '—' }}</StatusChip>
            <StatusChip v-if="rec.warranty_active" tone="accent">Đang bảo hành</StatusChip>
          </template>
          <template v-else>
            <span v-if="rec.tax_code" class="mono">MST {{ rec.tax_code }}</span>
            <StatusChip v-if="lastRating" :tone="tone('rating', lastRating.rating)">Đánh giá gần nhất: {{ lastRating.rating_name }}</StatusChip>
          </template>
        </div>
      </div>
    </template>

    <SkeletonBlock v-if="loading" :count="4" :height="48" />

    <div v-else-if="error" class="error-banner" role="alert">
      <span>{{ error }}</span>
      <BaseButton variant="secondary" size="sm" @click="load">Thử lại</BaseButton>
    </div>

    <div v-else-if="rec">
      <!-- GÓI THẦU -->
      <template v-if="kind === 'package'">
        <div class="ipm-sec">
          <div class="ipm-sec-kicker" style="margin-bottom: 4px">Kế hoạch lựa chọn nhà thầu</div>
          <div class="ipm-kv-list">
            <div class="ipm-kv">
              <span class="ipm-kv-k">Dự án</span>
              <span class="ipm-kv-v"><button type="button" class="ipm-link" @click="ipm.openProject(rec.project_id)">{{ rec.project_code }}</button> — {{ rec.project_name }}</span>
            </div>
            <div class="ipm-kv"><span class="ipm-kv-k">Lĩnh vực</span><span class="ipm-kv-v">{{ rec.field_name || '—' }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Giá gói thầu</span><span class="ipm-kv-v ipm-money"><strong>{{ money(rec.price, rec) }}</strong></span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Nguồn vốn</span><span class="ipm-kv-v">{{ rec.source_name || '—' }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Hình thức lựa chọn</span><span class="ipm-kv-v">{{ rec.method_name || '—' }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Phương thức lựa chọn</span><span class="ipm-kv-v">{{ rec.mode_name || '—' }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Thời gian tổ chức</span><span class="ipm-kv-v">{{ rec.org_time || '—' }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Loại hợp đồng</span><span class="ipm-kv-v">{{ rec.contract_type_name || '—' }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Thời gian thực hiện</span><span class="ipm-kv-v">{{ rec.duration || '—' }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">QĐ phê duyệt KHLCNT</span><span class="ipm-kv-v">{{ docRef(rec.plan_decision_no, rec.plan_decision_date) }}</span></div>
            <div v-if="rec.note" class="ipm-kv"><span class="ipm-kv-k">Ghi chú</span><span class="ipm-kv-v">{{ rec.note }}</span></div>
          </div>
        </div>
        <div class="ipm-sec">
          <div class="ipm-sec-kicker" style="margin-bottom: 4px">Kết quả lựa chọn nhà thầu</div>
          <div v-if="rec.contractor_id || rec.award_decision_no" class="ipm-kv-list">
            <div class="ipm-kv">
              <span class="ipm-kv-k">Nhà thầu trúng thầu</span>
              <span class="ipm-kv-v">
                <button v-if="rec.contractor_id" type="button" class="ipm-link" @click="ipm.openRecord('contractor', rec.contractor_id)">{{ rec.contractor_name || 'Xem nhà thầu' }}</button>
                <template v-else>—</template>
              </span>
            </div>
            <div class="ipm-kv"><span class="ipm-kv-k">Giá trúng thầu</span><span class="ipm-kv-v ipm-money"><strong>{{ money(rec.award_price, rec) }}</strong></span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">QĐ phê duyệt kết quả</span><span class="ipm-kv-v">{{ docRef(rec.award_decision_no, rec.award_decision_date) }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Số hợp đồng đã ký</span><span class="ipm-kv-v tabular">{{ rec.contract_count ?? 0 }}</span></div>
          </div>
          <div v-else class="ipm-empty-line">Chưa có kết quả lựa chọn nhà thầu.</div>
        </div>
        <!-- Tệp gói thầu: máy chủ chỉ cho người được xem giá trị. -->
        <div v-if="can.values" class="ipm-sec">
          <AttachmentsPanel entity="ipm_package" :entity-id="rec.id" :can-upload="!!can.procure" />
        </div>
      </template>

      <!-- HỢP ĐỒNG -->
      <template v-else-if="kind === 'contract'">
        <div class="ipm-sec">
          <div class="ipm-sec-kicker" style="margin-bottom: 4px">Thông tin hợp đồng</div>
          <div class="ipm-kv-list">
            <div class="ipm-kv">
              <span class="ipm-kv-k">Dự án</span>
              <span class="ipm-kv-v"><button type="button" class="ipm-link" @click="ipm.openProject(rec.project_id)">{{ rec.project_code }}</button> — {{ rec.project_name }}</span>
            </div>
            <div class="ipm-kv">
              <span class="ipm-kv-k">Gói thầu</span>
              <span class="ipm-kv-v">
                <button v-if="rec.package_id" type="button" class="ipm-link" @click="ipm.openRecord('package', rec.package_id)">{{ rec.package_name || 'Xem gói thầu' }}</button>
                <template v-else>—</template>
              </span>
            </div>
            <div class="ipm-kv">
              <span class="ipm-kv-k">Nhà thầu</span>
              <span class="ipm-kv-v">
                <button v-if="rec.contractor_id" type="button" class="ipm-link" @click="ipm.openRecord('contractor', rec.contractor_id)">{{ rec.contractor_name || 'Xem nhà thầu' }}</button>
                <template v-else>—</template>
              </span>
            </div>
            <div class="ipm-kv"><span class="ipm-kv-k">Ngày ký</span><span class="ipm-kv-v tabular">{{ fmtDate(rec.sign_date) }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Loại hợp đồng</span><span class="ipm-kv-v">{{ rec.contract_type_name || '—' }}</span></div>
            <div class="ipm-kv">
              <span class="ipm-kv-k">Thời gian thực hiện</span>
              <span class="ipm-kv-v tabular">{{ fmtDate(rec.start_date) }} → {{ fmtDate(rec.end_date) }}<span v-if="rec.amended_end" class="faint"> · gia hạn đến {{ fmtDate(rec.amended_end) }}</span></span>
            </div>
            <div class="ipm-kv"><span class="ipm-kv-k">Giá trị hợp đồng</span><span class="ipm-kv-v ipm-money"><strong>{{ money(rec.value, rec) }}</strong></span></div>
            <div v-if="moneyOrNull(rec.current_value) !== null && rec.current_value !== rec.value" class="ipm-kv">
              <span class="ipm-kv-k">Giá trị sau điều chỉnh</span><span class="ipm-kv-v ipm-money"><strong>{{ fmtMoney(rec.current_value) }}</strong></span>
            </div>
            <div v-if="rec.acceptance_date || rec.acceptance_no" class="ipm-kv"><span class="ipm-kv-k">Nghiệm thu hoàn thành</span><span class="ipm-kv-v">{{ docRef(rec.acceptance_no, rec.acceptance_date) }}</span></div>
            <div v-if="rec.warranty_months || rec.warranty_end" class="ipm-kv">
              <span class="ipm-kv-k">Bảo hành</span>
              <span class="ipm-kv-v">{{ rec.warranty_months ? `${rec.warranty_months} tháng` : '' }}<template v-if="rec.warranty_end"> · đến {{ fmtDate(rec.warranty_end) }}</template></span>
            </div>
            <div v-if="rec.acceptance_note" class="ipm-kv"><span class="ipm-kv-k">Ghi chú nghiệm thu</span><span class="ipm-kv-v">{{ rec.acceptance_note }}</span></div>
            <div v-if="rec.warranty_note" class="ipm-kv"><span class="ipm-kv-k">Ghi chú bảo hành</span><span class="ipm-kv-v">{{ rec.warranty_note }}</span></div>
            <div v-if="moneyOrNull(rec.settlement_value) !== null" class="ipm-kv"><span class="ipm-kv-k">Giá trị quyết toán</span><span class="ipm-kv-v ipm-money">{{ fmtMoney(rec.settlement_value) }}</span></div>
            <div v-if="rec.note" class="ipm-kv"><span class="ipm-kv-k">Ghi chú</span><span class="ipm-kv-v">{{ rec.note }}</span></div>
          </div>
          <p v-if="rec.values_hidden" class="faint" style="margin: 8px 0 0">Giá trị hợp đồng chỉ hiển thị với người được cấp quyền quản lý hoặc tài chính dự án.</p>
        </div>

        <!-- Số liệu thanh toán: máy chủ chỉ trả cho người có quyền tài chính; vắng mặt thì ẩn hẳn khối này. -->
        <div v-if="rec.disbursed !== undefined" class="ipm-sec">
          <div class="ipm-sec-head">
            <span class="ipm-sec-kicker">Tạm ứng, thanh toán</span>
            <span class="faint tabular">Đã giải ngân {{ fmtPct(rec.paid_pct) }}</span>
          </div>
          <div class="ipm-bar" aria-hidden="true" style="margin-bottom: 10px">
            <div class="ipm-bar-fill" :style="{ width: `${clampPct(rec.paid_pct)}%` }"></div>
          </div>
          <div class="ipm-fig-grid">
            <div class="ipm-fig"><div class="ipm-fig-label">Đã tạm ứng</div><div class="ipm-fig-val">{{ fmtMoney(rec.advance) }}</div></div>
            <div class="ipm-fig"><div class="ipm-fig-label">Đã thanh toán</div><div class="ipm-fig-val">{{ fmtMoney(rec.payment) }}</div></div>
            <div class="ipm-fig"><div class="ipm-fig-label">Đã thu hồi tạm ứng</div><div class="ipm-fig-val">{{ fmtMoney(rec.recovered) }}</div></div>
            <div class="ipm-fig">
              <div class="ipm-fig-label">Tạm ứng chưa thu hồi</div>
              <div class="ipm-fig-val">{{ fmtMoney(rec.advance_outstanding) }}</div>
              <StatusChip v-if="rec.advance_outstanding > 0" tone="review">Còn phải thu hồi</StatusChip>
            </div>
            <div class="ipm-fig"><div class="ipm-fig-label">Tổng đã giải ngân</div><div class="ipm-fig-val">{{ fmtMoney(rec.disbursed) }}</div></div>
            <div class="ipm-fig"><div class="ipm-fig-label">Còn lại</div><div class="ipm-fig-val">{{ fmtMoney(rec.remaining) }}</div></div>
          </div>
        </div>

        <div v-if="(rec.amendments && rec.amendments.length) || can.procure" class="ipm-sec">
          <div class="ipm-sec-head">
            <span class="ipm-sec-kicker">Phụ lục hợp đồng</span>
            <BaseButton v-if="can.procure" variant="secondary" size="sm" @click="ipm.actions.addAmendment(rec)">
              <AppIcon name="plus" :size="14" />
              <span>Thêm phụ lục</span>
            </BaseButton>
          </div>
          <div v-if="rec.amendments && rec.amendments.length" class="ipm-item-list">
            <div v-for="a in rec.amendments" :key="a.id" class="ipm-item">
              <div class="ipm-item-top">
                <span class="ipm-item-title">Phụ lục {{ a.number }}</span>
                <span v-if="moneyOrNull(a.value_change) !== null" class="ipm-item-side ipm-money">{{ a.value_change > 0 ? '+' : '' }}{{ fmtMoney(a.value_change) }}</span>
              </div>
              <div class="ipm-item-meta">Ký ngày {{ fmtDate(a.sign_date) }}<template v-if="a.new_end_date"> · Thời hạn mới {{ fmtDate(a.new_end_date) }}</template></div>
              <div v-if="a.content" class="ipm-item-meta">{{ a.content }}</div>
              <div v-if="can.procure" class="ipm-row-actions">
                <BaseButton variant="ghost" size="sm" @click="ipm.actions.editAmendment(a, rec)">Sửa</BaseButton>
                <BaseButton variant="ghost" size="sm" @click="ipm.actions.deleteAmendment(a)">Xóa</BaseButton>
              </div>
            </div>
          </div>
          <div v-else class="ipm-empty-line">Chưa có phụ lục.</div>
        </div>

        <div v-if="rec.guarantees" class="ipm-sec">
          <div class="ipm-sec-head">
            <span class="ipm-sec-kicker">Bảo lãnh</span>
            <BaseButton v-if="can.finance" variant="secondary" size="sm" @click="ipm.actions.addGuarantee(rec)">
              <AppIcon name="plus" :size="14" />
              <span>Thêm bảo lãnh</span>
            </BaseButton>
          </div>
          <div v-if="rec.guarantees.length" class="ipm-item-list">
            <div v-for="g in rec.guarantees" :key="g.id" class="ipm-item">
              <div class="ipm-item-top">
                <span class="ipm-item-title">{{ g.kind_name }}</span>
                <span class="ipm-item-side">
                  <span class="ipm-money">{{ fmtMoney(g.value) }}</span>
                  <StatusChip :tone="guaranteeTone(g)">{{ guaranteeText(g) }}</StatusChip>
                </span>
              </div>
              <div class="ipm-item-meta">{{ g.bank }}<template v-if="g.number"> · Số {{ g.number }}</template> · Hiệu lực đến {{ fmtDate(g.expiry_date) }}</div>
              <div v-if="can.finance" class="ipm-row-actions">
                <BaseButton v-if="g.status === 'active'" variant="secondary" size="sm" @click="ipm.actions.releaseGuarantee(g, rec)">Giải tỏa bảo lãnh</BaseButton>
                <BaseButton variant="ghost" size="sm" @click="ipm.actions.editGuarantee(g)">Sửa</BaseButton>
                <BaseButton variant="ghost" size="sm" @click="ipm.actions.deleteGuarantee(g)">Xóa</BaseButton>
              </div>
            </div>
          </div>
          <div v-else class="ipm-empty-line">Chưa có bảo lãnh nào.</div>
        </div>

        <div v-if="rec.disbursements" class="ipm-sec">
          <div class="ipm-sec-head">
            <span class="ipm-sec-kicker">Các lần giải ngân</span>
            <BaseButton v-if="can.finance" variant="secondary" size="sm" @click="ipm.actions.addDisbursement({ project_id: rec.project_id, contract_id: rec.id })">
              <AppIcon name="plus" :size="14" />
              <span>Ghi nhận giải ngân</span>
            </BaseButton>
          </div>
          <div v-if="rec.disbursements.length" class="ipm-item-list">
            <div v-for="d in rec.disbursements" :key="d.id" class="ipm-item">
              <div class="ipm-item-top">
                <span class="ipm-item-title"><span class="tabular">{{ fmtDate(d.pay_date) }}</span> · {{ d.kind_name }}</span>
                <span class="ipm-item-side ipm-money"><strong>{{ fmtMoney(d.amount) }}</strong></span>
              </div>
              <div class="ipm-item-meta">
                {{ [d.source_name, d.voucher_no ? `Chứng từ ${d.voucher_no}` : ''].filter(Boolean).join(' · ') || 'Chưa ghi nguồn vốn, chứng từ' }}
                <template v-if="d.advance_recovered"> · Thu hồi tạm ứng {{ fmtMoney(d.advance_recovered) }}</template>
              </div>
              <div v-if="d.content" class="ipm-item-meta">{{ d.content }}</div>
              <div v-if="can.finance" class="ipm-row-actions">
                <BaseButton variant="ghost" size="sm" @click="ipm.actions.editDisbursement(d)">Sửa</BaseButton>
                <BaseButton variant="ghost" size="sm" @click="ipm.actions.deleteDisbursement(d)">Xóa</BaseButton>
              </div>
            </div>
          </div>
          <div v-else class="ipm-empty-line">Hợp đồng chưa có lần giải ngân nào.</div>
        </div>

        <div v-if="(rec.reviews && rec.reviews.length) || (can.procure && rec.contractor_id)" class="ipm-sec">
          <div class="ipm-sec-head">
            <span class="ipm-sec-kicker">Đánh giá thực hiện</span>
            <BaseButton v-if="can.procure && rec.contractor_id" variant="secondary" size="sm" @click="ipm.actions.addContractReview(rec)">
              <AppIcon name="plus" :size="14" />
              <span>Đánh giá</span>
            </BaseButton>
          </div>
          <div v-if="!rec.reviews || !rec.reviews.length" class="ipm-empty-line">Chưa có đánh giá.</div>
          <div v-else class="ipm-item-list">
            <div v-for="v in rec.reviews" :key="v.id" class="ipm-item">
              <div class="ipm-item-top">
                <span class="ipm-item-title tabular">{{ fmtDate(v.review_date) }}</span>
                <span class="ipm-item-side"><StatusChip :tone="tone('rating', v.rating)">{{ v.rating_name }}</StatusChip></span>
              </div>
              <div class="ipm-item-meta">{{ v.reviewer_name || '—' }}<template v-if="v.score !== null && v.score !== undefined"> · {{ v.score }} điểm</template><template v-if="v.content"> · {{ v.content }}</template></div>
              <div v-if="can.procure" class="ipm-row-actions">
                <BaseButton variant="ghost" size="sm" @click="ipm.actions.editReview(v)">Sửa</BaseButton>
                <BaseButton variant="ghost" size="sm" @click="ipm.actions.deleteReview(v)">Xóa</BaseButton>
              </div>
            </div>
          </div>
        </div>

        <div v-if="can.values" class="ipm-sec">
          <AttachmentsPanel entity="ipm_contract" :entity-id="rec.id" :can-upload="!!can.procure" />
        </div>
        <IpmHistory v-if="can.values" kind="contracts" :record-id="rec.id" />
      </template>

      <!-- NHÀ THẦU -->
      <template v-else>
        <div class="ipm-sec">
          <div class="ipm-sec-kicker" style="margin-bottom: 4px">Thông tin nhà thầu</div>
          <div class="ipm-kv-list">
            <div class="ipm-kv"><span class="ipm-kv-k">Mã số thuế</span><span class="ipm-kv-v mono">{{ rec.tax_code || '—' }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Địa chỉ</span><span class="ipm-kv-v">{{ rec.address || '—' }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Người đại diện</span><span class="ipm-kv-v">{{ [rec.representative, rec.rep_title].filter(Boolean).join(' — ') || '—' }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Điện thoại</span><span class="ipm-kv-v tabular">{{ rec.phone || '—' }}</span></div>
            <div class="ipm-kv"><span class="ipm-kv-k">Thư điện tử</span><span class="ipm-kv-v">{{ rec.email || '—' }}</span></div>
            <div v-if="rec.note" class="ipm-kv"><span class="ipm-kv-k">Ghi chú</span><span class="ipm-kv-v">{{ rec.note }}</span></div>
          </div>
        </div>

        <div class="ipm-sec">
          <div class="ipm-sec-kicker" style="margin-bottom: 10px">Hợp đồng đã ký</div>
          <div v-if="rec.contracts && rec.contracts.length" class="ipm-item-list">
            <button v-for="c in rec.contracts" :key="c.id" type="button" class="ipm-item" @click="ipm.openRecord('contract', c.id)">
              <div class="ipm-item-top">
                <span class="ipm-item-title">HĐ {{ c.number }}<template v-if="c.name"> — {{ c.name }}</template></span>
                <span class="ipm-item-side">
                  <span v-if="moneyOrNull(c.current_value ?? c.value) !== null" class="ipm-money">{{ fmtMoney(c.current_value ?? c.value) }}</span>
                  <StatusChip :tone="tone('contract', c.status)">{{ c.status_name }}</StatusChip>
                </span>
              </div>
              <div class="ipm-item-meta">{{ c.project_code }} · Ký ngày {{ fmtDate(c.sign_date) }}</div>
            </button>
          </div>
          <div v-else class="ipm-empty-line">Nhà thầu chưa có hợp đồng nào.</div>
        </div>

        <div v-if="rec.packages && rec.packages.length" class="ipm-sec">
          <div class="ipm-sec-kicker" style="margin-bottom: 10px">Gói thầu đã trúng</div>
          <div class="ipm-item-list">
            <button v-for="g in rec.packages" :key="g.id" type="button" class="ipm-item" @click="ipm.openRecord('package', g.id)">
              <div class="ipm-item-top">
                <span class="ipm-item-title">{{ g.name }}</span>
                <span v-if="moneyOrNull(g.award_price) !== null" class="ipm-item-side ipm-money">{{ fmtMoney(g.award_price) }}</span>
              </div>
              <div class="ipm-item-meta">{{ g.project_code }} · QĐ kết quả {{ docRef(g.award_decision_no, g.award_decision_date) }}</div>
            </button>
          </div>
        </div>

        <div v-if="(rec.reviews && rec.reviews.length) || can.procure" class="ipm-sec">
          <div class="ipm-sec-head">
            <span class="ipm-sec-kicker">Đánh giá thực hiện</span>
            <BaseButton v-if="can.procure" variant="secondary" size="sm" @click="ipm.actions.addReview(rec)">
              <AppIcon name="plus" :size="14" />
              <span>Đánh giá</span>
            </BaseButton>
          </div>
          <div v-if="!rec.reviews || !rec.reviews.length" class="ipm-empty-line">Chưa có đánh giá.</div>
          <div v-else class="ipm-item-list">
            <div v-for="v in rec.reviews" :key="v.id" class="ipm-item">
              <div class="ipm-item-top">
                <span class="ipm-item-title tabular">{{ fmtDate(v.review_date) }}<template v-if="v.contract_number"> · HĐ {{ v.contract_number }}</template></span>
                <span class="ipm-item-side"><StatusChip :tone="tone('rating', v.rating)">{{ v.rating_name }}</StatusChip></span>
              </div>
              <div class="ipm-item-meta">{{ v.reviewer_name || '—' }}<template v-if="v.score !== null && v.score !== undefined"> · {{ v.score }} điểm</template><template v-if="v.content"> · {{ v.content }}</template></div>
              <div v-if="can.procure" class="ipm-row-actions">
                <BaseButton variant="ghost" size="sm" @click="ipm.actions.editReview(v)">Sửa</BaseButton>
                <BaseButton variant="ghost" size="sm" @click="ipm.actions.deleteReview(v)">Xóa</BaseButton>
              </div>
            </div>
          </div>
        </div>
      </template>
    </div>

    <template #footer>
      <template v-if="rec && !loading && !error">
        <template v-if="kind === 'package' && can.procure">
          <BaseButton size="sm" @click="ipm.actions.editPackage(rec)">Sửa gói thầu</BaseButton>
          <BaseButton variant="secondary" size="sm" @click="ipm.actions.packageResult(rec)">Ghi kết quả lựa chọn nhà thầu</BaseButton>
          <BaseButton variant="danger" size="sm" @click="ipm.actions.deletePackage(rec)">Xóa</BaseButton>
        </template>
        <template v-else-if="kind === 'contract' && (can.procure || can.finance)">
          <BaseButton v-if="can.procure" size="sm" @click="ipm.actions.editContract(rec)">Sửa hợp đồng</BaseButton>
          <BaseButton v-if="can.finance" variant="secondary" size="sm" @click="ipm.actions.addDisbursement({ project_id: rec.project_id, contract_id: rec.id })">Ghi nhận giải ngân</BaseButton>
          <BaseButton v-if="can.procure" variant="danger" size="sm" @click="ipm.actions.deleteContract(rec)">Xóa</BaseButton>
        </template>
        <template v-else-if="kind === 'contractor' && can.procure">
          <BaseButton size="sm" @click="ipm.actions.editContractor(rec)">Sửa nhà thầu</BaseButton>
          <BaseButton variant="danger" size="sm" @click="ipm.actions.deleteContractor(rec)">Xóa</BaseButton>
        </template>
        <span v-else class="faint">Chỉ xem theo phạm vi quyền được cấp.</span>
      </template>
    </template>
  </DetailDrawer>
</template>

<script setup>
import { computed, inject, ref, watch } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import IpmHistory from './IpmHistory.vue';
import { ipmApi } from '@/api/ipm';
import { clampPct, docRef, errText, fmtDate, fmtMoney, fmtPct, money, moneyOrNull, tone } from './ipmUtil';

const props = defineProps({
  open: { type: Boolean, default: false },
  kind: { type: String, default: 'package' }, // package | contract | contractor
  recordId: { type: Number, default: null }
});
defineEmits(['close']);

const ipm = inject('ipmCtx');

const FETCH = { package: ipmApi.package, contract: ipmApi.contract, contractor: ipmApi.contractor };
const FALLBACK_TITLE = { package: 'Chi tiết gói thầu', contract: 'Chi tiết hợp đồng', contractor: 'Chi tiết nhà thầu' };

const rec = ref(null);
const loading = ref(false);
const error = ref('');
let seq = 0;

// Hợp đồng và nhà thầu có cờ `perms` riêng trong chi tiết; gói thầu dùng cờ của `/api/ipm/meta`.
const can = computed(() => (rec.value && rec.value.perms) || ipm.perms.value || {});

const headTitle = computed(() => {
  const r = rec.value;
  if (!r) return FALLBACK_TITLE[props.kind] || 'Chi tiết';
  if (props.kind === 'contract') return `Hợp đồng số ${r.number}${r.name ? ` — ${r.name}` : ''}`;
  return r.name || FALLBACK_TITLE[props.kind];
});

const lastRating = computed(() => {
  const list = rec.value && rec.value.reviews;
  return props.kind === 'contractor' && Array.isArray(list) && list.length ? list[0] : null;
});

function guaranteeTone(g) {
  if (g.status !== 'active') return 'todo';
  if (g.days_left !== null && g.days_left !== undefined && g.days_left < 0) return 'danger';
  const soon = Math.max(30, ...((ipm.meta.value?.options?.guarantee_remind_days) || []));
  if (g.days_left !== null && g.days_left !== undefined && g.days_left <= soon) return 'review';
  return 'doing';
}

function guaranteeText(g) {
  if (g.status !== 'active') return g.status_name || 'Đã giải tỏa';
  if (g.days_left === null || g.days_left === undefined) return g.status_name || 'Đang hiệu lực';
  if (g.days_left < 0) return `Hết hạn ${Math.abs(g.days_left)} ngày`;
  return `Còn ${g.days_left} ngày`;
}

async function load(soft = false) {
  const id = props.recordId;
  const fetcher = FETCH[props.kind];
  if (!id || !fetcher) return;
  seq += 1;
  const my = seq;
  error.value = '';
  if (soft !== true) {
    rec.value = null;
    loading.value = true;
  }
  try {
    const d = await fetcher(id);
    if (my === seq) rec.value = d;
  } catch (e) {
    if (my === seq) {
      rec.value = null;
      error.value = errText(e, 'Không tải được chi tiết');
    }
  } finally {
    if (my === seq) loading.value = false;
  }
}

watch(
  () => [props.open, props.kind, props.recordId],
  ([isOpen, kind, id], old) => {
    if (isOpen && id && (!old || !old[0] || old[1] !== kind || old[2] !== id)) load();
  },
  { immediate: true }
);
watch(
  () => ipm.version.value,
  () => {
    if (props.open && props.recordId) load(true);
  }
);
</script>
