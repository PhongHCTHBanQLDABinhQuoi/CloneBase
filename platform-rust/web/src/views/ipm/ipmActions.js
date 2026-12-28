// Thao tác nghiệp vụ của phân hệ Dự án đầu tư: mở biểu mẫu / hộp xác nhận rồi gọi API.
// Nút bấm chỉ hiện theo cờ `perm` máy chủ trả; máy chủ vẫn là nơi quyết định quyền.
import { reactive } from 'vue';
import { api } from '@/api/client';
import { ipmApi } from '@/api/ipm';
import {
  amendmentForm, capitalPlanForm, contractForm, contractorForm, decisionForm, disbursementForm, guaranteeForm, legalForm,
  milestoneForm, notesForm, packageForm, packageResultForm, progressForm, projectForm, reviewForm, stageForm
} from './ipmForms';
import { enumLabel, enumOptions, errText, fmtDate, fmtMoney, todayStr } from './ipmUtil';

export function createActions({ meta, perms, lists, thisYear, toast, openForm, askConfirm, refresh, openProject, openRecord, closeDrawers }) {
  // Danh bạ cho ô "Cán bộ / Phòng phụ trách", dự án Công việc. Lỗi → ẩn ô tương ứng.
  const dirs = reactive({ loaded: false, users: [], departments: [], taskProjects: [] });

  async function ensureDirs() {
    if (dirs.loaded) return;
    const [u, d, t] = await Promise.allSettled([
      api.get('/api/directory/users'),
      api.get('/api/directory/departments'),
      meta.value && meta.value.has_tasks ? api.get('/api/tasks/projects') : Promise.resolve([])
    ]);
    const list = (r) => (r.status === 'fulfilled' && Array.isArray(r.value) ? r.value : []);
    dirs.users = list(u).filter((x) => !x.is_guest && (!x.status || x.status === 'active'))
      .map((x) => ({ label: x.department_name ? `${x.full_name} — ${x.department_name}` : x.full_name, value: x.id }));
    dirs.departments = list(d).filter((x) => !x.deleted_at).map((x) => ({ label: x.name, value: x.id }));
    dirs.taskProjects = list(t).map((x) => ({ label: x.name, value: x.id }));
    dirs.loaded = true;
  }

  /** Giữ lựa chọn hiện tại trong danh sách dù không còn trong danh bạ. */
  function withCurrent(options, id, label) {
    if (!id || options.some((o) => o.value === id)) return options;
    return [...options, { label: label || `#${id}`, value: id }];
  }

  function need(list, message) {
    if (list.length) return true;
    toast.push(message, 'danger');
    return false;
  }
  const needProjects = () => need(lists.projects, 'Chưa có dự án nào — hãy thêm dự án trước.');
  const needContractors = () => need(lists.contractors, 'Chưa có nhà thầu nào — hãy thêm nhà thầu ở mục “Nhà thầu” trước.');

  function remove(title, message, detail, run, done) {
    askConfirm({ title, message, detail, label: title, okText: `Đã ${title.toLowerCase()}`, run, done });
  }

  const actions = {
    // ── Dự án ──
    async addProject() {
      await ensureDirs();
      const f = projectForm(meta.value, dirs);
      openForm({
        title: 'Thêm dự án đầu tư', fields: f.fields, initial: f.defaults, validate: f.validate, submitLabel: 'Thêm dự án', okText: 'Đã thêm dự án',
        run: (body) => ipmApi.createProject(body),
        after: (res) => { if (res && res.id) openProject(res.id); }
      });
    },
    async editProject(p) {
      await ensureDirs();
      const f = projectForm(meta.value, {
        users: withCurrent(dirs.users, p.officer_id, p.officer_name),
        departments: withCurrent(dirs.departments, p.department_id, p.department_name),
        taskProjects: withCurrent(dirs.taskProjects, p.task_project_id, p.task_project && p.task_project.name)
      });
      openForm({
        title: `Sửa dự án ${p.code}`, mode: 'edit', fields: f.fields, initial: p, validate: f.validate, okText: 'Đã lưu dự án',
        run: (body) => ipmApi.updateProject(p.id, body)
      });
    },
    changeStage(p) {
      openForm({
        title: 'Chuyển giai đoạn, trạng thái dự án', mode: 'edit', width: '480px', fields: stageForm(meta.value).fields, initial: { phase: p.phase, status: p.status },
        note: `Dự án ${p.code}. Việc chuyển giai đoạn, trạng thái được ghi vào nhật ký hệ thống; trạng thái “Dừng thực hiện” dùng thay cho xóa khi dự án đã phát sinh hợp đồng, vốn.`,
        submitLabel: 'Xác nhận chuyển', okText: 'Đã chuyển giai đoạn, trạng thái dự án',
        run: (body) => ipmApi.updateProject(p.id, body)
      });
    },
    updateProgress(p) {
      const f = progressForm(meta.value, todayStr(meta.value));
      openForm({
        title: 'Cập nhật khối lượng hoàn thành', width: '480px', fields: f.fields, initial: { ...f.defaults, percent: p.progress_pct }, validate: f.validate,
        note: `Dự án ${p.code}. Mỗi lần cập nhật được lưu vào nhật ký tiến độ.`, submitLabel: 'Cập nhật', okText: 'Đã cập nhật tiến độ',
        run: (body) => ipmApi.addProgress(p.id, body)
      });
    },
    deleteProject(p) {
      remove('Xóa dự án', `Xóa dự án ${p.code} — ${p.name}?`,
        'Dự án đã có hợp đồng, kế hoạch vốn, giải ngân hoặc hồ sơ bồi thường sẽ không xóa được. Thao tác này không hoàn tác được từ giao diện.',
        () => ipmApi.deleteProject(p.id), closeDrawers);
    },

    // ── Quyết định ──
    addDecision(p) {
      const f = decisionForm(meta.value, !!(p.perms && p.perms.values));
      openForm({
        title: `Thêm quyết định — ${p.code}`, fields: f.fields, initial: f.defaults, submitLabel: 'Thêm quyết định', okText: 'Đã thêm quyết định',
        run: (body) => ipmApi.createDecision(p.id, body)
      });
    },
    editDecision(d, p) {
      const f = decisionForm(meta.value, !!(p.perms && p.perms.values));
      openForm({
        title: `Sửa quyết định số ${d.number}`, mode: 'edit', fields: f.fields, initial: d, okText: 'Đã lưu quyết định',
        run: (body) => ipmApi.updateDecision(d.id, body)
      });
    },
    deleteDecision(d) {
      remove('Xóa quyết định', `Xóa quyết định số ${d.number}?`, '', () => ipmApi.deleteDecision(d.id));
    },

    // ── Hồ sơ pháp lý ──
    addLegal(p) {
      const f = legalForm(meta.value);
      openForm({
        title: `Thêm thủ tục pháp lý — ${p.code}`, fields: f.fields, initial: { ...f.defaults, phase: p.phase }, submitLabel: 'Thêm thủ tục', okText: 'Đã thêm thủ tục',
        run: (body) => ipmApi.createLegal(p.id, body)
      });
    },
    editLegal(item) {
      openForm({
        title: 'Sửa thủ tục pháp lý', mode: 'edit', fields: legalForm(meta.value).fields, initial: item, okText: 'Đã lưu thủ tục',
        run: (body) => ipmApi.updateLegal(item.id, body)
      });
    },
    deleteLegal(item) {
      remove('Xóa thủ tục', `Xóa thủ tục “${item.name}”?`, '', () => ipmApi.deleteLegal(item.id));
    },
    loadLegalTemplate(p) {
      openForm({
        title: `Nạp thủ tục pháp lý mẫu — ${p.code}`, width: '480px',
        fields: [{ key: 'phase', label: 'Giai đoạn cần nạp', type: 'select', required: true, full: true, options: [{ label: 'Tất cả giai đoạn', value: 'all' }, ...enumOptions(meta.value, 'phases')] }],
        initial: { phase: 'all' },
        note: 'Thủ tục đã có cùng tên được bỏ qua. Sau khi nạp, muốn gỡ phải xóa từng thủ tục.',
        submitLabel: 'Nạp thủ tục mẫu', okText: (r) => `Đã nạp ${(r && r.added) || 0} thủ tục mẫu`,
        run: (body) => ipmApi.legalTemplate(p.id, { phase: body.phase === 'all' ? null : body.phase })
      });
    },
    async setLegalStatus(item, status) {
      try {
        await ipmApi.updateLegal(item.id, { status });
        toast.push(`Đã chuyển “${item.name}” sang ${enumLabel(meta.value, 'legal_status', status).toLowerCase()}`, 'ok');
        await refresh();
      } catch (e) {
        toast.push(errText(e, 'Không cập nhật được hồ sơ pháp lý'), 'danger', 5000);
      }
    },

    // ── Mốc tiến độ ──
    addMilestone(p) {
      const f = milestoneForm(meta.value);
      openForm({
        title: `Thêm mốc tiến độ — ${p.code}`, fields: f.fields, initial: f.defaults, submitLabel: 'Thêm mốc', okText: 'Đã thêm mốc tiến độ',
        run: (body) => ipmApi.createMilestone(p.id, body)
      });
    },
    editMilestone(m) {
      openForm({
        title: 'Sửa mốc tiến độ', mode: 'edit', fields: milestoneForm(meta.value).fields, initial: m, okText: 'Đã lưu mốc tiến độ',
        run: (body) => ipmApi.updateMilestone(m.id, body)
      });
    },
    deleteMilestone(m) {
      remove('Xóa mốc tiến độ', `Xóa mốc “${m.name}”?`, '', () => ipmApi.deleteMilestone(m.id));
    },

    // ── Gói thầu ──
    addPackage(preset = {}) {
      if (!needProjects()) return;
      const f = packageForm(meta.value, lists.projects, !!perms.value.values);
      openForm({
        title: 'Thêm gói thầu', fields: f.fields, initial: { ...f.defaults, ...preset }, submitLabel: 'Thêm gói thầu', okText: 'Đã thêm gói thầu',
        run: (body) => ipmApi.createPackage(body)
      });
    },
    editPackage(g) {
      const f = packageForm(meta.value, lists.projects, !!perms.value.values);
      openForm({
        title: 'Sửa gói thầu', mode: 'edit', fields: f.fields, initial: g, okText: 'Đã lưu gói thầu',
        run: (body) => ipmApi.updatePackage(g.id, body)
      });
    },
    packageResult(g) {
      if (!needContractors()) return;
      openForm({
        title: 'Kết quả lựa chọn nhà thầu', width: '560px', fields: packageResultForm(lists.contractors, !!perms.value.values).fields,
        initial: { contractor_id: g.contractor_id, award_price: g.award_price, award_decision_no: g.award_decision_no, award_decision_date: g.award_decision_date },
        note: `Gói thầu: ${g.name}. Lưu kết quả sẽ chuyển gói thầu sang trạng thái “Đã có kết quả”.`,
        submitLabel: 'Lưu kết quả', okText: 'Đã cập nhật kết quả lựa chọn nhà thầu',
        run: (body) => ipmApi.packageResult(g.id, body)
      });
    },
    deletePackage(g) {
      remove('Xóa gói thầu', `Xóa gói thầu “${g.name}”?`, 'Gói thầu đã có hợp đồng sẽ không xóa được.', () => ipmApi.deletePackage(g.id), closeDrawers);
    },

    // ── Nhà thầu, đánh giá ──
    addContractor() {
      const f = contractorForm();
      openForm({
        title: 'Thêm nhà thầu', fields: f.fields, validate: f.validate, submitLabel: 'Thêm nhà thầu', okText: 'Đã thêm nhà thầu',
        run: (body) => ipmApi.createContractor(body)
      });
    },
    editContractor(k) {
      const f = contractorForm();
      openForm({
        title: 'Sửa nhà thầu', mode: 'edit', fields: f.fields, initial: k, validate: f.validate, okText: 'Đã lưu nhà thầu',
        run: (body) => ipmApi.updateContractor(k.id, body)
      });
    },
    deleteContractor(k) {
      remove('Xóa nhà thầu', `Xóa nhà thầu “${k.name}” khỏi danh mục?`, 'Nhà thầu đã có hợp đồng hoặc kết quả trúng thầu sẽ không xóa được.',
        () => ipmApi.deleteContractor(k.id), closeDrawers);
    },
    addReview(k) {
      const f = reviewForm(meta.value, k.contracts, todayStr(meta.value));
      openForm({
        title: `Đánh giá thực hiện — ${k.name}`, fields: f.fields, initial: f.defaults, submitLabel: 'Lưu đánh giá', okText: 'Đã lưu đánh giá',
        run: (body) => ipmApi.createReview(k.id, body)
      });
    },
    addContractReview(c) {
      const f = reviewForm(meta.value, [c], todayStr(meta.value));
      openForm({
        title: `Đánh giá thực hiện — HĐ ${c.number}`, fields: f.fields, initial: { ...f.defaults, contract_id: c.id }, submitLabel: 'Lưu đánh giá', okText: 'Đã lưu đánh giá',
        run: (body) => ipmApi.createReview(c.contractor_id, body)
      });
    },
    editReview(v) {
      const f = reviewForm(meta.value, [], todayStr(meta.value));
      openForm({
        title: `Sửa đánh giá ngày ${fmtDate(v.review_date)}`, mode: 'edit', fields: f.fields.filter((x) => x.key !== 'contract_id'), initial: v, okText: 'Đã lưu đánh giá',
        run: (body) => ipmApi.updateReview(v.id, body)
      });
    },
    deleteReview(v) {
      remove('Xóa đánh giá', `Xóa đánh giá ngày ${fmtDate(v.review_date)}?`, '', () => ipmApi.deleteReview(v.id));
    },

    // ── Hợp đồng, phụ lục, bảo lãnh ──
    addContract(preset = {}) {
      if (!needProjects() || !needContractors()) return;
      const f = contractForm(meta.value, lists, !!perms.value.values, false);
      openForm({
        title: 'Thêm hợp đồng', fields: f.fields, initial: preset, validate: f.validate, submitLabel: 'Thêm hợp đồng', okText: 'Đã thêm hợp đồng',
        run: (body) => ipmApi.createContract(body),
        after: (res) => { if (res && res.id && !preset.project_id) openRecord('contract', res.id); }
      });
    },
    editContract(c) {
      const f = contractForm(meta.value, lists, !!(c.perms ? c.perms.values : perms.value.values), true);
      openForm({
        title: `Sửa hợp đồng số ${c.number}`, mode: 'edit', fields: f.fields, initial: c, validate: f.validate, okText: 'Đã lưu hợp đồng',
        run: (body) => ipmApi.updateContract(c.id, body)
      });
    },
    deleteContract(c) {
      remove('Xóa hợp đồng', `Xóa hợp đồng số ${c.number}?`, 'Hợp đồng đã có tạm ứng, thanh toán sẽ không xóa được.', () => ipmApi.deleteContract(c.id), closeDrawers);
    },
    addAmendment(c) {
      openForm({
        title: `Thêm phụ lục — HĐ ${c.number}`, fields: amendmentForm(!!c.perms?.values).fields, submitLabel: 'Thêm phụ lục', okText: 'Đã thêm phụ lục',
        run: (body) => ipmApi.createAmendment(c.id, body)
      });
    },
    editAmendment(a, c) {
      openForm({
        title: `Sửa phụ lục ${a.number}`, mode: 'edit', fields: amendmentForm(!!c.perms?.values).fields, initial: a, okText: 'Đã lưu phụ lục',
        run: (body) => ipmApi.updateAmendment(a.id, body)
      });
    },
    deleteAmendment(a) {
      remove('Xóa phụ lục', `Xóa phụ lục ${a.number}?`, '', () => ipmApi.deleteAmendment(a.id));
    },
    addGuarantee(c) {
      const f = guaranteeForm(meta.value);
      openForm({
        title: `Thêm bảo lãnh — HĐ ${c.number}`, fields: f.fields, initial: f.defaults, validate: f.validate, submitLabel: 'Thêm bảo lãnh', okText: 'Đã thêm bảo lãnh',
        run: (body) => ipmApi.createGuarantee(c.id, body)
      });
    },
    editGuarantee(g) {
      const f = guaranteeForm(meta.value, true);
      openForm({
        title: `Sửa ${String(g.kind_name || 'bảo lãnh').toLowerCase()}`, mode: 'edit', fields: f.fields, initial: g, validate: f.validate, okText: 'Đã lưu bảo lãnh',
        run: (body) => ipmApi.updateGuarantee(g.id, body)
      });
    },
    releaseGuarantee(g, c) {
      askConfirm({
        title: 'Giải tỏa bảo lãnh', message: `Ghi nhận đã giải tỏa, hoàn trả ${String(g.kind_name || 'bảo lãnh').toLowerCase()}${c ? ` của hợp đồng số ${c.number}` : ''}?`,
        detail: 'Bảo lãnh đã giải tỏa sẽ không còn được nhắc hạn.', label: 'Giải tỏa', variant: 'accent', okText: 'Đã giải tỏa bảo lãnh',
        run: () => ipmApi.updateGuarantee(g.id, { status: 'released' })
      });
    },
    deleteGuarantee(g) {
      remove('Xóa bảo lãnh', `Xóa ${String(g.kind_name || 'bảo lãnh').toLowerCase()} này?`, '', () => ipmApi.deleteGuarantee(g.id));
    },

    // ── Vốn, giải ngân ──
    async addDisbursement(preset = {}) {
      if (!needProjects()) return;
      const f = disbursementForm(meta.value, lists, todayStr(meta.value));
      // Phiếu đề xuất đã duyệt làm căn cứ: tùy chọn, hoặc bắt buộc nếu Phòng KH–TC bật quy định này.
      try {
        const [rule, list] = await Promise.all([ipmApi.paymentApproval(), ipmApi.paymentRequests()]);
        const options = (list.items || []).map((r) => ({ label: `${r.code} — ${r.title}`, value: r.id }));
        if (options.length || rule.required) {
          f.fields.push({ key: 'request_id', label: 'Phiếu đề xuất đã duyệt (căn cứ)', type: 'select', full: true, required: !!rule.required, options, hint: rule.required ? 'Bắt buộc: chỉ liệt kê phiếu đã duyệt, chưa dùng cho lần giải ngân khác.' : undefined });
        }
      } catch {
        // Không đọc được danh sách phiếu thì vẫn mở biểu mẫu; máy chủ kiểm lại khi lưu.
      }
      openForm({
        title: 'Ghi nhận giải ngân', fields: f.fields, initial: { ...f.defaults, ...preset }, validate: f.validate, submitLabel: 'Ghi nhận', okText: 'Đã ghi nhận giải ngân',
        note: 'Số liệu giải ngân dùng để tính tỷ lệ so với kế hoạch vốn và cảnh báo chậm giải ngân — kiểm tra kỹ số tiền trước khi lưu.',
        run: (body) => ipmApi.createDisbursement(body)
      });
    },
    editDisbursement(d) {
      const f = disbursementForm(meta.value, lists, todayStr(meta.value));
      openForm({
        title: 'Sửa lần giải ngân', mode: 'edit', fields: f.fields, initial: d, validate: f.validate, okText: 'Đã lưu lần giải ngân',
        run: (body) => ipmApi.updateDisbursement(d.id, body)
      });
    },
    deleteDisbursement(d) {
      askConfirm({
        title: 'Xóa lần giải ngân', message: `Xóa lần ${String(d.kind_name || 'giải ngân').toLowerCase()} ngày ${fmtDate(d.pay_date)}, số tiền ${fmtMoney(d.amount)}?`,
        detail: 'Tỷ lệ giải ngân sẽ được tính lại.', label: 'Xóa lần giải ngân', okText: 'Đã xóa lần giải ngân',
        run: () => ipmApi.deleteDisbursement(d.id)
      });
    },
    addPlan(preset = {}) {
      if (!needProjects()) return;
      const f = capitalPlanForm(meta.value, lists.projects, thisYear.value);
      openForm({
        title: 'Thêm kế hoạch vốn', fields: f.fields, initial: { ...f.defaults, ...preset }, validate: f.validate, submitLabel: 'Thêm kế hoạch vốn', okText: 'Đã thêm kế hoạch vốn',
        run: (body) => ipmApi.createPlan(body)
      });
    },
    editPlan(x) {
      const f = capitalPlanForm(meta.value, lists.projects, thisYear.value);
      openForm({
        title: 'Sửa kế hoạch vốn', mode: 'edit', fields: f.fields, initial: x, validate: f.validate, okText: 'Đã lưu kế hoạch vốn',
        run: (body) => ipmApi.updatePlan(x.id, body)
      });
    },
    deletePlan(x) {
      askConfirm({
        title: 'Xóa kế hoạch vốn', message: `Xóa dòng kế hoạch vốn năm ${x.year} (${String(x.kind_name || '').toLowerCase()}), số vốn ${fmtMoney(x.amount)}?`,
        detail: `Nguồn ${x.source_name || 'chưa xác định'}.`, label: 'Xóa kế hoạch vốn', okText: 'Đã xóa kế hoạch vốn',
        run: () => ipmApi.deletePlan(x.id)
      });
    },

    // ── Báo cáo, nhắc hạn ──
    editNotes(row, periodKey) {
      openForm({
        title: `Vướng mắc, kiến nghị — ${row.code || row.name}`, fields: notesForm().fields, initial: { issues: row.issues, proposals: row.proposals },
        okText: 'Đã lưu nội dung báo cáo',
        // Máy chủ ghi đè cả hai nội dung nên luôn gửi đủ (form gửi ở chế độ `create`, ô trống = xóa).
        run: (body) => ipmApi.reportNotes({ project_id: row.id, period_key: periodKey, ...body })
      });
    },
    runReminders() {
      askConfirm({
        title: 'Chạy nhắc hạn', message: 'Gửi thông báo nhắc bảo lãnh sắp hết hạn và mốc tiến độ sắp đến hạn?',
        detail: 'Mỗi mốc chỉ được nhắc một lần.', label: 'Gửi nhắc hạn', variant: 'accent',
        run: async () => {
          const r = await ipmApi.runReminders();
          return `Đã nhắc ${(r && r.guarantees) || 0} bảo lãnh, ${(r && r.milestones) || 0} mốc tiến độ`;
        }
      });
    }
  };
  return actions;
}
