/**
 * app.js —— 网站的「交互大脑」
 *
 * 核心工作流（几乎所有数据看板工具站都遵循这 4 步）：
 * 第一步：维护当前用户的筛选状态（state）
 * 第二步：获取实时外汇汇率 API，把各国原币统一换算成人民币（CNY）
 * 第三步：根据筛选条件过滤（filter）并排序（sort）数据
 * 第四步：把算好的数据渲染（render）成 HTML 塞进页面
 */

// 1. 页面全局状态（记录当前用户选了哪个 AI、什么筛选条件、当前生效汇率）
const state = {
  selectedServiceId: "chatgpt", // 默认先看最热门的 ChatGPT Plus 各国排行，也可切 "all"
  difficulty: "all",
  channel: "all",
  sortBy: "cny_asc",
  searchQuery: "",
  ratesToCNY: { ...FALLBACK_RATES_TO_CNY }, // 1 单位外币 = 多少人民币
  isLiveRate: false,
  rateUpdatedAt: "离线参考汇率"
};

// 币种中文名映射（用于速算器和汇率条展示）
const CURRENCY_LABELS = {
  USD: "USD 美元",
  HKD: "HKD 港币",
  JPY: "JPY 日元",
  TRY: "TRY 土耳其里拉",
  MYR: "MYR 马来西亚林吉特",
  BRL: "BRL 巴西雷亚尔",
  INR: "INR 印度卢比",
  NGN: "NGN 尼日利亚奈拉",
  EGP: "EGP 埃及镑",
  EUR: "EUR 欧元",
  GBP: "GBP 英镑"
};

