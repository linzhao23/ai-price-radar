/**
 * scripts/fetch-prices.js —— 多国 App Store 订阅价格自动采集器
 *
 * 【进阶核心原理：商业比价站是如何自动更新数据的？】
 * 1. 为什么不在用户打开网页时直接抓苹果官网？
 *    - 浏览器有 CORS（跨域安全限制），不允许前端网页直接读取 apps.apple.com 的源码；
 *    - 每次打开抓几十个网页不仅慢（要等好几秒），人一多还会触发苹果 IP 限流。
 * 2. 行业标准解法（预采集 + 静态数据分发）：
 *    - 用 Node.js 脚本在后台（或 GitHub Actions 每天定时）批量请求各国 App Store 页面；
 *    - 解析页面内置的 JSON（serialized-server-data -> textPair 内购价格清单）；
 *    - 自动清洗各国千分位/小数点格式，直接生成最新的 data.js 给前端秒开读取！
 *
 * 运行命令：node scripts/fetch-prices.js
 */

const fs = require("fs");
const path = require("path");

// 1. 需要采集的主流 AI App（对应 Apple App Store 官方 App ID 与目标月付套餐匹配规则）
const TARGET_APPS = [
  {
    serviceId: "chatgpt",
    name: "ChatGPT Plus",
    vendor: "OpenAI",
    appId: "6448311069",
    usBaseUSD: 20.0,
    badgeColor: "#10a37f",
    desc: "GPT 全系旗舰模型 / 高级语音 / Deep Research",
    matchPlan: (plan) => plan === "ChatGPT Plus"
  },
  {
    serviceId: "claude",
    name: "Claude Pro",
    vendor: "Anthropic",
    appId: "6473753684",
    usBaseUSD: 20.0,
    badgeColor: "#d97757",
    desc: "Claude 旗舰编程与长文本推理 / Claude Code 额度",
    matchPlan: (plan) =>
      plan === "Claude Pro - Monthly" || plan === "Claude Pro"
  },
  {
    serviceId: "gemini",
    name: "Gemini Advanced (Google AI Pro)",
    vendor: "Google",
    appId: "6477489729",
    usBaseUSD: 19.99,
    badgeColor: "#4285f4",
    desc: "Google AI Pro 旗舰模型 + Google One 大容量云空间",
    matchPlan: (plan) =>
      /^(Google AI Pro|Gemini Advanced)/i.test(plan) &&
      !/annual|year/i.test(plan)
  },
  {
    serviceId: "perplexity",
    name: "Perplexity Pro",
    vendor: "Perplexity",
    appId: "1668000334",
    usBaseUSD: 20.0,
    badgeColor: "#20808d",
    desc: "AI 深度搜索 + 多家旗舰模型自由切换",
    matchPlan: (plan) => plan === "Perplexity Pro"
  },
  {
    serviceId: "supergrok",
    name: "SuperGrok",
    vendor: "xAI",
    appId: "6670324846",
    usBaseUSD: 30.0,
    badgeColor: "#111827",
    desc: "xAI Grok 旗舰推理与实时社交搜索高级订阅",
    matchPlan: (plan) => plan === "SuperGrok"
  }
];

// 仅在 Web 官网售卖、无 iOS 内购的产品（如 Cursor Pro），作为补充静态基准合并写入
const EXTRA_WEB_ONLY_SERVICES = [
  {
    id: "cursor",
    name: "Cursor Pro",
    vendor: "Anysphere",
    usBaseUSD: 20.0,
    badgeColor: "#6366f1",
    desc: "主流 AI 代码编辑器个人专业版（仅官网订阅，全球统一美元基准）"
  }
];

const EXTRA_WEB_ONLY_PRICING = [
  {
    serviceId: "cursor",
    country: "美国 / 全球免税区",
    flag: "🇺🇸",
    currency: "USD",
    price: 20.0,
    rawDisplay: "$20.00",
    channel: "Web 官网",
    difficulty: "easy",
    source: "官网公开定价",
    note: "Cursor 无移动端内购区域差价（年付折合 $16/月），官网支持支付宝/银联/外币卡"
  },
  {
    serviceId: "cursor",
    country: "欧元区（含 VAT 税）",
    flag: "🇪🇺",
    currency: "EUR",
    price: 22.8,
    rawDisplay: "€22.80",
    channel: "Web 官网",
    difficulty: "easy",
    source: "官网公开定价",
    note: "欧盟个人账单地址在 $20 基础上额外加收当地约 19%~21% 增值税"
  }
];

