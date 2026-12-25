'use strict';
/**
 * Đọc bảng phân công nhân sự của đơn vị triển khai: `<dataDir>/phan-cong.json`.
 *
 * Vì sao tách ra khỏi mã nguồn: kho này CÔNG KHAI, nên phần định danh cán bộ thật
 * (tên đăng nhập, họ tên, ai phụ trách phòng nào, ai xử lý bước nào) không nằm trong Git.
 * Tệp nằm trong `data/` (đã .gitignore). Xem mẫu `data/phan-cong.mau.json`.
 *
 * NGUYÊN TẮC: thiếu tệp / tệp hỏng / thiếu khóa đều BỎ QUA ÊM — không ném lỗi, không gán ai cả.
 * Hệ thống vẫn khởi tạo được trên máy trống; các bước quy trình rơi về cách gán chung
 * (theo phòng dự phòng / theo chức danh) đã có sẵn.
 */
const fs = require('fs');
const path = require('path');

const EMPTY = { vai_tro: {}, phong_ban: {}, workflow: {}, request: {}, chat: {}, meetings: {}, nhan_su_mau: [] };

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
/** Chuỗi tên đăng nhập hợp lệ → chữ thường; ngược lại null. */
const asUser = (x) => (typeof x === 'string' && x.trim() ? x.trim().toLowerCase() : null);
/** Nhận cả mảng lẫn chuỗi "a b c" → mảng tên đăng nhập, bỏ trùng. */
function asUserList(x) {
  const raw = Array.isArray(x) ? x : typeof x === 'string' ? x.split(/\s+/) : [];
  return [...new Set(raw.map(asUser).filter(Boolean))];
}

let cache = null;

/**
 * @param {string} dataDir thư mục dữ liệu (config.dataDir)
 * @returns {{vai_tro:Object, phong_ban:Object, workflow:Object, request:Object, chat:Object, nhan_su_mau:Array}}
 */
function load(dataDir) {
  if (cache && cache.dir === dataDir) return cache.val;
  const file = path.join(dataDir || '.', 'phan-cong.json');
  let val = EMPTY;
  try {
    if (fs.existsSync(file)) {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (isObj(raw)) {
        val = {
          vai_tro: isObj(raw.vai_tro) ? raw.vai_tro : {},
          phong_ban: isObj(raw.phong_ban) ? raw.phong_ban : {},
          workflow: isObj(raw.workflow) ? raw.workflow : {},
          request: isObj(raw.request) ? raw.request : {},
          chat: isObj(raw.chat) ? raw.chat : {},
          meetings: isObj(raw.meetings) ? raw.meetings : {},
          nhan_su_mau: Array.isArray(raw.nhan_su_mau) ? raw.nhan_su_mau.filter(isObj) : [],
        };
        console.log(`[phan-cong] Đã đọc bảng phân công: ${file}`);
      }
    }
  } catch (e) {
    // Hỏng tệp KHÔNG được chặn khởi tạo — chỉ cảnh báo rồi chạy như không có tệp.
    console.warn(`[phan-cong] Bỏ qua ${file}: ${e.message}`);
    val = EMPTY;
  }
  cache = { dir: dataDir, val };
  return val;
}

/** Một tên đăng nhập theo `<mục>.<khóa>` (VD `meetings.thu_ky_lich_hop`). Không khai báo → null. */
function one(dataDir, section, key) {
  const s = load(dataDir)[section];
  return isObj(s) ? asUser(s[key]) : null;
}

/** Ánh xạ vai trò → danh sách tên đăng nhập (dạng ROLE_MAP cũ). Không có tệp → {} (không gán ai). */
function roleMap(dataDir) {
  const out = {};
  for (const [role, list] of Object.entries(load(dataDir).vai_tro)) {
    const users = asUserList(list);
    if (users.length) out[role] = users;
  }
  return out;
}

/** Trưởng đơn vị / lãnh đạo phụ trách của một phòng: { head, leader } (null khi không khai báo). */
function dept(dataDir, code) {
  const d = load(dataDir).phong_ban[code];
  if (!isObj(d)) return { head: null, leader: null };
  return { head: asUser(d.head), leader: asUser(d.leader) };
}

/** Người đảm nhiệm một bước quy trình theo KHÓA NGHIỆP VỤ. Không khai báo → null (rơi về phòng dự phòng). */
function wf(dataDir, key) {
  return asUser(load(dataDir).workflow[key]);
}

/** Danh sách người theo khóa nghiệp vụ trong nhóm `workflow` (VD người quản lý quy trình). */
function wfList(dataDir, key) {
  return asUserList(load(dataDir).workflow[key]);
}

/** Người duyệt một bước đề xuất theo khóa nghiệp vụ (một người). */
function rq(dataDir, key) {
  return asUser(load(dataDir).request[key]);
}

/** Danh sách người duyệt theo khóa nghiệp vụ (nhiều người). */
function rqList(dataDir, key) {
  return asUserList(load(dataDir).request[key]);
}

/** Danh sách tên đăng nhập theo khóa trong nhóm `chat`. */
function chat(dataDir, key) {
  return asUserList(load(dataDir).chat[key]);
}

/** Bộ nhân sự mẫu của đơn vị (thay cho bộ tên giả ghi trong mã). Rỗng → dùng bộ tên giả. */
function staff(dataDir) {
  return load(dataDir).nhan_su_mau;
}

/** Dùng trong kiểm thử để đọc lại tệp. */
function reset() { cache = null; }

module.exports = { load, one, roleMap, dept, wf, wfList, rq, rqList, chat, staff, reset, asUser, asUserList };