// 工具函数：防止特殊字符破坏 HTML 结构
function escapeHTML(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// 工具函数：把任意外币金额按当前汇率折算为人民币
function toCNY(amount, currency) {
  const rate = state.ratesToCNY[currency] || 0;
  return amount * rate;
}

// 工具函数：格式化原币显示（例如 3,000 JPY）
function formatLocalPrice(amount, currency) {
  const formatted = Number(amount).toLocaleString("zh-CN", {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2
  });
  return `${formatted} ${currency}`;
}

/**
 * 【新手必学原理 4：调用公开 API 获取实时数据】
 * 使用浏览器原生 fetch() 访问免密钥公开汇率接口（以 CNY 为基准）。
 * 接口返回形如：{ rates: { USD: 0.138, JPY: 21.2, ... } }（代表 1 人民币等于多少外币）
 * 我们用 1 / rate 就能算出「1 单位外币等于多少人民币」！
 */
async function fetchLiveExchangeRates() {
  const badge = document.getElementById("rateStatusBadge");
  badge.className = "status-badge status-loading";
  badge.textContent = "正在同步实时汇率...";

  try {
    const response = await fetch("https://open.er-api.com/v6/latest/CNY");
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();

    if (data && data.rates) {
      Object.keys(FALLBACK_RATES_TO_CNY).forEach((code) => {
        if (code === "CNY") {
          state.ratesToCNY.CNY = 1.0;
        } else if (data.rates[code] && data.rates[code] > 0) {
          state.ratesToCNY[code] = 1 / data.rates[code];
        }
      });

      state.isLiveRate = true;
      const now = new Date();
      const timeStr = now.toLocaleTimeString("zh-CN", {
        hour: "2-digit",
        minute: "2-digit"
      });
      state.rateUpdatedAt = `实时汇率已同步 (${timeStr})`;
      badge.className = "status-badge status-live";
      badge.textContent = `● ${state.rateUpdatedAt}`;
    }
  } catch (err) {
    // 网络受限或断网时优雅降级，不影响工具正常使用
    state.isLiveRate = false;
    badge.className = "status-badge status-fallback";
    badge.textContent = "● 离线兜底汇率（联网可刷新）";
  }

  renderAll();
}

/**
 * 为原始价格数据计算人民币价格与对比美区省钱比例
 */
function getEnrichedPricingList() {
  const serviceMap = {};
  AI_SERVICES.forEach((s) => {
    serviceMap[s.id] = s;
  });

  return PRICING_DATA.map((item) => {
    const service = serviceMap[item.serviceId];
    const cnyPrice = toCNY(item.price, item.currency);
    const usBaseCNY = toCNY(service.usBaseUSD, "USD");
    // 正数代表比美区省钱 %，负数代表比美区更贵 %
    const savingsPercent =
      usBaseCNY > 0 ? ((usBaseCNY - cnyPrice) / usBaseCNY) * 100 : 0;

    return {
      ...item,
      serviceName: service.name,
      serviceColor: service.badgeColor,
      usBaseUSD: service.usBaseUSD,
      usBaseCNY,
      cnyPrice,
      savingsPercent
    };
  });
}

/**
 * 【新手必学原理 5：数组的筛选 filter 与排序 sort】
 * 根据用户在界面上选的下拉框和搜索词，实时挑出符合条件的数据并排好名次
 */
function getFilteredAndSortedRows(enrichedList) {
  const q = state.searchQuery.trim().toLowerCase();

  const filtered = enrichedList.filter((row) => {
    if (
      state.selectedServiceId !== "all" &&
      row.serviceId !== state.selectedServiceId
    ) {
      return false;
    }
    if (state.difficulty !== "all" && row.difficulty !== state.difficulty) {
      return false;
    }
    if (state.channel !== "all" && row.channel !== state.channel) {
      return false;
    }
    if (q) {
      const haystack =
        `${row.country} ${row.currency} ${row.serviceName} ${row.channel} ${row.note}`.toLowerCase();
      if (!haystack.includes(q)) {
        return false;
      }
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (state.sortBy === "cny_asc") {
      return a.cnyPrice - b.cnyPrice;
    }
    if (state.sortBy === "cny_desc") {
      return b.cnyPrice - a.cnyPrice;
    }
    if (state.sortBy === "savings_desc") {
      return b.savingsPercent - a.savingsPercent;
    }
    return 0;
  });

  return filtered;
}

// 渲染顶部黑色汇率条
function renderRateTicker() {
  const ticker = document.getElementById("rateTicker");
  const displayItems = [
    { label: "1 USD", val: state.ratesToCNY.USD.toFixed(2) },
    { label: "1 HKD", val: (state.ratesToCNY.HKD || 0.93).toFixed(2) },
    { label: "100 JPY", val: (state.ratesToCNY.JPY * 100).toFixed(2) },
    { label: "100 TRY", val: (state.ratesToCNY.TRY * 100).toFixed(2) },
    { label: "1 MYR", val: state.ratesToCNY.MYR.toFixed(2) },
    { label: "1 BRL", val: state.ratesToCNY.BRL.toFixed(2) },
    { label: "100 INR", val: (state.ratesToCNY.INR * 100).toFixed(2) },
    { label: "1 EUR", val: state.ratesToCNY.EUR.toFixed(2) },
    { label: "1 GBP", val: state.ratesToCNY.GBP.toFixed(2) }
  ];

  ticker.innerHTML =
    `<span>当前折算基准：</span>` +
    displayItems
      .map(
        (item) =>
          `<span class="ticker-item">${item.label} ≈ <strong>¥${item.val}</strong></span>`
      )
      .join("");
}

// 渲染 6 大 AI 全球最低价概览卡片
function renderServiceOverview(enrichedList) {
  const grid = document.getElementById("serviceOverviewGrid");

  const cardsHTML = AI_SERVICES.map((service) => {
    const rows = enrichedList
      .filter((r) => r.serviceId === service.id)
      .sort((a, b) => a.cnyPrice - b.cnyPrice);

    const cheapest = rows[0];
    const usBaseCNY = toCNY(service.usBaseUSD, "USD");
    const isActive = state.selectedServiceId === service.id;
    const maxSave = cheapest ? Math.max(0, cheapest.savingsPercent) : 0;

    return `
      <div class="service-card ${isActive ? "active" : ""}" data-service-id="${service.id}">
        <div class="service-card-top">
          <span class="service-dot-name">
            <span class="service-dot" style="background:${service.badgeColor}"></span>
            ${escapeHTML(service.name)}
          </span>
          ${
            maxSave >= 1
              ? `<span class="service-save-pill">最高省 ${maxSave.toFixed(0)}%</span>`
              : `<span class="currency-tag">全球同价</span>`
          }
        </div>
        <div class="service-lowest-row">
          <span class="service-lowest-cny">¥${cheapest ? cheapest.cnyPrice.toFixed(1) : "--"}</span>
          <span class="service-lowest-country">/月 起 (${cheapest ? cheapest.flag + " " + escapeHTML(cheapest.country) : "--"})</span>
        </div>
        <div class="service-us-compare">
          美区基准 $${service.usBaseUSD} ≈ ¥${usBaseCNY.toFixed(1)}
        </div>
      </div>
    `;
  }).join("");

  grid.innerHTML = cardsHTML;

  // 绑定点击卡片切换 AI 筛选
  grid.querySelectorAll(".service-card").forEach((card) => {
    card.addEventListener("click", () => {
      const id = card.getAttribute("data-service-id");
      // 再次点击已选中的卡片可切回“全部 AI”
      state.selectedServiceId = state.selectedServiceId === id ? "all" : id;
      renderAll();
    });
  });
}

// 渲染 AI 切换标签按钮
function renderServiceTabs() {
  const container = document.getElementById("serviceTabs");
  const allTabs = [
    { id: "all", name: "🌐 全部 AI 混排总榜" },
    ...AI_SERVICES.map((s) => ({ id: s.id, name: s.name }))
  ];

  container.innerHTML = allTabs
    .map(
      (tab) => `
      <button
        type="button"
        class="tab-btn ${state.selectedServiceId === tab.id ? "active" : ""}"
        data-tab-id="${tab.id}"
      >
        ${escapeHTML(tab.name)}
      </button>
    `
    )
    .join("");

  container.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedServiceId = btn.getAttribute("data-tab-id");
      renderAll();
    });
  });
}

