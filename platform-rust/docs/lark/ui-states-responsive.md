# Đặc tả Chuẩn hóa: Trạng thái Rỗng, Lỗi & Responsive Di động (≤ 768px / 375px)

> **Phạm vi:** Áp dụng chung cho toàn bộ các phân hệ UI của `bql-platform` (`platform-web`) và bổ sung chuẩn mực cho bộ mockup trong `platform-rust/mockups/`.  
> **Minh họa tương tác:** [`../../mockups/ui-states-responsive.html`](../../mockups/ui-states-responsive.html).  
> **Tuân thủ `DESIGN.md`:** Tương phản ≥ 4.5:1, vùng chạm ≥ 44px trên di động, lỗi nhập liệu đặt ngay cạnh trường, không emoji, chỉ dùng SVG nét.

---

## 1. Trạng thái Rỗng (Empty States)

Mỗi danh sách hoặc vùng làm việc rỗng phải phân biệt rõ **3 tình huống** để người dùng biết hành động tiếp theo:

| Tình huống | Biểu tượng SVG & Tiêu đề | Hành động (CTA) | Áp dụng cho module |
|---|---|---|---|
| **1. Chưa có bản ghi nào** | Icon hộp thư / thư mục nhạt (`--ink-faint`) + giải thích ngắn 1 câu | Nút chính `.btn` (*"+ Tạo đề xuất đầu tiên"*, *"+ Thêm dòng"*) nếu user có quyền tạo | `requests`, `tables`, `meetings`, `goals`, `wiki` |
| **2. Không khớp bộ lọc / tìm kiếm** | Icon kính lúp + `"Không tìm thấy kết quả khớp bộ lọc"` | Nút `.btn.secondary` (*"Xóa bộ lọc"*) | `requests`, `chat`, `tables`, `kpi` |
| **3. Chưa được cấp quyền / Khách (`is_guest`)** | Icon ổ khóa + `"Mục này không thuộc phạm vi truy cập của bạn"` | Không hiện nút vượt quyền; giữ liên kết quay về Workplace | `portal`, `tables`, `kpi`, `hrm` |

---

## 2. Trạng thái Lỗi & Xác thực Biểu mẫu (Error & Validation States)

1. **Lỗi cô lập theo khối (Partial Failure — ví dụ trong `portal` hoặc `dashboard`):**
   - Khối lỗi hiển thị `.error-box` (`border: 1px solid var(--danger); background: var(--danger-soft); color: var(--danger)`) kèm thông báo trung tính + nút **"Thử lại"**. Không làm trắng cả trang.
2. **Lỗi thao tác API (`403`, `404`, `409 Conflict`, `429 Rate Limit`, `5xx`):**
   - `403`: Thông báo rõ quyền bị thiếu (ví dụ `"Bạn không phải người duyệt bước hiện tại"`), không lộ dữ liệu của đối tượng bị chặn.
   - `409`: Khi có xung đột phiên bản (`wiki` hoặc `requests` đã có người khác duyệt), hiển thị thanh cảnh báo ở đầu trang kèm nút **"Tải lại dữ liệu mới nhất"**.
   - `429`: Ở biểu mẫu công khai (`tables`), báo rõ *"Vui lòng thử lại sau ít phút"*.
3. **Lỗi trường biểu mẫu (Inline Field Validation):**
   - Bắt buộc đặt thẻ `.field-error` ngay dưới `<input>` / `<select>` / `<textarea>` tương ứng (`aria-invalid="true"`, `aria-describedby`), viền input đổi sang `--danger`. Không chỉ báo bằng toast chung chung.

---

## 3. Quy tắc Responsive Di động (`≤ 768px` và `375px`)

| Thành phần | Desktop (`≥ 1024px`) | Tablet / Mobile (`≤ 768px` & `375px`) |
|---|---|---|
| **App Shell** | Sidebar dọc cố định `248px` bên trái | Sidebar thu thành dải điều hướng ngang cuộn mượt trên đầu, mỗi mục cao tối thiểu `44px`. |
| **Split Layout (`requests`, `chat`, `wiki`)** | Hiển thị song song danh sách + chi tiết (hoặc 3 cột) | Chuyển sang luồng 1 cột: ở màn hình chi tiết có nút **"← Quay lại danh sách"** (cao ≥ 44px); ngăn Thread / Bình luận mở dạng ngăn dưới hoặc drawer toàn màn hình. |
| **Bảng dữ liệu (`tables`, `kpi`, `attendance`)** | Bảng đầy đủ cột | Bọc trong `.table-wrap { overflow-x: auto }`; không bao giờ gây cuộn ngang cho `body`; các nút thao tác trong hàng vẫn giữ vùng chạm ≥ 40–44px. |
| **Thanh hành động (`requests` duyệt)** | Nằm cuối khối chi tiết | Ghim sát đáy viewport di động (`.mobile-sticky-bar`) hoặc xếp nút rộng `100%` dễ bấm bằng một tay. |
| **Khoảng cách & Cỡ chữ** | Padding `20px–24px` | Padding `16px` (`--s4`), tiêu đề trang `18px`, thân chữ giữ tối thiểu `14px` để không bị iOS/Android tự phóng to khi focus input. |

---

## 4. Phần CSS bổ sung đề xuất gộp vào `00-design-system.md` / `DESIGN.md`

```css
.empty-state {
  padding: var(--s8) var(--s5);
  text-align: center;
  border: 1px dashed var(--border-strong);
  border-radius: var(--r);
  background: var(--surface-2);
  display: flex; flex-direction: column; align-items: center; gap: var(--s3);
}
.error-banner {
  padding: var(--s3) var(--s4);
  border: 1px solid var(--danger);
  border-left-width: 4px;
  border-radius: var(--r-sm);
  background: var(--danger-soft);
  color: var(--danger);
  display: flex; align-items: center; justify-content: space-between; gap: var(--s3); flex-wrap: wrap;
}
.field-error {
  font-size: 12px; font-weight: 600; color: var(--danger); margin-top: 2px;
}
.input.is-invalid, .select.is-invalid, .textarea.is-invalid {
  border-color: var(--danger);
}
@media (max-width: 768px) {
  .btn, .tab-btn, .view-btn, .nav-item { min-height: 44px; }
  .content-wrap, .topbar { padding: var(--s4); }
}
```
