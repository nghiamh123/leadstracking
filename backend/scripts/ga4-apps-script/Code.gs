/**
 * Lấy lượt bấm Zalo / Messenger / gọi và gửi form từ GA4, đẩy lên app qua POST /api/ga4/ingest.
 * Chạy hằng ngày bằng trigger. Chỉ đọc GA4, không đụng tới website hay dữ liệu Search Console.
 *
 * Để ở project Apps Script RIÊNG, đừng dán chung vào "GSC sync - LeadsTracking": thêm quyền mới vào đó
 * sẽ làm trigger GSC hằng đêm dừng cho tới khi cấp quyền lại.
 *
 * CÁCH CÀI ĐẶT - xem README.md cùng thư mục.
 */

const CONFIG = {
  backendUrl: 'https://leadstracking.nghiadang.site/api/ga4/ingest',

  // Mỗi lần chạy lấy lại chừng này ngày: GA4 còn chỉnh số vài ngày gần nhất, và lỡ vài đêm thì tự bù.
  dailyDays: 30,
  // Số ngày lấy ở lần chạy đầu tiên (hàm backfill).
  backfillDays: 365,

  // Những website đã bật đo lượt bấm liên hệ trong GA4. Website chưa có lượt nào vẫn hiện "—" trên app
  // (không phải số 0 sai) và tự chuyển sang số khi có lượt đầu tiên.
  // domain phải trùng tên miền của website trong Quản trị → Website.
  sites: [
    { domain: 'xuongquaviet.com', propertyId: '405603902' },
    { domain: 'gombinhduong.vn', propertyId: '374794217' },
    { domain: 'sanxuatgomsu.vn', propertyId: '335362614' },
    { domain: 'inkhactienthanh.com', propertyId: '521062048' },
    { domain: 'quatangsg.vn', propertyId: '370709895' },
    { domain: 'inogiftsaigon.vn', propertyId: '470707461' },
    { domain: 'sanxuatvali.vn', propertyId: '411943330' },
    { domain: 'inostore.vn', propertyId: '366473674' },
    { domain: 'gomkientrucviet.vn', propertyId: '366269067' },
    { domain: 'sanxuatcaptuida.com', propertyId: '371179992' },
    { domain: 'sanxuatlythuytinh.com', propertyId: '368035230' },
    { domain: 'baobitienthanh.com', propertyId: '571212250' },
  ],
};

const API_KEY_PROPERTY = 'INGEST_API_KEY'; // Project Settings → Script Properties
const TIME_ZONE = 'Asia/Ho_Chi_Minh';
const ROW_LIMIT = 50000;

// Cùng quy tắc nhận diện link với mã đo lt.js của app. Cú pháp RE2 (GA4 dùng).
const SIGNAL_FILTERS = {
  zalo: linkFilter('^(zalo:|https?://([^/]+\\.)?zalo\\.me([/?#:]|$))'),
  messenger: linkFilter(
    '^https?://([^/]+\\.)?((m\\.me|messenger\\.com)([/?#:]|$)|facebook\\.com/(messages|msg)/)',
  ),
  call: linkFilter('^(tel|callto):'),
  form: { filter: { fieldName: 'eventName', stringFilter: { value: 'form_submit' } } },
};

/** Gán hàm này vào trigger hằng ngày. */
function syncAllSites() {
  syncSites(CONFIG.sites, CONFIG.dailyDays);
}

/** Chạy tay một lần khi mới cài, để có số liệu các tháng trước. Chạy lại cũng không bị cộng dồn. */
function backfill() {
  syncSites(CONFIG.sites, CONFIG.backfillDays);
}

/** Chỉ in số ra nhật ký, không gửi lên app. Dùng để đối chiếu trước. */
function preview() {
  CONFIG.sites.forEach((site) => {
    const { rangeStart, rangeEnd } = lastDays(90);
    Logger.log(`${site.domain} (90 ngày): ${describe(fetchSignals(site, rangeStart, rangeEnd))}`);
  });
}

