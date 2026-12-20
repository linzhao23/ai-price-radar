/**
 * scripts/fetch-prices.js —— 多国 App Store 多套餐订阅价格自动采集器 (v2 多档位版)
 *
 * 【性能优化技巧】
 * 同一个 AI 产品（如 ChatGPT）虽然有 Go / Plus / Pro 100 / Pro 200 四个套餐，
 * 但它们都在同一个国家商店详情页的 serialized-server-data JSON 里。
 * 因此我们只需请求一次页面，就能在内存里一次性提取出该国所有档位的价格，耗时依然仅需 ~8 秒！
 *
 * 运行命令：npm run scrape (或 node scripts/fetch-prices.js)
 */

const fs = require("fs");
const path = require("path");

// 档位分级定义：entry (轻量入门) | standard (主流标准) | pro (进阶专业) | ultra (顶级旗舰)
const TARGET_APPS = [
  {
    serviceId: "chatgpt",
    name: "ChatGPT",
    vendor: "OpenAI",
    appId: "6448311069",
    badgeColor: "#10a37f",
    defaultPlanId: "chatgpt_plus",
    desc: "OpenAI 全系订阅（涵盖轻量 Go、主流 Plus 及重度推理 Pro 100/200）",
    plans: [
      {
        id: "chatgpt_go",
        name: "ChatGPT Go",
        shortName: "Go",
        tierLevel: "entry",
        usBaseUSD: 8.0,
        desc: "轻量入门档，日常对话更高额度",
        matchPlan: (p) => p === "ChatGPT Go"
      },
      {
        id: "chatgpt_plus",
        name: "ChatGPT Plus",
        shortName: "Plus",
        tierLevel: "standard",
        usBaseUSD: 20.0,
        desc: "主流标准档，旗舰模型 + 高级语音 + Deep Research",
        matchPlan: (p) => p === "ChatGPT Plus"
      },
      {
        id: "chatgpt_pro100",
        name: "ChatGPT Pro 100",
        shortName: "Pro 100",
        tierLevel: "pro",
        usBaseUSD: 100.0,
        desc: "进阶高额度专业档，深度推理高频使用",
        matchPlan: (p) => p === "ChatGPT Pro 100"
      },
      {
        id: "chatgpt_pro200",
        name: "ChatGPT Pro 200",
        shortName: "Pro 200",
        tierLevel: "ultra",
        usBaseUSD: 200.0,
        desc: "顶级无限量旗舰档，满血 Pro 算力与最高优先级",
        matchPlan: (p) => p === "ChatGPT Pro 200" || p === "ChatGPT Pro"
      }
    ]
  },
  {
    serviceId: "claude",
    name: "Claude",
    vendor: "Anthropic",
    appId: "6473753684",
    badgeColor: "#d97757",
    defaultPlanId: "claude_pro",
    desc: "Anthropic 编程与长文本旗舰（涵盖 Pro、Max 5x 与 Ultra/Max 20x）",
    plans: [
      {
        id: "claude_pro",
        name: "Claude Pro",
        shortName: "Pro",
        tierLevel: "standard",
        usBaseUSD: 20.0,
        desc: "主流标准档，含 Claude 旗舰模型与 Claude Code 基础额度",
        matchPlan: (p) => p === "Claude Pro - Monthly" || p === "Claude Pro"
      },
      {
        id: "claude_max",
        name: "Claude Max",
        shortName: "Max",
        tierLevel: "pro",
        usBaseUSD: 100.0,
        desc: "进阶重度档（5 倍 Pro 额度；注：官网直订 $100，美区苹果内购加收渠道税为 $124.99）",
        matchPlan: (p) => p === "Claude Max - Monthly" || p === "Claude Max"
      },
      {
        id: "claude_ultra",
        name: "Claude Ultra",
        shortName: "Ultra",
        tierLevel: "ultra",
        usBaseUSD: 200.0,
        desc: "顶级旗舰档（20 倍重度编码额度；注：官网直订 $200，美区苹果内购为 $249.99）",
        matchPlan: (p) => p === "Claude Ultra - Monthly" || p === "Claude Ultra"
      }
    ]
  },
  {
    serviceId: "gemini",
    name: "Gemini",
    vendor: "Google",
    appId: "6477489729",
    badgeColor: "#4285f4",
    defaultPlanId: "gemini_pro",
    desc: "Google AI 订阅全家桶（涵盖 AI Plus、AI Pro 及顶配 AI Ultra + 30TB 云盘）",
    plans: [
      {
        id: "gemini_plus",
        name: "Google AI Plus",
        shortName: "AI Plus",
        tierLevel: "entry",
        usBaseUSD: 4.99,
        desc: "轻量高性价比档 + 400GB Google One 云空间",
        matchPlan: (p) =>
          /^Google AI Plus/i.test(p) && !/annual|year|2\s*TB/i.test(p)
      },
      {
        id: "gemini_pro",
        name: "Google AI Pro",
        shortName: "AI Pro",
        tierLevel: "standard",
        usBaseUSD: 19.99,
        desc: "原 Gemini Advanced 主流标准档 + 大容量 Google One 云盘",
        matchPlan: (p) =>
          /^(Google AI Pro|Gemini Advanced)/i.test(p) && !/annual|year/i.test(p)
      },
      {
        id: "gemini_ultra",
        name: "Google AI Ultra",
        shortName: "AI Ultra",
        tierLevel: "ultra",
        usBaseUSD: 199.99,
        desc: "顶级旗舰档，最高配 Gemini Ultra 推理额度 + 30TB 云空间",
        matchPlan: (p) => /^Google AI Ultra/i.test(p) && !/annual|year/i.test(p)
      }
    ]
  },
  {
    serviceId: "perplexity",
    name: "Perplexity",
    vendor: "Perplexity",
    appId: "1668000334",
    badgeColor: "#20808d",
    defaultPlanId: "perplexity_pro",
    desc: "AI 深度搜索引擎（涵盖主流 Pro 与顶级重度研究 Max 档）",
    plans: [
      {
        id: "perplexity_pro",
        name: "Perplexity Pro",
        shortName: "Pro",
        tierLevel: "standard",
        usBaseUSD: 20.0,
        desc: "主流标准档，无限次深度搜索 + 多家前沿模型切换",
        matchPlan: (p) => p === "Perplexity Pro"
      },
      {
        id: "perplexity_max",
        name: "Perplexity Max",
        shortName: "Max",
        tierLevel: "ultra",
        usBaseUSD: 200.0,
        desc: "顶级旗舰档，不限量高级推理模型与重度研究工作流",
        matchPlan: (p) => p === "Perplexity Max"
      }
    ]
  },
  {
    serviceId: "supergrok",
    name: "Grok",
    vendor: "xAI",
    appId: "6670324846",
    badgeColor: "#111827",
    defaultPlanId: "grok_standard",
    desc: "xAI 实时搜索与推理订阅（涵盖 Lite、SuperGrok、Plus 与顶配 Heavy）",
    plans: [
      {
        id: "grok_lite",
        name: "SuperGrok Lite",
        shortName: "Lite",
        tierLevel: "entry",
        usBaseUSD: 10.0,
        desc: "轻量入门档，扩充日常对话与实时搜索配额",
        matchPlan: (p) => p === "SuperGrok Lite"
      },
      {
        id: "grok_standard",
        name: "SuperGrok",
        shortName: "SuperGrok",
        tierLevel: "standard",
        usBaseUSD: 30.0,
        desc: "主流标准档，解锁 Grok 旗舰模型与深度推理",
        matchPlan: (p) => p === "SuperGrok"
      },
      {
        id: "grok_plus",
        name: "SuperGrok Plus",
        shortName: "Plus",
        tierLevel: "pro",
        usBaseUSD: 100.0,
        desc: "进阶高配档，大幅提升高频重度推理限额",
        matchPlan: (p) => p === "SuperGrok Plus"
      },
      {
        id: "grok_heavy",
        name: "SuperGrok Heavy",
        shortName: "Heavy",
        tierLevel: "ultra",
        usBaseUSD: 300.0,
        desc: "多智能体并行推演顶配旗舰档，第一时间体验最新预览模型",
        matchPlan: (p) => p === "SuperGrok Heavy"
      }
    ]
  }
];

