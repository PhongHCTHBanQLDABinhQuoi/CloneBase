'use strict';
/**
 * BỘ TIÊU CHÍ ĐÁNH GIÁ, XẾP LOẠI CHẤT LƯỢNG THEO HIỆU QUẢ CÔNG VIỆC (KPI)
 * Căn cứ: QĐ 09/QĐ-BQLDA-HCTH ngày 28/5/2026 — Quy chế (Điều 6, 7, 8, 11) và Hướng dẫn chấm điểm (Điều 3–7, Mẫu 1A, 1B, 2A, 2B).
 *
 * Định nghĩa trong mã, CÓ PHIÊN BẢN. Khóa tiêu chí (key) và mã mẫu phiếu (form code) là ỔN ĐỊNH — phiếu đã lập lưu
 * `criteria_version`, nên khi quy chế thay đổi chỉ THÊM phiên bản mới vào VERSIONS, không sửa phiên bản cũ.
 * Tệp này thuần dữ liệu (không truy cập CSDL) — dùng chung cho máy chủ, bộ tính điểm và kiểm thử đơn vị.
 */

const CURRENT_VERSION = 'QD09-2026-v1';
const SOURCE = 'QĐ 09/QĐ-BQLDA-HCTH ngày 28/5/2026';

const GROUPS = {
  I: 'Ý thức tổ chức kỷ luật, phẩm chất đạo đức',
  II: 'Năng lực và kỹ năng',
  III: 'Kết quả thực hiện chức trách, nhiệm vụ được giao',
};

/** Bảng mức điểm theo tỷ lệ % (Quy chế Điều 6 khoản 3). min: tỷ lệ tối thiểu (%) để đạt mức. */
const LEVELS = {
  so_luong: [
    { value: 15, min: 100, label: 'Hoàn thành 100%' },
    { value: 10, min: 95, label: 'Từ 95% đến dưới 100%' },
    { value: 5, min: 90, label: 'Từ 90% đến dưới 95%' },
    { value: 0, min: 0, label: 'Dưới 90%' },
  ],
  tien_do: [
    { value: 15, min: 100, label: '100% đúng tiến độ được giao' },
    { value: 10, min: 95, label: 'Từ 95% đến dưới 100%' },
    { value: 5, min: 90, label: 'Từ 90% đến dưới 95%' },
    { value: 0, min: 0, label: 'Dưới 90%' },
  ],
  chat_luong: [
    { value: 30, min: 95, label: 'Từ 95% đến 100%' },
    { value: 25, min: 90, label: 'Từ 90% đến dưới 95%' },
    { value: 20, min: 80, label: 'Từ 80% đến dưới 90%' },
    { value: 15, min: 75, label: 'Từ 75% đến dưới 80%' },
    { value: 10, min: 70, label: 'Từ 70% đến dưới 75%' },
    { value: 0, min: 0, label: 'Dưới 70%' },
  ],
};

const NOTE_1B_19 = '⚠️ Mẫu 1B in tổng nhóm “Năng lực và kỹ năng” là 19 điểm (7 + 6 + 6) trong khi Điều 7 khoản 2 Quy chế ghi 20 điểm. '
  + 'Hệ thống đang tính theo các dòng thành phần 7 + 6 + 6 = 19 điểm (tổng tối đa của phiếu 1B là 99 điểm). Đề nghị Phòng Hành chính - Tổng hợp đối chiếu, trình Giám đốc thống nhất.';

// ----------------------------------------------------------------------------------------------- Nhóm I
const Y_1A = [
  { key: 'y_thoi_gian', group: 'I', no: '1', max: 5, label: 'Chấp hành nghiêm về thời gian làm việc', ref: 'Quy chế Điều 6.1; Hướng dẫn Điều 4 khoản 1.a' },
  { key: 'y_ky_cuong', group: 'I', no: '2', max: 6, label: 'Tuân thủ tính thứ bậc, kỷ cương và trật tự hành chính. Nghiêm túc thực hiện công việc, nhiệm vụ được giao', ref: 'Hướng dẫn Điều 4 khoản 1.b' },
  { key: 'y_ung_xu', group: 'I', no: '3', max: 5, label: 'Thực hiện tốt về giao tiếp và ứng xử đối với Nhân dân; đối với cấp trên, cấp dưới và đồng nghiệp', ref: 'Hướng dẫn Điều 4 khoản 1.c' },
  { key: 'y_dac_thu', group: 'I', no: '4', max: 4, label: 'Việc thực hiện Quy tắc ứng xử của CC, VC và NLĐ làm việc trong các cơ quan hành chính, ĐVSNCL trên địa bàn Thành phố; Quy tắc ứng xử của ngành, lĩnh vực (nhóm tiêu chí đặc thù)', ref: 'Hướng dẫn Điều 4 khoản 2' },
];
const Y_1B = [
  { key: 'y_thoi_gian', group: 'I', no: '1', max: 5, label: 'Chấp hành nghiêm về thời gian làm việc', ref: 'Quy chế Điều 7.1' },
  { key: 'y_noi_quy', group: 'I', no: '2', max: 6, label: 'Không vi phạm pháp luật, nội quy, quy chế làm việc của cơ quan, đơn vị', ref: 'Quy chế Điều 7.1' },
  { key: 'y_thai_do', group: 'I', no: '3', max: 4, label: 'Thái độ nghiêm túc thực hiện công việc, nhiệm vụ được giao', ref: 'Quy chế Điều 7.1' },
  { key: 'y_ung_xu', group: 'I', no: '4', max: 5, label: 'Tuân thủ tính thứ bậc, kỷ cương nơi công tác. Thực hiện tốt quy định về giao tiếp và ứng xử đối với VC, NLĐ và cá nhân, tổ chức đến liên hệ công tác', ref: 'Quy chế Điều 7.1' },
];

