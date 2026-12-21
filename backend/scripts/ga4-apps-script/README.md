# GA4 → app: lượt bấm liên hệ mỗi ngày

Mỗi sáng lấy từ GA4 số phiên có bấm Zalo, Messenger, gọi hoặc gửi form, đẩy lên `POST /api/ga4/ingest`.
App hiện ở **Tổng quan → Tín hiệu từ website**. Traffic và từ khoá vẫn lấy từ Search Console, script này
không đụng tới.

## Cài đặt

Làm sau khi backend có `/api/ga4/ingest` đã được deploy.

1. [script.google.com](https://script.google.com), đăng nhập tài khoản xem được GA4 của các website →
   **New project**, đặt tên "GA4 sync - LeadsTracking". Dùng project riêng, không dán vào project GSC.
2. Dán [Code.gs](Code.gs).
3. ⚙️ **Project Settings** → tick **Show "appsscript.json" manifest file in editor** → dán
   [appsscript.json](appsscript.json).
4. Cũng ở **Project Settings** → **Script Properties** → thêm `INGEST_API_KEY` = giá trị
   `GSC_INGEST_API_KEY` trong `.env` của backend trên VPS. Không để key trong code.
5. Chạy hàm `preview`, cấp quyền (xem GA4 + gọi URL ngoài), so số in ra với kết quả khảo sát.
6. Chạy hàm `backfill` một lần để lấy 365 ngày trước.
7. ⏰ **Triggers** → **Add Trigger** → `syncAllSites`, Time-driven, Day timer, 4–5 giờ sáng.

Kết quả từng lần gửi nằm ở **Quản trị → Nhật ký đồng bộ**, phạm vi "Tín hiệu (GA4)". Lỗi thì Google gửi
email cho tài khoản chạy script.

## Cần biết khi đọc số

- Một con số là số **phiên** có hành động đó, không phải số lần bấm.
- GA4 của các website này hiện không ghi nhận lượt bấm gọi, dù trang có link `tel:`.
- Form là sự kiện `form_submit` tự động của GA4, có thể gồm cả form tìm kiếm.
- Website không khai báo trong `CONFIG.sites` hiện "—" (chưa đo được), khác với 0.
- Website đã gắn mã đo `lt.js`: từ ngày có tín hiệu đầu tiên, app chỉ dùng số của `lt.js`, bỏ số GA4 để
  không đếm hai lần.
- Gửi lại cùng khoảng ngày thì số cũ được thay, không cộng dồn.
