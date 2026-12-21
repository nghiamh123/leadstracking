/**
 * Khảo sát GA4: mỗi website đang đo được gì (lượt truy cập, bấm Zalo / Messenger / gọi, gửi form)?
 *
 * CHỈ ĐỌC: không sửa GA4, không gửi gì về app, không đụng website. Kết quả chỉ in ra nhật ký chạy.
 * Quyền duy nhất cần cấp là analytics.readonly (khai báo trong appsscript.json).
 *
 * Để ở project Apps Script RIÊNG, đừng dán chung vào project đồng bộ GSC đang chạy thật: thêm quyền mới
 * vào đó sẽ làm trigger hằng đêm dừng cho tới khi cấp quyền lại.
 *
 * CÁCH CHẠY - xem README.md cùng thư mục.
 */

const CONFIG = {
  days: 90,

  // Để trống = mọi property mà tài khoản đang chạy xem được.
  // Muốn chạy một phần: điền ID property, vd ['123456789', '987654321'].
  onlyProperties: [],
};

// Cùng quy tắc nhận diện link với mã đo lt.js của app. Cú pháp RE2 (GA4 dùng).
const LINK_PATTERNS = {
  zalo: '^(zalo:|https?://([^/]+\\.)?zalo\\.me([/?#:]|$))',
  messenger:
    '^https?://([^/]+\\.)?((m\\.me|messenger\\.com)([/?#:]|$)|facebook\\.com/(messages|msg)/)',
  call: '^(tel|callto):',
};
const ANY_CONTACT = Object.values(LINK_PATTERNS)
  .map((p) => `(${p})`)
  .join('|');

const BASIC_EVENTS = ['page_view', 'session_start', 'first_visit', 'user_engagement'];
const ENHANCED_EVENTS = [
  'scroll',
  'click',
  'view_search_results',
  'video_start',
  'video_progress',
  'video_complete',
  'file_download',
  'form_start',
  'form_submit',
];

const MAX_RUN_MS = 5 * 60 * 1000; // Apps Script tự dừng ở 6 phút.

/** Chạy hàm này. */
function surveyAll() {
  const startedAt = Date.now();
  const properties = listProperties();
  const only = CONFIG.onlyProperties.map(String);
  const targets = only.length ? properties.filter((p) => only.includes(p.id)) : properties;

  Logger.log(`Tài khoản này xem được ${properties.length} property GA4, khảo sát ${targets.length}.`);
  only
    .filter((id) => !properties.some((p) => p.id === id))
    .forEach((id) => Logger.log(`Không thấy property ${id}: sai ID hoặc tài khoản chưa có quyền xem.`));

  const results = [];
  const skipped = [];
  targets.forEach((property) => {
    if (Date.now() - startedAt > MAX_RUN_MS) {
      skipped.push(property);
      return;
    }
    const result = surveyProperty(property);
    results.push(result);
    logDetail(result);
  });

  logSummary(results);
  logHosts(results);
  if (skipped.length) {
    Logger.log(
      `CHƯA CHẠY XONG (sắp hết giờ của Apps Script). Điền vào onlyProperties rồi chạy lại: ` +
        `[${skipped.map((p) => `'${p.id}'`).join(', ')}]`,
    );
  }
}

/** Liệt kê property (tên, ID, domain) để biết tài khoản đang có quyền với những website nào. */
function listMyProperties() {
  const properties = listProperties();
  properties.forEach((p) => Logger.log(`${p.id} | ${p.name} | ${webDomains(p.id)}`));
  Logger.log(`Tổng: ${properties.length} property`);
}

function listProperties() {
  const properties = [];
  let pageToken;
  do {
    const args = { pageSize: 200 };
    if (pageToken) args.pageToken = pageToken;
    const page = AnalyticsAdmin.AccountSummaries.list(args);
    (page.accountSummaries || []).forEach((account) =>
      (account.propertySummaries || []).forEach((p) =>
        properties.push({ id: p.property.replace('properties/', ''), name: p.displayName }),
      ),
    );
    pageToken = page.nextPageToken;
  } while (pageToken);
  return properties;
}

