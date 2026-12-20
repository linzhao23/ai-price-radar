/**
 * app.js —— 网站的「交互大脑」（v2 多套餐二级联动版）
 *
 * 支持两种常用比价视角：
 * 1. 单一品牌视角（例如点选 ChatGPT）：可在 Go ($8) / Plus ($20) / Pro 100 ($100) / Pro 200 ($200) 之间一键切换各国价格排行；
 * 2. 全部品牌横向对比视角：可按同级档位（轻量入门档 / 主流标准档 / 进阶专业档 / 顶级旗舰档）跨品牌公平比价！
 */

const state = {
  selectedServiceId: "chatgpt", // "all" 或具体品牌 id (如 "chatgpt")
  selectedPlanId: "chatgpt_plus", // 当选了具体品牌时的子套餐 id，或 "all_brand_plans"
  selectedTierLevel: "standard", // 当 selectedServiceId === "all" 时的跨品牌档位: "standard" | "entry" | "pro" | "ultra" | "all_tiers"
  difficulty: "all",
  channel: "all",
  sortBy: "cny_asc",
  searchQuery: "",
  ratesToCNY: { ...FALLBACK_RATES_TO_CNY },
  isLiveRate: false,
  rateUpdatedAt: "离线参考汇率"
};

const TIER_LEVEL_META = {
  entry: {
    label: "🌱 轻量入门档 ($5~$10)",
    shortTag: "🌱 入门",
    cls: "tier-entry",
    desc: "适合日常轻度问答与预算敏感用户的官方入门订阅（如 ChatGPT Go、Google AI Plus、SuperGrok Lite）"
  },
  standard: {
    label: "⭐ 主流标准档 ($20~$30)",
    shortTag: "⭐ 标准",
    cls: "tier-standard",
    desc: "全球用户最常订阅的个人主力旗舰档位（如 ChatGPT Plus、Claude Pro、Google AI Pro、Perplexity Pro、Cursor Pro、SuperGrok）"
  },
  pro: {
    label: "🔥 进阶专业档 ($60~$125)",
    shortTag: "🔥 进阶",
    cls: "tier-pro",
    desc: "面向高频重度编码与深度推理用户的扩容档位（如 ChatGPT Pro 100、Claude Max 5x、Cursor Pro+、SuperGrok Plus）"
  },
  ultra: {
    label: "🚀 顶级旗舰档 ($200~$300)",
    shortTag: "🚀 旗舰",
    cls: "tier-ultra",
    desc: "不计成本追求满血算力、20 倍额度或多智能体并发的顶配档位（如 ChatGPT Pro 200、Claude Ultra、Google AI Ultra、Perplexity Max、SuperGrok Heavy）"
  }
};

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