// ----------------------------------------------------------------------------------------------- Nhóm II
const NL_LD = [
  { key: 'nl_tap_hop', group: 'II', no: '5', max: 1, label: 'Có năng lực tập hợp VC, NLĐ xây dựng đơn vị/bộ phận đoàn kết, thống nhất', ref: 'Hướng dẫn Điều 5 khoản 1.a' },
  { key: 'nl_chi_dao', group: 'II', no: '6', max: 2, label: 'Chỉ đạo, điều hành, kiểm soát việc thực hiện nhiệm vụ của đơn vị/bộ phận đảm bảo kịp thời, không bỏ sót nhiệm vụ', ref: 'Hướng dẫn Điều 5 khoản 1.b; Điều 4 khoản 1.b(iii)' },
  { key: 'nl_bao_cao', group: 'II', no: '7', max: 2, label: 'Báo cáo kịp thời, chính xác với lãnh đạo về tình hình, kết quả thực hiện nhiệm vụ được giao', ref: 'Hướng dẫn Điều 5 khoản 1.c' },
  { key: 'nl_phoi_hop', group: 'II', no: '8', max: 2, label: 'Phối hợp, tạo lập mối quan hệ tốt với cá nhân, tổ chức có liên quan trong thực hiện nhiệm vụ', ref: 'Hướng dẫn Điều 5 khoản 1.d' },
  { key: 'nl_vuot_tien_do', group: 'II', no: '9', max: 5, auto: 'vuot_tien_do', label: 'Có nhiệm vụ hoàn thành vượt tiến độ, có chất lượng và hiệu quả (tỷ lệ trên 20% → điểm tối đa; từ 20% trở xuống → Giám đốc quyết định)', ref: 'Quy chế Điều 6.2.a; Hướng dẫn Điều 5 khoản 1.đ' },
  { key: 'nl_sang_tao', group: 'II', no: '10', max: 5, auto: 'sang_tao', label: 'Sáng tạo, cải tiến phương pháp làm việc, nâng cao hiệu quả công việc', ref: 'Hướng dẫn Điều 5 khoản 1.e' },
  { key: 'nl_cds', group: 'II', no: '10a', max: 3, label: 'Thực hiện tốt chức trách, nhiệm vụ về triển khai chủ trương, quy định, chỉ đạo của cấp có thẩm quyền về đột phá phát triển khoa học và công nghệ, đổi mới sáng tạo, chuyển đổi số quốc gia và các định hướng chiến lược, đột phá khác', ref: 'Hướng dẫn Điều 5 khoản 1.g' },
];
const NL_CM = [
  { key: 'nl_nghien_cuu', group: 'II', no: '5', max: 1, label: 'Chủ động nghiên cứu, cập nhật kịp thời các kiến thức pháp luật và chuyên môn nghiệp vụ để tham mưu, tổ chức thực hiện công việc có chất lượng', ref: 'Hướng dẫn Điều 5 khoản 2.a' },
  { key: 'nl_de_xuat', group: 'II', no: '6', max: 2, label: 'Chủ động đề xuất tham mưu giải quyết công việc', ref: 'Hướng dẫn Điều 5 khoản 2.b' },
  { key: 'nl_bao_cao', group: 'II', no: '7', max: 2, label: 'Báo cáo kịp thời, chính xác với lãnh đạo về tình hình, kết quả thực hiện nhiệm vụ được giao', ref: 'Hướng dẫn Điều 5 khoản 2.c' },
  { key: 'nl_phoi_hop', group: 'II', no: '8', max: 2, label: 'Phối hợp, tạo lập mối quan hệ tốt với cá nhân, tổ chức có liên quan trong thực hiện nhiệm vụ', ref: 'Hướng dẫn Điều 5 khoản 2.d' },
  { key: 'nl_vuot_tien_do', group: 'II', no: '9', max: 8, auto: 'vuot_tien_do', label: 'Có nhiệm vụ hoàn thành vượt tiến độ, có chất lượng và hiệu quả (tỷ lệ trên 20% → điểm tối đa; từ 20% trở xuống → Giám đốc quyết định)', ref: 'Quy chế Điều 6.2.b; Hướng dẫn Điều 5 khoản 2.đ' },
  { key: 'nl_sang_tao', group: 'II', no: '10', max: 5, auto: 'sang_tao', label: 'Sáng tạo, cải tiến phương pháp làm việc, nâng cao hiệu quả công việc', ref: 'Hướng dẫn Điều 5 khoản 2.e' },
];
const NL_1B = [
  { key: 'nl_trach_nhiem', group: 'II', no: '5', max: 7, label: 'Có tinh thần trách nhiệm, chủ động đề xuất tham mưu lãnh đạo giải quyết công việc được giao', ref: 'Quy chế Điều 7.2' },
  { key: 'nl_bao_cao', group: 'II', no: '6', max: 6, label: 'Báo cáo kịp thời, chính xác với lãnh đạo về tình hình, kết quả thực hiện nhiệm vụ', ref: 'Quy chế Điều 7.2' },
  { key: 'nl_phoi_hop', group: 'II', no: '7', max: 6, label: 'Phối hợp, tạo lập mối quan hệ tốt với cá nhân, tổ chức có liên quan trong thực hiện nhiệm vụ', ref: 'Quy chế Điều 7.2' },
];

