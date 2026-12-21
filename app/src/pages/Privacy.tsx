import type { ReactNode } from "react";
import { Link } from "react-router-dom";

/**
 * Chính sách bảo mật công khai (không cần đăng nhập). Google yêu cầu link này
 * trên OAuth consent screen để app "GSC sync - LeadsTracking" (Apps Script đọc
 * Search Console) được chuyển sang Production. Sửa nội dung khi app thu thập
 * thêm loại dữ liệu mới.
 */
const UPDATED_AT = "18/12/2026";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-serif text-lg tracking-tight text-ink">{title}</h2>
      <div className="flex flex-col gap-2 text-sm leading-relaxed text-ink-soft">{children}</div>
    </section>
  );
}

export function Privacy() {
  return (
    <div className="min-h-screen bg-canvas px-4 py-12">
      <article className="fade-up mx-auto flex max-w-2xl flex-col gap-6 rounded-xl border border-border bg-surface p-8">
        <header className="flex flex-col items-center gap-3 text-center">
          <img src="/brand/logo-sangtaoviet.png" alt="Sáng Tạo Việt" className="h-14 w-auto" />
          <h1 className="font-serif text-2xl tracking-tight text-ink">Chính sách bảo mật</h1>
          <p className="text-xs text-muted">Phễu Chuyển Đổi · Sáng Tạo Việt · Cập nhật {UPDATED_AT}</p>
        </header>

        <Section title="Phạm vi">
          <p>
            Phễu Chuyển Đổi là công cụ nội bộ của Sáng Tạo Việt, chỉ dành cho nhân viên được cấp tài khoản, dùng để đo
            lường chuyển đổi Traffic → Lead → Đơn hàng của các website do công ty quản lý. Chính sách này áp dụng cho
            ứng dụng web tại tên miền này và cho tập lệnh đồng bộ dữ liệu Google Search Console đi kèm.
          </p>
        </Section>

        <Section title="Dữ liệu từ Google Search Console">
          <p>
            Tập lệnh đồng bộ dùng quyền chỉ đọc của Google (
            <code className="text-xs">webmasters.readonly</code>) trên tài khoản Google của chính công ty để lấy số liệu
            hiệu suất tìm kiếm của các website công ty sở hữu: số lượt nhấp, lượt hiển thị, CTR, vị trí trung bình theo
            ngày và theo từ khoá.
          </p>
          <p>
            Ứng dụng không đọc email, danh bạ, tệp hay bất kỳ dữ liệu Google nào khác, và không thay đổi gì trong Search
            Console.
          </p>
        </Section>

        <Section title="Dữ liệu tài khoản và nghiệp vụ">
          <p>
            Với người dùng nội bộ, ứng dụng lưu họ tên, email đăng nhập, vai trò và lịch sử đăng nhập (thời điểm, địa chỉ
            IP, trình duyệt) để bảo mật tài khoản, và trang nào trong ứng dụng được mở (tự xoá sau 90 ngày) để cải thiện
            công cụ. Dữ liệu Lead, Đơn hàng và Ticket do nhân viên nhập để phục vụ công
            việc.
          </p>
        </Section>

        <Section title="Tín hiệu liên hệ trên các website do công ty quản lý">
          <p>
            Website có gắn mã đo của ứng dụng sẽ ghi nhận khi khách bấm gọi điện, Zalo, Messenger hoặc gửi form: loại
            liên hệ, trang đang xem, trang đầu tiên của lượt ghé thăm, nguồn truy cập (tên miền giới thiệu, thẻ UTM) và
            thời điểm.
          </p>
          <p>
            Mã đo không thu tên, số điện thoại hay nội dung form, không đặt cookie và không lưu địa chỉ IP. Nó lưu trên
            trình duyệt của khách một mã ngẫu nhiên cho mỗi lượt ghé thăm, được thay mới sau 30 phút không hoạt động và
            không dùng để nhận diện cá nhân.
          </p>
        </Section>

        <Section title="Cách sử dụng và chia sẻ">
          <p>
            Dữ liệu chỉ được dùng để hiển thị báo cáo và hỗ trợ công việc nội bộ. Chúng tôi không bán, không cho thuê,
            không dùng cho quảng cáo và không chia sẻ dữ liệu cho bên thứ ba, trừ khi pháp luật yêu cầu.
          </p>
          <p>
            Việc sử dụng và chuyển dữ liệu nhận từ Google API tuân thủ{" "}
            <a
              href="https://developers.google.com/terms/api-services-user-data-policy"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-ink underline"
            >
              Google API Services User Data Policy
            </a>
            , bao gồm các yêu cầu Limited Use.
          </p>
        </Section>

        <Section title="Lưu trữ và bảo mật">
          <p>
            Dữ liệu được lưu trong cơ sở dữ liệu trên máy chủ riêng của công ty, truyền qua HTTPS và chỉ người dùng đã
            đăng nhập mới xem được. Số liệu Search Console được giữ để so sánh theo thời gian và bị xoá cùng website khi
            website bị gỡ khỏi hệ thống.
          </p>
        </Section>

        <Section title="Thu hồi quyền và yêu cầu xoá">
          <p>
            Chủ tài khoản Google có thể thu hồi quyền truy cập của tập lệnh bất cứ lúc nào tại{" "}
            <a
              href="https://myaccount.google.com/permissions"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-ink underline"
            >
              myaccount.google.com/permissions
            </a>
            . Để yêu cầu xem, sửa hoặc xoá dữ liệu, vui lòng liên hệ quản trị viên hệ thống của Sáng Tạo Việt.
          </p>
        </Section>

        <Link to="/" className="text-center text-xs font-medium text-ink-soft hover:text-ink">
          Về trang đăng nhập
        </Link>
      </article>
    </div>
  );
}
