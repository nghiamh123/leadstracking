/*!
 * LeadsTracking - đếm tín hiệu liên hệ trên website (bấm gọi, Zalo, Messenger, gửi form).
 *
 * Gắn vào mọi trang của website, trước </body>:
 *   <script async src="https://<domain-leadstracking>/lt.js" data-site="<mã website>"></script>
 * Lấy sẵn thẻ này ở Quản trị → Website → "Mã đo".
 *
 * KHÔNG thu: tên, số điện thoại, nội dung form, query string của trang. Không đặt cookie; chỉ lưu một mã
 * ngẫu nhiên trong localStorage, hết hạn sau 30 phút không hoạt động.
 *
 * Nút không phải thẻ <a> (chạy bằng JavaScript): thêm data-lt-signal="zalo|call|messenger|form".
 * Form không muốn đếm: thêm data-lt-ignore.
 * Không đếm được: khung chat nhúng của bên thứ ba (Zalo OA widget, tawk.to...) vì nằm trong iframe.
 */
(function () {
  "use strict";

  var script = document.currentScript;
  var site = script && script.getAttribute("data-site");
  if (!site || window.__ltLoaded) return;
  window.__ltLoaded = true;

  var endpoint = script.getAttribute("data-endpoint") || new URL("/api/signals", script.src).href;
  var KEY = "lt_visit";
  var VISIT_MS = 30 * 60 * 1000;
  var TYPES = ["call", "zalo", "messenger", "form"];
  var CLICK_IDS = ["gclid", "gbraid", "wbraid", "msclkid", "ttclid", "fbclid"];
  var memory = null; // dùng khi trình duyệt chặn localStorage

  function read() {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || memory;
    } catch {
      return memory;
    }
  }

  function write(visit) {
    memory = visit;
    try {
      localStorage.setItem(KEY, JSON.stringify(visit));
    } catch {
      /* chỉ nhớ trong trang hiện tại */
    }
  }

  function randomId() {
    var bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.prototype.map
      .call(bytes, function (b) {
        return ("0" + b.toString(16)).slice(-2);
      })
      .join("");
  }

  function referrerHost() {
    try {
      return document.referrer ? new URL(document.referrer).hostname : "";
    } catch {
      return "";
    }
  }

  function cut(value, max) {
    return value ? value.slice(0, max) : undefined;
  }

  /** Lượt ghé thăm hiện tại; hết hạn thì mở lượt mới với trang này là trang đầu tiên. */
  function currentVisit() {
    var now = Date.now();
    var visit = read();
    if (!visit || !visit.id || now - visit.at > VISIT_MS) {
      var params = new URLSearchParams(location.search);
      visit = {
        id: randomId(),
        landing: cut(location.pathname, 500),
        referrerHost: cut(referrerHost(), 255),
        utmSource: cut(params.get("utm_source"), 100),
        utmMedium: cut(params.get("utm_medium"), 100),
        utmCampaign: cut(params.get("utm_campaign"), 150),
        clickId: CLICK_IDS.filter(function (name) {
          return params.has(name);
        })[0],
      };
    }
    visit.at = now;
    write(visit);
    return visit;
  }

  function send(type) {
    var visit = currentVisit();
    var body = JSON.stringify({
      site: site,
      type: type,
      page: cut(location.pathname, 500),
      landing: visit.landing,
      session: visit.id,
      referrerHost: visit.referrerHost,
      utmSource: visit.utmSource,
      utmMedium: visit.utmMedium,
      utmCampaign: visit.utmCampaign,
      clickId: visit.clickId,
    });
    // Body là chuỗi nên Content-Type = text/plain: không preflight. keepalive: gửi xong dù khách đã rời trang.
    fetch(endpoint, { method: "POST", body: body, keepalive: true, credentials: "omit" }).catch(function () {});
  }

  function linkType(href) {
    if (/^(tel|callto):/i.test(href)) return "call";
    if (/^zalo:/i.test(href)) return "zalo";
    var url;
    try {
      url = new URL(href, location.href);
    } catch {
      return null;
    }
    var host = url.hostname.toLowerCase();
    if (/(^|\.)zalo\.me$/.test(host)) return "zalo";
    if (/(^|\.)(m\.me|messenger\.com)$/.test(host)) return "messenger";
    if (/(^|\.)facebook\.com$/.test(host) && /^\/(messages|msg)\//.test(url.pathname)) return "messenger";
    return null;
  }

  /** Form để khách liên hệ: có ô số điện thoại, hoặc có email + ô nhập nội dung. Bỏ tìm kiếm, đăng nhập, bình luận. */
  function isContactForm(form) {
    if (form.hasAttribute("data-lt-ignore")) return false;
    if (form.querySelector('input[type="password"]')) return false;
    if (form.id === "commentform" || /wp-comments-post/.test(form.getAttribute("action") || "")) return false;
    if (form.querySelector('input[type="tel"]')) return true;
    var hasPhone = Array.prototype.some.call(form.querySelectorAll("input"), function (input) {
      return (
        input.type !== "hidden" &&
        /phone|mobile|sdt|dien[-_ ]?thoai|điện thoại|sđt/i.test(
          [input.name, input.id, input.placeholder].join(" "),
        )
      );
    });
    return hasPhone || !!(form.querySelector('input[type="email"]') && form.querySelector("textarea"));
  }

  // capture = true: vẫn bắt được khi theme/plugin của website chặn sự kiện lan lên.
  document.addEventListener(
    "click",
    function (event) {
      var target = event.target;
      if (!target || !target.closest) return;
      var marked = target.closest("[data-lt-signal]");
      var link = target.closest("a[href]");
      var type = marked ? marked.getAttribute("data-lt-signal") : link && linkType(link.getAttribute("href"));
      if (TYPES.indexOf(type) !== -1) send(type);
    },
    true,
  );

  document.addEventListener(
    "submit",
    function (event) {
      if (event.target && event.target.querySelector && isContactForm(event.target)) send("form");
    },
    true,
  );

  currentVisit(); // ghi nhận trang đầu tiên ngay khi vào website
})();
