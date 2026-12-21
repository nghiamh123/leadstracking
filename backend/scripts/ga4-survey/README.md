# Khảo sát GA4 của các website

Script chỉ đọc, trả lời một câu: **mỗi website, GA4 đang đo được những gì?** Lượt truy cập theo nguồn, số
phiên có bấm Zalo / Messenger / gọi, gửi form, và trang nào kéo khách. Dùng kết quả để quyết định website nào
lấy số liệu thẳng từ GA4, website nào cần gắn thêm mã đo.

Script không sửa GA4, không gửi gì về app, không đụng website. Kết quả chỉ in ra nhật ký chạy.

## Cách chạy (khoảng 10 phút)

1. Mở [script.google.com](https://script.google.com) bằng **tài khoản Google xem được GA4 của các website**
   → **New project**. Tạo project mới, **đừng dán vào project "GSC sync"**: thêm quyền mới vào đó sẽ làm việc
   đồng bộ hằng đêm dừng lại.
2. Xoá code mẫu, dán toàn bộ [Code.gs](Code.gs) → Save.
3. ⚙️ **Project Settings** → tick **"Show appsscript.json manifest file in editor"** → quay lại Editor, mở
   `appsscript.json`, thay toàn bộ bằng [appsscript.json](appsscript.json) → Save.
   Không cần tạo GCP project như bên GSC: hai dịch vụ GA4 được bật sẵn theo file này.
4. Chọn hàm `listMyProperties` → **Run**. Lần đầu Google hỏi quyền xem Google Analytics → **Advanced → Go to
   (tên project) → Allow** (cảnh báo "unverified" hiện ra vì đây là script tự viết).
   Kiểm tra danh sách đã đủ website chưa.
5. Chọn hàm `surveyAll` → **Run**, đợi vài phút.
6. Kéo xuống cuối nhật ký, sao chép từ dòng **TỔNG HỢP** trở xuống. Nếu được thì chép cả phần chi tiết phía trên.

## Đọc kết quả

Số trong bảng là **số phiên có hành động đó**, không phải số lần bấm. `?` là lỗi, không phải 0.

| Kết luận | Nghĩa là |
|---|---|
| DÙNG ĐƯỢC NGAY | GA4 đo được cả chat và gọi |
| DÙNG ĐƯỢC MỘT PHẦN | Mới thấy một trong hai. Loại còn lại có thể chưa được đo, hoặc website không có nút đó |
| CẦN XEM THÊM | Có sự kiện tự đặt (thường qua Tag Manager); xem tên ở phần chi tiết |
| CẦN BÙ | Không thấy lượt liên hệ nào: gắn mã đo, hoặc bật *Đo lường nâng cao* trong GA4 |
| GA4 KHÔNG CÓ DỮ LIỆU | Mã GA4 trên website có thể đã hỏng hoặc bị gỡ |

Bảng **THEO TÊN MIỀN** ở cuối nhật ký cho biết số thật của từng website. Nhiều website có thể gắn chung một mã
GA4, khi đó bảng TỔNG HỢP đếm trùng. Mỗi tên miền chỉ lấy một dòng (ưu tiên property của chính website đó), đừng
cộng các dòng lại. Bỏ qua `localhost`, `staging.`, `mail.` và các tên miền lạ.

Cần nhớ:

- Một lượt bấm là ý định liên hệ, chưa chắc là khách thật.
- Cột Form gồm cả form tìm kiếm, đăng nhập nếu GA4 có đếm, và có thể sót form gửi không tải lại trang.
- Không thấy lượt bấm trong khung chat nhúng (Zalo OA widget, tawk.to...).

## Lỗi thường gặp

- **Thiếu website trong danh sách:** tài khoản chưa có quyền trên GA4 của website đó. Nhờ người quản lý vào GA4
  → **Admin → Property access management** → thêm tài khoản với quyền **Viewer**.
- **`AnalyticsAdmin is not defined`:** bước 3 chưa lưu đúng nội dung `appsscript.json`.
- **`CHƯA CHẠY XONG`:** quá nhiều property trong một lần chạy. Dán danh sách ID mà script in ra vào
  `onlyProperties` rồi chạy lại.