// 渲染 KPI 统计卡片
function renderKPIs(filteredRows) {
  const cheapestPriceEl = document.getElementById("kpiCheapestPrice");
  const cheapestMetaEl = document.getElementById("kpiCheapestMeta");
  const usBasePriceEl = document.getElementById("kpiUsBasePrice");
  const usBaseMetaEl = document.getElementById("kpiUsBaseMeta");
  const highestPriceEl = document.getElementById("kpiHighestPrice");
  const highestMetaEl = document.getElementById("kpiHighestMeta");

  if (filteredRows.length === 0) {
    cheapestPriceEl.textContent = "--";
    cheapestMetaEl.textContent = "当前筛选条件下无记录";
    highestPriceEl.textContent = "--";
    highestMetaEl.textContent = "当前筛选条件下无记录";
    return;
  }

  const byPriceAsc = [...filteredRows].sort((a, b) => a.cnyPrice - b.cnyPrice);
  const lowest = byPriceAsc[0];
  const highest = byPriceAsc[byPriceAsc.length - 1];

  cheapestPriceEl.textContent = `¥${lowest.cnyPrice.toFixed(2)} /月`;
  cheapestMetaEl.textContent = `${lowest.flag} ${lowest.country} · ${lowest.serviceName} (${formatLocalPrice(lowest.price, lowest.currency)})`;

  highestPriceEl.textContent = `¥${highest.cnyPrice.toFixed(2)} /月`;
  highestMetaEl.textContent = `${highest.flag} ${highest.country} · ${highest.serviceName} (比最低价贵 ¥${(highest.cnyPrice - lowest.cnyPrice).toFixed(1)})`;

  if (state.selectedServiceId === "all") {
    const std20 = toCNY(20, "USD");
    usBasePriceEl.textContent = `¥${std20.toFixed(2)} /月`;
    usBaseMetaEl.textContent = "主流 AI 美区标准档 ($20/月) 折算";
  } else {
    const svc = AI_SERVICES.find((s) => s.id === state.selectedServiceId);
    const baseCNY = toCNY(svc.usBaseUSD, "USD");
    usBasePriceEl.textContent = `¥${baseCNY.toFixed(2)} /月`;
    usBaseMetaEl.textContent = `${svc.name} 美区基准 ($${svc.usBaseUSD}/月)`;
  }
}

