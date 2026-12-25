'use strict';
/**
 * Cấu hình 13 quy trình đang dùng trên Base Workflow của Ban QLDA ĐTXD phường Bình Quới
 * (theo docs/06-KHAO-SAT-THUC-TE-BASE.md, phụ lục "Workflow", khảo sát 07/12/2026).
 *
 * Ghi chú:
 *  - Trên Base, người phụ trách mọi bước đều để "admin" → nạp mặc định theo phân công thực tế (cần Phòng HCTH xác nhận):
 *    bước của Tổ BT → người tạo phiếu; bước Tổ Pháp chế → trưởng Tổ Pháp chế; bước KH-TC → phụ trách kế toán;
 *    bước HCTH (trình UBND, tống đạt, sửa chữa IT) → phụ trách phòng / đầu mối giao liên; bước lãnh đạo → Giám đốc.
 *  - Các danh sách lựa chọn khảo sát chỉ ghi số lượng (VD "loại đất 8 loại", "pháp lý 8 loại") được điền theo nghiệp vụ
 *    bồi thường thông dụng — Phòng BT&PTQĐ rà soát, sửa trong màn hình Thiết kế quy trình.
 *  - who: 'creator' | 'director' | 'direct_manager' | 'u:<tên đăng nhập>:<mã phòng dự phòng>'
 *    Dạng 'u:@<khóa nghiệp vụ>:<mã phòng dự phòng>' tra người đảm nhiệm trong bảng phân công NGOÀI KHO
 *    (`data/phan-cong.json` → mục `workflow`; mẫu ở `data/phan-cong.mau.json`) — vì kho này CÔNG KHAI nên
 *    không ghi tên đăng nhập thật vào mã nguồn. Không có tệp / không khai báo khóa → bước giao cho
 *    PHÒNG DỰ PHÒNG ghi ngay sau khóa, không bước nào mất người xử lý.
 *  - managers: mảng tên đăng nhập, hoặc '@<khóa nghiệp vụ>' tra trong cùng bảng phân công.
 */
const NOTE = 'Người phụ trách bước cần Phòng HCTH xác nhận (trên Base Workflow các bước đều để “admin”).';
const PHONG_BAN = [
  'Ban Giám đốc', 'Phòng Hành chính - Tổng hợp', 'Tổ Tiếp dân', 'Phòng Kế hoạch - Tài chính', 'Phòng Quản lý công trình xây dựng',
  'Phòng Bồi thường và Phát triển quỹ đất', 'Tổ nghiệp vụ Bồi thường 1', 'Tổ nghiệp vụ Bồi thường 2', 'Tổ nghiệp vụ Bồi thường 3',
  'Tổ nghiệp vụ Bồi thường 4', 'Tổ Pháp chế', 'Nhóm Biệt phái',
];
const TO_BT = ['Tổ nghiệp vụ Bồi thường 1', 'Tổ nghiệp vụ Bồi thường 2', 'Tổ nghiệp vụ Bồi thường 3', 'Tổ nghiệp vụ Bồi thường 4'];

const T = (label) => ({ type: 'title', label });
const F = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });
const R = { required: true };
const IN = { io: 'input' };

// ------------------------------------------------------------------------------------------------ Bồi thường
const LOAI_DAT = ['Đất ở', 'Đất trồng cây lâu năm', 'Đất trồng cây hằng năm', 'Đất nuôi trồng thủy sản', 'Đất nông nghiệp khác',
  'Đất thương mại, dịch vụ', 'Đất cơ sở sản xuất phi nông nghiệp', 'Đất chưa sử dụng, đất khác'];
const DIEU_TRA = ['Đã điều tra, xác minh', 'Đang điều tra, xác minh', 'Chưa điều tra, xác minh', 'Vắng chủ, chưa xác minh được'];
const PHAP_LY = ['Có giấy chứng nhận QSDĐ', 'Giấy tờ hợp lệ khác về đất', 'Giấy tay mua bán', 'Không có giấy tờ', 'Đất lấn chiếm',
  'Đất công', 'Đang tranh chấp', 'Đang thế chấp'];