// ----------------------------------------------------------------------------------------------- Nhóm III
const KQ_1A = [
  { key: 'kq_so_luong', group: 'III', no: '11', max: 15, type: 'level', levels: LEVELS.so_luong, auto: 'so_luong', label: 'Tỷ lệ số lượng công việc, sản phẩm hoàn thành', ref: 'Quy chế Điều 6.3.a' },
  { key: 'kq_tien_do', group: 'III', no: '12', max: 15, type: 'level', levels: LEVELS.tien_do, auto: 'tien_do', label: 'Tỷ lệ công việc, sản phẩm bảo đảm tiến độ', ref: 'Quy chế Điều 6.3.b' },
  { key: 'kq_chat_luong', group: 'III', no: '13', max: 30, type: 'level', levels: LEVELS.chat_luong, auto: 'chat_luong', label: 'Tỷ lệ công việc, sản phẩm bảo đảm chất lượng được cấp có thẩm quyền xác nhận', ref: 'Quy chế Điều 6.3.c' },
];
const KQ_1B = {
  LX: { position: 'A. Vị trí Lái xe', items: [
    'Đưa đón lãnh đạo, CC, VC và vận chuyển tài liệu, trang thiết bị đi và đến đúng địa điểm, thời gian theo yêu cầu',
    'Tuân thủ pháp luật về an toàn giao thông, đảm bảo an toàn cho người và tài liệu, trang thiết bị; xử lý tốt các sự cố phát sinh',
    'Đảm bảo phương tiện trong tình trạng sử dụng tốt; thường xuyên kiểm tra, bảo dưỡng định kỳ; sử dụng vật tư, thiết bị, nhiên liệu hiệu quả, tiết kiệm',
  ] },
  BV: { position: 'B. Vị trí Bảo vệ', items: [
    'Đảm bảo trật tự trong khuôn viên cơ quan, không xảy ra mất trật tự; hướng dẫn khách đến liên hệ công tác đúng quy định',
    'Đảm bảo an toàn về tài sản, không xảy ra mất mát hoặc hư hỏng, hao tổn do nguyên nhân chủ quan',
    'Thực hiện tốt quy định về phòng cháy, chữa cháy, ứng phó sự cố, tình huống khẩn cấp theo nhiệm vụ được phân công',
  ] },
  TV: { position: 'C. Vị trí Lễ tân, phục vụ; Tạp vụ', items: [
    'Hoàn thành nhiệm vụ vệ sinh, đảm bảo sạch sẽ, ngăn nắp trong khuôn viên; không để xảy ra ô nhiễm, mất vệ sinh trong khu vực được phân công',
    'Tuân thủ quy trình đảm bảo an toàn lao động, vệ sinh công sở, phòng chống dịch bệnh',
    'Bảo quản, sử dụng tốt dụng cụ làm việc; sử dụng đúng mục đích, tiết kiệm và hiệu quả các trang thiết bị',
  ] },
  KHAC: { position: 'D. Các vị trí khác', items: [
    'Hoàn thành đầy đủ các nhiệm vụ được cấp có thẩm quyền giao, đảm bảo chất lượng và hiệu quả',
    'Tuân thủ quy trình đảm bảo an toàn lao động, vệ sinh công sở, phòng cháy, chữa cháy',
    'Bảo quản, sử dụng tốt vật tư, dụng cụ làm việc; sử dụng đúng mục đích, tiết kiệm, hiệu quả',
  ] },
};
function kq1B(pos) {
  const def = KQ_1B[pos];
  return def.items.map((label, i) => ({
    key: `kq_${pos.toLowerCase()}_${i + 1}`, group: 'III', no: String(8 + i), max: 20, label, ref: `Quy chế Điều 7.3 (${def.position})`,
  }));
}

function form(code, def) {
  const criteria = def.criteria.map((c) => ({ type: 'score', step: 0.5, ...c }));
  const groupMax = { I: 0, II: 0, III: 0 };
  for (const c of criteria) groupMax[c.group] += c.max;
  return { code, ...def, criteria, groupMax, total: groupMax.I + groupMax.II + groupMax.III };
}

const FORMS_V1 = {
  '1A_LD': form('1A_LD', {
    mau: '1A', peerMau: '2A', jobGroup: 'leader',
    name: 'Mẫu 1A — VC, NLĐ giữ chức vụ lãnh đạo, quản lý',
    short: '1A, Lãnh đạo, quản lý', position: null,
    criteria: [...Y_1A, ...NL_LD, ...KQ_1A],
  }),
  '1A_CM': form('1A_CM', {
    mau: '1A', peerMau: '2A', jobGroup: 'professional',
    name: 'Mẫu 1A — VC, NLĐ chuyên môn, nghiệp vụ (không giữ chức vụ lãnh đạo, quản lý)',
    short: '1A, Chuyên môn, nghiệp vụ', position: null,
    criteria: [...Y_1A, ...NL_CM, ...KQ_1A],
  }),
};
for (const [pos, kind] of [['LX', 'driver'], ['BV', 'guard'], ['TV', 'janitor'], ['KHAC', 'other']]) {
  FORMS_V1[`1B_${pos}`] = form(`1B_${pos}`, {
    mau: '1B', peerMau: '2B', jobGroup: 'support', supportKind: kind,
    name: `Mẫu 1B — NLĐ hỗ trợ, phục vụ: ${KQ_1B[pos].position}`,
    short: `1B, ${KQ_1B[pos].position.replace(/^[A-D]\. Vị trí /, '').replace(/^D\. /, '')}`, position: KQ_1B[pos].position,
    criteria: [...Y_1B, ...NL_1B, ...kq1B(pos)],
    warning: NOTE_1B_19,
  });
}

const VERSIONS = { [CURRENT_VERSION]: { version: CURRENT_VERSION, source: SOURCE, forms: FORMS_V1 } };

/** Chọn mẫu phiếu theo nhóm vị trí việc làm của người dùng (users.job_group / users.support_kind). */
function formCodeFor(user) {
  const g = user && user.job_group;
  if (g === 'leader') return '1A_LD';
  if (g === 'support') {
    return { driver: '1B_LX', guard: '1B_BV', janitor: '1B_TV' }[user.support_kind] || '1B_KHAC';
  }
  return '1A_CM';
}
function getForm(code, version = CURRENT_VERSION) {
  const v = VERSIONS[version] || VERSIONS[CURRENT_VERSION];
  return v.forms[code] || null;
}
const isForm1B = (code) => String(code || '').startsWith('1B');
const isLeaderForm = (code) => code === '1A_LD';