// 2. 需要巡检的 11 个全球代表性国家/地区商店配置
const STOREFRONTS = [
  {
    code: "us",
    country: "美国",
    flag: "🇺🇸",
    currency: "USD",
    difficulty: "easy",
    note: "美区 App Store 基准档（绑定免税州地址如俄勒冈/特拉华可免州消费税）"
  },
  {
    code: "jp",
    country: "日本",
    flag: "🇯🇵",
    currency: "JPY",
    difficulty: "easy",
    note: "含日本消费税；支持日区 Apple 礼品卡充值，对国内用户最友好"
  },
  {
    code: "hk",
    country: "中国香港",
    flag: "🇭🇰",
    currency: "HKD",
    difficulty: "easy",
    note: "免数字增值税，港版支付方式（AlipayHK / 港卡 / 礼品卡）开通便捷"
  },
  {
    code: "my",
    country: "马来西亚",
    flag: "🇲🇾",
    currency: "MYR",
    difficulty: "easy",
    note: "东南亚区定价，支付风控相对温和"
  },
  {
    code: "br",
    country: "巴西",
    flag: "🇧🇷",
    currency: "BRL",
    difficulty: "medium",
    note: "拉美区本地货币定价，受雷亚尔汇率影响常有不错折扣"
  },
  {
    code: "tr",
    country: "土耳其",
    flag: "🇹🇷",
    currency: "TRY",
    difficulty: "hard",
    note: "传统低价区（随里拉贬值不定期上调），需土区本地卡或土区礼品卡"
  },
  {
    code: "ng",
    country: "尼日利亚",
    flag: "🇳🇬",
    currency: "NGN",
    difficulty: "hard",
    note: "非洲区本币定价，需当地银行卡且苹果商店风控较严"
  },
  {
    code: "eg",
    country: "埃及",
    flag: "🇪🇬",
    currency: "EGP",
    difficulty: "hard",
    note: "中东北非区本地货币定价，通常需要埃及当地发行银行卡"
  },
  {
    code: "in",
    country: "印度",
    flag: "🇮🇳",
    currency: "INR",
    difficulty: "medium",
    note: "含印度 18% GST 数字税，需印度区 UPI 或礼品卡充值"
  },
  {
    code: "de",
    country: "欧元区（德国）",
    flag: "🇪🇺",
    currency: "EUR",
    difficulty: "medium",
    note: "含德国 19% 增值税（VAT），代表欧盟主流高税区水平"
  },
  {
    code: "gb",
    country: "英国",
    flag: "🇬🇧",
    currency: "GBP",
    difficulty: "medium",
    note: "含英国 20% 增值税（VAT），通常为全球最高价地区之一"
  }
];

// 离线兜底汇率（含新增的 HKD 港币）
const FALLBACK_RATES_TO_CNY = {
  CNY: 1.0,
  USD: 7.24,
  HKD: 0.93,
  JPY: 0.0472,
  TRY: 0.142,
  MYR: 1.63,
  BRL: 1.25,
  INR: 0.084,
  NGN: 0.0048,
  EGP: 0.145,
  GBP: 9.25,
  EUR: 7.75
};

/**
 * 国际货币字符串通用解析器
 * 能正确区分美式 "$1,299.99"、欧/土/巴式 "₺1.299,99"、日式整数 "¥3,000"
 */
function parseLocalizedPrice(priceText) {
  const trimmed = String(priceText)
    .replace(/^[^\d]+|[^\d]+$/g, "")
    .replace(/\s+/g, "");
  if (!trimmed) return null;

  const lastComma = trimmed.lastIndexOf(",");
  const lastDot = trimmed.lastIndexOf(".");

  let normalized = trimmed;
  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      // 例如土耳其/巴西: 1.299,99 -> 1299.99
      normalized = trimmed.replace(/\./g, "").replace(",", ".");
    } else {
      // 例如美/英/尼日利亚: 31,500.00 -> 31500.00
      normalized = trimmed.replace(/,/g, "");
    }
  } else if (lastComma !== -1) {
    const digitsAfter = trimmed.length - lastComma - 1;
    if (digitsAfter === 3) {
      // 例如日本/印度: 3,000 或 1,999 -> 3000 / 1999
      normalized = trimmed.replace(/,/g, "");
    } else {
      // 例如德国/法国/土耳其百位: 22,99 或 999,99 -> 22.99 / 999.99
      normalized = trimmed.replace(",", ".");
    }
  } else if (lastDot !== -1) {
    const digitsAfter = trimmed.length - lastDot - 1;
    if (digitsAfter === 3) {
      normalized = trimmed.replace(/\./g, "");
    }
  }

  const num = Number(normalized);
  return Number.isFinite(num) && num > 0 ? num : null;
}

/**
 * 递归提取 App Store 页面 JSON 中的所有内购条目 (textPair)
 */
function extractIAPTextPairs(obj, list = []) {
  if (!obj || typeof obj !== "object") return list;
  if (obj.$kind === "textPair" && obj.leadingText && obj.trailingText) {
    list.push({
      plan: String(obj.leadingText).trim(),
      priceText: String(obj.trailingText).replace(/\u00a0/g, " ").trim()
    });
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === "object") {
      extractIAPTextPairs(val, list);
    }
  }
  return list;
}