const TAI_SAN = ['Nhà ở', 'Công trình phụ', 'Vật kiến trúc', 'Cây trồng', 'Vật nuôi', 'Mồ mả', 'Tài sản kinh doanh', 'Không có tài sản'];
const NGUOI_DAN = ['Đồng thuận', 'Chưa đồng thuận', 'Vắng mặt', 'Không hợp tác', 'Có đơn kiến nghị', 'Có đơn khiếu nại', 'Đã liên hệ được', 'Chưa liên hệ được'];
const DO_DAC = ['Chưa đo đạc', 'Đang đo đạc', 'Đã đo đạc', 'Đã có bản vẽ hiện trạng', 'Đã chập ranh', 'Cần đo bổ sung', 'Sai lệch ranh', 'Đã duyệt bản vẽ'];
const TT_TDC = ['Chưa bố trí', 'Đang xét bố trí', 'Đã bố trí', 'Không đủ điều kiện bố trí'];
const HINH_THUC_TDC = ['Căn hộ chung cư', 'Nền đất', 'Nhà ở xã hội', 'Tự lo chỗ ở'];
const TT_BGMB = ['Chưa bàn giao', 'Đã bàn giao một phần', 'Đã bàn giao toàn bộ', 'Cưỡng chế thu hồi'];
const PHAP_CHE = 'u:@to_phap_che:TPC';