// ===============================================================================================
// DANH MỤC HÀNH VI VI PHẠM & MỨC TRỪ ĐIỂM (Hướng dẫn chấm điểm Điều 4, 5; Quy chế Điều 7.1.b, 7.3.b)
//  scope : 'common' (mọi mẫu) | '1A' (1A_LD, 1A_CM) | 'LD' (1A_LD) | 'CM' (1A_CM) | '1B' (mọi 1B) | 'all'
//  target: khóa tiêu chí áp dụng cho 1A; target1B cho 1B. choose: người ghi sổ chọn tiêu chí trong nhóm.
//  points: điểm trừ/lần; 'full' = trừ toàn bộ điểm tối đa của tiêu chí; min = mức tối thiểu (được nhập cao hơn).
//  p1B   : điểm trừ/lần đối với Mẫu 1B (Quy chế Điều 7.1.b: trừ 01 điểm/lần vi phạm ở từng tiêu chí).
//  counter: bộ đếm căn cứ HẠ 01 BẬC tự động — late30 (≥05 lần/tháng), unpaid (≥05 ngày/tháng), flag (≥03 lần/tháng).
//  criticism / reminder / discipline: cờ mặc định (văn bản phê bình / văn bản nhắc nhở / kỷ luật).
// ===============================================================================================
const CATALOG = [
  // ---- Nhóm I — 1.a Thời gian làm việc (5đ)
  { code: 'tg_muon_duoi30', scope: 'common', section: 'I.1.a — Thời gian làm việc', target: 'y_thoi_gian', target1B: 'y_thoi_gian', points: 1, p1B: 1,
    label: 'Đi muộn hoặc về sớm dưới 30 phút so với thời gian làm việc quy định', ref: 'HD Điều 4.1.a(i)' },
  { code: 'tg_muon_tu30', scope: 'common', section: 'I.1.a — Thời gian làm việc', target: 'y_thoi_gian', target1B: 'y_thoi_gian', points: 2, p1B: 1, counter: 'late30',
    label: 'Đi muộn hoặc về sớm từ 30 phút trở lên (từ 05 lần/tháng → hạ 01 bậc xếp loại)', ref: 'HD Điều 4.1.a(i)' },
  { code: 'tg_muon_ly_do', scope: 'common', section: 'I.1.a — Thời gian làm việc', target: 'y_thoi_gian', target1B: 'y_thoi_gian', points: 1, p1B: 1,
    label: 'Đi muộn/về sớm do sự cố khách quan, lý do chính đáng được Giám đốc chấp thuận, vẫn làm việc thời gian còn lại', ref: 'HD Điều 4.1.a(i)' },
  { code: 'tg_nghi_kp_nua', scope: 'common', section: 'I.1.a — Thời gian làm việc', target: 'y_thoi_gian', target1B: 'y_thoi_gian', points: 2, p1B: 1, counter: 'unpaid', counterWeight: 0.5,
    label: 'Nghỉ không phép 1/2 ngày làm việc', ref: 'HD Điều 4.1.a(ii)' },
  { code: 'tg_nghi_kp_ngay', scope: 'common', section: 'I.1.a — Thời gian làm việc', target: 'y_thoi_gian', target1B: 'y_thoi_gian', points: 'full', p1B: 1, counter: 'unpaid', counterWeight: 1,
    label: 'Nghỉ không phép 01 ngày làm việc (trừ toàn bộ 5,0 điểm; từ 05 ngày/tháng → hạ 01 bậc)', ref: 'HD Điều 4.1.a(ii)' },
  { code: 'tg_hop_muon', scope: 'common', section: 'I.1.a — Hội họp, Lễ chào cờ', target: 'y_thoi_gian', target1B: 'y_thoi_gian', points: 0.5, p1B: 1,
    label: 'Đến muộn từ 15 phút trở lên tại cuộc họp, hội nghị, sinh hoạt không có lý do chính đáng', ref: 'HD Điều 4.1.a(iii)' },
  { code: 'tg_vang_hop', scope: 'common', section: 'I.1.a — Hội họp, Lễ chào cờ', target: 'y_thoi_gian', target1B: 'y_thoi_gian', points: 1, p1B: 1,
    label: 'Vắng mặt tại cuộc họp, hội nghị, sinh hoạt không có lý do chính đáng', ref: 'HD Điều 4.1.a(iii)' },
  { code: 'tg_vang_chao_co', scope: 'common', section: 'I.1.a — Hội họp, Lễ chào cờ', target: 'y_thoi_gian', target1B: 'y_thoi_gian', points: 1, p1B: 1, counter: 'flag',
    label: 'Vắng mặt Lễ chào cờ đầu tuần không có lý do chính đáng (từ 03 lần/tháng → hạ 01 bậc)', ref: 'HD Điều 4.1.a(iii)' },
  // ---- Nhóm I — 1.b Kỷ cương, tiến độ, chất lượng tham mưu (6đ)
  { code: 'kc_tre_han_1_3', scope: '1A', section: 'I.1.b — Tiến độ giải quyết công việc', target: 'y_ky_cuong', points: 0.5,
    label: 'Trễ hạn từ 01 đến 03 ngày làm việc so với thời hạn quy định hoặc được giao', ref: 'HD Điều 4.1.b(i)' },
  { code: 'kc_tre_han_4_5', scope: '1A', section: 'I.1.b — Tiến độ giải quyết công việc', target: 'y_ky_cuong', points: 1,
    label: 'Trễ hạn từ 04 đến 05 ngày làm việc', ref: 'HD Điều 4.1.b(i)' },
  { code: 'kc_tre_han_tren5', scope: '1A', section: 'I.1.b — Tiến độ giải quyết công việc', target: 'y_ky_cuong', points: 1.5,
    label: 'Trễ hạn trên 05 ngày làm việc', ref: 'HD Điều 4.1.b(i)' },
  { code: 'kc_loi_the_thuc', scope: '1A', section: 'I.1.b — Chất lượng tham mưu, soạn thảo', target: 'y_ky_cuong', points: 0.5,
    label: 'Hồ sơ, văn bản có lỗi về thể thức hoặc kỹ thuật trình bày', ref: 'HD Điều 4.1.b(ii)' },
  { code: 'kc_chinh_sua_2lan', scope: '1A', section: 'I.1.b — Chất lượng tham mưu, soạn thảo', target: 'y_ky_cuong', points: 1,
    label: 'Hồ sơ, văn bản phải chỉnh sửa từ 02 lần trở lên do nội dung chưa bảo đảm chất lượng', ref: 'HD Điều 4.1.b(ii)' },
  { code: 'kc_tra_lai_chu_quan', scope: '1A', section: 'I.1.b — Chất lượng tham mưu, soạn thảo', target: 'y_ky_cuong', points: 1.5, min: true, demoteOptional: true,
    label: 'Hồ sơ, văn bản bị trả lại, phải làm lại do lỗi chủ quan hoặc tham mưu không đúng quy định (tối thiểu 1,5đ; Giám đốc quyết định mức trừ hoặc hạ 01 bậc)', ref: 'HD Điều 4.1.b(ii)' },
  { code: 'kc_ra_soat_truc_tiep', scope: '1A', section: 'I.1.b — Sai sót phát hiện trước khi ban hành', target: 'y_ky_cuong', points: 1,
    label: 'Lãnh đạo Ban/Phòng HCTH phát hiện sai sót trước khi ban hành — cá nhân trực tiếp thực hiện', ref: 'HD Điều 4.1.b(iii)' },
  { code: 'kc_nhac_nho_truc_tiep', scope: '1A', section: 'I.1.b — Văn bản nhắc nhở', target: 'y_ky_cuong', points: 2, reminder: true,
    label: 'Hồ sơ, văn bản bị cơ quan có thẩm quyền ban hành văn bản NHẮC NHỞ — cá nhân trực tiếp thực hiện', ref: 'HD Điều 4.1.b(iii)' },
  { code: 'kc_phe_binh_truc_tiep', scope: '1A', section: 'I.1.b — Văn bản phê bình', target: 'y_ky_cuong', points: 'full', criticism: true,
    label: 'Hồ sơ, văn bản bị cơ quan có thẩm quyền ban hành văn bản PHÊ BÌNH — cá nhân trực tiếp thực hiện (trừ toàn bộ 6,0đ)', ref: 'HD Điều 4.1.b(iii)' },
  // ---- Người giữ chức vụ lãnh đạo, quản lý: trừ vào tiêu chí “Chỉ đạo, điều hành, kiểm soát…” (điểm b khoản 1 Điều 5 HD)
  { code: 'ld_ra_soat_ky_nhay', scope: 'LD', section: 'Lãnh đạo, quản lý — trách nhiệm ký nháy', target: 'nl_chi_dao', points: 0.5,
    label: 'Sai sót phát hiện trước khi ban hành — cán bộ quản lý trực tiếp kiểm tra, ký nháy', ref: 'HD Điều 4.1.b(iii)' },
  { code: 'ld_nhac_nho_ky_nhay', scope: 'LD', section: 'Lãnh đạo, quản lý — văn bản nhắc nhở', target: 'nl_chi_dao', points: 1, reminder: true,
    label: 'Văn bản nhắc nhở — cán bộ quản lý trực tiếp ký nháy', ref: 'HD Điều 4.1.b(iii)' },
  { code: 'ld_nhac_nho_tp', scope: 'LD', section: 'Lãnh đạo, quản lý — văn bản nhắc nhở', target: 'nl_chi_dao', points: 0.5, reminder: true,
    label: 'Văn bản nhắc nhở — Trưởng phòng (trường hợp cấp phó ký nháy)', ref: 'HD Điều 4.1.b(iii)' },
  { code: 'ld_nhac_nho_pgd', scope: 'LD', section: 'Lãnh đạo, quản lý — văn bản nhắc nhở', target: 'nl_chi_dao', points: 1, reminder: true,
    label: 'Văn bản nhắc nhở — Phó Giám đốc Ban được phân công phụ trách lĩnh vực', ref: 'HD Điều 4.1.b(iii)' },
  { code: 'ld_nhac_nho_gd', scope: 'LD', section: 'Lãnh đạo, quản lý — văn bản nhắc nhở', target: 'nl_chi_dao', points: 0.5, reminder: true,
    label: 'Văn bản nhắc nhở — Giám đốc Ban chịu trách nhiệm liên đới', ref: 'HD Điều 4.1.b(iii)' },
  { code: 'ld_phe_binh_ky_nhay', scope: 'LD', section: 'Lãnh đạo, quản lý — văn bản phê bình', target: 'nl_chi_dao', points: 'full', criticism: true,
    label: 'Văn bản phê bình — cán bộ quản lý trực tiếp ký nháy (trừ toàn bộ điểm tiêu chí)', ref: 'HD Điều 4.1.b(iii)' },
  { code: 'ld_phe_binh_tp', scope: 'LD', section: 'Lãnh đạo, quản lý — văn bản phê bình', target: 'nl_chi_dao', points: 1, criticism: true,
    label: 'Văn bản phê bình — Trưởng phòng (trường hợp cấp phó ký nháy)', ref: 'HD Điều 4.1.b(iii)' },
  { code: 'ld_phe_binh_pgd', scope: 'LD', section: 'Lãnh đạo, quản lý — văn bản phê bình', target: 'nl_chi_dao', points: 'full', criticism: true,
    label: 'Văn bản phê bình — Phó Giám đốc Ban phụ trách lĩnh vực (trừ toàn bộ điểm tiêu chí)', ref: 'HD Điều 4.1.b(iii)' },
  { code: 'ld_phe_binh_gd', scope: 'LD', section: 'Lãnh đạo, quản lý — văn bản phê bình', target: 'nl_chi_dao', points: 1, criticism: true,
    label: 'Văn bản phê bình — Giám đốc Ban chịu trách nhiệm liên đới', ref: 'HD Điều 4.1.b(iii)' },
  // ---- Nhóm I — 1.c Giao tiếp, ứng xử (5đ)
  { code: 'ux_trang_phuc', scope: 'common', section: 'I.1.c — Giao tiếp, ứng xử', target: 'y_ung_xu', target1B: 'y_ung_xu', points: 1, p1B: 1,
    label: 'Không chấp hành quy định về trang phục công sở hoặc không đeo thẻ viên chức, thẻ NLĐ trong thời gian làm việc', ref: 'HD Điều 4.1.c' },
  { code: 'ux_khong_chuan_muc', scope: 'common', section: 'I.1.c — Giao tiếp, ứng xử', target: 'y_ung_xu', target1B: 'y_ung_xu', points: 2, p1B: 1,
    label: 'Hành vi, thái độ, lời nói không chuẩn mực trong giao tiếp, ứng xử; gây mất đoàn kết nội bộ', ref: 'HD Điều 4.1.c' },
  { code: 'ux_sach_nhieu', scope: 'common', section: 'I.1.c — Giao tiếp, ứng xử', target: 'y_ung_xu', target1B: 'y_ung_xu', points: 'full', p1B: 1, demoteOptional: true,
    label: 'Gây phiền hà, sách nhiễu, cửa quyền; phát ngôn, cung cấp thông tin không đúng quy định; ảnh hưởng uy tín, hình ảnh của Ban (trừ toàn bộ 5,0đ; GĐ có thể hạ 01 bậc)', ref: 'HD Điều 4.1.c' },
  // ---- Nhóm I — 2. Đặc thù (4đ)
  { code: 'dt_quy_tac', scope: '1A', section: 'I.2 — Nhóm tiêu chí đặc thù', target: 'y_dac_thu', points: 1, min: true, demoteOptional: true,
    label: 'Vi phạm Quy tắc ứng xử của CB, CC, VC, NLĐ trên địa bàn TP.HCM hoặc của ngành, lĩnh vực (tối thiểu 1,0đ; Giám đốc quyết định)', ref: 'HD Điều 4 khoản 2' },
  // ---- Nhóm II — Năng lực và kỹ năng: lãnh đạo, quản lý
  { code: 'nl_ld_mat_doan_ket', scope: 'LD', section: 'II.1.a — Tập hợp, đoàn kết', target: 'nl_tap_hop', points: 'full',
    label: 'Để xảy ra mất đoàn kết nội bộ; vi phạm nguyên tắc tập trung dân chủ (trừ toàn bộ 1,0đ)', ref: 'HD Điều 5.1.a' },
  { code: 'nl_ld_cham_xu_ly', scope: 'LD', section: 'II.1.a — Tập hợp, đoàn kết', target: 'nl_tap_hop', points: 0.5,
    label: 'Chậm nắm bắt, chậm xử lý mâu thuẫn nội bộ dẫn đến phản ánh, kiến nghị có căn cứ', ref: 'HD Điều 5.1.a' },
  { code: 'nl_ld_cham_1_2', scope: 'LD', section: 'II.1.b — Chỉ đạo, điều hành', target: 'nl_chi_dao', points: 1,
    label: 'Phân công không rõ, không kiểm tra, đôn đốc dẫn đến chậm tiến độ 01–02 nhiệm vụ', ref: 'HD Điều 5.1.b' },
  { code: 'nl_ld_qua_han_3', scope: 'LD', section: 'II.1.b — Chỉ đạo, điều hành', target: 'nl_chi_dao', points: 'full',
    label: 'Để xảy ra từ 03 nhiệm vụ quá hạn trở lên, bỏ sót hoặc không hoàn thành nhiệm vụ do chủ quan (trừ toàn bộ 2,0đ)', ref: 'HD Điều 5.1.b' },
  { code: 'nl_ld_cds_1_2', scope: 'LD', section: 'II.1.g — KHCN, ĐMST, chuyển đổi số', target: 'nl_cds', points: 1,
    label: 'Chậm triển khai hoặc không hoàn thành 01–02 nhiệm vụ, chỉ tiêu KHCN, đổi mới sáng tạo, chuyển đổi số', ref: 'HD Điều 5.1.g' },
  { code: 'nl_ld_cds_3', scope: 'LD', section: 'II.1.g — KHCN, ĐMST, chuyển đổi số', target: 'nl_cds', points: 2,
    label: 'Không hoàn thành từ 03 nhiệm vụ, chỉ tiêu trở lên hoặc ảnh hưởng tiến độ nhiệm vụ chung', ref: 'HD Điều 5.1.g' },
  { code: 'nl_ld_cds_khong', scope: 'LD', section: 'II.1.g — KHCN, ĐMST, chuyển đổi số', target: 'nl_cds', points: 'full',
    label: 'Không tổ chức triển khai hoặc không hoàn thành nhiệm vụ do nguyên nhân chủ quan (trừ toàn bộ 3,0đ)', ref: 'HD Điều 5.1.g' },
  // ---- Nhóm II — chuyên môn, nghiệp vụ
  { code: 'nl_cm_sai_sot', scope: 'CM', section: 'II.2.a — Nghiên cứu, cập nhật kiến thức', target: 'nl_nghien_cuu', points: 0.5,
    label: 'Hồ sơ có sai sót phải chỉnh sửa do áp dụng chưa đúng quy định, chưa ảnh hưởng tiến độ', ref: 'HD Điều 5.2.a' },
  { code: 'nl_cm_ap_dung_sai', scope: 'CM', section: 'II.2.a — Nghiên cứu, cập nhật kiến thức', target: 'nl_nghien_cuu', points: 'full',
    label: 'Áp dụng VBQPPL hết hiệu lực, bị thay thế, bãi bỏ hoặc áp dụng sai quy định (trừ toàn bộ 1,0đ)', ref: 'HD Điều 5.2.a' },
  { code: 'nl_cm_nhac_de_xuat', scope: 'CM', section: 'II.2.b — Chủ động đề xuất', target: 'nl_de_xuat', points: 1,
    label: 'Chưa chủ động đề xuất phương án xử lý, để lãnh đạo nhắc nhở 01–02 lần', ref: 'HD Điều 5.2.b' },
  { code: 'nl_cm_khong_tham_muu', scope: 'CM', section: 'II.2.b — Chủ động đề xuất', target: 'nl_de_xuat', points: 'full',
    label: 'Không chủ động tham mưu; để công việc tồn đọng, chậm tiến độ do chủ quan (trừ toàn bộ 2,0đ)', ref: 'HD Điều 5.2.b' },
  // ---- Nhóm II — dùng chung lãnh đạo và chuyên môn
  { code: 'nl_bao_cao_cham', scope: '1A', section: 'II — Báo cáo', target: 'nl_bao_cao', points: 1,
    label: 'Chậm thực hiện chế độ báo cáo hoặc báo cáo có sai sót phải chỉnh sửa 01–02 lần', ref: 'HD Điều 5.1.c; 5.2.c' },
  { code: 'nl_bao_cao_nang', scope: '1A', section: 'II — Báo cáo', target: 'nl_bao_cao', points: 'full',
    label: 'Không báo cáo; chậm báo cáo từ 03 lần; báo cáo sai số liệu, không trung thực (trừ toàn bộ 2,0đ)', ref: 'HD Điều 5.1.c; 5.2.c' },
  { code: 'nl_phoi_hop_cham', scope: '1A', section: 'II — Phối hợp', target: 'nl_phoi_hop', points: 1,
    label: 'Chậm phối hợp, chậm phản hồi công việc thuộc trách nhiệm phối hợp 01–02 lần', ref: 'HD Điều 5.1.d; 5.2.d' },
  { code: 'nl_phoi_hop_nang', scope: '1A', section: 'II — Phối hợp', target: 'nl_phoi_hop', points: 'full',
    label: 'Không thực hiện trách nhiệm phối hợp; đùn đẩy; tồn đọng hồ sơ từ 03 lần (trừ toàn bộ 2,0đ)', ref: 'HD Điều 5.1.d; 5.2.d' },
  // ---- Mẫu 1B — NLĐ hỗ trợ, phục vụ (Quy chế Điều 7)
  { code: 'hb_vi_pham_y_thuc', scope: '1B', section: '1B — Ý thức tổ chức kỷ luật', choose: 'I', points: 1,
    label: '(Mẫu 1B) Vi phạm tiêu chí nhóm Ý thức tổ chức kỷ luật — trừ 01 điểm/lần (chọn tiêu chí)', ref: 'Quy chế Điều 7.1.b' },
  { code: 'hb_nhac_nho', scope: '1B', section: '1B — Kết quả thực hiện nhiệm vụ', choose: 'III', points: 2, reminder: true,
    label: '(Mẫu 1B) Vi phạm bị cấp có thẩm quyền hoặc cấp trên NHẮC NHỞ — trừ 02 điểm/lần/tiêu chí (chọn tiêu chí)', ref: 'Quy chế Điều 7.3.b' },
  { code: 'hb_phe_binh', scope: '1B', section: '1B — Kết quả thực hiện nhiệm vụ', choose: 'III', points: 4, criticism: true,
    label: '(Mẫu 1B) Bị PHÊ BÌNH, KHIỂN TRÁCH bằng văn bản — trừ 04 điểm/lần/tiêu chí (chọn tiêu chí)', ref: 'Quy chế Điều 7.3.b' },
  // ---- Chung
  { code: 'ky_luat', scope: 'all', section: 'Kỷ luật', points: 0, discipline: true, noCriterion: true,
    label: 'Bị kỷ luật, bị khởi tố, tạm giữ, tạm giam chờ kết luận của cơ quan có thẩm quyền (xếp loại Không hoàn thành nhiệm vụ)', ref: 'Quy chế Điều 8 khoản 4' },
  { code: 'khac', scope: 'all', section: 'Khác', choose: '*', points: 0, min: true,
    label: 'Hành vi khác chưa được quy định (Phòng HCTH tổng hợp, báo cáo Giám đốc quyết định mức trừ)', ref: 'HD Điều 3 khoản 4.đ' },
];
const CATALOG_MAP = Object.fromEntries(CATALOG.map((c) => [c.code, c]));