// Web 官网专属套餐补充（如 Cursor 全系列，以及 Claude Max / Ultra 官网无苹果税基准价对比！）
const EXTRA_WEB_SERVICES = [
  {
    id: "cursor",
    name: "Cursor",
    vendor: "Anysphere",
    badgeColor: "#6366f1",
    defaultPlanId: "cursor_pro",
    desc: "主流 AI 代码编辑器（涵盖 Pro、3 倍额度 Pro+ 及 20 倍旗舰 Ultra）",
    plans: [
      {
        id: "cursor_pro",
        name: "Cursor Pro",
        shortName: "Pro",
        tierLevel: "standard",
        usBaseUSD: 20.0,
        desc: "个人开发者主流标准档，无限 Tab 补全 + $20 前沿模型额度池"
      },
      {
        id: "cursor_pro_plus",
        name: "Cursor Pro+",
        shortName: "Pro+",
        tierLevel: "pro",
        usBaseUSD: 60.0,
        desc: "进阶全职开发档，约 3 倍 Pro 前沿模型调用额度池"
      },
      {
        id: "cursor_ultra",
        name: "Cursor Ultra",
        shortName: "Ultra",
        tierLevel: "ultra",
        usBaseUSD: 200.0,
        desc: "重度多 Agent 并行旗舰档，约 20 倍 Pro 模型额度与峰值优先权"
      }
    ]
  }
];

