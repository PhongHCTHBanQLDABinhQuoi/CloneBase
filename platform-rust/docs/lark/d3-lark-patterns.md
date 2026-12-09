# D3 — Bộ Mẫu Tương tác Lark Nâng cao (Lark Patterns)

> **Mockup tương tác:** [`../../mockups/d3-lark-patterns.html`](../../mockups/d3-lark-patterns.html).  
> **Nguyên tắc:** Kế thừa tinh thần tối ưu thao tác nhanh của Lark (không sao chép mã nguồn hay nhãn hiệu), tích hợp đồng bộ vào tokens của `DESIGN.md`.

## 6 Mẫu Tương tác Trọng tâm
1. **Thẻ duyệt nhanh trong Thông báo / Mobile Card:** Tóm tắt 3 trường chính + nút 1 chạm Duyệt / Từ chối (bắt buộc nhập lý do).
2. **`@mention` & Thread Chat song song:** Tách luồng thảo luận chi tiết khỏi kênh chính.
3. **Bitable Multi-View (Kanban / Calendar / Gallery) cho `tables`:** Chuyển đổi góc nhìn trên một tập bản ghi non-PII.
4. **Gantt & Timeline phụ thuộc (`FS`/`SS`/`FF`/`SF`) cho `tasks`:** Hiển thị thanh tiến độ theo trục ngày và đường nối phụ thuộc.
5. **Bộ lọc nâng cao điều kiện lồng (`AND` / `OR` Groups):** Dùng chung cho `requests` (flow điều kiện), `tables` (lọc view) và `automation`.
6. **Command Palette (`Ctrl+K`):** Hộp lệnh mở nhanh ứng dụng, tìm kiếm toàn cục và kích hoạt hành động tức thời.