function catalogApplies(item, formCode) {
  if (!item) return false;
  switch (item.scope) {
    case 'common': case 'all': return true;
    case '1A': return !isForm1B(formCode);
    case 'LD': return formCode === '1A_LD';
    case 'CM': return formCode === '1A_CM';
    case '1B': return isForm1B(formCode);
    default: return false;
  }
}

/**
 * Xác định tiêu chí bị trừ và mức trừ/lần của một hành vi đối với một mẫu phiếu.
 * opts: { criterion_key (khi hành vi cho chọn tiêu chí), points (khi mức là tối thiểu/khác) }
 * Trả về { ok, error, criterion_key, points, group }.
 */
function resolveViolation(code, formCode, opts = {}, version = CURRENT_VERSION) {
  const item = CATALOG_MAP[code];
  if (!item) return { ok: false, error: 'Hành vi vi phạm không có trong danh mục' };
  if (!catalogApplies(item, formCode)) return { ok: false, error: 'Hành vi này không áp dụng cho mẫu phiếu của người bị ghi nhận' };
  const f = getForm(formCode, version);
  if (!f) return { ok: false, error: 'Không xác định được mẫu phiếu' };
  if (item.noCriterion) return { ok: true, criterion_key: null, points: 0, group: null, item };
  let key;
  if (item.choose) {
    key = opts.criterion_key;
    const c = f.criteria.find((x) => x.key === key);
    if (!c || (item.choose !== '*' && c.group !== item.choose)) return { ok: false, error: 'Cần chọn tiêu chí bị trừ điểm phù hợp với hành vi' };
  } else {
    key = isForm1B(formCode) ? (item.target1B || null) : item.target;
  }
  const crit = f.criteria.find((x) => x.key === key);
  if (!crit) return { ok: false, error: 'Tiêu chí bị trừ không có trong mẫu phiếu của người này' };
  let points;
  if (isForm1B(formCode) && item.p1B !== undefined) points = item.p1B;
  else if (item.points === 'full') points = crit.max;
  else points = item.points;
  if (item.min || item.code === 'khac') {
    const p = Number(opts.points);
    if (opts.points !== undefined && opts.points !== null && opts.points !== '' && Number.isFinite(p)) {
      if (p < points) return { ok: false, error: `Mức trừ tối thiểu của hành vi này là ${String(points).replace('.', ',')} điểm/lần` };
      if (p > crit.max) return { ok: false, error: `Mức trừ không vượt quá điểm tối đa của tiêu chí (${crit.max})` };
      points = p;
    } else if (item.code === 'khac') return { ok: false, error: 'Cần nhập mức điểm trừ/lần cho hành vi khác' };
  }
  if (Math.abs(points * 2 - Math.round(points * 2)) > 1e-9) return { ok: false, error: 'Mức điểm trừ phải là bội số của 0,5' };
  return { ok: true, criterion_key: key, points, group: crit.group, item };
}