function webDomains(propertyId) {
  try {
    const streams =
      AnalyticsAdmin.Properties.DataStreams.list(`properties/${propertyId}`).dataStreams || [];
    const domains = streams
      .map((s) => s.webStreamData && s.webStreamData.defaultUri)
      .filter(Boolean)
      .map((uri) => uri.replace(/^https?:\/\//, '').replace(/\/$/, ''));
    return domains.join(', ') || '(không có luồng web)';
  } catch (err) {
    return '(không đọc được domain)';
  }
}

function surveyProperty(property) {
  const result = { ...property, domain: webDomains(property.id), errors: [], notes: [] };
  const dateRanges = [{ startDate: `${CONFIG.days}daysAgo`, endDate: 'yesterday' }];
  const eventMetrics = [{ name: 'eventCount' }, { name: 'sessions' }];
  const eventsByLink = (pattern) => ({
    dateRanges,
    dimensions: [{ name: 'eventName' }],
    metrics: eventMetrics,
    dimensionFilter: linkFilter(pattern),
  });

  const main = attempt(result, 'số liệu chính', () =>
    runBatch(property.id, [
      { dateRanges, dimensions: [{ name: 'sessionDefaultChannelGroup' }], metrics: [{ name: 'sessions' }] },
      { dateRanges, dimensions: [{ name: 'eventName' }], metrics: eventMetrics },
      eventsByLink(LINK_PATTERNS.zalo),
      eventsByLink(LINK_PATTERNS.messenger),
      eventsByLink(LINK_PATTERNS.call),
    ]),
  );
  if (!main) return result;

  const [channels, events, zalo, messenger, call] = main;
  noteDataQuality(result, main);

  result.channels = rowsOf(channels)
    .map((r) => ({ name: r.dims[0], sessions: r.values[0] }))
    .sort((a, b) => b.sessions - a.sessions);
  result.sessions = result.channels.reduce((sum, c) => sum + c.sessions, 0);
  result.events = toEvents(events);
  result.signals = {
    zalo: toEvents(zalo),
    messenger: toEvents(messenger),
    call: toEvents(call),
    form: result.events.filter((e) => e.name === 'form_submit'),
  };

  // Câu hỏi quan trọng nhất của app: trang nào kéo ra khách?
  if (['zalo', 'messenger', 'call'].some((type) => result.signals[type].length)) {
    result.landingPages = attempt(result, 'trang kéo khách', () =>
      topContact(property.id, dateRanges, 'landingPage'),
    );
    result.links = attempt(result, 'link được bấm', () =>
      topContact(property.id, dateRanges, 'linkUrl'),
    );
    result.contactSince = attempt(result, 'tháng đầu có lượt bấm', () =>
      firstMonth(property.id, linkFilter(ANY_CONTACT)),
    );
  }
  result.dataSince = attempt(result, 'tháng đầu có dữ liệu', () => firstMonth(property.id));
  result.hosts = attempt(result, 'tách theo tên miền', () => byHost(property.id, dateRanges));
  return result;
}

/**
 * Số liệu theo tên miền của trang được xem. Nhiều website gắn chung một mã GA4 thì property chứa số của
 * tất cả, nên cộng các property lại sẽ đếm trùng.
 */
function byHost(propertyId, dateRanges) {
  const signalReport = (dimensionFilter) => ({
    dateRanges,
    dimensions: [{ name: 'hostName' }, { name: 'eventName' }],
    metrics: [{ name: 'sessions' }],
    dimensionFilter,
  });
  const [visits, ...signals] = runBatch(propertyId, [
    { dateRanges, dimensions: [{ name: 'hostName' }], metrics: [{ name: 'sessions' }] },
    signalReport(linkFilter(LINK_PATTERNS.zalo)),
    signalReport(linkFilter(LINK_PATTERNS.messenger)),
    signalReport(linkFilter(LINK_PATTERNS.call)),
    signalReport({ filter: { fieldName: 'eventName', stringFilter: { value: 'form_submit' } } }),
  ]);

  // Như signalSessions: một lượt bấm có thể sinh nhiều sự kiện, lấy sự kiện nhiều nhất chứ không cộng.
  const mostByHost = signals.map((report) => {
    const most = {};
    rowsOf(report).forEach((r) => {
      most[r.dims[0]] = Math.max(most[r.dims[0]] || 0, r.values[0]);
    });
    return most;
  });
  return rowsOf(visits)
    .map((r) => {
      const [zalo, messenger, call, form] = mostByHost.map((most) => most[r.dims[0]] || 0);
      return { host: r.dims[0], sessions: r.values[0], zalo, messenger, call, form };
    })
    .sort((a, b) => b.sessions - a.sessions);
}

/** 5 giá trị đứng đầu của một chiều dữ liệu, chỉ tính phiên có bấm liên hệ. */
function topContact(propertyId, dateRanges, dimension) {
  return rowsOf(
    run(propertyId, {
      dateRanges,
      dimensions: [{ name: dimension }],
      metrics: [{ name: 'sessions' }],
      dimensionFilter: linkFilter(ANY_CONTACT),
      orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
      limit: 5,
    }),
  );
}

function firstMonth(propertyId, dimensionFilter) {
  const request = {
    dateRanges: [{ startDate: '2020-01-01', endDate: 'yesterday' }], // trước khi GA4 ra mắt
    dimensions: [{ name: 'yearMonth' }],
    metrics: [{ name: 'sessions' }],
    orderBys: [{ dimension: { dimensionName: 'yearMonth' } }],
    limit: 1,
  };
  if (dimensionFilter) request.dimensionFilter = dimensionFilter;
  const first = rowsOf(run(propertyId, request))[0];
  return first ? `${first.dims[0].slice(4)}/${first.dims[0].slice(0, 4)}` : null;
}

/** Lỗi được ghi lại và trả null, để kết quả hiện "?" thay vì một số 0 sai. */
function attempt(result, label, fn) {
  try {
    return fn();
  } catch (err) {
    result.errors.push(`${label}: ${err.message || err}`);
    return null;
  }
}

function linkFilter(pattern) {
  return {
    filter: {
      fieldName: 'linkUrl',
      stringFilter: { matchType: 'PARTIAL_REGEXP', value: pattern, caseSensitive: false },
    },
  };
}

function run(propertyId, request) {
  return AnalyticsData.Properties.runReport(request, `properties/${propertyId}`);
}

function runBatch(propertyId, requests) {
  return AnalyticsData.Properties.batchRunReports({ requests }, `properties/${propertyId}`).reports;
}

function rowsOf(report) {
  return (report.rows || []).map((r) => ({
    dims: (r.dimensionValues || []).map((d) => d.value),
    values: (r.metricValues || []).map((m) => Number(m.value)),
  }));
}

function toEvents(report) {
  return rowsOf(report)
    .map((r) => ({ name: r.dims[0], count: r.values[0], sessions: r.values[1] }))
    .sort((a, b) => b.sessions - a.sessions || b.count - a.count);
}

function noteDataQuality(result, reports) {
  const metas = reports.map((r) => r.metadata || {});
  if (metas.some((m) => m.subjectToThresholding)) {
    result.notes.push('Google ẩn bớt các dòng có quá ít người dùng, số thật có thể cao hơn.');
  }
  if (metas.some((m) => m.dataLossFromOtherRow)) {
    result.notes.push('Một phần dữ liệu bị gộp vào dòng "(other)".');
  }
  if (metas.some((m) => m.samplingMetadatas && m.samplingMetadatas.length)) {
    result.notes.push('Số liệu là ước tính từ một mẫu dữ liệu.');
  }
}

/**
 * Số phiên có loại tín hiệu này. Cùng một lượt bấm có thể sinh 2 sự kiện (tự động + Tag Manager),
 * nên lấy sự kiện nhiều nhất chứ không cộng lại.
 */
function signalSessions(result, type) {
  if (!result.signals) return null;
  return result.signals[type].length ? result.signals[type][0].sessions : 0;
}

function customEvents(result) {
  return result.events.filter((e) => !BASIC_EVENTS.includes(e.name) && !ENHANCED_EVENTS.includes(e.name));
}

function conclude(result) {
  if (!result.signals) return 'LỖI, chưa kết luận được';
  if (!result.sessions) return 'GA4 KHÔNG CÓ DỮ LIỆU: kiểm tra lại mã GA4 trên website';

  const has = (type) => signalSessions(result, type) > 0;
  const chat = has('zalo') || has('messenger');
  if (chat && has('call')) return 'DÙNG ĐƯỢC NGAY: có cả chat và gọi';
  if (chat) return 'DÙNG ĐƯỢC MỘT PHẦN: có chat, chưa thấy lượt gọi';
  if (has('call')) return 'DÙNG ĐƯỢC MỘT PHẦN: có lượt gọi, chưa thấy chat';
  if (customEvents(result).length) {
    return 'CẦN XEM THÊM: không thấy link liên hệ, nhưng có sự kiện tự đặt';
  }
  return result.events.some((e) => ENHANCED_EVENTS.includes(e.name))
    ? 'CẦN BÙ: GA4 có đo tương tác nhưng không thấy lượt bấm liên hệ nào'
    : 'CẦN BÙ: có thể chưa bật Đo lường nâng cao';
}

function logDetail(result) {
  const lines = [`===== ${result.domain} | ${result.name} | property ${result.id}`];
  if (result.signals) {
    lines.push(`Phiên truy cập ${CONFIG.days} ngày: ${result.sessions}`);
    lines.push(`Nguồn: ${result.channels.map((c) => `${c.name} ${c.sessions}`).join(', ') || '-'}`);
    [
      ['zalo', 'Zalo'],
      ['messenger', 'Messenger'],
      ['call', 'Gọi'],
      ['form', 'Form (gồm cả form tìm kiếm, đăng nhập nếu có)'],
    ].forEach(([type, label]) => lines.push(`${label}: ${describeEvents(result.signals[type])}`));
    lines.push(`Sự kiện tự đặt: ${describeEvents(customEvents(result))}`);
  }
  if (result.links) lines.push(`Link được bấm: ${describeRows(result.links)}`);
  if (result.landingPages) lines.push(`Trang kéo khách: ${describeRows(result.landingPages)}`);
  if (result.dataSince) lines.push(`Có dữ liệu từ: ${result.dataSince}`);
  if (result.contactSince) lines.push(`Có lượt bấm liên hệ từ: ${result.contactSince}`);
  result.notes.forEach((note) => lines.push(`Lưu ý: ${note}`));
  result.errors.forEach((error) => lines.push(`LỖI ${error}`));
  Logger.log(lines.join('\n'));
}

function describeEvents(events) {
  return events.map((e) => `${e.name} (${e.sessions} phiên, ${e.count} lần)`).join(', ') || 'không thấy';
}

function describeRows(rows) {
  return (
    rows.map((r) => `${readable(r.dims[0]) || '(trống)'} (${r.values[0]} phiên)`).join(', ') || 'không thấy'
  );
}

/** Hiện đường dẫn tiếng Việt thay cho dạng %E1%BA... */
function readable(url) {
  try {
    return decodeURI(url);
  } catch (err) {
    return url;
  }
}

function logSummary(results) {
  const cell = (value) => (value === null || value === undefined ? '?' : value);
  const lines = [
    `===== TỔNG HỢP ${CONFIG.days} NGÀY (số phiên có hành động đó; "?" = lỗi, không phải 0)`,
    'Website | Truy cập | Zalo | Messenger | Gọi | Form | Kết luận',
  ];
  results.forEach((r) =>
    lines.push(
      [
        r.domain.startsWith('(') ? r.name : r.domain,
        cell(r.sessions),
        ...['zalo', 'messenger', 'call', 'form'].map((type) => cell(signalSessions(r, type))),
        conclude(r),
      ].join(' | '),
    ),
  );
  Logger.log(lines.join('\n'));
}

/**
 * Bảng theo tên miền. Một tên miền xuất hiện ở nhiều property nghĩa là website đó gắn nhiều mã GA4:
 * chỉ lấy một dòng cho mỗi tên miền, đừng cộng lại.
 */
function logHosts(results) {
  const rows = results.flatMap((r) => (r.hosts || []).map((h) => ({ ...h, property: r.name })));
  // Bỏ tên miền rác (bản dịch, trang thử...): quá ít phiên và không có lượt liên hệ nào.
  const shown = rows.filter((h) => h.sessions >= 10 || h.zalo || h.messenger || h.call || h.form);
  shown.sort((a, b) => a.host.localeCompare(b.host) || b.sessions - a.sessions);
  const lines = [
    `===== THEO TÊN MIỀN ${CONFIG.days} NGÀY (mỗi tên miền chỉ lấy một dòng, không cộng)`,
    'Tên miền | Ghi nhận bởi property | Truy cập | Zalo | Messenger | Gọi | Form',
    ...shown.map((h) =>
      [h.host, h.property, h.sessions, h.zalo, h.messenger, h.call, h.form].join(' | '),
    ),
  ];
  if (shown.length < rows.length) {
    lines.push(`(ẩn ${rows.length - shown.length} dòng dưới 10 phiên, không có lượt liên hệ)`);
  }
  const failed = results.filter((r) => !r.hosts).map((r) => r.name);
  if (failed.length) lines.push(`Không tách được (lỗi, không phải 0): ${failed.join(', ')}`);
  Logger.log(lines.join('\n'));
}
