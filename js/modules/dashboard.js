/* =============================================================================
   Module: Tổng quan — SWR hiển thị tức thì 0ms + nạp lười (lazy-load) Chart.js
   ============================================================================= */
window.PU = window.PU || {};
PU.modules = PU.modules || {};

PU.modules.dashboard = (function () {
  const http = PU.http;
  const ui = PU.ui;

  const CHART_CDN = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js';
  const PALETTE = ['#0B6B4A', '#B4530A', '#0D5C8C', '#5B3E96', '#B42318', '#6B7A5E', '#8A6D3B', '#4F6B82'];
  // Có thể tới 34 tỉnh / thành: chỉ vẽ chừng này nơi nhiều tin nhất, phần còn lại gộp thành cột "Khác"
  // (tối đa TOP_PROVINCES + 1 cột) để nhãn luôn đọc được trong khung 240px.
  const TOP_PROVINCES = 10;
  const charts = {};
  let latestStats = null;
  let chartPromise = null;

  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function applyStats(stats) {
    if (!stats) return;
    latestStats = stats;
    showStats(stats);
    ui.setBadge('pendingBadge', stats.pendingProducts);
    if (stats.pendingReports != null) ui.setBadge('reportBadge', stats.pendingReports);
    paintCharts(stats);
  }

  async function load() {
    // Hiển thị ngay bản lưu gần nhất trong 0ms nếu có, sau đó làm mới ngầm từ VPS
    const cached = http.peek('/admin/stats');
    if (cached) applyStats(cached);
    if (PU.auth.isAdmin()) loadWalletOverview();

    const stats = await http.get('/admin/stats');
    applyStats(stats);
  }

  // Chỉ Admin: doanh thu sàn thực thu (ví sàn) + số lệnh nạp VietQR đang chờ duyệt trên menu
  async function loadWalletOverview() {
    const path = '/admin/wallets/overview';
    const cached = http.peek(path);
    if (cached) applyWalletOverview(cached);
    try {
      applyWalletOverview(await http.get(path));
    } catch (_) {
      // Không chặn trang Tổng quan nếu phần ví lỗi
    }
  }

  function applyWalletOverview(overview) {
    if (!overview) return;
    setText('stat-platform', ui.fmt(overview.platformBalance));
    ui.setBadge('depositBadge', overview.pendingDeposits);
  }

  function showStats(stats) {
    setText('stat-students', ui.fmtNum(stats.totalStudents));
    setText('stat-products', ui.fmtNum(stats.totalProducts));
    setText('stat-pending', ui.fmtNum(stats.pendingProducts));
    setText('stat-orders', ui.fmtNum(stats.totalOrders));
    setText('stat-approved', ui.fmtNum(stats.approvedProducts));
    setText('stat-intransaction', ui.fmtNum(stats.inTransactionProducts));
    setText('stat-sold', ui.fmtNum(stats.soldProducts));
    setText('stat-revenue', stats.totalPlatformFees != null ? ui.fmt(stats.totalPlatformFees) : '—');
  }

  /* ----------------------- NẠP LƯỜI THƯ VIỆN CHART.JS ------------------------ */
  function ensureChartJs() {
    if (typeof window.Chart !== 'undefined') return Promise.resolve(true);
    if (chartPromise) return chartPromise;

    chartPromise = new Promise(resolve => {
      const script = document.createElement('script');
      script.src = CHART_CDN;
      script.async = true;
      script.onload = () => resolve(true);
      script.onerror = () => {
        chartPromise = null;
        resolve(false);
      };
      document.head.appendChild(script);
    });
    return chartPromise;
  }

  function paintCharts(stats) {
    if (typeof window.Chart === 'undefined') {
      const schedule = window.requestIdleCallback || (fn => setTimeout(fn, 60));
      schedule(() => {
        ensureChartJs().then(ok => {
          if (ok && latestStats) paintCharts(latestStats);
        });
      });
      return;
    }
    drawChart('chartCategory', categoryChart(stats.productsByCategory || {}));
    drawChart('chartProvince', provinceChart(stats.productsByProvince || {}));
  }

  function drawChart(canvasId, config) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof window.Chart === 'undefined') return;
    if (charts[canvasId]) charts[canvasId].destroy();
    charts[canvasId] = new window.Chart(canvas.getContext('2d'), config);
  }

  function categoryChart(data) {
    return {
      type: 'doughnut',
      data: {
        labels: Object.keys(data),
        datasets: [{ data: Object.values(data), backgroundColor: PALETTE, borderWidth: 2, borderColor: '#fff' }]
      },
      options: {
        animation: false,
        maintainAspectRatio: false,
        cutout: '62%',
        plugins: {
          legend: { position: 'right', labels: { boxWidth: 8, boxHeight: 8, usePointStyle: true, font: { size: 11 } } }
        }
      }
    };
  }

  // [[tên, số tin]] giảm dần theo số tin; nhiều hơn TOP_PROVINCES + 1 nơi thì gộp phần đuôi thành "Khác"
  function topProvinces(data) {
    const rows = Object.keys(data)
      .map(name => [name, Number(data[name]) || 0])
      .sort((a, b) => b[1] - a[1]);
    if (rows.length <= TOP_PROVINCES + 1) return rows;
    const rest = rows.slice(TOP_PROVINCES).reduce((sum, row) => sum + row[1], 0);
    return rows.slice(0, TOP_PROVINCES).concat([['Khác', rest]]);
  }

  // Cột ngang: tên tỉnh / thành nằm bên trái, không bị xoay nghiêng như cột đứng
  function provinceChart(data) {
    const rows = topProvinces(data);
    return {
      type: 'bar',
      data: {
        labels: rows.map(row => row[0]),
        datasets: [{ label: 'Tin đăng', data: rows.map(row => row[1]), backgroundColor: '#0B6B4ACC', borderRadius: 6, maxBarThickness: 34 }]
      },
      options: {
        indexAxis: 'y',
        animation: false,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { beginAtZero: true, ticks: { stepSize: 1, font: { size: 11 } }, grid: { color: '#F1F2F4' } },
          y: { ticks: { autoSkip: false, font: { size: 11 } }, grid: { display: false } }
        }
      }
    };
  }

  return { load };
})();

PU.dashboard = PU.modules.dashboard;