/** Danh mục rút gọn gửi giao diện. */
function catalogForClient() {
  return CATALOG.map((c) => ({
    code: c.code, scope: c.scope, section: c.section, label: c.label, ref: c.ref, points: c.points, p1B: c.p1B, min: !!c.min,
    choose: c.choose || null, counter: c.counter || null, criticism: !!c.criticism, reminder: !!c.reminder, discipline: !!c.discipline,
    demoteOptional: !!c.demoteOptional, noCriterion: !!c.noCriterion,
  }));
}

const RANKS = {
  HTXS: { code: 'HTXS', label: 'Hoàn thành xuất sắc nhiệm vụ', short: 'HTXSNV', range: 'Từ 90 đến 100 điểm', min: 90, tntt: 100, color: 'green' },
  HTT: { code: 'HTT', label: 'Hoàn thành tốt nhiệm vụ', short: 'HTTNV', range: 'Từ 75 đến dưới 90 điểm', min: 75, tntt: 80, color: 'blue' },
  HT: { code: 'HT', label: 'Hoàn thành nhiệm vụ', short: 'HTNV', range: 'Từ 50 đến dưới 75 điểm', min: 50, tntt: 0, color: 'orange' },
  KHT: { code: 'KHT', label: 'Không hoàn thành nhiệm vụ', short: 'KHTNV', range: 'Dưới 50 điểm', min: 0, tntt: 0, color: 'red' },
};
const RANK_ORDER = ['KHT', 'HT', 'HTT', 'HTXS'];