/**
 * 抓取单个国家、单个 AI App 的实时内购月费
 */
async function scrapeSingleStorefront(app, store) {
  const url = `https://apps.apple.com/${store.code}/app/id${app.appId}`;
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
      }
    });

    if (!res.ok) {
      return { ok: false, reason: `HTTP ${res.status}`, app, store };
    }

    const html = await res.text();
    const match = html.match(
      /<script[^>]*id="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/
    );
    if (!match) {
      return { ok: false, reason: "未找到商店数据节点", app, store };
    }

    const json = JSON.parse(match[1]);
    const pairs = extractIAPTextPairs(json);

    // 过滤出目标套餐（有些 App 同名条目会同时列出月付和年付，取最低价即为标准月付档）
    const candidates = pairs
      .filter((p) => app.matchPlan(p.plan))
      .map((p) => ({
        plan: p.plan,
        rawDisplay: p.priceText,
        price: parseLocalizedPrice(p.priceText)
      }))
      .filter((p) => p.price !== null)
      .sort((a, b) => a.price - b.price);

    if (candidates.length === 0) {
      return { ok: false, reason: "该区未上架对应内购档位", app, store };
    }

    const best = candidates[0];
    return {
      ok: true,
      record: {
        serviceId: app.serviceId,
        country: store.country,
        flag: store.flag,
        currency: store.currency,
        price: best.price,
        rawDisplay: best.rawDisplay,
        planLabel: best.plan,
        channel: "App Store / Play",
        difficulty: store.difficulty,
        source: "App Store 实时采集",
        note: `${store.note}（商店实测内购项：${best.plan} = ${best.rawDisplay}）`
      }
    };
  } catch (err) {
    return { ok: false, reason: err.message, app, store };
  }
}

/**
 * 限制并发数的批量执行器（既快又礼貌，避免瞬间请求过猛）
 */
async function runWithConcurrency(tasks, limit = 8) {
  const results = [];
  let index = 0;

  async function worker() {
    while (index < tasks.length) {
      const current = index++;
      results[current] = await tasks[current]();
    }
  }

  const workers = Array.from({ length: Math.min(limit, tasks.length) }, () =>
    worker()
  );
  await Promise.all(workers);
  return results;
}

async function main() {
  console.log("🚀 开始自动巡检 Apple App Store 全球 11 国 AI 订阅实时标价...");
  const startTime = Date.now();

  const tasks = [];
  for (const app of TARGET_APPS) {
    for (const store of STOREFRONTS) {
      tasks.push(() => scrapeSingleStorefront(app, store));
    }
  }

  const results = await runWithConcurrency(tasks, 8);

  const scrapedRecords = [];
  let failCount = 0;

  for (const res of results) {
    if (res.ok) {
      scrapedRecords.push(res.record);
      console.log(
        `  ✅ [${res.record.serviceId}] ${res.record.flag} ${res.record.country}: ${res.record.rawDisplay} -> ${res.record.price} ${res.record.currency}`
      );
    } else {
      failCount++;
      console.log(
        `  ⚠️ [${res.app.serviceId}] ${res.store.flag} ${res.store.country}: 跳过 (${res.reason})`
      );
    }
  }

  const allServices = [
    ...TARGET_APPS.map((a) => ({
      id: a.serviceId,
      name: a.name,
      vendor: a.vendor,
      usBaseUSD: a.usBaseUSD,
      badgeColor: a.badgeColor,
      desc: a.desc
    })),
    ...EXTRA_WEB_ONLY_SERVICES
  ];

  const finalPricingData = [...scrapedRecords, ...EXTRA_WEB_ONLY_PRICING];
  const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);

  const meta = {
    lastScrapedAt: new Date().toISOString(),
    totalChecks: tasks.length,
    successCount: scrapedRecords.length,
    failCount,
    elapsedSeconds: Number(elapsedSec)
  };

  // 自动组装并覆盖写入前端可读的 data.js
  const outputPath = path.resolve(__dirname, "..", "data.js");
  const fileContent = `/**
 * data.js —— 由 scripts/fetch-prices.js 自动采集生成的数据仓库
 * 最近一次自动采集时间: ${meta.lastScrapedAt}
 * 成功采集商店条目: ${meta.successCount} / ${meta.totalChecks} (耗时 ${elapsedSec}s)
 */

const DATA_META = ${JSON.stringify(meta, null, 2)};

const AI_SERVICES = ${JSON.stringify(allServices, null, 2)};

const FALLBACK_RATES_TO_CNY = ${JSON.stringify(FALLBACK_RATES_TO_CNY, null, 2)};

const PRICING_DATA = ${JSON.stringify(finalPricingData, null, 2)};
`;

  fs.writeFileSync(outputPath, fileContent, "utf-8");
  console.log(
    `\n🎉 采集完成！共写入 ${finalPricingData.length} 条真实价格数据至 ${outputPath}（耗时 ${elapsedSec} 秒）`
  );
}

main();