// 渲染核心排行榜表格
function renderRankingTable(filteredRows) {
  const tbody = document.getElementById("rankingTableBody");
  const titleEl = document.getElementById("rankingTitle");
  const countEl = document.getElementById("rankingCountText");

  const currentService = AI_SERVICES.find(
    (s) => s.id === state.selectedServiceId
  );
  titleEl.textContent = currentService
    ? `${currentService.name} 各国订阅价格人民币排行榜`
    : "全部主流 AI 各国订阅价格人民币混排总榜";
  countEl.textContent = `当前匹配 ${filteredRows.length} 个地区/渠道方案`;

  if (filteredRows.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" class="empty-state">
          没有找到匹配的价格记录，请尝试放宽筛选条件或清空搜索词。
        </td>
      </tr>
    `;
    return;
  }

  const maxCNY = Math.max(...filteredRows.map((r) => r.cnyPrice), 1);

  const difficultyMeta = {
    easy: { label: "🟢 新手友好", cls: "level-easy" },
    medium: { label: "🟡 一般门槛", cls: "level-medium" },
    hard: { label: "🔴 风控较严", cls: "level-hard" }
  };

  tbody.innerHTML = filteredRows
    .map((row, idx) => {
      const rank = idx + 1;
      const rankCls = rank <= 3 ? `rank-${rank}` : "";
      const rankIcon =
        rank === 1 ? "🥇 1" : rank === 2 ? "🥈 2" : rank === 3 ? "🥉 3" : rank;

      // 进度条长度与颜色
      const barWidthPct = Math.max(12, Math.min(100, (row.cnyPrice / maxCNY) * 100));
      let barColor = "#2563eb";
      if (row.savingsPercent >= 8) barColor = "#059669";
      else if (row.savingsPercent <= -8) barColor = "#ef4444";

      // 对比美区差价徽章
      let diffHTML = "";
      if (Math.abs(row.savingsPercent) < 0.8) {
        diffHTML = `<span class="diff-badge diff-base">美区同价基准</span>`;
      } else if (row.savingsPercent > 0) {
        const saveRMB = row.usBaseCNY - row.cnyPrice;
        diffHTML = `<span class="diff-badge diff-save">省 ${row.savingsPercent.toFixed(1)}% (-¥${saveRMB.toFixed(1)})</span>`;
      } else {
        const extraRMB = row.cnyPrice - row.usBaseCNY;
        diffHTML = `<span class="diff-badge diff-costly">贵 ${Math.abs(row.savingsPercent).toFixed(1)}% (+¥${extraRMB.toFixed(1)})</span>`;
      }

      const diffInfo = difficultyMeta[row.difficulty] || difficultyMeta.medium;

      return `
        <tr>
          <td class="col-rank">
            <span class="rank-badge ${rankCls}">${rankIcon}</span>
          </td>
          <td>
            <div class="country-cell">
              <span class="country-flag">${row.flag}</span>
              <span>${escapeHTML(row.country)}</span>
              <span class="currency-tag">${escapeHTML(row.currency)}</span>
            </div>
          </td>
          <td>
            <span class="ai-pill">
              <span class="service-dot" style="background:${row.serviceColor}"></span>
              ${escapeHTML(row.serviceName)}
            </span>
          </td>
          <td class="local-price">${escapeHTML(row.rawDisplay || formatLocalPrice(row.price, row.currency))}</td>
          <td class="col-cny">
            <div class="cny-price-wrap">
              <span class="cny-price-num">¥${row.cnyPrice.toFixed(2)}</span>
              <div class="price-bar-track">
                <div class="price-bar-fill" style="width:${barWidthPct.toFixed(1)}%; background:${barColor}"></div>
              </div>
            </div>
          </td>
          <td>${diffHTML}</td>
          <td>
            <div class="channel-stack">
              <span class="channel-name">${escapeHTML(row.channel)}</span>
              <span class="diff-level ${diffInfo.cls}">${diffInfo.label}</span>
            </div>
          </td>
          <td class="note-cell">${escapeHTML(row.note)}</td>
        </tr>
      `;
    })
    .join("");
}

// 外币速算小工具更新
function updateMiniCalculator() {
  const amountInput = document.getElementById("calcAmountInput");
  const currencySelect = document.getElementById("calcCurrencySelect");
  const resultEl = document.getElementById("calcResultCNY");

  const amount = parseFloat(amountInput.value);
  const currency = currencySelect.value;
  if (Number.isNaN(amount) || amount < 0) {
    resultEl.textContent = "¥ 0.00";
    return;
  }
  const cny = toCNY(amount, currency);
  resultEl.textContent = `¥ ${cny.toFixed(2)}`;
}

// 渲染顶部采集元数据徽章
function renderScrapeMeta() {
  const el = document.getElementById("scrapeMetaBadge");
  if (!el) return;
  if (typeof DATA_META !== "undefined" && DATA_META.lastScrapedAt) {
    const dt = new Date(DATA_META.lastScrapedAt);
    const dateStr = dt.toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
    el.textContent = `📦 App Store 实测标价 (${dateStr} 采集 | ${DATA_META.successCount} 条)`;
  } else {
    el.textContent = "📦 本地静态价格库";
  }
}

// 统一刷新整个看板界面
function renderAll() {
  const enrichedList = getEnrichedPricingList();
  const filteredRows = getFilteredAndSortedRows(enrichedList);

  renderScrapeMeta();
  renderRateTicker();
  renderServiceOverview(enrichedList);
  renderServiceTabs();
  renderKPIs(filteredRows);
  renderRankingTable(filteredRows);
  updateMiniCalculator();
}

// 页面初始化与事件绑定
function initApp() {
  // 初始化外币速算下拉框
  const currencySelect = document.getElementById("calcCurrencySelect");
  currencySelect.innerHTML = Object.keys(CURRENCY_LABELS)
    .map(
      (code) =>
        `<option value="${code}" ${code === "JPY" ? "selected" : ""}>${CURRENCY_LABELS[code]}</option>`
    )
    .join("");

  // 监听筛选器与搜索输入事件
  document.getElementById("difficultyFilter").addEventListener("change", (e) => {
    state.difficulty = e.target.value;
    renderAll();
  });

  document.getElementById("channelFilter").addEventListener("change", (e) => {
    state.channel = e.target.value;
    renderAll();
  });

  document.getElementById("sortSelect").addEventListener("change", (e) => {
    state.sortBy = e.target.value;
    renderAll();
  });

  document.getElementById("searchInput").addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    renderAll();
  });

  document.getElementById("calcAmountInput").addEventListener("input", updateMiniCalculator);
  currencySelect.addEventListener("change", updateMiniCalculator);

  document
    .getElementById("refreshRatesBtn")
    .addEventListener("click", fetchLiveExchangeRates);

  // 先用本地兜底数据秒开渲染首屏，随后异步拉取最新实时外汇牌价
  renderAll();
  fetchLiveExchangeRates();
}

document.addEventListener("DOMContentLoaded", initApp);