const EXTRA_WEB_PRICING = [
  // Claude 官网直订免苹果税对比项（非常关键的省钱参考：苹果美区内购收 $124.99/$249.99，而官网直订只需 $100/$200）
  {
    serviceId: "claude",
    planId: "claude_max",
    planName: "Claude Max",
    tierLevel: "pro",
    country: "美国（官网免税州）",
    flag: "🇺🇸",
    currency: "USD",
    price: 100.0,
    rawDisplay: "$100.00",
    channel: "Web 官网",
    difficulty: "medium",
    source: "官网公开定价",
    note: "重点省钱提示：Claude 高阶档在 Web 官网直订仅 $100，比美区 App Store 内购（$124.99 含苹果抽成）立省 $25！"
  },
  {
    serviceId: "claude",
    planId: "claude_ultra",
    planName: "Claude Ultra",
    tierLevel: "ultra",
    country: "美国（官网免税州）",
    flag: "🇺🇸",
    currency: "USD",
    price: 200.0,
    rawDisplay: "$200.00",
    channel: "Web 官网",
    difficulty: "medium",
    source: "官网公开定价",
    note: "重点省钱提示：Web 官网直订 $200/月，比美区 App Store 内购（$249.99 含苹果税）每月直接省下 $50！"
  },
  // Cursor 三档官网定价（免税区 vs 欧盟含 VAT）
  {
    serviceId: "cursor",
    planId: "cursor_pro",
    planName: "Cursor Pro",
    tierLevel: "standard",
    country: "美国 / 全球免税区",
    flag: "🇺🇸",
    currency: "USD",
    price: 20.0,
    rawDisplay: "$20.00",
    channel: "Web 官网",
    difficulty: "easy",
    source: "官网公开定价",
    note: "全球统一美元定价（年付 $16/月），官网支持支付宝 / 银联 / 国际卡"
  },
  {
    serviceId: "cursor",
    planId: "cursor_pro",
    planName: "Cursor Pro",
    tierLevel: "standard",
    country: "欧元区（含 VAT 税）",
    flag: "🇪🇺",
    currency: "EUR",
    price: 22.8,
    rawDisplay: "€22.80",
    channel: "Web 官网",
    difficulty: "easy",
    source: "官网公开定价",
    note: "欧盟个人非企业地址在 $20 基础上加收当地约 19%~21% 增值税"
  },
  {
    serviceId: "cursor",
    planId: "cursor_pro_plus",
    planName: "Cursor Pro+",
    tierLevel: "pro",
    country: "美国 / 全球免税区",
    flag: "🇺🇸",
    currency: "USD",
    price: 60.0,
    rawDisplay: "$60.00",
    channel: "Web 官网",
    difficulty: "easy",
    source: "官网公开定价",
    note: "3 倍模型额度进阶档，免税区官网统一 $60/月，支持支付宝直付"
  },
  {
    serviceId: "cursor",
    planId: "cursor_pro_plus",
    planName: "Cursor Pro+",
    tierLevel: "pro",
    country: "欧元区（含 VAT 税）",
    flag: "🇪🇺",
    currency: "EUR",
    price: 68.4,
    rawDisplay: "€68.40",
    channel: "Web 官网",
    difficulty: "easy",
    source: "官网公开定价",
    note: "含欧盟数字服务增值税（VAT），建议填写免税区账单"
  },
  {
    serviceId: "cursor",
    planId: "cursor_ultra",
    planName: "Cursor Ultra",
    tierLevel: "ultra",
    country: "美国 / 全球免税区",
    flag: "🇺🇸",
    currency: "USD",
    price: 200.0,
    rawDisplay: "$200.00",
    channel: "Web 官网",
    difficulty: "easy",
    source: "官网公开定价",
    note: "20 倍额度顶配旗舰档，免税区官网统一 $200/月，支持支付宝直付"
  },
  {
    serviceId: "cursor",
    planId: "cursor_ultra",
    planName: "Cursor Ultra",
    tierLevel: "ultra",
    country: "欧元区（含 VAT 税）",
    flag: "🇪🇺",
    currency: "EUR",
    price: 228.0,
    rawDisplay: "€228.00",
    channel: "Web 官网",
    difficulty: "easy",
    source: "官网公开定价",
    note: "叠加欧盟增值税后溢价明显，高阶套餐更需避开高税区账单地址"
  }
];