function syncSites(sites, days) {
  const apiKey = PropertiesService.getScriptProperties().getProperty(API_KEY_PROPERTY);
  if (!apiKey) {
    throw new Error(`Chưa có ${API_KEY_PROPERTY} trong Project Settings → Script Properties.`);
  }
  const { rangeStart, rangeEnd } = lastDays(days);
  const failed = [];
  sites.forEach((site) => {
    try {
      const rows = fetchSignals(site, rangeStart, rangeEnd);
      send(apiKey, { domain: site.domain, rangeStart, rangeEnd, rows });
      Logger.log(`${site.domain}: đã gửi ${rows.length} dòng, ${describe(rows)}`);
    } catch (err) {
      failed.push(site.domain);
      Logger.log(`LỖI ${site.domain}: ${err.message || err}`);
    }
  });
  // Ném lỗi sau khi đã chạy hết, để Google gửi email báo trigger thất bại.
  if (failed.length) throw new Error(`Không đồng bộ được: ${failed.join(', ')}`);
}

function fetchSignals(site, rangeStart, rangeEnd) {
  const types = Object.keys(SIGNAL_FILTERS);
  // Nhiều website gắn chung một mã GA4, nên phải lọc đúng tên miền của trang được xem.
  const ownHost = {
    filter: {
      fieldName: 'hostName',
      inListFilter: { values: [site.domain, `www.${site.domain}`] },
    },
  };
  const requests = types.map((type) => ({
    dateRanges: [{ startDate: rangeStart, endDate: rangeEnd }],
    dimensions: ['date', 'sessionDefaultChannelGroup', 'landingPage', 'eventName'].map((name) => ({ name })),
    metrics: [{ name: 'sessions' }],
    dimensionFilter: { andGroup: { expressions: [ownHost, SIGNAL_FILTERS[type]] } },
    limit: ROW_LIMIT,
  }));
  const { reports } = withRetry(() =>
    AnalyticsData.Properties.batchRunReports({ requests }, `properties/${site.propertyId}`),
  );
  return types.flatMap((type, i) => toRows(type, reports[i]));
}

/**
 * Cùng một lượt bấm có thể sinh nhiều sự kiện (GA4 tự đo + Tag Manager): lấy sự kiện có nhiều phiên nhất
 * chứ không cộng lại.
 */
function toRows(type, report) {
  if ((report.rowCount || 0) > ROW_LIMIT) throw new Error(`${type}: quá ${ROW_LIMIT} dòng, giảm số ngày`);
  const byKey = {};
  (report.rows || []).forEach((r) => {
    const [date, channel, landingPage] = r.dimensionValues.map((d) => d.value);
    const sessions = Number(r.metricValues[0].value);
    if (!sessions) return;
    const key = JSON.stringify([date, channel, landingPage]);
    if (byKey[key] && byKey[key].sessions >= sessions) return;
    byKey[key] = {
      date: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`,
      type,
      channel,
      landingPage,
      sessions,
    };
  });
  return Object.values(byKey);
}

/** Google thỉnh thoảng trả 429/5xx khi hỏi nhiều website liền nhau: chờ 5, 10, 20 giây rồi thử lại. */
function withRetry(call) {
  const waits = [5, 10, 20];
  for (let attempt = 0; ; attempt++) {
    try {
      return call();
    } catch (err) {
      const temporary = /\b(429|500|502|503)\b/.test(String(err.message || err).slice(0, 200));
      if (!temporary || attempt >= waits.length) throw err;
      Utilities.sleep(waits[attempt] * 1000);
    }
  }
}

function send(apiKey, payload) {
  const res = UrlFetchApp.fetch(CONFIG.backendUrl, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-api-key': apiKey },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) {
    throw new Error(`HTTP ${res.getResponseCode()} - ${res.getContentText().slice(0, 300)}`);
  }
}

/** Chừng này ngày gần nhất, tới hết hôm qua (hôm nay GA4 chưa có đủ số). */
function lastDays(days) {
  const dayMs = 24 * 60 * 60 * 1000;
  const format = (daysAgo) =>
    Utilities.formatDate(new Date(Date.now() - daysAgo * dayMs), TIME_ZONE, 'yyyy-MM-dd');
  return { rangeStart: format(days), rangeEnd: format(1) };
}

function describe(rows) {
  return Object.keys(SIGNAL_FILTERS)
    .map((type) => {
      const total = rows.filter((r) => r.type === type).reduce((sum, r) => sum + r.sessions, 0);
      return `${type} ${total}`;
    })
    .join(', ');
}

function linkFilter(pattern) {
  return {
    filter: {
      fieldName: 'linkUrl',
      stringFilter: { matchType: 'PARTIAL_REGEXP', value: pattern, caseSensitive: false },
    },
  };
}