function escapeHTML(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function toCNY(amount, currency) {
  const rate = state.ratesToCNY[currency] || 0;
  return amount * rate;
}

function formatLocalPrice(amount, currency) {
  const formatted = Number(amount).toLocaleString("zh-CN", {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2
  });
  return `${formatted} ${currency}`;
}

function formatCNY(val) {
  return val >= 1000
    ? val.toLocaleString("zh-CN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    : val.toFixed(2);
}

// 构建品牌与子套餐的快速索引表
function buildCatalogMaps() {
  const serviceMap = {};
  const planMap = {};
  AI_SERVICES.forEach((svc) => {
    serviceMap[svc.id] = svc;
    (svc.plans || []).forEach((p) => {
      planMap[p.id] = { ...p, serviceId: svc.id, serviceName: svc.name, badgeColor: svc.badgeColor };
    });
  });
  return { serviceMap, planMap };
}

async function fetchLiveExchangeRates() {
  const badge = document.getElementById("rateStatusBadge");
  badge.className = "status-badge status-loading";
  badge.textContent = "正在同步实时汇率...";

  try {
    const response = await fetch("https://open.er-api.com/v6/latest/CNY");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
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
    state.isLiveRate = false;
    badge.className = "status-badge status-fallback";
    badge.textContent = "● 离线兜底汇率（联网可刷新）";
  }

  renderAll();
}

// 为每条价格数据关联所属套餐的美区基准价，算出折合人民币与省钱百分比
function getEnrichedPricingList() {
  const { serviceMap, planMap } = buildCatalogMaps();

  return PRICING_DATA.map((item) => {
    const service = serviceMap[item.serviceId];
    const plan = planMap[item.planId];
    const usBaseUSD = plan ? plan.usBaseUSD : 20.0;
    const cnyPrice = toCNY(item.price, item.currency);
    const usBaseCNY = toCNY(usBaseUSD, "USD");
    const savingsPercent =
      usBaseCNY > 0 ? ((usBaseCNY - cnyPrice) / usBaseCNY) * 100 : 0;

    return {
      ...item,
      serviceName: service ? service.name : item.serviceId,
      serviceColor: service ? service.badgeColor : "#2563eb",
      planDisplayName: plan ? plan.name : item.planName || item.serviceId,
      tierLevel: plan ? plan.tierLevel : item.tierLevel || "standard",
      usBaseUSD,
      usBaseCNY,
      cnyPrice,
      savingsPercent
    };
  });
}

function getFilteredAndSortedRows(enrichedList) {
  const q = state.searchQuery.trim().toLowerCase();

  const filtered = enrichedList.filter((row) => {
    // 第一级与第二级联动过滤
    if (state.selectedServiceId === "all") {
      if (
        state.selectedTierLevel !== "all_tiers" &&
        row.tierLevel !== state.selectedTierLevel
      ) {
        return false;
      }
    } else {
      if (row.serviceId !== state.selectedServiceId) return false;
      if (
        state.selectedPlanId !== "all_brand_plans" &&
        row.planId !== state.selectedPlanId
      ) {
        return false;
      }
    }

    if (state.difficulty !== "all" && row.difficulty !== state.difficulty) {
      return false;
    }
    if (state.channel !== "all" && row.channel !== state.channel) {
      return false;
    }
    if (q) {
      const haystack =
        `${row.country} ${row.currency} ${row.serviceName} ${row.planDisplayName} ${row.channel} ${row.note}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (state.sortBy === "cny_asc") return a.cnyPrice - b.cnyPrice;
    if (state.sortBy === "cny_desc") return b.cnyPrice - a.cnyPrice;
    if (state.sortBy === "savings_desc") return b.savingsPercent - a.savingsPercent;
    return 0;
  });

  return filtered;
}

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
    const planCount = DATA_META.totalPlansTracked || 19;
    const recCount = DATA_META.totalRecords || PRICING_DATA.length;
    el.textContent = `📦 实测 ${planCount} 个套餐 | ${recCount} 条价格 (${dateStr})`;
  } else {
    el.textContent = "📦 本地多套餐价格库";
  }
}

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

// 渲染顶部 6 大 AI 品牌及其旗下所有子套餐全球最低价速览卡片
function renderServiceOverview(enrichedList) {
  const grid = document.getElementById("serviceOverviewGrid");

  grid.innerHTML = AI_SERVICES.map((service) => {
    const isBrandActive = state.selectedServiceId === service.id;

    const plansHTML = (service.plans || [])
      .map((plan) => {
        const planRows = enrichedList
          .filter((r) => r.planId === plan.id)
          .sort((a, b) => a.cnyPrice - b.cnyPrice);
        const lowest = planRows[0];
        const isPlanSelected =
          isBrandActive && state.selectedPlanId === plan.id;

        const lowestText = lowest
          ? `${lowest.flag} ¥${ lowest.cnyPrice >= 100 ? lowest.cnyPrice.toFixed(0) : lowest.cnyPrice.toFixed(1) }起`
          : "--";

        return `
          <div
            class="card-plan-item ${isPlanSelected ? "plan-selected" : ""}"
            data-jump-service="${service.id}"
            data-jump-plan="${plan.id}"
            title="${escapeHTML(plan.name)}: ${escapeHTML(plan.desc)}"
          >
            <span class="card-plan-left">
              <span class="card-plan-name">${escapeHTML(plan.shortName)}</span>
              <span class="card-plan-usd">$${plan.usBaseUSD}</span>
            </span>
            <span class="card-plan-right">${lowestText}</span>
          </div>
        `;
      })
      .join("");

    return `
      <div class="service-card ${isBrandActive ? "active" : ""}">
        <div class="service-card-top" data-brand-header="${service.id}">
          <span class="service-dot-name">
            <span class="service-dot" style="background:${service.badgeColor}"></span>
            ${escapeHTML(service.name)}
          </span>
          <span class="plan-count-tag">${service.plans.length} 个档位</span>
        </div>
        <div class="card-plans-list">
          ${plansHTML}
        </div>
      </div>
    `;
  }).join("");

  // 点击品牌标题：切换到该品牌的默认主力套餐
  grid.querySelectorAll("[data-brand-header]").forEach((header) => {
    header.addEventListener("click", () => {
      const svcId = header.getAttribute("data-brand-header");
      const svc = AI_SERVICES.find((s) => s.id === svcId);
      state.selectedServiceId = svcId;
      state.selectedPlanId = svc ? svc.defaultPlanId : "all_brand_plans";
      renderAll();
    });
  });

  // 点击卡片内任意具体子套餐：精准跳转到该套餐的全球比价排行
  grid.querySelectorAll("[data-jump-plan]").forEach((item) => {
    item.addEventListener("click", () => {
      state.selectedServiceId = item.getAttribute("data-jump-service");
      state.selectedPlanId = item.getAttribute("data-jump-plan");
      renderAll();
    });
  });
}

// 渲染第一行：AI 品牌标签
function renderServiceTabs() {
  const container = document.getElementById("serviceTabs");
  const allTabs = [
    { id: "all", label: "🌐 全部品牌横向对比" },
    ...AI_SERVICES.map((s) => ({
      id: s.id,
      label: `${s.name} (${s.plans.length}档)`
    }))
  ];

  container.innerHTML = allTabs
    .map(
      (tab) => `
      <button
        type="button"
        class="tab-btn ${state.selectedServiceId === tab.id ? "active" : ""}"
        data-tab-id="${tab.id}"
      >
        ${escapeHTML(tab.label)}
      </button>
    `
    )
    .join("");

  container.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextId = btn.getAttribute("data-tab-id");
      state.selectedServiceId = nextId;
      if (nextId !== "all") {
        const svc = AI_SERVICES.find((s) => s.id === nextId);
        // 如果之前选的子套餐不属于这个新品牌，自动切到该品牌的默认主力档（如 Plus/Pro）
        const belongs =
          svc && svc.plans.some((p) => p.id === state.selectedPlanId);
        if (!belongs) {
          state.selectedPlanId = svc ? svc.defaultPlanId : "all_brand_plans";
        }
      }
      renderAll();
    });
  });
}

// 渲染第二行：子套餐按钮（单品牌模式）或 跨品牌同档位对比按钮（全部品牌模式）
function renderPlanSubTabs() {
  const subContainer = document.getElementById("planSubTabs");
  const descBar = document.getElementById("planDescBar");

  if (state.selectedServiceId === "all") {
    const tierButtons = [
      { id: "standard", label: TIER_LEVEL_META.standard.label },
      { id: "entry", label: TIER_LEVEL_META.entry.label },
      { id: "pro", label: TIER_LEVEL_META.pro.label },
      { id: "ultra", label: TIER_LEVEL_META.ultra.label },
      { id: "all_tiers", label: "📋 全网 19 个套餐混排总榜" }
    ];

    subContainer.innerHTML =
      `<span class="subtabs-label">同档位横向 PK：</span>` +
      tierButtons
        .map(
          (t) => `
          <button
            type="button"
            class="subtab-btn ${state.selectedTierLevel === t.id ? "active" : ""}"
            data-tier-id="${t.id}"
          >
            ${escapeHTML(t.label)}
          </button>
        `
        )
        .join("");

    if (state.selectedTierLevel === "all_tiers") {
      descBar.textContent =
        "💡 当前展示全网 6 大 AI 共 19 个细分套餐的全部地区记录（建议按上方档位筛选，同级别比价更直观）。";
    } else {
      const meta = TIER_LEVEL_META[state.selectedTierLevel];
      descBar.textContent = `💡 档位说明：${meta.desc}`;
    }

    subContainer.querySelectorAll("[data-tier-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedTierLevel = btn.getAttribute("data-tier-id");
        renderAll();
      });
    });
    return;
  }

  // 单一品牌模式：展示该品牌旗下的所有套餐按钮
  const svc = AI_SERVICES.find((s) => s.id === state.selectedServiceId);
  if (!svc) return;

  const planButtons = [
    ...svc.plans.map((p) => {
      const tierTag = TIER_LEVEL_META[p.tierLevel]
        ? TIER_LEVEL_META[p.tierLevel].shortTag.split(" ")[0]
        : "";
      return {
        id: p.id,
        label: `${tierTag} ${p.name} ($${p.usBaseUSD})`
      };
    }),
    { id: "all_brand_plans", label: `📋 ${svc.name} 全部 ${svc.plans.length} 个套餐同屏对比` }
  ];

  subContainer.innerHTML =
    `<span class="subtabs-label">选择 ${escapeHTML(svc.name)} 套餐档位：</span>` +
    planButtons
      .map(
        (b) => `
        <button
          type="button"
          class="subtab-btn ${state.selectedPlanId === b.id ? "active" : ""}"
          data-plan-id="${b.id}"
        >
          ${escapeHTML(b.label)}
        </button>
      `
      )
      .join("");

  if (state.selectedPlanId === "all_brand_plans") {
    descBar.textContent = `💡 ${svc.name} 全系概览：${svc.desc}`;
  } else {
    const activePlan = svc.plans.find((p) => p.id === state.selectedPlanId);
    if (activePlan) {
      const baseCNY = toCNY(activePlan.usBaseUSD, "USD");
      descBar.textContent = `💡 当前套餐【${activePlan.name}】：${activePlan.desc}（官方美区基准 $${activePlan.usBaseUSD}/月 ≈ ¥${formatCNY(baseCNY)}）`;
    }
  }

  subContainer.querySelectorAll("[data-plan-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedPlanId = btn.getAttribute("data-plan-id");
      renderAll();
    });
  });
}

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

  cheapestPriceEl.textContent = `¥${formatCNY(lowest.cnyPrice)} /月`;
  cheapestMetaEl.textContent = `${lowest.flag} ${lowest.country} | ${lowest.planDisplayName} (${lowest.rawDisplay || formatLocalPrice(lowest.price, lowest.currency)})`;

  highestPriceEl.textContent = `¥${formatCNY(highest.cnyPrice)} /月`;
  highestMetaEl.textContent = `${highest.flag} ${highest.country} | ${highest.planDisplayName} (比最低价贵 ¥${formatCNY(highest.cnyPrice - lowest.cnyPrice)})`;

  // 美区基准价卡片根据当前所选套餐动态显示
  const { planMap } = buildCatalogMaps();
  if (
    state.selectedServiceId !== "all" &&
    state.selectedPlanId !== "all_brand_plans" &&
    planMap[state.selectedPlanId]
  ) {
    const plan = planMap[state.selectedPlanId];
    const baseCNY = toCNY(plan.usBaseUSD, "USD");
    usBasePriceEl.textContent = `¥${formatCNY(baseCNY)} /月`;
    usBaseMetaEl.textContent = `${plan.name} 美区官方基准 ($${plan.usBaseUSD}/月)`;
  } else {
    const uniqueUSDs = [...new Set(filteredRows.map((r) => r.usBaseUSD))].sort(
      (a, b) => a - b
    );
    if (uniqueUSDs.length === 1) {
      const usd = uniqueUSDs[0];
      usBasePriceEl.textContent = `¥${formatCNY(toCNY(usd, "USD"))} /月`;
      usBaseMetaEl.textContent = `当前档位美区基准 ($${usd}/月)`;
    } else {
      const minUSD = uniqueUSDs[0];
      const maxUSD = uniqueUSDs[uniqueUSDs.length - 1];
      usBasePriceEl.textContent = `¥${toCNY(minUSD, "USD").toFixed(0)} ~ ¥${toCNY(maxUSD, "USD").toFixed(0)}`;
      usBaseMetaEl.textContent = `所含套餐美区基准区间 ($${minUSD} ~ $${maxUSD}/月)`;
    }
  }
}

function renderRankingTable(filteredRows) {
  const tbody = document.getElementById("rankingTableBody");
  const titleEl = document.getElementById("rankingTitle");
  const countEl = document.getElementById("rankingCountText");
  const { serviceMap, planMap } = buildCatalogMaps();

  if (state.selectedServiceId === "all") {
    if (state.selectedTierLevel === "all_tiers") {
      titleEl.textContent = "全网主流 AI 全系 19 个套餐各国人民币总排行";
    } else {
      titleEl.textContent = `跨品牌对比：${TIER_LEVEL_META[state.selectedTierLevel].label} 各国人民币排行榜`;
    }
  } else {
    const svc = serviceMap[state.selectedServiceId];
    if (state.selectedPlanId === "all_brand_plans") {
      titleEl.textContent = `${svc.name} 全系 ${svc.plans.length} 个套餐各国人民币对比榜`;
    } else {
      const plan = planMap[state.selectedPlanId];
      titleEl.textContent = `${plan ? plan.name : svc.name} 各国订阅价格人民币排行榜`;
    }
  }

  countEl.textContent = `当前匹配 ${filteredRows.length} 条地区/套餐方案`;

  if (filteredRows.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" class="empty-state">
          没有找到匹配的价格记录，请尝试切换其他套餐档位或放宽筛选条件。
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

      const barWidthPct = Math.max(
        10,
        Math.min(100, (row.cnyPrice / maxCNY) * 100)
      );
      let barColor = "#2563eb";
      if (row.savingsPercent >= 8) barColor = "#059669";
      else if (row.savingsPercent <= -8) barColor = "#ef4444";

      let diffHTML = "";
      if (Math.abs(row.savingsPercent) < 0.8) {
        diffHTML = `<span class="diff-badge diff-base">美区基准 ($${row.usBaseUSD})</span>`;
      } else if (row.savingsPercent > 0) {
        const saveRMB = row.usBaseCNY - row.cnyPrice;
        diffHTML = `<span class="diff-badge diff-save">省 ${row.savingsPercent.toFixed(1)}% (-¥${saveRMB.toFixed(1)})</span>`;
      } else {
        const extraRMB = row.cnyPrice - row.usBaseCNY;
        diffHTML = `<span class="diff-badge diff-costly">贵 ${Math.abs(row.savingsPercent).toFixed(1)}% (+¥${extraRMB.toFixed(1)})</span>`;
      }

      const diffInfo = difficultyMeta[row.difficulty] || difficultyMeta.medium;
      const tierInfo =
        TIER_LEVEL_META[row.tierLevel] || TIER_LEVEL_META.standard;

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
            <div class="plan-cell-stack">
              <span class="ai-pill">
                <span class="service-dot" style="background:${row.serviceColor}"></span>
                ${escapeHTML(row.planDisplayName)}
              </span>
              <span class="tier-tag ${tierInfo.cls}">${tierInfo.shortTag}</span>
            </div>
          </td>
          <td class="local-price">${escapeHTML(row.rawDisplay || formatLocalPrice(row.price, row.currency))}</td>
          <td class="col-cny">
            <div class="cny-price-wrap">
              <span class="cny-price-num">¥${formatCNY(row.cnyPrice)}</span>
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
  resultEl.textContent = `¥ ${formatCNY(cny)}`;
}

function renderAll() {
  const enrichedList = getEnrichedPricingList();
  const filteredRows = getFilteredAndSortedRows(enrichedList);

  renderScrapeMeta();
  renderRateTicker();
  renderServiceOverview(enrichedList);
  renderServiceTabs();
  renderPlanSubTabs();
  renderKPIs(filteredRows);
  renderRankingTable(filteredRows);
  updateMiniCalculator();
}

function initApp() {
  const currencySelect = document.getElementById("calcCurrencySelect");
  currencySelect.innerHTML = Object.keys(CURRENCY_LABELS)
    .map(
      (code) =>
        `<option value="${code}" ${code === "JPY" ? "selected" : ""}>${CURRENCY_LABELS[code]}</option>`
    )
    .join("");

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

  renderAll();
  fetchLiveExchangeRates();
}

document.addEventListener("DOMContentLoaded", initApp);