/** Thông số dùng cho bộ tính điểm (Hướng dẫn Điều 3, 4). */
const RULES = {
  extraDeductionCapPerMonth: 10, // trừ bổ sung tối đa 10 điểm/tháng/người — HD Điều 3 khoản 2.b
  extraGroups: ['I'], // chỉ nhóm Ý thức mới trừ bổ sung — HD Điều 3 khoản 1.c, 1.d
  demoteLate30Times: 5, // đi muộn/về sớm ≥30' từ 05 lần/tháng — HD Điều 4.1.a(i)
  demoteUnpaidDays: 5, // nghỉ không phép từ 05 ngày làm việc/tháng — HD Điều 4.1.a(ii)
  demoteFlagAbsences: 3, // vắng chào cờ từ 03 lần/tháng — HD Điều 4.1.a(iii)
  earlyRateThreshold: 20, // tỷ lệ hoàn thành vượt tiến độ trên 20% → điểm tối đa
  meetingLateMinutes: 15, // đến họp muộn từ 15 phút
  appealWorkingDays: 3, // kiến nghị trong 03 ngày làm việc — Quy chế Điều 10 khoản 3
};

const AUTHORITY_NOTE_DIRECTOR = 'Thẩm quyền đánh giá, xếp loại đối với Giám đốc Ban QLDA: Chủ tịch UBND phường Bình Quới (Quy chế Điều 5 khoản 1). '
  + 'Phiếu do Giám đốc tự đánh giá; Phòng HCTH tổng hợp hồ sơ, ghi nhận kết quả theo quyết định của Chủ tịch UBND phường.';

module.exports = {
  CURRENT_VERSION, SOURCE, VERSIONS, GROUPS, LEVELS, FORMS: FORMS_V1, CATALOG, CATALOG_MAP, RANKS, RANK_ORDER, RULES,
  NOTE_1B_19, AUTHORITY_NOTE_DIRECTOR,
  formCodeFor, getForm, isForm1B, isLeaderForm, catalogApplies, resolveViolation, catalogForClient,
};