const STOREFRONTS = [
  {
    code: "us",
    country: "美国",
    flag: "🇺🇸",
    currency: "USD",
    difficulty: "easy",
    note: "美区 App Store 价格（绑免税州地址免州消费税）"
  },
  {
    code: "jp",
    country: "日本",
    flag: "🇯🇵",
    currency: "JPY",
    difficulty: "easy",
    note: "含日本消费税；支持日区 Apple 礼品卡充值，新手友好度最高"
  },
  {
    code: "hk",
    country: "中国香港",
    flag: "🇭🇰",
    currency: "HKD",
    difficulty: "easy",
    note: "免数字增值税，支持 AlipayHK / 港卡 / 港版礼品卡"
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
    note: "拉美区本币定价，受汇率浮动常有明显折扣"
  },
  {
    code: "tr",
    country: "土耳其",
    flag: "🇹🇷",
    currency: "TRY",
    difficulty: "hard",
    note: "传统低价区，需土区当地支付卡或土区礼品卡渠道"
  },
  {
    code: "ng",
    country: "尼日利亚",
    flag: "🇳🇬",
    currency: "NGN",
    difficulty: "hard",
    note: "非洲区本币定价，需当地卡且商店风控较严"
  },
  {
    code: "eg",
    country: "埃及",
    flag: "🇪🇬",
    currency: "EGP",
    difficulty: "hard",
    note: "中东北非区本币定价，通常需埃及当地发行银行卡"
  },
  {
    code: "in",
    country: "印度",
    flag: "🇮🇳",
    currency: "INR",
    difficulty: "medium",
    note: "含印度 18% GST 数字税，需印区 UPI 或礼品卡"
  },
  {
    code: "de",
    country: "欧元区（德国）",
    flag: "🇪🇺",
    currency: "EUR",
    difficulty: "medium",
    note: "含德国 19% 增值税（VAT），代表欧盟高税区水平"
  },
  {
    code: "gb",
    country: "英国",
    flag: "🇬🇧",
    currency: "GBP",
    difficulty: "medium",
    note: "含英国 20% 增值税（VAT），常年处于全球高价位"
  }
];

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
      normalized = trimmed.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = trimmed.replace(/,/g, "");
    }
  } else if (lastComma !== -1) {
    const digitsAfter = trimmed.length - lastComma - 1;
    if (digitsAfter === 3) {
      normalized = trimmed.replace(/,/g, "");
    } else {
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
 * 单次请求一个国家商店页，同时提取该 AI 旗下所有已上架档位的月费
 */
async function scrapeStorefrontMultiPlans(app, store) {
  const url = `https://apps.apple.com/${store.code}/app/id${app.appId}`;
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
      }
    });

    if (!res.ok) {
      return { ok: false, reason: `HTTP ${res.status}`, app, store, records: [] };
    }

    const html = await res.text();
    const match = html.match(
      /<script[^>]*id="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/
    );
    if (!match) {
      return { ok: false, reason: "未找到商店数据节点", app, store, records: [] };
    }

    const json = JSON.parse(match[1]);
    const pairs = extractIAPTextPairs(json);

    const records = [];
    for (const planDef of app.plans) {
      const candidates = pairs
        .filter((p) => planDef.matchPlan(p.plan))
        .map((p) => ({
          rawPlanLabel: p.plan,
          rawDisplay: p.priceText,
          price: parseLocalizedPrice(p.priceText)
        }))
        .filter((p) => p.price !== null)
        .sort((a, b) => a.price - b.price);

      if (candidates.length > 0) {
        const best = candidates[0];
        records.push({
          serviceId: app.serviceId,
          planId: planDef.id,
          planName: planDef.name,
          tierLevel: planDef.tierLevel,
          country: store.country,
          flag: store.flag,
          currency: store.currency,
          price: best.price,
          rawDisplay: best.rawDisplay,
          channel: "App Store / Play",
          difficulty: store.difficulty,
          source: "App Store 实时采集",
          note: `${store.note}（实测内购项：${best.rawPlanLabel} = ${best.rawDisplay}）`
        });
      }
    }

    if (records.length === 0) {
      return { ok: false, reason: "该区未匹配到内购套餐", app, store, records: [] };
    }

    return { ok: true, app, store, records };
  } catch (err) {
    return { ok: false, reason: err.message, app, store, records: [] };
  }
}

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
  console.log("🚀 开始巡检全球 11 国 Apple App Store 全系多档位 AI 订阅标价...");
  const startTime = Date.now();

  const tasks = [];
  for (const app of TARGET_APPS) {
    for (const store of STOREFRONTS) {
      tasks.push(() => scrapeStorefrontMultiPlans(app, store));
    }
  }

  const results = await runWithConcurrency(tasks, 8);

  const scrapedRecords = [];
  let successStoreCount = 0;
  let failStoreCount = 0;

  for (const res of results) {
    if (res.ok) {
      successStoreCount++;
      scrapedRecords.push(...res.records);
      const summary = res.records
        .map((r) => `${r.planName}: ${r.rawDisplay}`)
        .join(" | ");
      console.log(
        `  ✅ [${res.app.name}] ${res.store.flag} ${res.store.country} (${res.records.length}档): ${summary}`
      );
    } else {
      failStoreCount++;
      console.log(
        `  ⚠️ [${res.app.name}] ${res.store.flag} ${res.store.country}: 跳过 (${res.reason})`
      );
    }
  }

  // 输出给前端的纯数据（剥离 matchPlan 函数）
  const allServices = [
    ...TARGET_APPS.map((a) => ({
      id: a.serviceId,
      name: a.name,
      vendor: a.vendor,
      badgeColor: a.badgeColor,
      defaultPlanId: a.defaultPlanId,
      desc: a.desc,
      plans: a.plans.map((p) => ({
        id: p.id,
        name: p.name,
        shortName: p.shortName,
        tierLevel: p.tierLevel,
        usBaseUSD: p.usBaseUSD,
        desc: p.desc
      }))
    })),
    ...EXTRA_WEB_SERVICES
  ];

  const finalPricingData = [...scrapedRecords, ...EXTRA_WEB_PRICING];
  const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
  const totalPlansTracked = allServices.reduce(
    (sum, s) => sum + s.plans.length,
    0
  );

  const meta = {
    lastScrapedAt: new Date().toISOString(),
    totalStoreChecks: tasks.length,
    successStoreCount,
    failStoreCount,
    totalPlansTracked,
    totalRecords: finalPricingData.length,
    elapsedSeconds: Number(elapsedSec)
  };

  const outputPath = path.resolve(__dirname, "..", "data.js");
  const fileContent = `/**
 * data.js —— 由 scripts/fetch-prices.js 自动采集生成的多套餐数据仓库
 * 最近一次自动采集时间: ${meta.lastScrapedAt}
 * 覆盖套餐档位: ${totalPlansTracked} 个 | 价格记录总数: ${finalPricingData.length} 条 (耗时 ${elapsedSec}s)
 */

const DATA_META = ${JSON.stringify(meta, null, 2)};

const AI_SERVICES = ${JSON.stringify(allServices, null, 2)};

const FALLBACK_RATES_TO_CNY = ${JSON.stringify(FALLBACK_RATES_TO_CNY, null, 2)};

const PRICING_DATA = ${JSON.stringify(finalPricingData, null, 2)};
`;

  fs.writeFileSync(outputPath, fileContent, "utf-8");
  console.log(
    `\n🎉 多套餐采集完成！共覆盖 ${totalPlansTracked} 个套餐档位、写入 ${finalPricingData.length} 条真实价格记录至 ${outputPath}（耗时 ${elapsedSec} 秒）`
  );
}

main();