const BT_STAGES = [
  { no: '0', name: 'Hồ sơ vướng mắc', who: 'creator', desc: 'Hồ sơ gặp vướng mắc được trả về bước này chờ chỉ đạo xử lý.',
    fields: [F('noi_dung_vuong_mac', 'Nội dung vướng mắc, hướng xử lý', 'textarea')] },
  { no: '1', name: 'Ban hành TB thu hồi đất', who: 'creator',
    fields: [F('ngay_tb_thu_hoi', 'Ngày ban hành thông báo thu hồi đất', 'date', R), F('tep_tb_thu_hoi', 'Tệp thông báo thu hồi đất', 'file', R)] },
  { no: '2', name: 'Xác minh, kiểm đếm', who: 'creator',
    fields: [F('ngay_kiem_dem', 'Ngày kiểm đếm', 'date', R), T('TRẠNG THÁI KIỂM ĐẾM'),
      F('tt_dieu_tra', 'Điều tra xác minh', 'select_multi', { options: DIEU_TRA }), F('tt_phap_ly', 'Pháp lý', 'select_multi', { options: PHAP_LY }),
      F('tt_tai_san', 'Tài sản', 'select_multi', { options: TAI_SAN }), F('tt_nguoi_dan', 'Người dân', 'select_multi', { options: NGUOI_DAN }),
      F('tt_do_dac', 'Đo đạc', 'select_multi', { options: DO_DAC }), F('bb_kiem_dem', 'Biên bản kiểm đếm', 'file')] },
  { no: '3', name: 'Số hóa hồ sơ pháp lý', who: 'creator', fields: [F('ho_so_so_hoa', 'Hồ sơ pháp lý đã số hóa', 'file', R)] },
  { no: '4', name: 'Kiểm tra bản vẽ', who: 'creator',
    fields: [F('to_cung_cap_tt', 'Tờ cung cấp thông tin', 'file'), F('hs_phap_ly_nha_dat', 'Hồ sơ pháp lý nhà, đất', 'file'),
      F('tb_niem_yet', 'Thông báo niêm yết', 'file'), F('bb_xac_minh', 'Biên bản xác minh', 'file'),
      F('ban_ve_hien_trang', 'Bản vẽ hiện trạng', 'file', R), F('ban_ve_chap_ranh', 'Bản vẽ chập ranh', 'file', R)] },
  { no: '5', name: 'Nhận định hồ sơ pháp lý', who: 'creator',
    fields: [F('phieu_trinh_nhan_dinh', 'Phiếu trình nhận định', 'file', R), F('bb_lam_viec_nhan_dinh', 'Biên bản làm việc', 'file')] },
  { no: '7.1.1', name: 'Tổ Pháp chế kiểm tra nhận định', who: PHAP_CHE,
    fields: [F('y_kien_pc_nhan_dinh', 'Ý kiến kiểm tra của Tổ Pháp chế', 'textarea', R), F('bb_nhan_dinh', 'Biên bản nhận định', 'file')] },
  { no: '7.1', name: 'P.KTHT yêu cầu xác minh', who: 'creator', desc: 'Bước do Phòng Kinh tế, Hạ tầng và Đô thị (UBND phường) thực hiện — Tổ BT theo dõi, cập nhật.',
    fields: [F('vb_yeu_cau_xac_minh', 'Văn bản yêu cầu xác minh của P.KTHT', 'file')] },
  { no: '7.2', name: 'Tổ công tác thống nhất nhận định', who: 'creator', fields: [F('bb_thong_nhat', 'Biên bản thống nhất nhận định', 'file', R)] },
  { no: '8', name: 'P.KTHTĐT tham mưu UBND ký giấy xác nhận', who: 'creator', desc: 'Bước do P.KTHTĐT thực hiện — Tổ BT theo dõi, cập nhật.',
    fields: [F('du_thao_giay_xn', 'Dự thảo giấy xác nhận', 'file', { ...R, ...IN }), F('giay_xac_nhan', 'Giấy xác nhận đã ký', 'file')] },
  { no: '9', name: 'Dự thảo PA BT chi tiết', who: 'creator',
    fields: [F('du_thao_pa_bt', 'Dự thảo phương án bồi thường', 'file', R), F('du_thao_pa_ht', 'Dự thảo phương án hỗ trợ', 'file'),
      F('du_thao_pa_tdc', 'Dự thảo phương án tái định cư', 'file')] },
  { no: '10', name: 'Tổ Pháp chế kiểm tra dự thảo PABT,HT,TĐC', who: PHAP_CHE,
    fields: [F('y_kien_pc_du_thao', 'Ý kiến kiểm tra dự thảo của Tổ Pháp chế', 'textarea', R)] },
  { no: '11', name: 'P.KTHT thẩm định dự thảo', who: 'creator', fields: [F('kq_tham_dinh_du_thao', 'Kết quả thẩm định dự thảo', 'file')] },
  { no: '12', name: 'Niêm yết dự thảo PACT', who: 'creator',
    fields: [F('tb_niem_yet_pa', 'Thông báo niêm yết dự thảo phương án', 'file', R), F('giay_xn_nguon_goc', 'Giấy xác nhận pháp lý nguồn gốc đất', 'file')] },
  { no: '13', name: 'Lấy ý kiến dự thảo', who: 'creator',
    fields: [F('bb_tiep_xuc', 'Biên bản tiếp xúc', 'file'), F('bb_tong_hop_y_kien', 'Biên bản tổng hợp ý kiến', 'file'),
      F('bb_doi_thoai', 'Biên bản đối thoại', 'file'), F('y_kien_nguoi_dan', 'Ý kiến người dân', 'select', { ...R, options: ['Đồng ý', 'Không đồng ý'] })] },
  { no: '', name: 'Hoàn chỉnh PABT', who: 'creator', fields: [F('pabt_hoan_chinh', 'Phương án bồi thường hoàn chỉnh', 'file', R)] },
  { no: '14', name: 'P.KTHT thẩm định PABT', who: 'creator',
    fields: [F('vb_de_nghi_tham_dinh', 'Văn bản đề nghị thẩm định', 'file', { ...R, ...IN }), F('bb_tham_dinh', 'Biên bản thẩm định', 'file', R)] },
  { no: '15', name: 'QĐ phê duyệt PABT', who: 'creator',
    fields: [F('qd_phe_duyet_pa', 'QĐ phê duyệt phương án chi tiết', 'file', R), F('pa_da_tham_dinh', 'Phương án đã thẩm định', 'file'),
      F('ngay_tong_dat_qd_pa', 'Ngày tống đạt', 'date'), F('bb_tong_dat_qd_pa', 'Biên bản tống đạt', 'file')] },
  { no: '16', name: 'Phổ biến, niêm yết QĐ', who: 'creator', fields: [F('bb_niem_yet_qd', 'Biên bản phổ biến, niêm yết quyết định', 'file')] },
  { no: '17', name: 'Gửi PABT', who: 'creator', fields: [F('ngay_gui_pabt', 'Ngày gửi phương án', 'date')] },
  { no: '18', name: 'Thực hiện BT,HT,TĐC', who: 'creator',
    fields: [F('so_qd_thu_hoi', 'Số QĐ thu hồi đất', 'text'), F('ho_so_boi_thuong', 'Hồ sơ bồi thường', 'file'),
      F('chung_tu_chi_tra', 'Chứng từ chi trả', 'file', R), F('bb_thu_nhan_giay_to', 'Biên bản thu nhận giấy tờ', 'file'),
      F('tranh_chap_the_chap', 'Tranh chấp, thế chấp', 'select', { options: ['Không', 'Có tranh chấp', 'Có thế chấp', 'Có tranh chấp và thế chấp'] }),
      T('TÁI ĐỊNH CƯ'), F('so_qd_tdc', 'Số QĐ bố trí tái định cư', 'text'), F('trang_thai_tdc', 'Trạng thái tái định cư', 'select', { options: TT_TDC }),
      F('bb_ban_giao_tdc', 'Biên bản bàn giao tái định cư', 'file'), F('nguyen_vong_1', 'Nguyện vọng 1', 'text'), F('nguyen_vong_2', 'Nguyện vọng 2', 'text'),
      F('nguyen_vong_3', 'Nguyện vọng 3', 'text'), F('hinh_thuc_tdc', 'Hình thức tái định cư', 'select', { options: HINH_THUC_TDC })] },
  { no: '19', name: 'Chủ tịch UBND ban hành QĐ thu hồi đất', who: 'creator',
    fields: [F('qd_thu_hoi_dat', 'Quyết định thu hồi đất', 'file', R), F('bb_ban_giao_qd', 'Biên bản bàn giao quyết định', 'file'),
      F('bb_van_dong', 'Biên bản vận động', 'file'), F('qd_cuong_che', 'Quyết định cưỡng chế', 'file')] },
  { no: '20', name: 'Tiếp nhận mặt bằng, bàn giao quỹ đất cho chủ đầu tư', who: 'creator',
    fields: [F('bb_nhan_bgmb', 'Biên bản nhận bàn giao mặt bằng', 'file', R), F('bb_hien_trang', 'Biên bản hiện trạng', 'file'),
      F('hinh_anh_mb', 'Hình ảnh mặt bằng', 'file'), F('tb_ban_giao', 'Thông báo bàn giao', 'file'),
      F('trang_thai_bgmb', 'Trạng thái bàn giao mặt bằng', 'select', { ...R, options: TT_BGMB }), F('dat_doi_du', 'Đất dôi dư (m²)', 'float'),
      F('cap_nhat_bien_dong', 'Cập nhật biến động', 'select', { options: ['Chưa cập nhật', 'Đã cập nhật'] })] },
];

