'use strict';
/**
 * Dữ liệu khởi tạo (chạy 1 lần): các kênh nhóm theo cách đơn vị đang dùng trên Base Message.
 * Người tạo = tài khoản admin; quản trị kênh lấy từ bảng phân công NGOÀI KHO
 * (`data/phan-cong.json` → chat.quan_tri_kenh) vì kho này CÔNG KHAI. Không có tệp → không đặt quản trị kênh.
 */
const { now } = require('../../core/http');
const PC = require('../../core/phan-cong');

const CHANNELS = [
  {
    name: '1. Ban Quản lý dự án đầu tư xây dựng phường Bình Quới', color: '#1d64d8', auto_scope: 'org',
    description: 'Kênh chung toàn cơ quan: thông tin, chỉ đạo, điều hành chung của Ban.',
  },
  {
    name: '2. Cán bộ quản lý', color: '#b91c1c', auto_scope: 'roles', auto_roles: 'director,manager',
    description: 'Ban Giám đốc và cán bộ quản lý các phòng, tổ.',
  },
  {
    name: '3. Lịch – Giấy mời', color: '#d97706', auto_scope: 'org', admin_only_post: 1,
    description: 'Thông báo lịch công tác, lịch họp, giấy mời. Chỉ quản trị kênh được đăng tin.',
  },
  {
    name: '8. P. Hành chính - Tổng hợp', color: '#059669', auto_scope: 'dept', dept_code: 'HCTH',
    description: 'Kênh nội bộ Phòng Hành chính - Tổng hợp (tự đồng bộ thành viên theo phòng, gồm Tổ Tiếp dân).',
  },
  {
    name: '9. Tổ Công nghệ thông tin', color: '#7c3aed', auto_scope: null, it: true,
    description: 'Hỗ trợ kỹ thuật: phần mềm, thiết bị, mạng, tài khoản.',
  },
];

function seedChannels(ctx, svc) {
  const { db } = ctx;
  if (db.value(`SELECT COUNT(*) FROM chat_conversations WHERE kind = 'group'`) > 0) return;
  const uid = (username) => db.value(`SELECT id FROM users WHERE lower(username) = ? AND status = 'active' AND deleted_at IS NULL`, username);
  const adminId = uid('admin') || null;
  const channelAdmins = PC.chat(ctx.config.dataDir, 'quan_tri_kenh').map(uid).filter(Boolean);
  const t = now();

  for (const ch of CHANNELS) {
    let deptId = null;
    if (ch.dept_code) {
      deptId = db.value('SELECT id FROM departments WHERE code = ? AND deleted_at IS NULL', ch.dept_code) || null;
      if (!deptId) continue;
    }
    const cid = db.insert('chat_conversations', {
      kind: 'group', name: ch.name, description: ch.description, color: ch.color,
      auto_scope: ch.auto_scope, department_id: deptId, include_subdepts: 1, auto_roles: ch.auto_roles || null,
      admin_only_post: ch.admin_only_post || 0, created_by: adminId, created_at: t, updated_at: t,
    });
    const sys = svc.postSystem(cid, `Quản trị hệ thống đã tạo kênh “${ch.name}”${ch.admin_only_post ? ' — chỉ quản trị kênh được đăng tin' : ''}`, { emit: false });
    // Thành viên tự động (toàn cơ quan / vai trò / phòng ban)
    svc.syncAuto(svc.getConv(cid), { emit: false });
    // Tổ CNTT: người có vai trò quản trị hệ thống (trừ tài khoản admin) + người có chức danh CNTT + nhân sự CNTT theo phân công
    if (ch.it) {
      // Nhân sự CNTT theo phân công (ngoài kho); không có tệp → chỉ lấy theo vai trò quản trị + chức danh
      const itList = PC.chat(ctx.config.dataDir, 'to_cntt');
      const ids = new Set(db.all(`SELECT DISTINCT u.id FROM users u
                                    LEFT JOIN user_roles ur ON ur.user_id = u.id LEFT JOIN roles r ON r.id = ur.role_id
                                  WHERE u.status = 'active' AND u.deleted_at IS NULL AND lower(u.username) <> 'admin'
                                    AND (r.code = 'admin' OR u.title LIKE '%CNTT%' OR u.title LIKE '%công nghệ thông tin%'
                                         OR lower(u.username) IN (${itList.map(() => '?').join(', ') || "''"}))`, ...itList).map((r) => r.id));
      for (const id of ids) {
        db.run(`INSERT OR IGNORE INTO chat_members (conversation_id, user_id, role, source, last_read_id, joined_at)
                VALUES (?, ?, 'member', 'manual', 0, ?)`, cid, id, t);
      }
    }
    // Quản trị kênh theo bảng phân công (thêm làm thành viên thủ công nếu chưa thuộc kênh)
    for (const id of channelAdmins) {
      db.run(`INSERT OR IGNORE INTO chat_members (conversation_id, user_id, role, source, last_read_id, joined_at)
              VALUES (?, ?, 'admin', 'manual', 0, ?)`, cid, id, t);
      db.run(`UPDATE chat_members SET role = 'admin' WHERE conversation_id = ? AND user_id = ?`, cid, id);
    }
    db.run('UPDATE chat_members SET last_read_id = ?, last_read_at = ? WHERE conversation_id = ?', sys, t, cid);
  }
}

module.exports = { seedChannels, CHANNELS };