function boiThuong({ name, code, color, phuong, khuPhoSelect, numbered, sort, extraDesc }) {
  return {
    name, code, color, dept: 'BTPTQD', sort,
    description: `Quy trình bồi thường, hỗ trợ, tái định cư cho từng hồ sơ hộ dân (mỗi phiếu = một hồ sơ). Phiếu mới bắt đầu ở bước “Ban hành TB thu hồi đất”; hồ sơ vướng mắc được trả về bước 0. ${extraDesc || ''}\n${NOTE}`,
    managers: '@quan_ly_quy_trinh_bt', create_depts: ['BTPTQD'], view_depts: ['BTPTQD'],
    fail_reasons: ['Bảo lưu đợi chỉ thị xử lý'], forwards: [], start: 1,
    fields: [
      T('ĐỊA CHỈ GIẢI TỎA'),
      F('so_nha', 'Số nhà', 'text'), F('ten_duong', 'Tên đường', 'text'),
      khuPhoSelect ? F('khu_pho', 'Khu phố', 'select', { ...R, options: ['Khu phố 17', 'Khu phố 18', 'Khu phố 19'] }) : F('khu_pho', 'Khu phố', 'text', R),
      F('phuong', 'Phường', 'select', { ...R, options: phuong }),
      T('THÔNG TIN THỬA ĐẤT'),
      F('so_to', 'Số tờ', 'text', R), F('so_thua', 'Số thửa', 'text', R), F('tb_thu_hoi_dat', 'Thông báo thu hồi đất (số, ngày)', 'text'),
      F('loai_dat', 'Loại đất', 'select', { options: LOAI_DAT }), F('dt_mot_phan', 'Một phần (m²)', 'float'), F('dt_toan_phan', 'Toàn phần (m²)', 'float'),
      F('don_giai_toa_toan_phan', 'Đơn xin giải tỏa toàn phần', 'file'),
    ],
    steps: BT_STAGES.map((s) => ({ name: numbered && s.no ? `${s.no} ${s.name}` : s.name, who: s.who, desc: s.desc, fields: s.fields })),
  };
}

// ------------------------------------------------------------------------------------------------ Đơn kiến nghị (3A, 3B), tống đạt (4A)
const DON_FIELDS = [
  F('ho_ten', 'Họ tên người gửi đơn', 'text', R), F('dia_chi', 'Địa chỉ', 'text', R), F('so_dien_thoai', 'Số điện thoại', 'text'),
  F('ngay_nhan_don', 'Ngày nhận đơn', 'date', R),
  F('loai_don', 'Phân loại đơn', 'select', { ...R, options: ['Kiến nghị', 'Phản ánh', 'Khiếu nại', 'Tố cáo', 'Khác'] }),
  F('tom_tat', 'Tóm tắt nội dung đơn', 'textarea', R),
];
const HINH_THUC_TD = ['Trực tiếp', 'Qua bưu điện', 'Niêm yết'];
const DON_STEPS_1_4 = [
  { name: 'Đơn đến', who: 'creator', days: 1, fields: [F('tep_don', 'Đơn kiến nghị, phản ánh (bản scan)', 'file', R)] },
  { name: 'Soạn VB xác nhận tiếp nhận đơn', who: 'creator', days: 2, fields: [F('du_thao_vb_xac_nhan', 'Dự thảo văn bản xác nhận tiếp nhận đơn', 'file', R)] },
  { name: 'Phát hành VB thông báo thụ lý', who: 'u:@phu_trach_hcth:HCTH', days: 2,
    fields: [F('so_vb_thu_ly', 'Số văn bản thông báo thụ lý', 'text', R), F('vb_thu_ly', 'Văn bản thông báo thụ lý đã phát hành', 'file', R)] },
  { name: 'Tống đạt', who: 'u:@tong_dat:HCTH', days: 3,
    fields: [F('hinh_thuc_tong_dat', 'Hình thức tống đạt', 'select', { ...R, options: HINH_THUC_TD }), F('bb_tong_dat', 'Biên bản tống đạt / phiếu báo phát', 'file', R)] },
];

// ------------------------------------------------------------------------------------------------ Danh sách mẫu
const BASE_TEMPLATES = [
  boiThuong({ name: '(Dự án BQ-TĐ) Quy trình công tác bồi thường', code: 'BTBQ', color: '#dc2626', phuong: ['Bình Quới'], khuPhoSelect: true, numbered: true, sort: 1 }),
  boiThuong({
    name: '(Dự án Metro 2) Công tác bồi thường', code: 'BTM2', color: '#ea580c', phuong: ['Bình Quới', 'Thạnh Mỹ Tây'], khuPhoSelect: false, numbered: false, sort: 2,
    extraDesc: 'Khung bước theo quy trình BQ-TĐ (Base ghi “cùng khung 20 bước, đánh số lại”) — Phòng BT&PTQĐ rà soát danh sách bước.',
  }),

  // ---------------- PHÒNG HCTH
  {
    name: '1. Duyệt yêu cầu mua sắm (Hóa đơn)', code: 'MS', color: '#2563eb', dept: 'HCTH', sort: 10,
    description: `Ghi nhận đề xuất mua sắm đã được duyệt để theo dõi hóa đơn, chuyển Phòng KH-TC thanh toán. Có bộ đếm số phiếu.\n${NOTE}`,
    managers: [], create_depts: [], view_depts: ['HCTH'], fail_reasons: [], forwards: ['1. Thanh toán hóa đơn'],
    counter: { enabled: true, pattern: '{counter}/{day}-{month}-{year}', reset: 'none' },
    fields: [F('thuoc_phong', 'Thuộc phòng', 'select', { ...R, options: PHONG_BAN }), F('noi_dung_thanh_toan', 'Nội dung thanh toán', 'textarea', R),
      F('tep_de_xuat', 'Đề xuất mua sắm đã duyệt', 'file')],
    steps: [{ name: 'Đề xuất mua sắm đã được duyệt', who: 'u:@phu_trach_hcth:HCTH', days: 1 }],
  },
  {
    name: '2. Kiểm duyệt Hợp đồng mua bán', code: 'HDMB', color: '#4f46e5', dept: 'HCTH', sort: 11,
    description: `Ghi nhận hợp đồng mua bán đã được duyệt, chuyển Phòng KH-TC thanh toán hợp đồng.\n${NOTE}`,
    managers: [], create_depts: [], view_depts: ['HCTH'], fail_reasons: [], forwards: ['2. Thanh toán hợp đồng mua bán'],
    fields: [F('thuoc_phong', 'Thuộc phòng', 'select', { ...R, options: PHONG_BAN }), F('noi_dung_hd', 'Nội dung hợp đồng', 'textarea', R),
      F('tep_hop_dong', 'Hợp đồng mua bán', 'file')],
    steps: [{ name: 'Hợp đồng mua bán đã được duyệt', who: 'u:@phu_trach_hcth:HCTH', days: 1 }],
  },
  {
    name: '3A. Tiếp nhận, phân loại và giải quyết đơn kiến nghị, phản ánh', code: 'DKN', color: '#0891b2', dept: 'HCTH', sort: 12,
    description: `Tiếp nhận đơn → xác nhận tiếp nhận → thông báo thụ lý → tống đạt. Đơn không thuộc thẩm quyền: đánh dấu Thất bại.\n${NOTE}`,
    managers: [], create_depts: ['HCTH'], view_depts: ['HCTH'], fail_reasons: ['Không thuộc thẩm quyền xử lý của Ban'],
    forwards: ['3B. Tiếp nhận, phân loại, giải quyết và trả lời đơn kiến nghị, phản ánh', '4A. Tống đạt văn bản hành chính trực tiếp'],
    fields: DON_FIELDS, steps: DON_STEPS_1_4.map((s, i) => ({ ...s, name: `${i + 1}. ${s.name}` })),
  },
  {
    name: '3B. Tiếp nhận, phân loại, giải quyết và trả lời đơn kiến nghị, phản ánh', code: 'DKNB', color: '#0e7490', dept: 'HCTH', sort: 13,
    description: `Như 3A, có thêm dự thảo, phát hành và tống đạt văn bản trả lời đơn. Chuyển tiếp sang “4A. Tống đạt văn bản hành chính trực tiếp”.\n${NOTE}`,
    managers: [], create_depts: ['HCTH'], view_depts: ['HCTH'], fail_reasons: ['Không thuộc thẩm quyền xử lý của Ban'],
    forwards: ['4A. Tống đạt văn bản hành chính trực tiếp'],
    fields: DON_FIELDS,
    steps: [
      ...DON_STEPS_1_4.map((s, i) => ({ ...s, name: `${i + 1}. ${s.name}` })),
      { name: '5. Dự thảo VB trả lời đơn', who: 'creator', days: 10, fields: [F('du_thao_tra_loi', 'Dự thảo văn bản trả lời đơn', 'file', R)] },
      { name: '6. Phát hành VB trả lời', who: 'u:@phu_trach_hcth:HCTH', days: 2,
        fields: [F('so_vb_tra_loi', 'Số văn bản trả lời', 'text', R), F('vb_tra_loi', 'Văn bản trả lời đã phát hành', 'file', R)] },
      { name: '7. Tống đạt', who: 'u:@tong_dat:HCTH', days: 3,
        fields: [F('hinh_thuc_tong_dat_tl', 'Hình thức tống đạt văn bản trả lời', 'select', { ...R, options: HINH_THUC_TD }),
          F('bb_tong_dat_tl', 'Biên bản tống đạt / phiếu báo phát văn bản trả lời', 'file', R)] },
    ],
  },
  {
    name: '4A. Tống đạt văn bản hành chính trực tiếp', code: 'TDVB', color: '#7c3aed', dept: 'HCTH', sort: 14,
    description: `Tống đạt văn bản hành chính đến hộ dân: trực tiếp → qua bưu điện → niêm yết. Kết thúc được ngay khi đã tống đạt thành công.\n${NOTE}`,
    managers: [], create_depts: [], view_depts: ['HCTH'], fail_reasons: [], forwards: [],
    fields: [F('vb_tong_dat', 'Văn bản cần tống đạt (số, ký hiệu, trích yếu)', 'text')],
    steps: [
      { name: 'Lập hồ sơ', who: 'creator', days: 1,
        fields: [F('ho_ten', 'Họ tên người nhận', 'text', R), F('so_dien_thoai', 'Số điện thoại', 'text'), F('dia_chi', 'Địa chỉ người nhận', 'text', R)] },
      { name: 'Tiếp nhận văn bản', who: 'u:@tong_dat:HCTH', days: 1, fields: [F('tep_vb_tong_dat', 'Văn bản cần tống đạt', 'file', R)] },
      { name: 'Tống đạt trực tiếp', who: 'u:@tong_dat:HCTH', days: 3, final: true,
        fields: [F('tinh_trang_truc_tiep', 'Tình trạng tống đạt', 'select', { ...R, options: ['Đã tống đạt', 'Chuyển bưu điện'] }),
          F('bb_giao_nhan', 'Biên bản giao nhận', 'file')] },
      { name: 'Tống đạt qua bưu điện', who: 'u:@tong_dat:HCTH', days: 7, final: true,
        fields: [F('tinh_trang_buu_dien', 'Tình trạng tống đạt qua bưu điện', 'select', { ...R, options: ['Đã phát thành công', 'Bị chuyển hoàn'] }),
          F('phieu_bao_phat', 'Phiếu báo phát', 'file')] },
      { name: 'Tống đạt trực tiếp, niêm yết', who: 'u:@tong_dat:HCTH', days: 5,
        fields: [F('bb_niem_yet_ubnd', 'Biên bản niêm yết tại UBND phường', 'file', R), F('bb_lam_viec_kp', 'Biên bản làm việc Phường – CBTL – khu phố', 'file'),
          F('phieu_chuyen_hoan', 'Phiếu báo chuyển hoàn', 'file')] },
    ],
  },
  {
    name: '7. Sửa chữa, thay thế phần mềm và trang thiết bị', code: 'IT', color: '#0d9488', dept: 'HCTH', sort: 15,
    description: `Yêu cầu sửa chữa, cài đặt, thay thế phần mềm, thiết bị CNTT.\n${NOTE}`,
    managers: [], create_depts: [], view_depts: ['HCTH'], fail_reasons: [], forwards: [],
    fields: [
      F('loai_yeu_cau', 'Loại yêu cầu', 'select', { ...R, options: ['Sửa chữa', 'Cài đặt', 'Thay thế', 'Nâng cấp'] }),
      F('muc_do', 'Mức độ', 'select', { ...R, options: ['Bình thường', 'Gấp', 'Khẩn cấp'] }),
      F('loai_su_co', 'Loại sự cố', 'select', { ...R, options: ['Máy tính', 'Máy in', 'Mạng', 'Phần mềm', 'Tài khoản', 'Khác'] }),
      F('thiet_bi', 'Thiết bị', 'text'), F('mo_ta', 'Mô tả sự cố, yêu cầu', 'textarea', R), F('vi_tri', 'Vị trí', 'text'),
      F('chi_phi_du_kien', 'Chi phí dự kiến', 'currency'),
    ],
    steps: [
      { name: 'Thực hiện sửa chữa, cài đặt, thay thế', who: 'u:@it_thiet_bi:HCTH', days: 1,
        fields: [F('ket_qua_xu_ly', 'Kết quả xử lý', 'textarea', R), F('chi_phi_thuc_te', 'Chi phí thực tế', 'currency')] },
      { name: 'Kiểm tra kết quả, bàn giao', who: 'u:@phu_trach_hcth:HCTH', days: 1, fields: [F('bb_ban_giao_it', 'Biên bản bàn giao', 'file')] },
      { name: 'Lưu hồ sơ, báo cáo', who: 'u:@tong_dat:HCTH', days: 1 },
    ],
  },
  {
    name: '8. Trình ký văn bản qua UBND phường', code: 'TKUB', color: '#1d4ed8', dept: 'HCTH', sort: 16,
    description: `Lập bìa trình ký → giao liên trình UBND phường → theo dõi → nhận lại văn bản → trình các bộ phận liên quan, lưu.\n${NOTE}`,
    managers: [], create_depts: [], view_depts: ['HCTH'], fail_reasons: ['UBND trả lại bổ sung', 'Sai nội dung', 'CT/PCT chưa ký'], forwards: [],
    fields: [
      F('ten_vb', 'Tên văn bản', 'text', R), F('tom_tat_vb', 'Tóm tắt nội dung', 'textarea'), F('van_ban', 'Văn bản trình ký', 'file', R),
      F('noi_chuyen_den', 'Nơi chuyển đến', 'select_multi', { ...R, options: ['UBND phường', 'Trung tâm Phát triển quỹ đất', 'Ban Bồi thường GPMB Thành phố', 'Sở Nông nghiệp và Môi trường', 'Phòng Kinh tế, Hạ tầng và Đô thị', 'Phòng Văn hóa - Xã hội'] }),
    ],
    steps: [
      { name: '1. Lập bìa trình ký', who: 'creator', days: 1, fields: [F('bia_trinh_ky', 'Bìa trình ký', 'file', R)] },
      { name: '2. Giao liên trình UBND', who: 'u:@giao_lien:HCTH', days: 1, fields: [F('minh_chung_giao', 'Minh chứng giao văn bản', 'file')] },
      { name: '3. Theo dõi VB tại UBND', who: 'u:@giao_lien:HCTH', days: 5, fields: [F('tinh_trang_ubnd', 'Tình trạng xử lý tại UBND', 'textarea')] },
      { name: '4. Nhận lại VB từ giao liên', who: 'u:@phu_trach_hcth:HCTH', days: 1, fields: [F('vb_da_ky', 'Văn bản đã ký', 'file', R)] },
      { name: '5. Trình các bộ phận liên quan & lưu', who: 'u:@phu_trach_hcth:HCTH', days: 1, fields: [F('minh_chung_luu', 'Minh chứng chuyển, lưu văn bản', 'file')] },
    ],
  },

  // ---------------- PHÒNG KH-TC
  {
    name: '1. Thanh toán hóa đơn', code: 'TTHD', color: '#059669', dept: 'KHTC', sort: 20,
    description: `Phòng KH-TC lên kế hoạch chi → thực hiện chi (ủy nhiệm chi).\n${NOTE}`,
    managers: [], create_depts: [], view_depts: ['KHTC'], fail_reasons: [], forwards: [],
    fields: [F('thuoc_phong', 'Thuộc phòng', 'select', { ...R, options: PHONG_BAN }), F('noi_dung_thanh_toan', 'Nội dung', 'textarea', R),
      F('so_tien', 'Số tiền', 'currency', R), F('hoa_don_chung_tu', 'Hóa đơn, chứng từ', 'file', R)],
    steps: [
      { name: 'KH-TC lên kế hoạch chi', who: 'u:@phu_trach_ke_toan:KHTC', days: 3 },
      { name: 'Thực hiện chi (ủy nhiệm chi)', who: 'u:@phu_trach_ke_toan:KHTC', days: 2, fields: [F('uy_nhiem_chi', 'Ủy nhiệm chi', 'file', R)] },
    ],
  },
  {
    name: '2. Thanh toán hợp đồng mua bán', code: 'TTHDMB', color: '#047857', dept: 'KHTC', sort: 21,
    description: `Thanh toán theo hợp đồng mua bán: lên kế hoạch chi → thực hiện chi.\n${NOTE}`,
    managers: [], create_depts: [], view_depts: ['KHTC'], fail_reasons: [], forwards: [],
    fields: [
      F('thuoc_phong', 'Thuộc phòng', 'select', { ...R, options: PHONG_BAN }), F('don_vi_thu_huong', 'Đơn vị thụ hưởng', 'text', R),
      F('so_dien_thoai', 'Số điện thoại', 'text'), F('so_hop_dong', 'Số hợp đồng', 'text', R), F('ngay_ky_hd', 'Ngày ký hợp đồng', 'date'),
      F('gia_tri_hd', 'Giá trị hợp đồng', 'currency', R), F('tam_ung', 'Đã tạm ứng', 'currency'), F('de_nghi_tt_dot_nay', 'Đề xuất thanh toán đợt này', 'currency', R),
      F('noi_dung_hd', 'Nội dung hợp đồng', 'textarea'), F('ngay_den_han_tt', 'Ngày đến hạn thanh toán', 'date'),
      F('ho_so_chung_tu', 'Hồ sơ, chứng từ kèm theo', 'file'),
    ],
    steps: [
      { name: 'KH-TC lên kế hoạch chi', who: 'u:@phu_trach_ke_toan:KHTC', days: 3 },
      { name: 'Thực hiện chi (ủy nhiệm chi)', who: 'u:@phu_trach_ke_toan:KHTC', days: 2, fields: [F('uy_nhiem_chi', 'Ủy nhiệm chi', 'file', R)] },
    ],
  },
  {
    name: '3. Mua văn phòng phẩm', code: 'VPP', color: '#65a30d', dept: 'KHTC', sort: 22,
    description: `Nhận đề xuất VPP từ các phòng, tổ → thẩm định → mua sắm → giao VPP → thanh toán.\n${NOTE}`,
    managers: [], create_depts: [], view_depts: ['KHTC'], fail_reasons: [], forwards: [],
    fields: [F('phong_to', 'Phòng / Tổ', 'select', { ...R, options: PHONG_BAN }), F('noi_dung', 'Nội dung', 'textarea', R),
      F('ds_vpp', 'File danh sách văn phòng phẩm', 'file', R)],
    steps: [
      { name: 'Nhận đề xuất từ các tổ', who: 'u:@phu_trach_ke_toan:KHTC', days: 1 },
      { name: 'Thẩm định', who: 'u:@phu_trach_ke_toan:KHTC', days: 2, fields: [F('y_kien_tham_dinh', 'Ý kiến thẩm định', 'textarea')] },
      { name: 'Mua sắm', who: 'u:@mua_sam_vpp:HCTH', days: 3, fields: [F('hoa_don_mua', 'Hóa đơn mua hàng', 'file')] },
      { name: 'Giao VPP', who: 'u:@mua_sam_vpp:HCTH', days: 1, fields: [F('bb_giao_vpp', 'Biên bản giao văn phòng phẩm', 'file')] },
      { name: 'Thanh toán', who: 'u:@phu_trach_ke_toan:KHTC', days: 2, fields: [F('chung_tu_tt', 'Chứng từ thanh toán', 'file', R)] },
    ],
  },
  {
    name: 'Dự toán tổng BT, HT, TĐC', code: 'DTBT', color: '#15803d', dept: 'KHTC', sort: 23,
    description: `Trình UBND phường dự toán tổng bồi thường, hỗ trợ, tái định cư → nhận lại hồ sơ từ Phòng HCTH.\n${NOTE}`,
    managers: [], create_depts: ['KHTC', 'BTPTQD'], view_depts: ['KHTC'], fail_reasons: [], forwards: [],
    fields: [
      F('phong_to', 'Phòng / Tổ', 'select', { ...R, options: TO_BT }), F('qd_phe_duyet_da', 'QĐ phê duyệt dự án', 'file'),
      F('bang_du_toan', 'Bảng dự toán', 'file', R), F('to_trinh', 'Tờ trình', 'file'), F('cong_van', 'Công văn', 'file'),
      F('du_toan_tong', 'Dự toán tổng', 'currency', R),
    ],
    steps: [
      { name: 'Trình UBND phường', who: 'u:@phu_trach_hcth:HCTH', days: 5 },
      { name: 'Nhận lại hồ sơ từ P.HCTH', who: 'u:@phu_trach_ke_toan:KHTC', days: 1, fields: [F('ho_so_nhan_lai', 'Hồ sơ đã được phê duyệt', 'file')] },
    ],
  },
];

module.exports = { BASE_TEMPLATES, NOTE };
