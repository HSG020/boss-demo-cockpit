/* 精密造物室 · 企业经营异常驾驶舱
   纯本地零依赖真解析与核算引擎（UTF-8 / GB18030 · 实时重算 · 印刷级 A4 报告） */

(() => {
  "use strict";

  const PAGE_SIZE = 25;
  const PAID_TOKENS = ["已回款", "已结清", "已付", "已收款", "全款已收", "结清", "paid", "settled"];
  const PARTIAL_TOKENS = ["部分回款", "已付定金", "分期", "部分结清", "partial"];

  // 列头智能别名映射表（兼容杂乱老板表、WPS/ERP 导出）
  const FIELD_SPECS = [
    { key: "orderId", label: "订单编号", aliases: ["订单编号", "订单号", "单号", "合同号", "单据编号", "order_id", "orderid", "order"] },
    { key: "customer", label: "客户名称", aliases: ["客户名称", "客户", "采购方", "买方", "往来单位", "公司名称", "customer", "client"] },
    { key: "category", label: "产品品类", aliases: ["产品品类", "品类", "大类", "类别", "类目", "系列", "category"] },
    { key: "sku", label: "SKU 规格", aliases: ["sku规格", "sku", "产品名称", "品名", "物料", "型号", "货号", "规格", "产品", "product"] },
    { key: "qty", label: "数量", aliases: ["数量", "件数", "销量", "qty", "quantity"] },
    { key: "revenue", label: "销售金额", aliases: ["销售金额", "成交金额", "销售额", "含税金额", "营收", "收入", "合同金额", "售价", "实收金额", "金额", "revenue", "sales", "amount"] },
    { key: "cost", label: "总成本", aliases: ["采购及制造总成本", "总成本", "核算成本", "采购成本", "制造成本", "出厂成本", "直接成本", "成本", "cost"] },
    { key: "reportedProfit", label: "原表毛利", aliases: ["原表毛利", "表内毛利", "毛利", "利润", "净利润", "profit", "margin"] },
    { key: "orderDate", label: "下单日期", aliases: ["下单日期", "下单日", "订单日期", "签约日期", "出货日期", "开单日期", "日期", "date", "order_date"] },
    { key: "paymentStatus", label: "回款状态", aliases: ["回款状态", "收款状态", "结款状态", "付款状态", "状态", "回款", "status"] },
    { key: "paidAmount", label: "已收金额", aliases: ["已回款", "已收金额", "已付金额", "已收款", "paid_amount"] },
    { key: "paymentTerms", label: "账期(天)", aliases: ["账期", "结算账期", "付款周期", "回款周期", "信用期", "账期天数", "terms", "payment_terms"] },
    { key: "stockDays", label: "库存天数", aliases: ["库存天数", "库龄", "在库天数", "积压天数", "呆滞天数", "未动销天数", "stock_days", "stockdays"] },
    { key: "inventoryValue", label: "库存占资", aliases: ["库存占用金额", "库存占用", "库存占资", "库存金额", "压货金额", "压资", "占资", "在库货值", "呆滞货值", "库存成本", "stock_value", "inventory"] },
    { key: "note", label: "备注说明", aliases: ["备注", "说明", "异常说明", "note", "remark"] },
  ];

  const state = {
    sourceName: "sample_boss_orders_252.csv",
    encoding: "UTF-8",
    auditDateStr: "2026-12-25",
    marginThresholdPct: 12,
    stockThresholdDays: 90,
    marginFilter: "all",
    overdueBucket: "all",
    activeTab: "overview",
    ledgerSearch: "",
    ledgerStatus: "all",
    ledgerPage: 1,
    orders: [],
    mapping: {},
    headers: [],
    metrics: null,
  };

  // ==================== 格式化与人民币大写 ====================
  const fmtRmb = (n) => {
    const val = Number.isFinite(n) ? n : 0;
    const sign = val < 0 ? "-" : "";
    const abs = Math.abs(val);
    return `${sign}¥${abs.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const fmtRmbShort = (n) => {
    const val = Number.isFinite(n) ? n : 0;
    const sign = val < 0 ? "-" : "";
    const abs = Math.abs(val);
    if (abs >= 10000) {
      return `${sign}¥${(abs / 10000).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}万`;
    }
    return `${sign}¥${abs.toLocaleString("zh-CN", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
  };

  const fmtPct = (ratio) => `${(Number.isFinite(ratio) ? ratio * 100 : 0).toFixed(2)}%`;

  function toChineseUpperRmb(amount) {
    const n = Math.abs(Number(amount) || 0);
    const digits = ["零", "壹", "贰", "叁", "肆", "伍", "陆", "柒", "捌", "玖"];
    const radices = ["", "拾", "佰", "仟"];
    const bigRadices = ["", "万", "亿", "兆"];
    const decUnits = ["角", "分"];
    const fixed = n.toFixed(2);
    const [intPart, decPart] = fixed.split(".");
    let result = "";
    if (Number(intPart) > 0) {
      let zeroCount = 0;
      const len = intPart.length;
      for (let i = 0; i < len; i++) {
        const d = Number(intPart[i]);
        const p = len - i - 1;
        const q = Math.floor(p / 4);
        const m = p % 4;
        if (d === 0) {
          zeroCount++;
        } else {
          if (zeroCount > 0) result += digits[0];
          zeroCount = 0;
          result += digits[d] + radices[m];
        }
        if (m === 0 && zeroCount < 4) result += bigRadices[q];
      }
      result += "元";
    }
    const jiao = Number(decPart[0]);
    const fen = Number(decPart[1]);
    if (jiao === 0 && fen === 0) {
      result += result ? "整" : "零元整";
    } else {
      if (jiao > 0) result += digits[jiao] + decUnits[0];
      else if (result) result += digits[0];
      if (fen > 0) result += digits[fen] + decUnits[1];
    }
    return `${amount < 0 ? "负" : ""}人民币${result}`;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // ==================== 编码兼容与 RFC-4180 CSV 解析 ====================
  function decodeBufferSmart(buffer) {
    const bytes = new Uint8Array(buffer);
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      return { text: new TextDecoder("utf-8").decode(bytes.subarray(3)), encoding: "UTF-8 (BOM)" };
    }
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return { text, encoding: "UTF-8" };
    } catch {
      try {
        const text = new TextDecoder("gb18030").decode(bytes);
        return { text, encoding: "GB18030/GBK" };
      } catch {
        return { text: new TextDecoder("utf-8").decode(bytes), encoding: "UTF-8 (容错)" };
      }
    }
  }

  function detectDelimiter(sampleLine) {
    const counts = { ",": 0, "\t": 0, ";": 0 };
    let inQuotes = false;
    for (let i = 0; i < sampleLine.length; i++) {
      const ch = sampleLine[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (!inQuotes && ch in counts) counts[ch]++;
    }
    if (counts["\t"] > counts[","] && counts["\t"] >= counts[";"]) return "\t";
    if (counts[";"] > counts[","]) return ";";
    return ",";
  }

  function parseCsvRows(rawText) {
    const text = rawText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const firstNonEmpty = text.split("\n").find((l) => l.trim().length > 0) || "";
    const delim = detectDelimiter(firstNonEmpty);
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delim) {
          row.push(field);
          field = "";
        } else if (ch === "\n") {
          row.push(field);
          if (row.some((c) => c.trim().length > 0)) rows.push(row);
          row = [];
          field = "";
        } else {
          field += ch;
        }
      }
    }
    row.push(field);
    if (row.some((c) => c.trim().length > 0)) rows.push(row);
    return rows;
  }

  function normalizeHeader(h) {
    return String(h || "")
      .replace(/\s+/g, "")
      .replace(/\(.*?\)|（.*?）/g, "")
      .toLowerCase();
  }

  function buildColumnMapping(headers) {
    const normHeaders = headers.map((h) => normalizeHeader(h));
    const usedIndices = new Set();
    const mapping = {};

    for (const spec of FIELD_SPECS) {
      let matchedIdx = -1;
      // 优先精确匹配
      for (const alias of spec.aliases) {
        const na = normalizeHeader(alias);
        const idx = normHeaders.findIndex((h, i) => !usedIndices.has(i) && h === na);
        if (idx !== -1) {
          matchedIdx = idx;
          break;
        }
      }
      // 其次包含匹配
      if (matchedIdx === -1) {
        for (const alias of spec.aliases) {
          const na = normalizeHeader(alias);
          const idx = normHeaders.findIndex((h, i) => !usedIndices.has(i) && h.includes(na));
          if (idx !== -1) {
            matchedIdx = idx;
            break;
          }
        }
      }
      if (matchedIdx !== -1) {
        usedIndices.add(matchedIdx);
        mapping[spec.key] = { index: matchedIdx, header: headers[matchedIdx].trim() };
      } else {
        mapping[spec.key] = null;
      }
    }
    return mapping;
  }

  function parseNumber(raw) {
    if (raw === null || raw === undefined) return NaN;
    const cleaned = String(raw)
      .replace(/[¥￥$,，\s元天%]/g, "")
      .replace(/−/g, "-")
      .trim();
    if (!cleaned) return NaN;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : NaN;
  }

  function parseDateUtc(raw) {
    if (!raw) return null;
    const s = String(raw).trim().replace(/[年月]/g, "-").replace(/日/g, "").replace(/[/.]/g, "-");
    const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return Date.UTC(y, mo - 1, d);
  }

  function formatUtcDate(ms) {
    if (!Number.isFinite(ms)) return "-";
    const dt = new Date(ms);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dt.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function parseBossCsvText(csvText, sourceName, encodingLabel) {
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) {
      throw new Error("未检测到有效数据行，请确认 CSV 含表头与至少 1 条记录。");
    }
    const headers = rows[0];
    const mapping = buildColumnMapping(headers);
    const get = (r, key) => {
      const m = mapping[key];
      return m && m.index < r.length ? String(r[m.index]).trim() : "";
    };

    const orders = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const orderId = get(r, "orderId") || `ROW-${String(i).padStart(3, "0")}`;
      const customer = get(r, "customer") || "未具名客户";
      const category = get(r, "category") || "未分类";
      const sku = get(r, "sku") || `${category}-通用`;
      const qtyRaw = parseNumber(get(r, "qty"));
      const qty = Number.isFinite(qtyRaw) ? qtyRaw : 1;

      const revRaw = parseNumber(get(r, "revenue"));
      const costRaw = parseNumber(get(r, "cost"));
      const repProfitRaw = parseNumber(get(r, "reportedProfit"));
      const revenue = Number.isFinite(revRaw) ? revRaw : 0;
      const cost = Number.isFinite(costRaw) ? costRaw : Number.isFinite(repProfitRaw) ? revenue - repProfitRaw : 0;
      const trueProfit = Math.round((revenue - cost) * 100) / 100;
      const reportedProfit = Number.isFinite(repProfitRaw) ? repProfitRaw : null;
      const profitDiff = reportedProfit !== null ? Math.round((reportedProfit - trueProfit) * 100) / 100 : 0;
      const hasFormulaMismatch = reportedProfit !== null && Math.abs(profitDiff) > 1.0;

      const orderDateMs = parseDateUtc(get(r, "orderDate"));
      const paymentStatus = get(r, "paymentStatus") || "未回款";
      const termsRaw = parseNumber(get(r, "paymentTerms"));
      const paymentTerms = Number.isFinite(termsRaw) ? Math.max(0, Math.round(termsRaw)) : 30;
      const paidRaw = parseNumber(get(r, "paidAmount"));
      const stockDaysRaw = parseNumber(get(r, "stockDays"));
      const stockDays = Number.isFinite(stockDaysRaw) ? Math.max(0, Math.round(stockDaysRaw)) : 0;
      const stockValRaw = parseNumber(get(r, "inventoryValue"));
      const inventoryValue = Number.isFinite(stockValRaw) ? Math.max(0, stockValRaw) : 0;
      const note = get(r, "note");

      const statusLower = paymentStatus.toLowerCase();
      const isPaid = PAID_TOKENS.some((t) => statusLower.includes(t));
      const isPartial = !isPaid && PARTIAL_TOKENS.some((t) => statusLower.includes(t));
      let unpaidAmount = 0;
      if (!isPaid) {
        if (Number.isFinite(paidRaw)) {
          unpaidAmount = Math.max(0, revenue - paidRaw);
        } else if (isPartial) {
          unpaidAmount = Math.round(revenue * 0.7 * 100) / 100;
        } else {
          unpaidAmount = revenue;
        }
      }

      orders.push({
        orderId,
        customer,
        category,
        sku,
        qty,
        revenue,
        cost,
        trueProfit,
        marginRatio: revenue > 0 ? trueProfit / revenue : 0,
        reportedProfit,
        profitDiff,
        hasFormulaMismatch,
        orderDateMs,
        orderDateStr: formatUtcDate(orderDateMs),
        paymentStatus,
        isPaid,
        isPartial,
        unpaidAmount,
        paymentTerms,
        stockDays,
        inventoryValue,
        note,
      });
    }

    state.sourceName = sourceName;
    state.encoding = encodingLabel;
    state.headers = headers;
    state.mapping = mapping;
    state.orders = orders;
    state.ledgerPage = 1;
    recomputeAndRender(true);
  }

  // ==================== 真实全量指标核算 ====================
  function computeMetrics() {
    const auditMs = parseDateUtc(state.auditDateStr) || Date.UTC(2026, 11, 25);
    const marginCut = state.marginThresholdPct / 100;
    const stockCut = state.stockThresholdDays;
    const MS_DAY = 86400000;

    let totalRev = 0;
    let totalCost = 0;
    let negativeLoss = 0;
    const negativeOrders = [];
    const lowOrders = [];
    const mismatchOrders = [];

    const aging = {
      current: { label: "在账期内未到期", count: 0, amount: 0 },
      "1-30": { label: "超期 1-30 天", count: 0, amount: 0 },
      "31-60": { label: "超期 31-60 天", count: 0, amount: 0 },
      "61-90": { label: "超期 61-90 天", count: 0, amount: 0 },
      "90+": { label: "超期 >90 天", count: 0, amount: 0 },
    };
    const overdueOrders = [];
    let overdueTotal = 0;

    const catMap = new Map();
    const custMap = new Map();
    const skuMap = new Map();

    const enrichedOrders = state.orders.map((o) => {
      totalRev += o.revenue;
      totalCost += o.cost;

      let dueMs = null;
      let overdueDays = 0;
      let bucket = "paid";
      if (!o.isPaid) {
        if (o.orderDateMs !== null) {
          dueMs = o.orderDateMs + o.paymentTerms * MS_DAY;
          overdueDays = Math.round((auditMs - dueMs) / MS_DAY);
        }
        if (overdueDays > 0) {
          if (overdueDays <= 30) bucket = "1-30";
          else if (overdueDays <= 60) bucket = "31-60";
          else if (overdueDays <= 90) bucket = "61-90";
          else bucket = "90+";
          aging[bucket].count++;
          aging[bucket].amount += o.unpaidAmount;
          overdueTotal += o.unpaidAmount;
        } else {
          bucket = "current";
          aging.current.count++;
          aging.current.amount += o.unpaidAmount;
        }
      }

      const row = { ...o, dueMs, dueStr: formatUtcDate(dueMs), overdueDays: Math.max(0, overdueDays), bucket };

      if (row.marginRatio < 0) {
        negativeLoss += row.trueProfit;
        negativeOrders.push(row);
      }
      if (row.marginRatio < marginCut) {
        lowOrders.push(row);
      }
      if (row.hasFormulaMismatch) {
        mismatchOrders.push(row);
      }
      if (row.overdueDays > 0 && row.unpaidAmount > 0) {
        overdueOrders.push(row);
      }

      // 品类聚合
      if (!catMap.has(row.category)) {
        catMap.set(row.category, { category: row.category, orders: 0, rev: 0, cost: 0, profit: 0, lossCount: 0 });
      }
      const c = catMap.get(row.category);
      c.orders++;
      c.rev += row.revenue;
      c.cost += row.cost;
      c.profit += row.trueProfit;
      if (row.marginRatio < 0) c.lossCount++;

      // 客户聚合
      if (!custMap.has(row.customer)) {
        custMap.set(row.customer, {
          customer: row.customer,
          orders: 0,
          rev: 0,
          profit: 0,
          lossSum: 0,
          overdueCount: 0,
          overdueAmount: 0,
          maxOverdueDays: 0,
          overdueBuckets: { "1-30": 0, "31-60": 0, "61-90": 0, "90+": 0 },
        });
      }
      const u = custMap.get(row.customer);
      u.orders++;
      u.rev += row.revenue;
      u.profit += row.trueProfit;
      if (row.trueProfit < 0) u.lossSum += row.trueProfit;
      if (row.overdueDays > 0 && row.unpaidAmount > 0) {
        u.overdueCount++;
        u.overdueAmount += row.unpaidAmount;
        u.maxOverdueDays = Math.max(u.maxOverdueDays, row.overdueDays);
        if (row.bucket in u.overdueBuckets) u.overdueBuckets[row.bucket] += row.unpaidAmount;
      }

      // SKU 独立去重聚合
      if (!skuMap.has(row.sku)) {
        skuMap.set(row.sku, {
          sku: row.sku,
          category: row.category,
          stockDays: row.stockDays,
          inventoryValue: row.inventoryValue,
          orders: 0,
          rev: 0,
          profit: 0,
        });
      }
      const s = skuMap.get(row.sku);
      s.orders++;
      s.rev += row.revenue;
      s.profit += row.trueProfit;
      if (row.stockDays > s.stockDays) {
        s.stockDays = row.stockDays;
        s.inventoryValue = Math.max(s.inventoryValue, row.inventoryValue);
      } else if (row.inventoryValue > s.inventoryValue) {
        s.inventoryValue = row.inventoryValue;
      }

      return row;
    });

    const totalProfit = Math.round((totalRev - totalCost) * 100) / 100;
    const netMarginRatio = totalRev > 0 ? totalProfit / totalRev : 0;

    const categories = Array.from(catMap.values())
      .map((x) => ({ ...x, marginRatio: x.rev > 0 ? x.profit / x.rev : 0 }))
      .sort((a, b) => b.rev - a.rev);

    const customers = Array.from(custMap.values()).map((x) => ({
      ...x,
      marginRatio: x.rev > 0 ? x.profit / x.rev : 0,
    }));

    const skus = Array.from(skuMap.values())
      .map((x) => ({ ...x, marginRatio: x.rev > 0 ? x.profit / x.rev : 0 }))
      .sort((a, b) => b.inventoryValue - a.inventoryValue);

    const deadSkus = skus.filter((s) => s.stockDays > stockCut).sort((a, b) => b.inventoryValue - a.inventoryValue);
    const deadCapital = deadSkus.reduce((acc, s) => acc + s.inventoryValue, 0);
    const totalInventory = skus.reduce((acc, s) => acc + s.inventoryValue, 0);

    const aceCustomers = customers
      .filter((c) => c.marginRatio >= 0.25 && c.overdueAmount === 0)
      .sort((a, b) => b.profit - a.profit);

    const dragCustomers = customers
      .filter((c) => c.overdueAmount > 0 || c.lossSum < 0)
      .sort((a, b) => (b.overdueAmount + Math.abs(b.lossSum)) - (a.overdueAmount + Math.abs(a.lossSum)));

    const aceCategories = [...categories].sort((a, b) => b.marginRatio - a.marginRatio);

    const exposureTotal = Math.round((Math.abs(negativeLoss) + overdueTotal + deadCapital) * 100) / 100;

    return {
      rowCount: enrichedOrders.length,
      enrichedOrders,
      totalRev: Math.round(totalRev * 100) / 100,
      totalCost: Math.round(totalCost * 100) / 100,
      totalProfit,
      netMarginRatio,
      negativeOrders: negativeOrders.sort((a, b) => a.trueProfit - b.trueProfit),
      negativeLoss: Math.round(negativeLoss * 100) / 100,
      lowOrders: lowOrders.sort((a, b) => a.marginRatio - b.marginRatio),
      mismatchOrders,
      aging,
      overdueOrders: overdueOrders.sort((a, b) => b.overdueDays - a.overdueDays || b.unpaidAmount - a.unpaidAmount),
      overdueTotal: Math.round(overdueTotal * 100) / 100,
      customers,
      aceCustomers: aceCustomers.length ? aceCustomers : [...customers].sort((a, b) => b.marginRatio - a.marginRatio).slice(0, 6),
      dragCustomers,
      categories,
      aceCategories,
      skus,
      deadSkus,
      deadCapital: Math.round(deadCapital * 100) / 100,
      totalInventory: Math.round(totalInventory * 100) / 100,
      exposureTotal,
    };
  }

  // ==================== 渲染总控 ====================
  function triggerScanShimmer() {
    const rail = document.getElementById("scanRail");
    const bar = document.getElementById("scanBar");
    if (!rail || !bar) return;
    rail.classList.add("is-active");
    bar.style.transition = "none";
    bar.style.transform = "scaleX(0)";
    void bar.offsetWidth;
    bar.style.transition = "transform 520ms cubic-bezier(0.77, 0, 0.175, 1)";
    bar.style.transform = "scaleX(1)";
    clearTimeout(triggerScanShimmer._timer);
    triggerScanShimmer._timer = setTimeout(() => {
      rail.classList.remove("is-active");
    }, 620);
  }

  function recomputeAndRender(withShimmer = false) {
    if (withShimmer) triggerScanShimmer();
    const m = computeMetrics();
    state.metrics = m;

    renderMetaAndReceipt(m);
    renderKpis(m);
    renderOverviewCharts(m);
    renderMarginPanel(m);
    renderOverduePanel(m);
    renderDeadstockPanel(m);
    renderAcesPanel(m);
    renderLedgerPanel(m);
    renderDeadmanPreview(m);
    renderA4Report(m);
    positionTabIndicator();
  }

  function renderMetaAndReceipt(m) {
    document.getElementById("datasetMeta").textContent =
      `当前账本：${state.sourceName} · ${m.rowCount} 笔订单 · ${state.encoding} · 基准日 ${state.auditDateStr}`;
    document.getElementById("dropZoneLabel").textContent =
      `已载入「${state.sourceName}」（拖拽新 CSV 可随时替换）`;
    document.getElementById("agingPaneStat").textContent = `基准 ${state.auditDateStr}`;
    document.getElementById("catPaneStat").textContent = `${m.categories.length} 个品类`;
    document.getElementById("stockPaneStat").textContent = `${m.skus.length} 个去重 SKU`;

    const mappedCount = Object.values(state.mapping).filter(Boolean).length;
    const totalSpecs = FIELD_SPECS.length;
    const receiptParts = [
      `<span>列头自动识别 <strong>${mappedCount} / ${totalSpecs}</strong> 项</span>`,
      `<span>编码 <strong>${escapeHtml(state.encoding)}</strong></span>`,
      `<span>有效解析 <strong>${m.rowCount}</strong> 条记录</span>`,
    ];
    if (m.mismatchOrders.length > 0) {
      receiptParts.push(
        `<span class="parse-alert">检出 ${m.mismatchOrders.length} 笔原表毛利与实算偏差，已强制按「营收减成本」纠正</span>`
      );
    }
    document.getElementById("parseReceipt").innerHTML = receiptParts.join("");

    document.getElementById("mappingGrid").innerHTML = FIELD_SPECS.map((spec) => {
      const hit = state.mapping[spec.key];
      return `<div class="mapping-item">
        <span class="mapping-key">${escapeHtml(spec.label)}</span>
        <span class="mapping-val ${hit ? "" : "is-missing"}">${hit ? escapeHtml(hit.header) : "未含此列(默认兜底)"}</span>
      </div>`;
    }).join("");
  }

  function renderKpis(m) {
    document.getElementById("kpiTotalRev").textContent = fmtRmb(m.totalRev);
    document.getElementById("kpiTotalRevSub").textContent =
      `净利润 ${fmtRmb(m.totalProfit)} · 综合净利率 ${fmtPct(m.netMarginRatio)}`;

    document.getElementById("kpiLossTotal").textContent = fmtRmb(m.negativeLoss);
    document.getElementById("kpiLossSub").textContent =
      `${m.negativeOrders.length} 笔直接亏本 · 共 ${m.lowOrders.length} 笔低于 ${state.marginThresholdPct}% 预警`;

    const highRiskCount = m.aging["61-90"].count + m.aging["90+"].count;
    document.getElementById("kpiOverdueTotal").textContent = fmtRmb(m.overdueTotal);
    document.getElementById("kpiOverdueSub").textContent =
      `${m.overdueOrders.length} 笔超期未结 · 其中超 60 天高危 ${highRiskCount} 笔`;

    const invShare = m.totalInventory > 0 ? (m.deadCapital / m.totalInventory) * 100 : 0;
    document.getElementById("kpiDeadCapital").textContent = fmtRmb(m.deadCapital);
    document.getElementById("kpiDeadSub").textContent =
      `${m.deadSkus.length} 个 SKU 库龄超 ${state.stockThresholdDays} 天 · 占总库值 ${invShare.toFixed(1)}%`;

    document.getElementById("kpiExposureTotal").textContent = fmtRmb(m.exposureTotal);

    const lossAbs = Math.abs(m.negativeLoss);
    const total = Math.max(lossAbs + m.overdueTotal + m.deadCapital, 1);
    const wLoss = (lossAbs / total) * 100;
    const wOverdue = (m.overdueTotal / total) * 100;
    const wDead = (m.deadCapital / total) * 100;
    document.getElementById("segLoss").style.width = `${wLoss.toFixed(2)}%`;
    document.getElementById("segOverdue").style.width = `${wOverdue.toFixed(2)}%`;
    document.getElementById("segDead").style.width = `${wDead.toFixed(2)}%`;

    document.getElementById("exposureLegend").innerHTML = `
      <span class="legend-item"><i class="legend-swatch seg-loss"></i>亏损止血 ${wLoss.toFixed(1)}%</span>
      <span class="legend-item"><i class="legend-swatch seg-overdue"></i>超期催收 ${wOverdue.toFixed(1)}%</span>
      <span class="legend-item"><i class="legend-swatch seg-dead"></i>呆滞清仓 ${wDead.toFixed(1)}%</span>
    `;
  }

  // ==================== 建筑精工级 Inline SVG 图表 ====================
  const tooltipEl = document.getElementById("chartTooltip");
  function showTooltip(evt, title, htmlLines) {
    tooltipEl.innerHTML = `<strong>${escapeHtml(title)}</strong>${htmlLines}`;
    tooltipEl.hidden = false;
    moveTooltip(evt);
  }
  function moveTooltip(evt) {
    if (tooltipEl.hidden) return;
    const pad = 16;
    const tw = tooltipEl.offsetWidth || 220;
    const th = tooltipEl.offsetHeight || 80;
    let x = evt.clientX + pad;
    let y = evt.clientY - 12;
    if (x + tw > window.innerWidth - 12) x = evt.clientX - tw - pad;
    if (y + th > window.innerHeight - 12) y = window.innerHeight - th - 12;
    if (y < 12) y = 12;
    tooltipEl.style.left = `${x}px`;
    tooltipEl.style.top = `${y}px`;
    tooltipEl.style.transform = "none";
  }
  function hideTooltip() {
    tooltipEl.hidden = true;
  }

  function renderOverviewCharts(m) {
    renderCategorySvg(m);
    renderAgingSvg(m);
    renderStockScatterSvg(m);
    renderDualRank(m);
  }

  function renderCategorySvg(m) {
    const host = document.getElementById("categoryChartHost");
    const cats = [...m.categories].sort((a, b) => a.marginRatio - b.marginRatio);
    const rowH = 38;
    const topPad = 24;
    const bottomPad = 24;
    const W = 680;
    const H = Math.max(200, topPad + cats.length * rowH + bottomPad);
    const labelW = 122;
    const rightW = 152;
    const plotX = labelW;
    const plotW = W - labelW - rightW;
    const maxMargin = Math.max(0.45, ...cats.map((c) => c.marginRatio + 0.04));
    const minMargin = Math.min(0, ...cats.map((c) => c.marginRatio));
    const span = maxMargin - minMargin;
    const xOf = (val) => plotX + ((val - minMargin) / span) * plotW;
    const zeroX = xOf(0);
    const cutRatio = state.marginThresholdPct / 100;
    const cutX = xOf(cutRatio);

    const gridTicks = [0, 0.12, 0.25, 0.35].filter((t) => t >= minMargin && t <= maxMargin);
    const gridHtml = gridTicks
      .map((t) => {
        const x = xOf(t);
        const isCut = Math.abs(t - 0.12) < 0.005;
        return `<line x1="${x}" y1="${topPad - 8}" x2="${x}" y2="${H - bottomPad}" stroke="${isCut ? "var(--danger)" : "var(--chart-grid)"}" stroke-width="${isCut ? 1.2 : 1}" ${isCut ? 'stroke-dasharray="3 3"' : ""} />
        <text x="${x}" y="${topPad - 12}" text-anchor="middle" font-size="11" fill="${isCut ? "var(--danger)" : "var(--ink-muted)"}">${Math.round(t * 100)}%</text>`;
      })
      .join("");

    const rowsHtml = cats
      .map((c, idx) => {
        const y = topPad + idx * rowH + 6;
        const barH = 16;
        const valX = xOf(c.marginRatio);
        const bx = Math.min(zeroX, valX);
        const bw = Math.max(2, Math.abs(valX - zeroX));
        const fill =
          c.marginRatio < 0 ? "var(--danger)" : c.marginRatio < cutRatio ? "var(--warn)" : c.marginRatio >= 0.3 ? "var(--ok)" : "var(--chart-bar-mid)";
        return `<g class="svg-interactive-row" data-cat-idx="${idx}">
          <text x="0" y="${y + 12}" font-size="12.5" fill="var(--ink-primary)">${escapeHtml(c.category)}</text>
          <rect x="${plotX}" y="${y}" width="${plotW}" height="${barH}" fill="var(--chart-track)" />
          <rect x="${bx}" y="${y}" width="${bw}" height="${barH}" fill="${fill}" />
          <text x="${W}" y="${y + 12}" text-anchor="end" font-size="12" font-variant-numeric="tabular-nums" fill="${c.marginRatio < cutRatio ? fill : "var(--ink-primary)"}" font-weight="600">${fmtPct(c.marginRatio)}</text>
          <text x="${W - 62}" y="${y + 12}" text-anchor="end" font-size="11.5" font-variant-numeric="tabular-nums" fill="var(--ink-muted)">${fmtRmbShort(c.rev)}</text>
        </g>`;
      })
      .join("");

    host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="各品类净毛利率与营收柱状图">
      ${gridHtml}
      <line x1="${cutX}" y1="${topPad - 8}" x2="${cutX}" y2="${H - bottomPad}" stroke="var(--danger)" stroke-width="1" stroke-dasharray="3 3" opacity="0.6" />
      ${rowsHtml}
      <text x="${plotX}" y="${H - 4}" font-size="11" fill="var(--ink-muted)">按实际净毛利率从低到高排序 · 绿色为 ≥30% 隐藏王牌品类</text>
    </svg>`;

    host.querySelectorAll("[data-cat-idx]").forEach((el) => {
      const c = cats[Number(el.getAttribute("data-cat-idx"))];
      el.addEventListener("pointerenter", (e) => {
        showTooltip(
          e,
          c.category,
          `核定营收：${fmtRmb(c.rev)}<br>贡献毛利：${fmtRmb(c.profit)} (${fmtPct(c.marginRatio)})<br>订单数：${c.orders} 笔（负毛利 ${c.lossCount} 笔）`
        );
      });
      el.addEventListener("pointermove", moveTooltip);
      el.addEventListener("pointerleave", hideTooltip);
    });
  }

  function renderAgingSvg(m) {
    const host = document.getElementById("agingChartHost");
    const keys = ["current", "1-30", "31-60", "61-90", "90+"];
    const items = keys.map((k) => ({ key: k, ...m.aging[k] }));
    const maxAmt = Math.max(10000, ...items.map((x) => x.amount));
    const W = 460;
    const rowH = 54;
    const topPad = 14;
    const H = topPad + items.length * rowH + 18;
    const barW = W - 12;

    const colorOf = (k) => {
      if (k === "current") return "var(--chart-bar-normal)";
      if (k === "1-30") return "var(--chart-bar-mid)";
      if (k === "31-60") return "var(--warn)";
      return "var(--danger)";
    };

    const html = items
      .map((it, i) => {
        const y = topPad + i * rowH;
        const w = Math.max(it.amount > 0 ? 4 : 0, (it.amount / maxAmt) * barW);
        const isOver = it.key !== "current";
        return `<g class="svg-interactive-row" data-bucket-key="${it.key}">
          <text x="0" y="${y + 15}" font-size="12.5" fill="var(--ink-primary)" font-weight="${isOver ? 500 : 400}">${it.label}</text>
          <text x="${barW}" y="${y + 15}" text-anchor="end" font-size="12" font-variant-numeric="tabular-nums" fill="${isOver && it.amount > 0 ? colorOf(it.key) : "var(--ink-secondary)"}" font-weight="600">${fmtRmb(it.amount)} · ${it.count} 笔</text>
          <rect x="0" y="${y + 24}" width="${barW}" height="10" fill="var(--chart-track)" />
          <rect x="0" y="${y + 24}" width="${w}" height="10" fill="${colorOf(it.key)}" />
        </g>`;
      })
      .join("");

    host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="应收账款账龄分布图">${html}</svg>`;

    host.querySelectorAll("[data-bucket-key]").forEach((el) => {
      const k = el.getAttribute("data-bucket-key");
      const it = m.aging[k];
      el.addEventListener("pointerenter", (e) => {
        showTooltip(
          e,
          it.label,
          `涉及笔数：${it.count} 笔<br>待收总额：${fmtRmb(it.amount)}${k !== "current" ? "<br>点击下钻客户红黑榜" : ""}`
        );
      });
      el.addEventListener("pointermove", moveTooltip);
      el.addEventListener("pointerleave", hideTooltip);
      if (k !== "current") {
        el.addEventListener("click", () => {
          state.overdueBucket = k;
          syncRadioGroup("overdueBucketGroup", "bucket", k);
          renderOverduePanel(state.metrics);
          switchTab("overdue");
        });
      }
    });
  }

  function renderStockScatterSvg(m) {
    const host = document.getElementById("stockChartHost");
    const skus = m.skus;
    const W = 560;
    const H = 294;
    const padL = 56;
    const padR = 20;
    const padT = 22;
    const padB = 54;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxDays = Math.max(state.stockThresholdDays + 60, ...skus.map((s) => s.stockDays + 20));
    const maxVal = Math.max(50000, ...skus.map((s) => s.inventoryValue * 1.12));

    const xOf = (d) => padL + (d / maxDays) * plotW;
    const yOf = (v) => padT + plotH - (v / maxVal) * plotH;
    const cutX = xOf(state.stockThresholdDays);

    const yTicks = [0, 0.33, 0.66, 1].map((r) => maxVal * r);
    const xTicks = [0, 60, state.stockThresholdDays, 180, 240].filter((d) => d <= maxDays);

    const gridY = yTicks
      .map(
        (v) => `<line x1="${padL}" y1="${yOf(v)}" x2="${W - padR}" y2="${yOf(v)}" stroke="var(--chart-grid)" stroke-width="1" />
      <text x="${padL - 8}" y="${yOf(v) + 4}" text-anchor="end" font-size="11" fill="var(--ink-muted)">${v === 0 ? "0" : `${(v / 10000).toFixed(0)}万`}</text>`
      )
      .join("");

    const gridX = xTicks
      .map(
        (d) => `<line x1="${xOf(d)}" y1="${padT}" x2="${xOf(d)}" y2="${H - padB}" stroke="${d === state.stockThresholdDays ? "var(--danger)" : "var(--chart-grid)"}" stroke-width="${d === state.stockThresholdDays ? 1.2 : 1}" ${d === state.stockThresholdDays ? 'stroke-dasharray="4 3"' : ""} />
      <text x="${xOf(d)}" y="${H - padB + 18}" text-anchor="middle" font-size="11" fill="${d === state.stockThresholdDays ? "var(--danger)" : "var(--ink-muted)"}">${d}天</text>`
      )
      .join("");

    const dots = skus
      .map((s, idx) => {
        const isDead = s.stockDays > state.stockThresholdDays;
        const r = Math.max(4.5, Math.min(11, 4 + (s.inventoryValue / maxVal) * 7.5));
        const fill = isDead ? "var(--danger)" : s.marginRatio >= 0.3 ? "var(--ok)" : "var(--chart-bar-mid)";
        return `<circle class="svg-interactive-row" data-sku-idx="${idx}" cx="${xOf(s.stockDays)}" cy="${yOf(s.inventoryValue)}" r="${r.toFixed(1)}" fill="${fill}" fill-opacity="${isDead ? 0.88 : 0.72}" stroke="var(--bg-canvas)" stroke-width="1.2" />`;
      })
      .join("");

    host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="SKU 库龄与库存资金占用散点矩阵">
      <rect x="${cutX}" y="${padT}" width="${Math.max(0, W - padR - cutX)}" height="${plotH}" fill="var(--danger-soft)" />
      ${gridY}
      ${gridX}
      <text x="${W - padR - 6}" y="${padT + 14}" text-anchor="end" font-size="11" fill="var(--danger)" font-weight="600">呆滞压资区 (&gt;${state.stockThresholdDays}天)</text>
      ${dots}
      <text x="${padL}" y="${H - 4}" font-size="11" fill="var(--ink-muted)">圆点越大代表占压资金越多 · 绿色为高毛利快销 SKU</text>
    </svg>`;

    host.querySelectorAll("[data-sku-idx]").forEach((el) => {
      const s = skus[Number(el.getAttribute("data-sku-idx"))];
      el.addEventListener("pointerenter", (e) => {
        showTooltip(
          e,
          s.sku,
          `品类：${escapeHtml(s.category)}<br>库龄：${s.stockDays} 天<br>占用资金：${fmtRmb(s.inventoryValue)}<br>成交毛利率：${fmtPct(s.marginRatio)}`
        );
      });
      el.addEventListener("pointermove", moveTooltip);
      el.addEventListener("pointerleave", hideTooltip);
      el.addEventListener("click", () => switchTab("deadstock"));
    });
  }

  function renderDualRank(m) {
    const aces = m.aceCustomers.slice(0, 4);
    const drags = m.dragCustomers.slice(0, 4);
    const host = document.getElementById("dualRankHost");
    host.innerHTML = `
      <div>
        <h3 class="rank-col-title">隐藏王牌客户（高毛利零逾期）</h3>
        <ul class="rank-list">
          ${aces
            .map(
              (c) => `<li class="rank-item" data-jump-tab="aces">
              <div class="rank-item-top">
                <span class="rank-name">${escapeHtml(c.customer)}</span>
                <span class="rank-num is-ok">${fmtPct(c.marginRatio)}</span>
              </div>
              <span class="rank-meta">贡献毛利 ${fmtRmbShort(c.profit)} · 营收 ${fmtRmbShort(c.rev)} · ${c.orders} 笔</span>
            </li>`
            )
            .join("") || '<li class="rank-meta">暂无符合高毛利零逾期客户</li>'}
        </ul>
      </div>
      <div>
        <h3 class="rank-col-title">优先止血客户（超期压款或亏损）</h3>
        <ul class="rank-list">
          ${drags
            .map(
              (c) => `<li class="rank-item" data-jump-tab="overdue">
              <div class="rank-item-top">
                <span class="rank-name">${escapeHtml(c.customer)}</span>
                <span class="rank-num ${c.maxOverdueDays > 60 ? "is-danger" : "is-warn"}">${fmtRmbShort(c.overdueAmount)}</span>
              </div>
              <span class="rank-meta">最长超期 ${c.maxOverdueDays} 天 · 亏损单 ${fmtRmbShort(Math.abs(c.lossSum))}</span>
            </li>`
            )
            .join("") || '<li class="rank-meta">无超期与亏损异常客户</li>'}
        </ul>
      </div>
    `;
    host.querySelectorAll("[data-jump-tab]").forEach((el) => {
      el.addEventListener("click", () => switchTab(el.getAttribute("data-jump-tab")));
    });
  }

  // ==================== 视图 2-6 明细表渲染 ====================
  function renderMarginPanel(m) {
    document.getElementById("marginThresholdVal").textContent = `${state.marginThresholdPct}%`;
    let list = m.lowOrders;
    if (state.marginFilter === "negative") list = m.negativeOrders;
    else if (state.marginFilter === "mismatch") list = m.mismatchOrders;

    const sumLoss = list.reduce((a, b) => a + (b.trueProfit < 0 ? b.trueProfit : 0), 0);
    document.getElementById("marginToolbarSummary").textContent =
      `检出 ${list.length} 笔 · 含直接净亏 ${fmtRmb(sumLoss)}`;

    const body = document.getElementById("marginTableBody");
    if (!list.length) {
      body.innerHTML = '<tr><td colspan="9" class="empty-cell">当前门槛下无异常订单</td></tr>';
      return;
    }
    body.innerHTML = list
      .map(
        (o) => `<tr>
        <td>${escapeHtml(o.orderId)}</td>
        <td>${escapeHtml(o.customer)}</td>
        <td>${escapeHtml(o.sku)}</td>
        <td class="num">${fmtRmb(o.revenue)}</td>
        <td class="num">${fmtRmb(o.cost)}</td>
        <td class="num ${o.trueProfit < 0 ? "cell-danger" : "cell-warn"}">${fmtRmb(o.trueProfit)}</td>
        <td class="num ${o.marginRatio < 0 ? "cell-danger" : "cell-warn"}">${fmtPct(o.marginRatio)}</td>
        <td class="num ${o.hasFormulaMismatch ? "cell-danger" : "cell-muted"}">${o.hasFormulaMismatch ? `虚高 ${fmtRmb(o.profitDiff)}` : "一致"}</td>
        <td class="cell-muted">${escapeHtml(o.note || "-")}</td>
      </tr>`
      )
      .join("");
  }

  function renderOverduePanel(m) {
    const bucket = state.overdueBucket;
    const filteredOrders =
      bucket === "all" ? m.overdueOrders : m.overdueOrders.filter((o) => o.bucket === bucket);
    const filteredSum = filteredOrders.reduce((acc, o) => acc + o.unpaidAmount, 0);

    document.getElementById("overdueToolbarSummary").textContent =
      `当前档位 ${filteredOrders.length} 笔 · 压款合计 ${fmtRmb(filteredSum)}`;

    const custAggMap = new Map();
    for (const o of filteredOrders) {
      if (!custAggMap.has(o.customer)) {
        custAggMap.set(o.customer, { customer: o.customer, count: 0, maxDays: 0, amount: 0 });
      }
      const c = custAggMap.get(o.customer);
      c.count++;
      c.maxDays = Math.max(c.maxDays, o.overdueDays);
      c.amount += o.unpaidAmount;
    }
    const custAgg = Array.from(custAggMap.values()).sort((a, b) => b.amount - a.amount);

    const custBody = document.getElementById("overdueCustomerBody");
    if (!custAgg.length) {
      custBody.innerHTML = '<tr><td colspan="6" class="empty-cell">该账龄档位暂无超期客户</td></tr>';
    } else {
      custBody.innerHTML = custAgg
        .map((c) => {
          const share = m.overdueTotal > 0 ? (c.amount / m.overdueTotal) * 100 : 0;
          const action =
            c.maxDays > 90 ? "法务函 + 停发货" : c.maxDays > 60 ? "老板亲自致电核期" : c.maxDays > 30 ? "财务对账停赊销" : "温和跟进排款";
          return `<tr>
            <td>${escapeHtml(c.customer)}</td>
            <td class="num">${c.count}</td>
            <td class="num ${c.maxDays > 60 ? "cell-danger" : "cell-warn"}">${c.maxDays} 天</td>
            <td class="num ${c.maxDays > 60 ? "cell-danger" : "cell-warn"}">${fmtRmb(c.amount)}</td>
            <td class="num cell-muted">${share.toFixed(1)}%</td>
            <td>${action}</td>
          </tr>`;
        })
        .join("");
    }

    const orderBody = document.getElementById("overdueOrderBody");
    if (!filteredOrders.length) {
      orderBody.innerHTML = '<tr><td colspan="6" class="empty-cell">该账龄档位暂无超期单据</td></tr>';
    } else {
      orderBody.innerHTML = filteredOrders
        .slice(0, 60)
        .map(
          (o) => `<tr>
          <td>${escapeHtml(o.orderId)}</td>
          <td>${escapeHtml(o.customer)}</td>
          <td class="cell-muted">${o.dueStr}</td>
          <td class="num ${o.overdueDays > 60 ? "cell-danger" : "cell-warn"}">${o.overdueDays} 天</td>
          <td class="num">${fmtRmb(o.unpaidAmount)}</td>
          <td class="status-cell is-warn">${escapeHtml(o.paymentStatus)}${o.isPartial ? "(70%)" : ""}</td>
        </tr>`
        )
        .join("");
    }
  }

  function renderDeadstockPanel(m) {
    document.getElementById("stockThresholdVal").textContent = `${state.stockThresholdDays} 天`;
    document.getElementById("stockToolbarSummary").textContent =
      `超 ${state.stockThresholdDays} 天呆滞 SKU 共 ${m.deadSkus.length} 个 · 占压资金 ${fmtRmb(m.deadCapital)}`;

    const body = document.getElementById("deadstockTableBody");
    if (!m.deadSkus.length) {
      body.innerHTML = '<tr><td colspan="7" class="empty-cell">当前门槛下无呆滞库存 SKU</td></tr>';
      return;
    }
    const maxDays = Math.max(180, ...m.deadSkus.map((s) => s.stockDays));
    body.innerHTML = m.deadSkus
      .map((s) => {
        const pct = Math.min(100, Math.round((s.stockDays / maxDays) * 100));
        const advice =
          s.stockDays > 180 ? "立即五至六折清仓回现" : s.stockDays > 120 ? "捆绑王牌品组合出清" : "暂停补货并折价促销";
        return `<tr>
          <td>${escapeHtml(s.sku)}</td>
          <td class="cell-muted">${escapeHtml(s.category)}</td>
          <td class="num">
            <span class="mini-bar"><i class="${s.stockDays > 150 ? "is-critical" : ""}" style="width:${pct}%"></i></span>
            <span class="${s.stockDays > 150 ? "cell-danger" : "cell-warn"}">${s.stockDays} 天</span>
          </td>
          <td class="num cell-warn">${fmtRmb(s.inventoryValue)}</td>
          <td class="num">${s.orders}</td>
          <td class="num ${s.marginRatio < 0.12 ? "cell-danger" : "cell-muted"}">${fmtPct(s.marginRatio)}</td>
          <td>${advice}</td>
        </tr>`;
      })
      .join("");
  }

  function renderAcesPanel(m) {
    document.getElementById("aceCustomerBody").innerHTML = m.aceCustomers
      .slice(0, 12)
      .map(
        (c) => `<tr>
        <td>${escapeHtml(c.customer)}</td>
        <td class="num">${c.orders}</td>
        <td class="num">${fmtRmb(c.rev)}</td>
        <td class="num cell-ok">${fmtRmb(c.profit)}</td>
        <td class="num cell-ok">${fmtPct(c.marginRatio)}</td>
        <td class="num ${c.overdueAmount > 0 ? "cell-warn" : "cell-muted"}">${fmtRmb(c.overdueAmount)}</td>
        <td>${c.marginRatio >= 0.34 ? "年度锁价扩单 · 优先排产" : "稳定复购 · 搭售高毛利件"}</td>
      </tr>`
      )
      .join("");

    document.getElementById("aceCategoryBody").innerHTML = m.aceCategories
      .map(
        (c) => `<tr>
        <td>${escapeHtml(c.category)}</td>
        <td class="num">${c.orders}</td>
        <td class="num">${fmtRmb(c.rev)}</td>
        <td class="num ${c.marginRatio >= 0.25 ? "cell-ok" : "cell-muted"}">${fmtRmb(c.profit)}</td>
        <td class="num ${c.marginRatio >= 0.25 ? "cell-ok" : c.marginRatio < 0.12 ? "cell-danger" : "cell-muted"}">${fmtPct(c.marginRatio)}</td>
        <td>${c.marginRatio >= 0.3 ? "主推盈利引擎" : c.marginRatio >= 0.2 ? "常规现金牛" : "收缩低效产能"}</td>
      </tr>`
      )
      .join("");
  }

  function renderLedgerPanel(m) {
    const kw = state.ledgerSearch.trim().toLowerCase();
    const cut = state.marginThresholdPct / 100;
    let list = m.enrichedOrders.filter((o) => {
      if (state.ledgerStatus === "loss" && o.marginRatio >= 0) return false;
      if (state.ledgerStatus === "low" && o.marginRatio >= cut) return false;
      if (state.ledgerStatus === "overdue" && !(o.overdueDays > 0 && o.unpaidAmount > 0)) return false;
      if (state.ledgerStatus === "mismatch" && !o.hasFormulaMismatch) return false;
      if (kw) {
        const hay = `${o.orderId} ${o.customer} ${o.category} ${o.sku} ${o.note}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (state.ledgerPage > totalPages) state.ledgerPage = totalPages;
    const start = (state.ledgerPage - 1) * PAGE_SIZE;
    const slice = list.slice(start, start + PAGE_SIZE);

    document.getElementById("pageInfo").textContent = `${state.ledgerPage} / ${totalPages}（共 ${list.length} 条）`;
    document.getElementById("pagePrevBtn").disabled = state.ledgerPage <= 1;
    document.getElementById("pageNextBtn").disabled = state.ledgerPage >= totalPages;

    const body = document.getElementById("ledgerTableBody");
    if (!slice.length) {
      body.innerHTML = '<tr><td colspan="10" class="empty-cell">没有匹配筛选条件的订单</td></tr>';
      return;
    }
    body.innerHTML = slice
      .map(
        (o) => `<tr>
        <td>${escapeHtml(o.orderId)}</td>
        <td>${escapeHtml(o.customer)}</td>
        <td>${escapeHtml(o.sku)}</td>
        <td class="cell-muted">${o.orderDateStr}</td>
        <td class="num">${fmtRmb(o.revenue)}</td>
        <td class="num ${o.trueProfit < 0 ? "cell-danger" : ""}">${fmtRmb(o.trueProfit)}</td>
        <td class="num ${o.marginRatio < 0 ? "cell-danger" : o.marginRatio < cut ? "cell-warn" : o.marginRatio >= 0.3 ? "cell-ok" : ""}">${fmtPct(o.marginRatio)}</td>
        <td class="status-cell ${o.isPaid ? "is-ok" : o.overdueDays > 0 ? "is-loss" : "is-warn"}">${escapeHtml(o.paymentStatus)}</td>
        <td class="num ${o.overdueDays > 60 ? "cell-danger" : o.overdueDays > 0 ? "cell-warn" : "cell-muted"}">${o.overdueDays > 0 ? `${o.overdueDays}天` : "-"}</td>
        <td class="num ${o.stockDays > state.stockThresholdDays ? "cell-warn" : "cell-muted"}">${o.stockDays}天</td>
      </tr>`
      )
      .join("");
  }

  function renderDeadmanPreview(m) {
    const gt90 = m.aging["90+"];
    document.getElementById("webhookPreviewText").textContent =
      `[飞书日报预告] 昨日完成 ${m.rowCount} 笔账本巡检：检出负毛利亏本单 ${m.negativeOrders.length} 笔（亏 ${fmtRmb(Math.abs(m.negativeLoss))}），超期 >90 天高危单据 ${gt90.count} 笔（压款 ${fmtRmb(gt90.amount)}），呆滞 SKU ${m.deadSkus.length} 个（占资 ${fmtRmb(m.deadCapital)}）。`;
  }

  // ==================== 中式 A4 商务经营诊断报告 ====================
  function renderA4Report(m) {
    const overdueTop = (() => {
      const mp = new Map();
      for (const o of m.overdueOrders) {
        if (!mp.has(o.customer)) mp.set(o.customer, { customer: o.customer, count: 0, maxDays: 0, amount: 0 });
        const c = mp.get(o.customer);
        c.count++;
        c.maxDays = Math.max(c.maxDays, o.overdueDays);
        c.amount += o.unpaidAmount;
      }
      return Array.from(mp.values()).sort((a, b) => b.amount - a.amount).slice(0, 5);
    })();

    const html = `
      <header class="a4-header">
        <div class="a4-title-block">
          <h1>企业经营异常诊断报告</h1>
          <p>精密造物室 · Obsidian Atelier 离线经营审计专报（数据仅在本地核算，零外泄）</p>
        </div>
        <svg class="a4-seal" viewBox="0 0 80 80" aria-hidden="true">
          <rect x="6" y="6" width="68" height="68" fill="none" stroke="#A63429" stroke-width="3" />
          <rect x="12" y="12" width="56" height="56" fill="none" stroke="#A63429" stroke-width="1" />
          <text x="40" y="36" text-anchor="middle" font-family="Songti SC, serif" font-size="18" font-weight="700" fill="#A63429">精密</text>
          <text x="40" y="58" text-anchor="middle" font-family="Songti SC, serif" font-size="18" font-weight="700" fill="#A63429">诊印</text>
        </svg>
      </header>

      <div class="a4-meta-row">
        <div><span>核算数据源</span><strong>${escapeHtml(state.sourceName)}</strong></div>
        <div><span>核算基准日</span><strong>${state.auditDateStr}</strong></div>
        <div><span>订单总笔数</span><strong>${m.rowCount} 笔（${m.skus.length} SKU）</strong></div>
        <div><span>综合净毛利率</span><strong>${fmtPct(m.netMarginRatio)}</strong></div>
      </div>

      <div class="a4-summary-box">
        <div>
          <h2>待止血与可盘活现金流敞口总计</h2>
          <p>${escapeHtml(toChineseUpperRmb(m.exposureTotal))}</p>
        </div>
        <div class="a4-summary-num">
          <strong>${fmtRmb(m.exposureTotal)}</strong>
          <span>含负毛利亏额 + 超期应收 + 呆滞库存占资</span>
        </div>
      </div>

      <section class="a4-section">
        <h3>一、四大经营漏财核心指标总览</h3>
        <table class="a4-table">
          <thead>
            <tr>
              <th>诊断维度</th>
              <th>触发口径</th>
              <th class="num">异常数量</th>
              <th class="num">涉及金额</th>
              <th>优先级别</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>负毛利亏本单</td>
              <td>真实毛利（营收减成本）小于 0%</td>
              <td class="num">${m.negativeOrders.length} 笔</td>
              <td class="num a4-danger">${fmtRmb(m.negativeLoss)}</td>
              <td class="a4-danger">立刻止血改价</td>
            </tr>
            <tr>
              <td>超低毛利预警单</td>
              <td>真实毛利率低于 ${state.marginThresholdPct}%（含亏本单）</td>
              <td class="num">${m.lowOrders.length} 笔</td>
              <td class="num">${fmtRmb(m.lowOrders.reduce((a, b) => a + b.revenue, 0))}（订单额）</td>
              <td>复核返点运费</td>
            </tr>
            <tr>
              <td>超期应收账款</td>
              <td>下单日加账期早于 ${state.auditDateStr}</td>
              <td class="num">${m.overdueOrders.length} 笔</td>
              <td class="num a4-danger">${fmtRmb(m.overdueTotal)}</td>
              <td class="a4-danger">本周启动催收</td>
            </tr>
            <tr>
              <td>呆滞库存压资</td>
              <td>库龄超 ${state.stockThresholdDays} 天（按 SKU 独立去重）</td>
              <td class="num">${m.deadSkus.length} 个 SKU</td>
              <td class="num">${fmtRmb(m.deadCapital)}</td>
              <td>停采并清仓回现</td>
            </tr>
            <tr>
              <td>原表毛利公式偏差</td>
              <td>原表填列毛利与实算偏差超 ¥1</td>
              <td class="num">${m.mismatchOrders.length} 笔</td>
              <td class="num a4-danger">${fmtRmb(m.mismatchOrders.reduce((a, b) => a + b.profitDiff, 0))}</td>
              <td>财务逐笔重核</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="a4-section">
        <h3>二、超期应收压款重点客户榜（前 5 名）</h3>
        <table class="a4-table">
          <thead>
            <tr>
              <th>客户名称</th>
              <th class="num">超期笔数</th>
              <th class="num">最长超期</th>
              <th class="num">压款金额</th>
              <th>建议风控动作</th>
            </tr>
          </thead>
          <tbody>
            ${overdueTop
              .map(
                (c) => `<tr>
                <td>${escapeHtml(c.customer)}</td>
                <td class="num">${c.count}</td>
                <td class="num ${c.maxDays > 60 ? "a4-danger" : ""}">${c.maxDays} 天</td>
                <td class="num a4-danger">${fmtRmb(c.amount)}</td>
                <td>${c.maxDays > 90 ? "法务催函并冻结发货" : c.maxDays > 60 ? "高层直接对接回款计划" : "停赊销并逐周核销"}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </section>

      <section class="a4-section">
        <h3>三、呆滞库存资金占用优先出清榜（前 5 名）</h3>
        <table class="a4-table">
          <thead>
            <tr>
              <th>SKU 编码与规格</th>
              <th>品类</th>
              <th class="num">库龄</th>
              <th class="num">占用资金</th>
              <th>平均毛利率</th>
            </tr>
          </thead>
          <tbody>
            ${m.deadSkus
              .slice(0, 5)
              .map(
                (s) => `<tr>
                <td>${escapeHtml(s.sku)}</td>
                <td>${escapeHtml(s.category)}</td>
                <td class="num a4-danger">${s.stockDays} 天</td>
                <td class="num">${fmtRmb(s.inventoryValue)}</td>
                <td class="num">${fmtPct(s.marginRatio)}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </section>

      <section class="a4-section">
        <h3>四、隐藏王牌高利润客户（前 4 名）与 30 天现金回流建议</h3>
        <table class="a4-table">
          <thead>
            <tr>
              <th>客户名称</th>
              <th class="num">核定营收</th>
              <th class="num">贡献毛利</th>
              <th class="num">净毛利率</th>
              <th>定位</th>
            </tr>
          </thead>
          <tbody>
            ${m.aceCustomers
              .slice(0, 4)
              .map(
                (c) => `<tr>
                <td>${escapeHtml(c.customer)}</td>
                <td class="num">${fmtRmb(c.rev)}</td>
                <td class="num a4-ok">${fmtRmb(c.profit)}</td>
                <td class="num a4-ok">${fmtPct(c.marginRatio)}</td>
                <td class="a4-ok">核心盈利护城河</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
        <div class="a4-action-grid">
          <div class="a4-action-col">
            <strong>第 1 周：止血锁价</strong>
            <p>立即冻结负毛利 SKU 自动报价，补算运费、返点与模具摊销成本，重点修正 ${m.mismatchOrders.length} 笔公式偏差。</p>
          </div>
          <div class="a4-action-col">
            <strong>第 2-3 周：回笼压款</strong>
            <p>针对超 60 天高危客户实施“先结旧欠再出新货”，预计可率先释放约 35% 至 55% 超期资金。</p>
          </div>
          <div class="a4-action-col">
            <strong>第 4 周：盘活老货与护航</strong>
            <p>把库龄 >120 天老货折价或搭售王牌品类清仓；接入 28MB 守夜人每日飞书推送异常，防止漏洞复发。</p>
          </div>
        </div>
      </section>

      <footer class="a4-footer">
        <span>精密造物室 · Obsidian Atelier 自动化经营诊断引擎</span>
        <span>附注：支持随单接入 28MB agent-deadman-watch 守夜人（每月 1 号自动生成健康证明）</span>
      </footer>
    `;

    document.getElementById("a4Sheet").innerHTML = html;
    document.getElementById("reportPreviewMount").innerHTML = `<article class="a4-sheet">${html}</article>`;
  }

  // ==================== 交互控制 ====================
  function showToast(msg) {
    const el = document.getElementById("toastBanner");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => {
      el.hidden = true;
    }, 2600);
  }

  function syncRadioGroup(groupId, attr, val) {
    const group = document.getElementById(groupId);
    if (!group) return;
    group.querySelectorAll("button").forEach((btn) => {
      btn.setAttribute("aria-checked", btn.getAttribute(`data-${attr}`) === val ? "true" : "false");
    });
  }

  function positionTabIndicator() {
    const rail = document.getElementById("tabRail");
    const activeBtn = rail?.querySelector('button[aria-selected="true"]');
    const ind = document.getElementById("tabIndicator");
    if (!activeBtn || !ind) return;
    ind.style.width = `${activeBtn.offsetWidth}px`;
    ind.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
  }

  function switchTab(tabKey) {
    state.activeTab = tabKey;
    document.querySelectorAll("#tabRail button").forEach((btn) => {
      btn.setAttribute("aria-selected", btn.getAttribute("data-tab") === tabKey ? "true" : "false");
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.hidden = panel.id !== `panel-${tabKey}`;
    });
    positionTabIndicator();
    if (tabKey !== "overview") {
      document.getElementById("analysisStage").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function setTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    document.getElementById("metaThemeColor").setAttribute("content", theme === "xuan" ? "#F3EFE6" : "#0A0B0E");
    document.querySelectorAll("[data-theme-choice]").forEach((btn) => {
      btn.setAttribute("aria-checked", btn.getAttribute("data-theme-choice") === theme ? "true" : "false");
    });
  }

  function handleFileObject(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const { text, encoding } = decodeBufferSmart(reader.result);
        parseBossCsvText(text, file.name, encoding);
        showToast(`已完成本地核算：${file.name}（${state.orders.length} 笔，${encoding}）`);
      } catch (err) {
        showToast(`解析失败：${err.message}`);
      }
    };
    reader.onerror = () => showToast("读取文件失败，请确认文件为可读取的 .csv/.tsv 文本。");
    reader.readAsArrayBuffer(file);
  }

  async function loadSampleCsv() {
    try {
      const resp = await fetch("./sample_boss_orders_252.csv", { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const buf = await resp.arrayBuffer();
      const { text, encoding } = decodeBufferSmart(buf);
      parseBossCsvText(text, "sample_boss_orders_252.csv", encoding);
    } catch {
      if (EMBEDDED_SAMPLE_CSV) {
        parseBossCsvText(EMBEDDED_SAMPLE_CSV, "sample_boss_orders_252.csv (离线内置)", "UTF-8");
      } else {
        showToast("未能载入默认样本文件，请直接拖入任意 CSV。");
      }
    }
  }

  function downloadCurrentCsv() {
    const headers = ["订单编号", "客户名称", "产品品类", "SKU规格", "数量", "销售金额(元)", "采购及制造总成本(元)", "原表毛利(元)", "下单日期", "回款状态", "账期(天)", "库存天数", "库存占用金额(元)", "备注"];
    const escCsv = (v) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      headers.join(","),
      ...state.orders.map((o) =>
        [
          o.orderId, o.customer, o.category, o.sku, o.qty,
          o.revenue.toFixed(2), o.cost.toFixed(2),
          o.reportedProfit !== null ? o.reportedProfit.toFixed(2) : o.trueProfit.toFixed(2),
          o.orderDateStr, o.paymentStatus, o.paymentTerms, o.stockDays, o.inventoryValue.toFixed(2), o.note,
        ].map(escCsv).join(",")
      ),
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `精密诊断导出-${state.auditDateStr}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("已导出当前标准化 CSV 文件");
  }

  // ==================== 事件绑定 ====================
  function bindEvents() {
    // 主题切换
    document.querySelectorAll("[data-theme-choice]").forEach((btn) => {
      btn.addEventListener("click", () => setTheme(btn.getAttribute("data-theme-choice")));
    });

    // 选项卡切换
    document.querySelectorAll("#tabRail button").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.getAttribute("data-tab")));
    });
    document.querySelectorAll("[data-jump-tab]").forEach((el) => {
      el.addEventListener("click", (e) => {
        if (el.tagName === "A") e.preventDefault();
        switchTab(el.getAttribute("data-jump-tab"));
      });
    });
    window.addEventListener("resize", positionTabIndicator);

    // 文件选择与拖拽
    const fileInput = document.getElementById("csvFileInput");
    fileInput.addEventListener("change", () => {
      if (fileInput.files && fileInput.files[0]) handleFileObject(fileInput.files[0]);
      fileInput.value = "";
    });

    const dropZone = document.getElementById("dropZone");
    const dropOverlay = document.getElementById("dropOverlay");
    let dragCounter = 0;

    window.addEventListener("dragenter", (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes("Files")) return;
      e.preventDefault();
      dragCounter++;
      dropOverlay.classList.add("is-visible");
      dropZone.classList.add("is-dragover");
    });
    window.addEventListener("dragover", (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes("Files")) return;
      e.preventDefault();
    });
    window.addEventListener("dragleave", () => {
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) {
        dropOverlay.classList.remove("is-visible");
        dropZone.classList.remove("is-dragover");
      }
    });
    window.addEventListener("drop", (e) => {
      e.preventDefault();
      dragCounter = 0;
      dropOverlay.classList.remove("is-visible");
      dropZone.classList.remove("is-dragover");
      const file = e.dataTransfer?.files?.[0];
      if (file) handleFileObject(file);
    });

    // 工具栏控制
    document.getElementById("auditDateInput").addEventListener("change", (e) => {
      if (e.target.value) {
        state.auditDateStr = e.target.value;
        recomputeAndRender(false);
      }
    });
    document.getElementById("loadSampleBtn").addEventListener("click", () => {
      loadSampleCsv().then(() => showToast("已重新载入 252 条佛山供应链样本表"));
    });
    document.getElementById("downloadSampleBtn").addEventListener("click", downloadCurrentCsv);

    const mappingBtn = document.getElementById("toggleMappingBtn");
    const mappingPanel = document.getElementById("mappingPanel");
    mappingBtn.addEventListener("click", () => {
      const open = mappingPanel.hidden;
      mappingPanel.hidden = !open;
      mappingBtn.setAttribute("aria-expanded", String(open));
      mappingBtn.textContent = open ? "收起列头匹配" : "查看列头匹配";
    });

    // 毛利滑块与筛选
    document.getElementById("marginThresholdRange").addEventListener("input", (e) => {
      state.marginThresholdPct = Number(e.target.value);
      recomputeAndRender(false);
    });
    document.querySelectorAll("#marginFilterGroup button").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.marginFilter = btn.getAttribute("data-margin-filter");
        syncRadioGroup("marginFilterGroup", "margin-filter", state.marginFilter);
        renderMarginPanel(state.metrics);
      });
    });

    // 超期档位与一键复制催收摘要
    document.querySelectorAll("#overdueBucketGroup button").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.overdueBucket = btn.getAttribute("data-bucket");
        syncRadioGroup("overdueBucketGroup", "bucket", state.overdueBucket);
        renderOverduePanel(state.metrics);
      });
    });
    document.getElementById("copyCollectionBtn").addEventListener("click", async () => {
      const m = state.metrics;
      if (!m) return;
      const lines = m.dragCustomers
        .filter((c) => c.overdueAmount > 0)
        .slice(0, 8)
        .map((c, i) => `${i + 1}. ${c.customer} | 超期压款 ${fmtRmb(c.overdueAmount)} | 最长 ${c.maxOverdueDays} 天`);
      const text = `【超期应收优先催收清单 · 基准日 ${state.auditDateStr}】\n合计压款：${fmtRmb(m.overdueTotal)}\n` + lines.join("\n");
      try {
        await navigator.clipboard.writeText(text);
        showToast("已复制催收优先级清单到剪贴板");
      } catch {
        showToast("当前环境不支持自动剪贴板，请直接生成 A4 报告查看");
      }
    });

    // 呆滞库存滑块
    document.getElementById("stockThresholdRange").addEventListener("input", (e) => {
      state.stockThresholdDays = Number(e.target.value);
      recomputeAndRender(false);
    });

    // 台账搜索筛选翻页
    document.getElementById("ledgerSearchInput").addEventListener("input", (e) => {
      state.ledgerSearch = e.target.value;
      state.ledgerPage = 1;
      renderLedgerPanel(state.metrics);
    });
    document.getElementById("ledgerStatusFilter").addEventListener("change", (e) => {
      state.ledgerStatus = e.target.value;
      state.ledgerPage = 1;
      renderLedgerPanel(state.metrics);
    });
    document.getElementById("pagePrevBtn").addEventListener("click", () => {
      state.ledgerPage = Math.max(1, state.ledgerPage - 1);
      renderLedgerPanel(state.metrics);
    });
    document.getElementById("pageNextBtn").addEventListener("click", () => {
      state.ledgerPage += 1;
      renderLedgerPanel(state.metrics);
    });

    // 守夜人胶囊弹窗
    const deadmanBtn = document.getElementById("deadmanBtn");
    const deadmanPop = document.getElementById("deadmanPopover");
    const closeDeadman = () => {
      deadmanPop.hidden = true;
      deadmanBtn.setAttribute("aria-expanded", "false");
    };
    deadmanBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = deadmanPop.hidden;
      deadmanPop.hidden = !willOpen;
      deadmanBtn.setAttribute("aria-expanded", String(willOpen));
    });
    document.getElementById("deadmanCloseBtn").addEventListener("click", closeDeadman);
    document.addEventListener("click", (e) => {
      if (!deadmanPop.hidden && !deadmanPop.contains(e.target) && e.target !== deadmanBtn) {
        closeDeadman();
      }
    });

    // A4 报告弹窗与打印
    const reportModal = document.getElementById("reportModal");
    const openReport = () => {
      renderA4Report(state.metrics);
      reportModal.hidden = false;
    };
    const closeReport = () => {
      reportModal.hidden = true;
    };
    document.getElementById("openReportBtn").addEventListener("click", openReport);
    document.getElementById("closeReportBtn").addEventListener("click", closeReport);
    document.getElementById("reportBackdrop").addEventListener("click", closeReport);
    document.getElementById("printNowBtn").addEventListener("click", () => {
      window.print();
    });

    // 键盘 Esc 关闭浮层
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!reportModal.hidden) closeReport();
        if (!deadmanPop.hidden) closeDeadman();
      }
    });
  }

  // 暴露只读调试句柄，便于自动化验收精确断言
  window.__COCKPIT_STATE__ = () => ({
    sourceName: state.sourceName,
    encoding: state.encoding,
    rowCount: state.orders.length,
    auditDateStr: state.auditDateStr,
    metrics: state.metrics
      ? {
          totalRev: state.metrics.totalRev,
          totalCost: state.metrics.totalCost,
          totalProfit: state.metrics.totalProfit,
          netMarginPct: Math.round(state.metrics.netMarginRatio * 10000) / 100,
          negativeCount: state.metrics.negativeOrders.length,
          negativeLoss: state.metrics.negativeLoss,
          lowCount: state.metrics.lowOrders.length,
          mismatchCount: state.metrics.mismatchOrders.length,
          overdueCount: state.metrics.overdueOrders.length,
          overdueTotal: state.metrics.overdueTotal,
          overdueBuckets: {
            "1-30": state.metrics.aging["1-30"].count,
            "31-60": state.metrics.aging["31-60"].count,
            "61-90": state.metrics.aging["61-90"].count,
            "90+": state.metrics.aging["90+"].count,
          },
          deadSkuCount: state.metrics.deadSkus.length,
          deadCapital: state.metrics.deadCapital,
          exposureTotal: state.metrics.exposureTotal,
          skuCount: state.metrics.skus.length,
        }
      : null,
  });

  // 离线兜底样本占位（由构建注入与 sample_boss_orders_252.csv 逐字节一致）
  const EMBEDDED_SAMPLE_CSV = "订单编号, 客户名称 ,产品品类,SKU规格,数量,销售金额(元),采购及制造总成本(元),原表毛利(元),下单日期,回款状态,账期(天),库存天数,库存占用金额(元),备注\nFS26-1103-001,佛山禅城恒丰不锈钢,热镀锌膨胀螺栓,FS-BT07-02 M16化学锚栓套装·过季批次,748,\"￥13,159.75\",14420.73,\"-1,260.98\",2026/11/03,已付,30,129,\"¥64,700.00\",拼柜低价保客户赔本接单\nFS26-0925-002,义乌福田恒盛进出口,硅胶密封与阻尼,FS-SL08-02 气压支撑杆·120N缓冲,781,24325.68,\"25,908.32\",\"¥-1,582.64\",2026.09.25,已回款,30,63,\"￥27,100\",拼柜低价保客户赔本接单\nFS26-1008-003,天津滨海盛泰工程配套,锌合金门锁执手,FS-LK03-02 哑黑极简分体锁·磁吸锁体,456,\"35,990.49\",\"¥42,289.28\",\"￥4,620.23\",2026-10-08,已付,60,118,76200.00,拼柜低价保客户赔本接单；待财务复核成本\nFS26-1003-004,天津滨海盛泰工程配套,重型隐形导轨,FS-DR02-02 骑马抽同步导轨·500mm,673,\"¥52,422.32\",\"￥57,340.84\",-4918.52,2026/10/03,未回款,60,54,\"47,900.00\",返点折让重复扣减\nFS26-0926-005,佛山南海精铸五金有限公司,硅胶密封与阻尼,FS-SL08-01 耐高温氟胶密封圈·定制,669,\"￥10,255.01\",10881.99,-626.98,2026.09.26,已回款,45,31,\"¥14,800.00\",黄铜涨价未同步改报价单\nFS26-1117-006,佛山南海精铸五金有限公司,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,65,24949.99,\"26,950.02\",\"¥-2,000.03\",2026-11-17,已回款,45,27,\"￥63,200\",返点折让重复扣减\nFS26-1213-007,越南胡志明安达贸易,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,505,\"26,643.33\",\"¥31,380.59\",\"￥-4,737.26\",2026/12/13,已付,45,24,31800.00,表面氧化返工补发\nFS26-0702-008,宁波北仑海达五金商行,304不锈钢铰链,FS-H304-01 304阻尼液压铰链·110°,475,\"¥10,805.55\",\"￥11,243.61\",-438.06,2026.07.02,已回款,30,32,\"18,600.00\",拼柜低价保客户赔本接单\nFS26-0624-009, 中山古镇亮锋灯饰配件 ,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,67,\"￥28,017.51\",29866.76,\"-1,849.25\",2026-06-24,已回款,45,27,\"¥63,200.00\",模具摊销漏算进出厂成本\nFS26-0908-010,宁波北仑海达五金商行,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,133,15704.96,\"17,765.78\",\"¥-2,060.82\",2026/09/08,已付,30,19,\"￥42,800\",急单顺丰空运倒贴运费\nFS26-0912-011,苏州工业园恒新机电,法兰高压球阀,FS-VF05-03 铸铁老型号闸阀·DN80,143,\"22,462.07\",\"¥25,062.05\",\"￥-2,599.98\",2026.09.12,已回款,45,246,106300.00,黄铜涨价未同步改报价单\nFS26-0816-012,长沙雨花联发家居城,外贸定制拉手,FS-EX06-03 电镀玫瑰金老款拉手·库存,284,\"¥7,991.33\",\"￥9,402.85\",-1411.52,2026-08-16,待回款,30,154,\"58,900.00\",急单顺丰空运倒贴运费\nFS26-0716-013,佛山南海精铸五金有限公司  ,304不锈钢铰链,FS-H304-01 304阻尼液压铰链·110°,234,\"￥5,326.81\",6322.99,-996.18,2026/07/16,已回款,45,32,\"¥18,600.00\",急单顺丰空运倒贴运费\nFS26-1109-014,东莞长安精密模具行,黄铜温控阀芯,FS-BV01-03 老款欧标角阀·G1/2非标,879,30607.08,\"36,181.72\",\"¥2,210.84\",2026.11.09,待回款,60,142,\"￥68,500\",返点折让重复扣减；待财务复核成本\nFS26-1205-015,东莞厚街耀鑫五金,法兰高压球阀,FS-VF05-02 锻钢高温高压球阀·PN63,63,\"32,675.96\",\"¥38,251.47\",\"￥-5,575.51\",2026-12-05,待回款,45,39,71000.00,黄铜涨价未同步改报价单\nFS26-0916-016,广州花都博雅建材,热镀锌膨胀螺栓,FS-BT07-01 M12×120国标重型锚栓,693,\"¥4,887.94\",\"￥5,722.74\",-834.80,2026/09/16,已回款,30,48,\"22,400.00\",返点折让重复扣减\nFS26-0922-017,广州花都博雅建材,法兰高压球阀,FS-VF05-03 铸铁老型号闸阀·DN80,84,\"￥13,231.16\",14117.90,-886.74,2026.09.22,已结清,30,246,\"¥106,300.00\",表面氧化返工补发\nFS26-1106-018, 郑州管城万达建材批发 ,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,41,12376.42,\"11,127.24\",\"¥1,249.18\",2026-11-06,未回款,60,41,\"￥51,200\",含票含运压缩毛利\nFS26-1008-019,苏州工业园恒新机电,重型隐形导轨,FS-DR02-01 三节缓冲隐藏轨·450mm,786,\"46,785.26\",\"¥44,831.79\",\"￥1,953.47\",2026/10/08,已回款,45,35,34000.00,老客压价保份额\nFS26-1111-020,越南胡志明安达贸易,铝合金幕墙角码,FS-AL04-01 6063-T5加强角码·定制孔位,208,\"¥6,386.02\",\"￥6,072.14\",313.88,2026.11.11,已付,45,22,\"19,500.00\",招标最低价锁定\nFS26-1118-021,义乌福田恒盛进出口,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,157,\"￥66,161.70\",61792.14,\"4,369.56\",2026-11-18,已结清,30,27,\"¥63,200.00\",汇率波动汇兑损耗\nFS26-0908-022,苏州工业园恒新机电,铝合金幕墙角码,FS-AL04-01 6063-T5加强角码·定制孔位,492,15161.38,\"13,585.15\",\"¥1,576.23\",2026/09/08,已回款,45,22,\"￥19,500\",汇率波动汇兑损耗\nFS26-0725-023,长沙雨花联发家居城,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,424,\"27,372.42\",\"¥25,792.59\",\"￥1,579.83\",2026.07.25,已回款,30,24,31800.00,招标最低价锁定\nFS26-0819-024,天津滨海盛泰工程配套,锌合金门锁执手,FS-LK03-02 哑黑极简分体锁·磁吸锁体,324,\"¥27,004.51\",\"￥24,399.60\",2604.91,2026-08-19,已结清,60,118,\"76,200.00\",老客压价保份额\nFS26-0713-025,西安未央宏图门窗厂,铝合金幕墙角码,FS-AL04-01 6063-T5加强角码·定制孔位,450,\"￥13,973.69\",12400.77,\"1,572.92\",2026/07/13,已回款,45,22,\"¥19,500.00\",含票含运压缩毛利\nFS26-1205-026,义乌福田恒盛进出口  ,铝合金幕墙角码,FS-AL04-01 6063-T5加强角码·定制孔位,508,15098.39,\"14,295.29\",¥803.10,2026.12.05,未回款,30,22,\"￥19,500\",老客压价保份额\nFS26-0801-027, 越南胡志明安达贸易 ,黄铜温控阀芯,FS-BV01-03 老款欧标角阀·G1/2非标,817,\"32,278.42\",\"¥30,309.78\",\"￥1,968.64\",2026-08-01,已回款,45,142,68500.00,汇率波动汇兑损耗\nFS26-1116-028,天津滨海盛泰工程配套,重型隐形导轨,FS-DR02-01 三节缓冲隐藏轨·450mm,691,\"¥40,880.99\",\"￥37,963.51\",2917.48,2026/11/16,已付,60,35,\"34,000.00\",含票含运压缩毛利\nFS26-0811-029,义乌福田恒盛进出口,法兰高压球阀,FS-VF05-03 铸铁老型号闸阀·DN80,71,\"￥11,834.09\",10656.41,\"1,177.68\",2026.08.11,未回款,30,246,\"¥106,300.00\",汇率波动汇兑损耗\nFS26-1128-030,长沙雨花联发家居城,黄铜温控阀芯,FS-BV01-03 老款欧标角阀·G1/2非标,880,32056.84,\"31,192.97\",¥863.87,2026-11-28,待回款,30,142,\"￥68,500\",老客压价保份额\nFS26-1030-031,天津滨海盛泰工程配套,304不锈钢铰链,FS-H304-01 304阻尼液压铰链·110°,684,\"17,469.08\",\"¥16,743.01\",￥726.07,2026/10/30,未回款,60,32,18600.00,汇率波动汇兑损耗\nFS26-0727-032,佛山南海精铸五金有限公司,法兰高压球阀,FS-VF05-02 锻钢高温高压球阀·PN63,79,\"¥46,910.14\",\"￥42,043.81\",4866.33,2026.07.27,已回款,45,39,\"71,000.00\",老客压价保份额\nFS26-1112-033,东莞厚街耀鑫五金,304不锈钢铰链,FS-H304-01 304阻尼液压铰链·110°,155,\"￥4,223.66\",3845.17,378.49,2026-11-12,未回款,45,32,\"¥18,600.00\",汇率波动汇兑损耗\nFS26-0902-034,东莞长安精密模具行,外贸定制拉手,FS-EX06-03 电镀玫瑰金老款拉手·库存,407,12821.66,\"11,872.51\",¥949.15,2026/09/02,已回款,60,154,\"￥58,900\",招标最低价锁定\nFS26-1206-035,佛山南海精铸五金有限公司,铝合金幕墙角码,FS-AL04-01 6063-T5加强角码·定制孔位,200,\"6,191.15\",\"¥5,748.63\",￥442.52,2026.12.06,已付,45,22,19500.00,含票含运压缩毛利\nFS26-1208-036, 宁波北仑海达五金商行 ,304不锈钢铰链,FS-H304-02 304厚重门合页·4寸拉丝,535,\"¥23,681.95\",\"￥22,100.72\",1581.23,2026-12-08,未回款,30,26,\"21,400.00\",汇率波动汇兑损耗\nFS26-0714-037,东莞长安精密模具行,304不锈钢铰链,FS-H304-03 外贸加厚T型铰链·旧款黑钛,294,\"￥18,948.91\",17311.62,\"1,637.29\",2026/07/14,已回款,60,168,\"¥94,600.00\",汇率波动汇兑损耗\nFS26-0720-038,越南胡志明安达贸易,热镀锌膨胀螺栓,FS-BT07-02 M16化学锚栓套装·过季批次,326,6006.16,\"5,764.11\",¥242.05,2026.07.20,已结清,45,129,\"￥64,700\",汇率波动汇兑损耗\nFS26-1019-039,东莞长安精密模具行  ,重型隐形导轨,FS-DR02-01 三节缓冲隐藏轨·450mm,485,\"28,788.66\",\"¥25,759.11\",\"￥3,029.55\",2026-10-19,已结清,60,35,34000.00,老客压价保份额\nFS26-0903-040,长沙雨花联发家居城,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,72,\"¥28,968.25\",\"￥26,704.72\",2263.53,2026/09/03,部分回款,30,27,\"63,200.00\",招标最低价锁定\nFS26-0717-041,长沙雨花联发家居城,304不锈钢铰链,FS-H304-03 外贸加厚T型铰链·旧款黑钛,313,\"￥20,537.69\",19635.63,902.06,2026.07.17,已付,30,168,\"¥94,600.00\",老客压价保份额\nFS26-1017-042,苏州工业园恒新机电,304不锈钢铰链,FS-H304-03 外贸加厚T型铰链·旧款黑钛,294,19577.47,\"18,920.24\",¥657.23,2026-10-17,已回款,45,168,\"￥94,600\",招标最低价锁定\nFS26-1001-043,郑州管城万达建材批发,锌合金门锁执手,FS-LK03-01 拉丝香槟执手锁·室内静音,421,\"31,965.44\",\"¥23,056.52\",\"￥8,908.92\",2026/10/01,已回款,60,28,29300.00,\nFS26-0810-044,东莞长安精密模具行,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,70,\"¥22,917.49\",\"￥15,365.22\",7552.27,2026.08.10,待回款,60,41,\"51,200.00\",\nFS26-0802-045, 长沙雨花联发家居城 ,法兰高压球阀,FS-VF05-03 铸铁老型号闸阀·DN80,46,\"￥8,640.41\",5962.97,\"2,677.44\",2026-08-02,未回款,30,246,\"¥106,300.00\",\nFS26-1218-046,顺德区联达卫浴配件厂,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,574,40069.75,\"24,633.95\",\"¥15,435.80\",2026/12/18,待回款,30,24,\"￥31,800\",\nFS26-1109-047,义乌福田恒盛进出口,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,61,\"26,600.37\",\"¥16,517.48\",\"￥10,082.89\",2026.11.09,逾期催收中,30,27,63200.00,\nFS26-0701-048,郑州管城万达建材批发,热镀锌膨胀螺栓,FS-BT07-01 M12×120国标重型锚栓,175,\"¥1,469.68\",\"￥1,246.78\",222.90,2026-07-01,已回款,60,48,\"22,400.00\",低价走量含返点\nFS26-1027-049,东莞厚街耀鑫五金,重型隐形导轨,FS-DR02-02 骑马抽同步导轨·500mm,243,\"￥22,494.72\",16769.23,\"5,725.49\",2026/10/27,逾期催收中,45,54,\"¥47,900.00\",海运FOB准点电汇\nFS26-0814-050,深圳前海跨境易通贸易,重型隐形导轨,FS-DR02-01 三节缓冲隐藏轨·450mm,279,17674.08,\"14,399.21\",\"¥3,274.87\",2026.08.14,已回款,45,35,\"￥34,000\",\nFS26-1121-051,东莞厚街耀鑫五金,重型隐形导轨,FS-DR02-02 骑马抽同步导轨·500mm,275,\"27,429.44\",\"¥20,177.40\",\"￥7,252.04\",2026-11-21,待回款,45,54,47900.00,\nFS26-0925-052,顺德区联达卫浴配件厂  ,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,314,\"¥41,473.87\",\"￥25,832.75\",15641.12,2026/09/25,已回款,30,19,\"42,800.00\",\nFS26-0901-053,新加坡海星建筑五金,法兰高压球阀,FS-VF05-02 锻钢高温高压球阀·PN63,106,\"￥75,303.80\",44413.34,\"30,890.46\",2026.09.01,已回款,30,39,\"¥71,000.00\",\nFS26-0825-054, 新加坡海星建筑五金 ,外贸定制拉手,FS-EX06-01 哑金轻奢橱柜拉手·320mm,596,22156.57,\"13,179.25\",\"¥8,977.32\",2026-08-25,已付,30,16,\"￥24,600\",海运FOB准点电汇\nFS26-0724-055,东莞长安精密模具行,锌合金门锁执手,FS-LK03-02 哑黑极简分体锁·磁吸锁体,72,\"6,427.91\",\"¥4,988.62\",\"￥1,439.29\",2026/07/24,已付,60,118,76200.00,压价急单频繁\nFS26-1208-056,佛山禅城恒丰不锈钢,硅胶密封与阻尼,FS-SL08-02 气压支撑杆·120N缓冲,65,\"¥2,748.79\",\"￥2,219.59\",529.20,2026.12.08,待回款,30,63,\"27,100.00\",\nFS26-1012-057,顺德区联达卫浴配件厂,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,198,\"￥27,609.36\",16936.13,\"10,673.23\",2026-10-12,已回款,30,19,\"¥42,800.00\",老客户年度框架·付款极稳\nFS26-0903-058,深圳前海跨境易通贸易,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,95,13833.65,\"10,547.74\",\"¥15,858.37\",2026/09/03,已回款,45,19,\"￥42,800\",待财务复核成本\nFS26-0727-059,德国汉堡NordicFit进口,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,96,\"31,281.30\",\"¥20,984.13\",\"￥10,297.17\",2026.07.27,已回款,45,41,51200.00,\nFS26-0705-060,广州花都博雅建材,硅胶密封与阻尼,FS-SL08-01 耐高温氟胶密封圈·定制,88,\"¥1,785.17\",\"￥1,495.70\",289.47,2026-07-05,未回款,30,31,\"14,800.00\",工程回款拖延\nFS26-1201-061,东莞长安精密模具行,黄铜温控阀芯,FS-BV01-03 老款欧标角阀·G1/2非标,486,\"￥20,530.93\",15569.56,\"4,961.37\",2026/12/01,已回款,60,142,\"¥68,500.00\",\nFS26-1203-062,迪拜杰贝阿里海湾五金,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,48,21109.67,\"12,103.94\",\"¥9,005.73\",2026.12.03,未回款,30,27,\"￥63,200\",阿联酋长期月结·外贸高溢价\nFS26-0826-063, 长沙雨花联发家居城 ,外贸定制拉手,FS-EX06-03 电镀玫瑰金老款拉手·库存,351,\"11,955.78\",\"¥10,142.82\",\"￥1,812.96\",2026-08-26,已结清,30,154,58900.00,对账争议挂账\nFS26-1025-064,东莞长安精密模具行,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,36,\"¥16,869.25\",\"￥12,131.82\",4737.43,2026/10/25,已回款,60,27,\"63,200.00\",\nFS26-0929-065,德国汉堡NordicFit进口  ,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,83,\"￥28,364.10\",16284.70,\"12,079.40\",2026.09.29,已结清,45,41,\"¥51,200.00\",\nFS26-1017-066,宁波北仑海达五金商行,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,18,5594.87,\"4,732.22\",¥862.65,2026-10-17,待回款,30,41,\"￥51,200\",\nFS26-0909-067,越南胡志明安达贸易,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,85,\"37,422.03\",\"¥29,461.90\",\"￥7,960.13\",2026/09/09,已付,45,27,63200.00,边贸信用证\nFS26-0704-068,义乌福田恒盛进出口,外贸定制拉手,FS-EX06-01 哑金轻奢橱柜拉手·320mm,117,\"¥4,838.58\",\"￥3,280.86\",1557.72,2026.07.04,未回款,30,16,\"24,600.00\",\nFS26-0920-069,天津滨海盛泰工程配套,热镀锌膨胀螺栓,FS-BT07-02 M16化学锚栓套装·过季批次,431,\"￥8,620.74\",7121.92,\"1,498.82\",2026-09-20,已结清,60,129,\"¥64,700.00\",\nFS26-1014-070,深圳前海跨境易通贸易,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,116,35662.18,\"20,150.47\",\"¥15,511.71\",2026/10/14,逾期催收中,45,41,\"￥51,200\",\nFS26-1207-071,新加坡海星建筑五金,法兰高压球阀,FS-VF05-02 锻钢高温高压球阀·PN63,36,\"24,531.44\",\"¥15,989.89\",\"￥8,541.55\",2026.12.07,待回款,30,39,71000.00,\nFS26-0925-072, 义乌福田恒盛进出口 ,黄铜温控阀芯,FS-BV01-03 老款欧标角阀·G1/2非标,307,\"¥13,754.74\",\"￥10,229.50\",3525.24,2026-09-25,已结清,30,142,\"68,500.00\",\nFS26-0723-073,德国汉堡NordicFit进口,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,31,\"￥14,847.72\",9439.23,\"5,408.49\",2026/07/23,已付,45,27,\"¥63,200.00\",欧标CE检验免检批次\nFS26-0822-074,郑州管城万达建材批发,重型隐形导轨,FS-DR02-01 三节缓冲隐藏轨·450mm,320,20541.56,\"15,109.71\",\"¥5,431.85\",2026.08.22,待回款,60,35,\"￥34,000\",\nFS26-1119-075,郑州管城万达建材批发,外贸定制拉手,FS-EX06-03 电镀玫瑰金老款拉手·库存,290,\"10,568.67\",\"¥8,939.00\",\"￥1,629.67\",2026-11-19,未回款,60,154,58900.00,低价走量含返点\nFS26-1009-076,天津滨海盛泰工程配套,热镀锌膨胀螺栓,FS-BT07-01 M12×120国标重型锚栓,169,\"¥1,490.06\",\"￥1,231.08\",258.98,2026/10/09,已回款,60,48,\"22,400.00\",\nFS26-1212-077,德国汉堡NordicFit进口,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,336,\"￥44,286.54\",27728.42,\"16,558.12\",2026.12.12,已回款,45,19,\"¥42,800.00\",欧标CE检验免检批次\nFS26-1115-078,德国汉堡NordicFit进口  ,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,87,29198.10,\"22,383.13\",\"¥6,814.97\",2026-11-15,未回款,45,41,\"￥51,200\",\nFS26-1108-079,义乌福田恒盛进出口,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,345,\"53,099.47\",\"¥36,527.20\",\"￥16,572.27\",2026/11/08,未回款,30,19,42800.00,海运FOB准点电汇\nFS26-1122-080,深圳前海跨境易通贸易,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,89,\"¥13,278.52\",\"￥11,206.34\",2072.18,2026.11.22,待回款,45,19,\"42,800.00\",\nFS26-1026-081, 杭州滨江创客供应链 ,法兰高压球阀,FS-VF05-02 锻钢高温高压球阀·PN63,126,\"￥78,133.48\",44105.43,\"34,028.05\",2026-10-26,已结清,30,39,\"¥71,000.00\",设计款拉手独家供货\nFS26-0627-082,广州花都博雅建材,外贸定制拉手,FS-EX06-01 哑金轻奢橱柜拉手·320mm,487,21113.47,\"17,704.69\",\"¥3,408.78\",2026/06/27,已付,30,16,\"￥24,600\",\nFS26-1023-083,天津滨海盛泰工程配套,铝合金幕墙角码,FS-AL04-02 阳极氧化转接件·非标退单,116,\"12,176.42\",\"¥9,195.31\",\"￥2,981.11\",2026.10.23,已回款,60,192,112800.00,招投标最低价中标\nFS26-0913-084,越南胡志明安达贸易,法兰高压球阀,FS-VF05-03 铸铁老型号闸阀·DN80,18,\"¥3,421.05\",\"￥2,575.21\",845.84,2026-09-13,已回款,45,246,\"106,300.00\",边贸信用证\nFS26-0726-085,杭州滨江创客供应链,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,100,\"￥45,678.11\",28700.47,\"16,977.64\",2026/07/26,已付,30,27,\"¥63,200.00\",\nFS26-0922-086,新加坡海星建筑五金,法兰高压球阀,FS-VF05-02 锻钢高温高压球阀·PN63,78,49236.99,\"33,959.70\",\"¥15,277.29\",2026.09.22,已回款,30,39,\"￥71,000\",\nFS26-1102-087,广州花都博雅建材,法兰高压球阀,FS-VF05-02 锻钢高温高压球阀·PN63,111,\"75,040.85\",\"¥47,747.64\",\"￥27,293.21\",2026-11-02,逾期催收中,30,39,71000.00,\nFS26-1206-088,苏州工业园恒新机电,304不锈钢铰链,FS-H304-01 304阻尼液压铰链·110°,290,\"¥8,907.85\",\"￥6,725.98\",2181.87,2026/12/06,未回款,45,32,\"18,600.00\",\nFS26-1212-089,迪拜杰贝阿里海湾五金,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,68,\"￥24,515.04\",19577.69,\"4,937.35\",2026.12.12,已结清,30,41,\"¥51,200.00\",\nFS26-1001-090, 顺德区联达卫浴配件厂 ,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,44,13891.86,\"9,010.46\",\"¥4,881.40\",2026-10-01,未回款,30,41,\"￥51,200\",老客户年度框架·付款极稳\nFS26-1017-091,迪拜杰贝阿里海湾五金  ,法兰高压球阀,FS-VF05-02 锻钢高温高压球阀·PN63,129,\"82,285.04\",\"¥51,184.46\",\"￥31,100.58\",2026/10/17,逾期催收中,30,39,71000.00,\nFS26-1010-092,新加坡海星建筑五金,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,108,\"¥35,652.80\",\"￥21,925.57\",13727.23,2026.10.10,部分回款,30,41,\"51,200.00\",海运FOB准点电汇\nFS26-0821-093,西安未央宏图门窗厂,热镀锌膨胀螺栓,FS-BT07-02 M16化学锚栓套装·过季批次,270,\"￥5,868.41\",4404.73,\"1,463.68\",2026-08-21,逾期催收中,45,129,\"¥64,700.00\",\nFS26-1219-094,广州花都博雅建材,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,31,10256.78,\"7,637.93\",\"¥2,618.85\",2026/12/19,待回款,30,41,\"￥51,200\",\nFS26-1215-095,杭州滨江创客供应链,重型隐形导轨,FS-DR02-03 超重型工业滑轨·700mm滞销,74,\"15,871.46\",\"¥11,366.25\",\"￥4,505.21\",2026.12.15,待回款,30,214,138400.00,\nFS26-0909-096,新加坡海星建筑五金,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,109,\"¥55,516.61\",\"￥35,205.61\",20311.00,2026-09-09,已结清,30,27,\"63,200.00\",\nFS26-1205-097,新加坡海星建筑五金,硅胶密封与阻尼,FS-SL08-01 耐高温氟胶密封圈·定制,105,\"￥1,976.30\",1664.28,312.02,2026/12/05,待回款,30,31,\"¥14,800.00\",\nFS26-1123-098,越南胡志明安达贸易,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,94,43643.54,\"31,100.02\",\"¥12,543.52\",2026.11.23,已付,45,27,\"￥63,200\",\nFS26-0729-099, 宁波北仑海达五金商行 ,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,98,\"6,975.48\",\"¥5,227.43\",\"￥1,748.05\",2026-07-29,已付,30,24,31800.00,\nFS26-0727-100,义乌福田恒盛进出口,304不锈钢铰链,FS-H304-03 外贸加厚T型铰链·旧款黑钛,481,\"¥37,413.69\",\"￥28,086.52\",9327.17,2026/07/27,部分回款,30,168,\"94,600.00\",季度返利核算\nFS26-1019-101,天津滨海盛泰工程配套,外贸定制拉手,FS-EX06-03 电镀玫瑰金老款拉手·库存,244,\"￥8,919.64\",6741.09,\"2,178.55\",2026.10.19,已付,60,154,\"¥58,900.00\",\nFS26-1009-102,越南胡志明安达贸易,硅胶密封与阻尼,FS-SL08-01 耐高温氟胶密封圈·定制,179,3605.19,\"2,851.38\",¥753.81,2026-10-09,已结清,45,31,\"￥14,800\",边贸信用证\nFS26-0811-103,东莞长安精密模具行,热镀锌膨胀螺栓,FS-BT07-01 M12×120国标重型锚栓,477,\"4,529.57\",\"¥3,270.27\",\"￥1,259.30\",2026/08/11,已结清,60,48,22400.00,\nFS26-1016-104,苏州工业园恒新机电  ,304不锈钢铰链,FS-H304-02 304厚重门合页·4寸拉丝,403,\"¥19,335.42\",\"￥14,809.25\",4526.17,2026.10.16,已回款,45,26,\"21,400.00\",工程项目分批交付\nFS26-1128-105,杭州滨江创客供应链,硅胶密封与阻尼,FS-SL08-02 气压支撑杆·120N缓冲,380,\"￥15,441.44\",10852.30,\"4,589.14\",2026-11-28,未回款,30,63,\"¥27,100.00\",设计款拉手独家供货\nFS26-1106-106,长沙雨花联发家居城,铝合金幕墙角码,FS-AL04-01 6063-T5加强角码·定制孔位,514,19494.54,\"16,040.24\",\"¥3,454.30\",2026/11/06,未回款,30,22,\"￥19,500\",\nFS26-1022-107,中山古镇亮锋灯饰配件,外贸定制拉手,FS-EX06-01 哑金轻奢橱柜拉手·320mm,169,\"7,352.04\",\"¥5,216.09\",\"￥2,135.95\",2026.10.22,未回款,45,16,24600.00,\nFS26-0909-108, 佛山南海精铸五金有限公司 ,重型隐形导轨,FS-DR02-03 超重型工业滑轨·700mm滞销,25,\"¥5,792.64\",\"￥4,913.47\",879.17,2026-09-09,已回款,45,214,\"138,400.00\",\nFS26-0723-109,佛山禅城恒丰不锈钢,硅胶密封与阻尼,FS-SL08-02 气压支撑杆·120N缓冲,390,\"￥15,752.11\",13003.50,\"2,748.61\",2026/07/23,已付,30,63,\"¥27,100.00\",\nFS26-0924-110,长沙雨花联发家居城,重型隐形导轨,FS-DR02-03 超重型工业滑轨·700mm滞销,65,13608.54,\"11,546.18\",\"¥2,062.36\",2026.09.24,已结清,30,214,\"￥138,400\",\nFS26-1001-111,深圳前海跨境易通贸易,热镀锌膨胀螺栓,FS-BT07-02 M16化学锚栓套装·过季批次,339,\"7,324.10\",\"¥5,555.34\",\"￥1,768.76\",2026-10-01,待回款,45,129,64700.00,\nFS26-0830-112,德国汉堡NordicFit进口,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,187,\"¥11,868.87\",\"￥8,099.13\",3769.74,2026/08/30,已回款,45,24,\"31,800.00\",欧标CE检验免检批次\nFS26-0804-113,深圳前海跨境易通贸易,重型隐形导轨,FS-DR02-03 超重型工业滑轨·700mm滞销,79,\"￥17,571.53\",12948.54,\"4,622.99\",2026.08.04,已结清,45,214,\"¥138,400.00\",跨境集运批次\nFS26-1120-114,东莞长安精密模具行,锌合金门锁执手,FS-LK03-02 哑黑极简分体锁·磁吸锁体,64,5940.56,\"4,222.82\",\"¥1,717.74\",2026-11-20,待回款,60,118,\"￥76,200\",\nFS26-1014-115,郑州管城万达建材批发,硅胶密封与阻尼,FS-SL08-01 耐高温氟胶密封圈·定制,103,\"1,886.08\",\"¥1,438.94\",￥447.14,2026/10/14,逾期催收中,60,31,14800.00,\nFS26-0704-116,东莞长安精密模具行,热镀锌膨胀螺栓,FS-BT07-02 M16化学锚栓套装·过季批次,273,\"¥5,915.23\",\"￥4,758.74\",1156.49,2026.07.04,已回款,60,129,\"64,700.00\",\nFS26-1218-117, 杭州滨江创客供应链 ,304不锈钢铰链,FS-H304-02 304厚重门合页·4寸拉丝,330,\"￥15,976.70\",12118.79,\"3,857.91\",2026-12-18,待回款,30,26,\"¥21,400.00\",设计款拉手独家供货\nFS26-0822-118,中山古镇亮锋灯饰配件,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,273,18405.63,\"15,344.68\",\"¥3,060.95\",2026/08/22,已回款,45,24,\"￥31,800\",\nFS26-1111-119,迪拜杰贝阿里海湾五金,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,484,\"34,848.48\",\"¥19,857.92\",\"￥14,990.56\",2026.11.11,已回款,30,24,31800.00,\nFS26-1118-120,义乌福田恒盛进出口,304不锈钢铰链,FS-H304-01 304阻尼液压铰链·110°,99,\"¥2,954.95\",\"￥2,189.51\",765.44,2026-11-18,已回款,30,32,\"18,600.00\",历史多次延期未清\nFS26-0926-121,顺德区联达卫浴配件厂,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,124,\"￥57,304.50\",35689.06,\"21,615.44\",2026/09/26,已付,30,27,\"¥63,200.00\",老客户年度框架·付款极稳\nFS26-0830-122,天津滨海盛泰工程配套,硅胶密封与阻尼,FS-SL08-03 旧版液压闭门器·工程退货,95,10684.26,\"8,876.95\",\"¥1,807.31\",2026.08.30,已回款,60,268,\"￥89,200\",招投标最低价中标\nFS26-1111-123,义乌福田恒盛进出口,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,139,\"10,134.02\",\"¥7,663.44\",\"￥2,470.58\",2026-11-11,已付,30,24,31800.00,\nFS26-1214-124,顺德区联达卫浴配件厂,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,519,\"¥74,914.34\",\"￥43,537.73\",31376.61,2026/12/14,待回款,30,19,\"42,800.00\",老客户年度框架·付款极稳\nFS26-0804-125,天津滨海盛泰工程配套,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,37,\"￥12,021.56\",8247.72,\"3,773.84\",2026.08.04,未回款,60,41,\"¥51,200.00\",\nFS26-1205-126, 越南胡志明安达贸易 ,锌合金门锁执手,FS-LK03-02 哑黑极简分体锁·磁吸锁体,309,27606.52,\"19,151.75\",\"¥8,454.77\",2026-12-05,待回款,45,118,\"￥76,200\",\nFS26-1216-127,顺德区联达卫浴配件厂,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,59,\"9,078.82\",\"¥6,649.46\",\"￥11,518.69\",2026/12/16,待回款,30,19,42800.00,待财务复核成本\nFS26-1031-128,中山古镇亮锋灯饰配件,热镀锌膨胀螺栓,FS-BT07-02 M16化学锚栓套装·过季批次,314,\"¥6,840.32\",\"￥5,755.48\",1084.84,2026.10.31,待回款,45,129,\"64,700.00\",季度返利核算\nFS26-0922-129,新加坡海星建筑五金,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,35,\"￥12,149.97\",7243.98,\"4,905.99\",2026-09-22,已回款,30,41,\"¥51,200.00\",海运FOB准点电汇\nFS26-1121-130,德国汉堡NordicFit进口  ,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,98,14507.28,\"9,481.71\",\"¥5,025.57\",2026/11/21,待回款,45,19,\"￥42,800\",\nFS26-0922-131,郑州管城万达建材批发,铝合金幕墙角码,FS-AL04-02 阳极氧化转接件·非标退单,514,\"52,233.06\",\"¥36,928.92\",\"￥15,304.14\",2026.09.22,已付,60,192,112800.00,\nFS26-1001-132,迪拜杰贝阿里海湾五金,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,89,\"¥30,520.42\",\"￥19,008.14\",11512.28,2026-10-01,已付,30,41,\"51,200.00\",\nFS26-0808-133,迪拜杰贝阿里海湾五金,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,176,\"￥27,121.14\",18087.50,\"9,033.64\",2026/08/08,已结清,30,19,\"¥42,800.00\",\nFS26-0704-134,新加坡海星建筑五金,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,67,22188.20,\"12,495.69\",\"¥9,692.51\",2026.07.04,已付,30,41,\"￥51,200\",\nFS26-1207-135, 新加坡海星建筑五金 ,法兰高压球阀,FS-VF05-03 铸铁老型号闸阀·DN80,37,\"7,349.69\",\"¥5,198.01\",\"￥2,151.68\",2026-12-07,待回款,30,246,106300.00,海运FOB准点电汇\nFS26-0629-136,迪拜杰贝阿里海湾五金,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,26,\"¥8,585.35\",\"￥4,853.58\",3731.77,2026/06/29,已结清,30,41,\"51,200.00\",阿联酋长期月结·外贸高溢价\nFS26-0720-137,越南胡志明安达贸易,铝合金幕墙角码,FS-AL04-01 6063-T5加强角码·定制孔位,165,\"￥5,970.89\",4849.60,\"1,121.29\",2026.07.20,已结清,45,22,\"¥19,500.00\",边贸信用证\nFS26-1009-138,顺德区联达卫浴配件厂,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,79,35416.65,\"22,518.92\",\"¥12,897.73\",2026-10-09,已结清,30,27,\"￥63,200\",\nFS26-0929-139,佛山禅城恒丰不锈钢,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,22,\"3,307.27\",\"¥2,631.73\",￥675.54,2026/09/29,待回款,30,19,42800.00,\nFS26-0718-140,德国汉堡NordicFit进口,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,55,\"¥25,809.63\",\"￥14,537.58\",11272.05,2026.07.18,已回款,45,27,\"63,200.00\",\nFS26-0625-141,杭州滨江创客供应链,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,38,\"￥11,938.62\",7454.02,\"4,484.60\",2026-06-25,已付,30,41,\"¥51,200.00\",设计款拉手独家供货\nFS26-0819-142,郑州管城万达建材批发,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,439,67404.46,\"38,187.60\",\"¥29,216.86\",2026/08/19,未回款,60,19,\"￥42,800\",设计款拉手独家供货\nFS26-0704-143,中山古镇亮锋灯饰配件  ,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,58,\"8,878.90\",\"¥7,437.38\",\"￥1,441.52\",2026.07.04,已回款,45,19,42800.00,\nFS26-0920-144, 顺德区联达卫浴配件厂 ,外贸定制拉手,FS-EX06-01 哑金轻奢橱柜拉手·320mm,210,\"¥8,032.26\",\"￥5,773.22\",2259.04,2026-09-20,已回款,30,16,\"24,600.00\",\nFS26-0803-145,迪拜杰贝阿里海湾五金,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,114,\"￥36,348.69\",23417.93,\"12,930.76\",2026/08/03,已回款,30,41,\"¥51,200.00\",\nFS26-0710-146,德国汉堡NordicFit进口,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,86,26911.83,\"18,220.16\",\"¥8,691.67\",2026.07.10,已回款,45,41,\"￥51,200\",\nFS26-0805-147,郑州管城万达建材批发,304不锈钢铰链,FS-H304-01 304阻尼液压铰链·110°,287,\"8,290.17\",\"¥6,523.98\",\"￥1,766.19\",2026-08-05,已回款,60,32,18600.00,\nFS26-1101-148,义乌福田恒盛进出口,304不锈钢铰链,FS-H304-03 外贸加厚T型铰链·旧款黑钛,288,\"¥21,611.07\",\"￥15,320.98\",6290.09,2026/11/01,已回款,30,168,\"94,600.00\",历史多次延期未清\nFS26-0804-149,中山古镇亮锋灯饰配件,铝合金幕墙角码,FS-AL04-02 阳极氧化转接件·非标退单,217,\"￥21,845.15\",16945.56,\"4,899.59\",2026.08.04,已回款,45,192,\"¥112,800.00\",\nFS26-0713-150,顺德区联达卫浴配件厂,法兰高压球阀,FS-VF05-02 锻钢高温高压球阀·PN63,40,28717.33,\"18,775.33\",\"¥9,942.00\",2026-07-13,已结清,30,39,\"￥71,000\",老客户年度框架·付款极稳\nFS26-1031-151,顺德区联达卫浴配件厂,304不锈钢铰链,FS-H304-01 304阻尼液压铰链·110°,88,\"2,691.19\",\"¥1,944.52\",￥746.67,2026/10/31,已回款,30,32,18600.00,老客户年度框架·付款极稳\nFS26-1021-152,天津滨海盛泰工程配套,法兰高压球阀,FS-VF05-02 锻钢高温高压球阀·PN63,126,\"¥82,803.37\",\"￥48,490.91\",34312.46,2026.10.21,待回款,60,39,\"71,000.00\",阿联酋长期月结·外贸高溢价\nFS26-1216-153, 杭州滨江创客供应链 ,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,602,\"￥41,615.53\",26453.42,\"15,162.11\",2026-12-16,未回款,30,24,\"¥31,800.00\",\nFS26-0808-154,顺德区联达卫浴配件厂,铝合金幕墙角码,FS-AL04-01 6063-T5加强角码·定制孔位,449,16748.84,\"12,677.36\",\"¥4,071.48\",2026/08/08,已付,30,22,\"￥19,500\",\nFS26-0807-155,东莞长安精密模具行,硅胶密封与阻尼,FS-SL08-01 耐高温氟胶密封圈·定制,140,\"2,573.04\",\"¥1,892.91\",￥680.13,2026.08.07,已回款,60,31,14800.00,\nFS26-1025-156,义乌福田恒盛进出口  ,热镀锌膨胀螺栓,FS-BT07-01 M12×120国标重型锚栓,111,¥948.73,￥761.23,187.50,2026-10-25,已结清,30,48,\"22,400.00\",历史多次延期未清\nFS26-1114-157,天津滨海盛泰工程配套,重型隐形导轨,FS-DR02-02 骑马抽同步导轨·500mm,143,\"￥13,435.58\",10639.09,\"2,796.49\",2026/11/14,未回款,60,54,\"¥47,900.00\",\nFS26-0626-158,广州花都博雅建材,法兰高压球阀,FS-VF05-02 锻钢高温高压球阀·PN63,65,40176.82,\"24,893.60\",\"¥15,283.22\",2026.06.26,未回款,30,39,\"￥71,000\",\nFS26-1015-159,苏州工业园恒新机电,硅胶密封与阻尼,FS-SL08-02 气压支撑杆·120N缓冲,347,\"13,974.00\",\"¥10,373.17\",\"￥3,600.83\",2026-10-15,已付,45,63,27100.00,\nFS26-1124-160,义乌福田恒盛进出口,法兰高压球阀,FS-VF05-03 铸铁老型号闸阀·DN80,55,\"¥10,304.26\",\"￥7,257.71\",3046.55,2026/11/24,已结清,30,246,\"106,300.00\",\nFS26-1124-161,越南胡志明安达贸易,锌合金门锁执手,FS-LK03-02 哑黑极简分体锁·磁吸锁体,513,\"￥50,666.33\",38264.19,\"12,402.14\",2026.11.24,未回款,45,118,\"¥76,200.00\",\nFS26-0710-162, 宁波北仑海达五金商行 ,304不锈钢铰链,FS-H304-03 外贸加厚T型铰链·旧款黑钛,169,13235.92,\"10,302.21\",\"¥2,933.71\",2026-07-10,已回款,30,168,\"￥94,600\",\nFS26-0910-163,广州花都博雅建材,黄铜温控阀芯,FS-BV01-03 老款欧标角阀·G1/2非标,107,\"4,561.50\",\"¥3,824.94\",￥736.56,2026/09/10,逾期催收中,30,142,68500.00,工程回款拖延\nFS26-0711-164,郑州管城万达建材批发,法兰高压球阀,FS-VF05-03 铸铁老型号闸阀·DN80,22,\"¥4,222.29\",\"￥3,077.23\",1145.06,2026.07.11,已回款,60,246,\"106,300.00\",低价走量含返点\nFS26-1111-165,佛山禅城恒丰不锈钢,热镀锌膨胀螺栓,FS-BT07-01 M12×120国标重型锚栓,289,\"￥2,639.07\",2132.23,506.84,2026-11-11,已回款,30,48,\"¥22,400.00\",本地自提\nFS26-1119-166,杭州滨江创客供应链,外贸定制拉手,FS-EX06-01 哑金轻奢橱柜拉手·320mm,533,21345.15,\"13,711.24\",\"¥7,633.91\",2026/11/19,已回款,30,16,\"￥24,600\",\nFS26-1130-167,广州花都博雅建材,锌合金门锁执手,FS-LK03-02 哑黑极简分体锁·磁吸锁体,221,\"20,208.35\",\"¥15,935.13\",\"￥4,273.22\",2026.11.30,未回款,30,118,76200.00,工程回款拖延\nFS26-0921-168,广州花都博雅建材,重型隐形导轨,FS-DR02-02 骑马抽同步导轨·500mm,215,\"¥21,100.96\",\"￥15,693.90\",5407.06,2026-09-21,已结清,30,54,\"47,900.00\",\nFS26-0923-169,新加坡海星建筑五金  ,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,33,\"￥10,227.09\",6613.86,\"3,613.23\",2026/09/23,已付,30,41,\"¥51,200.00\",海运FOB准点电汇\nFS26-1221-170,杭州滨江创客供应链,法兰高压球阀,FS-VF05-02 锻钢高温高压球阀·PN63,108,74811.66,\"47,283.39\",\"¥27,528.27\",2026.12.21,待回款,30,39,\"￥71,000\",设计款拉手独家供货\nFS26-0827-171, 顺德区联达卫浴配件厂 ,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,80,\"27,848.63\",\"¥17,468.77\",\"￥10,379.86\",2026-08-27,已回款,30,41,51200.00,\nFS26-0623-172,顺德区联达卫浴配件厂,外贸定制拉手,FS-EX06-03 电镀玫瑰金老款拉手·库存,357,\"¥12,186.26\",\"￥10,284.86\",1901.40,2026/06/23,已结清,30,154,\"58,900.00\",老客户年度框架·付款极稳\nFS26-0712-173,德国汉堡NordicFit进口,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,129,\"￥9,485.99\",6204.88,\"3,281.11\",2026.07.12,已回款,45,24,\"¥31,800.00\",\nFS26-0908-174,西安未央宏图门窗厂,法兰高压球阀,FS-VF05-03 铸铁老型号闸阀·DN80,62,12549.64,\"9,824.80\",\"¥2,724.84\",2026-09-08,部分回款,45,246,\"￥106,300\",已付30%定金·尾款未结\nFS26-0823-175,深圳前海跨境易通贸易,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,78,\"38,112.28\",\"¥31,782.30\",\"￥6,329.98\",2026/08/23,已结清,45,27,63200.00,跨境集运批次\nFS26-1027-176,长沙雨花联发家居城,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,83,\"¥37,125.82\",\"￥27,398\",9727.83,2026.10.27,未回款,30,27,\"63,200.00\",\nFS26-0724-177,越南胡志明安达贸易,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,44,\"￥6,482.36\",5215.74,\"1,266.62\",2026-07-24,已回款,45,19,\"¥42,800.00\",\nFS26-1115-178,越南胡志明安达贸易,304不锈钢铰链,FS-H304-03 外贸加厚T型铰链·旧款黑钛,218,15664.49,\"11,290.85\",\"¥4,373.64\",2026/11/15,未回款,45,168,\"￥94,600\",\nFS26-0821-179,苏州工业园恒新机电,重型隐形导轨,FS-DR02-03 超重型工业滑轨·700mm滞销,34,\"7,757.28\",\"¥6,297.30\",\"￥1,459.98\",2026.08.21,已结清,45,214,138400.00,\nFS26-1004-180, 广州花都博雅建材 ,铝合金幕墙角码,FS-AL04-01 6063-T5加强角码·定制孔位,330,\"¥11,515.27\",\"￥9,230.45\",2284.82,2026-10-04,未回款,30,22,\"19,500.00\",\nFS26-1216-181,义乌福田恒盛进出口,黄铜温控阀芯,FS-BV01-03 老款欧标角阀·G1/2非标,271,\"￥12,444.17\",9855.02,\"2,589.15\",2026/12/16,未回款,30,142,\"¥68,500.00\",历史多次延期未清\nFS26-0925-182,德国汉堡NordicFit进口  ,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,120,42844.26,\"25,878.79\",\"¥16,965.47\",2026.09.25,已付,45,41,\"￥51,200\",欧标CE检验免检批次\nFS26-0719-183,德国汉堡NordicFit进口,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,231,\"15,850.02\",\"¥10,859.40\",\"￥4,990.62\",2026-07-19,已付,45,24,31800.00,\nFS26-0829-184,天津滨海盛泰工程配套,硅胶密封与阻尼,FS-SL08-02 气压支撑杆·120N缓冲,184,\"¥7,836.09\",\"￥5,793.19\",2042.90,2026/08/29,已付,60,63,\"27,100.00\",\nFS26-0923-185,越南胡志明安达贸易,硅胶密封与阻尼,FS-SL08-02 气压支撑杆·120N缓冲,421,\"￥16,581.43\",14050.66,\"2,530.77\",2026.09.23,已回款,45,63,\"¥27,100.00\",边贸信用证\nFS26-1125-186,东莞厚街耀鑫五金,304不锈钢铰链,FS-H304-02 304厚重门合页·4寸拉丝,309,15759.08,\"11,737.37\",\"¥4,021.71\",2026-11-25,已回款,45,26,\"￥21,400\",\nFS26-1107-187,东莞长安精密模具行,外贸定制拉手,FS-EX06-01 哑金轻奢橱柜拉手·320mm,260,\"10,615.84\",\"¥8,541.58\",\"￥2,074.26\",2026/11/07,已结清,60,16,24600.00,\nFS26-0805-188,广州花都博雅建材,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,308,\"¥22,255.93\",\"￥17,999.29\",4256.64,2026.08.05,逾期催收中,30,24,\"31,800.00\",设计款拉手独家供货\nFS26-0624-189, 东莞厚街耀鑫五金 ,重型隐形导轨,FS-DR02-02 骑马抽同步导轨·500mm,195,\"￥18,182.10\",14716.65,\"3,465.45\",2026-06-24,已回款,45,54,\"¥47,900.00\",两次催函未结清\nFS26-0905-190,天津滨海盛泰工程配套,锌合金门锁执手,FS-LK03-01 拉丝香槟执手锁·室内静音,332,28253.52,\"20,119.55\",\"¥8,133.97\",2026/09/05,未回款,60,28,\"￥29,300\",\nFS26-1108-191,佛山南海精铸五金有限公司,重型隐形导轨,FS-DR02-01 三节缓冲隐藏轨·450mm,91,\"6,390.87\",\"¥4,891.93\",\"￥1,498.94\",2026.11.08,已回款,45,35,34000.00,\nFS26-1022-192,东莞厚街耀鑫五金,铝合金幕墙角码,FS-AL04-01 6063-T5加强角码·定制孔位,150,\"¥5,687.69\",\"￥4,115.69\",1572.00,2026-10-22,逾期催收中,45,22,\"19,500.00\",\nFS26-0709-193,迪拜杰贝阿里海湾五金,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,181,\"￥12,396.34\",7920.84,\"4,475.50\",2026/07/09,已回款,30,24,\"¥31,800.00\",阿联酋长期月结·外贸高溢价\nFS26-1121-194,天津滨海盛泰工程配套,锌合金门锁执手,FS-LK03-01 拉丝香槟执手锁·室内静音,302,26373.57,\"21,067.37\",\"¥5,306.20\",2026.11.21,未回款,60,28,\"￥29,300\",\nFS26-1023-195,德国汉堡NordicFit进口  ,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,477,\"65,698.50\",\"¥43,540.75\",\"￥22,157.75\",2026-10-23,已结清,45,19,42800.00,\nFS26-0712-196,新加坡海星建筑五金,铝合金幕墙角码,FS-AL04-01 6063-T5加强角码·定制孔位,484,\"¥17,291.48\",\"￥14,188.75\",3102.73,2026/07/12,已回款,30,22,\"19,500.00\",\nFS26-1106-197,新加坡海星建筑五金,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,576,\"￥87,760.64\",53180.34,\"34,580.30\",2026.11.06,已回款,30,19,\"¥42,800.00\",海运FOB准点电汇\nFS26-0815-198, 顺德区联达卫浴配件厂 ,外贸定制拉手,FS-EX06-03 电镀玫瑰金老款拉手·库存,502,17953.04,\"13,990.68\",\"¥3,962.36\",2026-08-15,已结清,30,154,\"￥58,900\",\nFS26-0805-199,顺德区联达卫浴配件厂,法兰高压球阀,FS-VF05-02 锻钢高温高压球阀·PN63,88,\"55,855.73\",\"¥32,158.15\",\"￥23,697.58\",2026/08/05,已回款,30,39,71000.00,老客户年度框架·付款极稳\nFS26-0825-200,顺德区联达卫浴配件厂,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,70,\"¥31,411.00\",\"￥19,564.66\",11846.34,2026.08.25,已付,30,27,\"63,200.00\",老客户年度框架·付款极稳\nFS26-0925-201,德国汉堡NordicFit进口,硅胶密封与阻尼,FS-SL08-01 耐高温氟胶密封圈·定制,314,\"￥6,294.19\",4740.49,\"1,553.70\",2026-09-25,已结清,45,31,\"¥14,800.00\",欧标CE检验免检批次\nFS26-1208-202,迪拜杰贝阿里海湾五金,外贸定制拉手,FS-EX06-01 哑金轻奢橱柜拉手·320mm,112,4553.30,\"2,593.59\",\"¥1,959.71\",2026/12/08,待回款,30,16,\"￥24,600\",阿联酋长期月结·外贸高溢价\nFS26-1126-203,新加坡海星建筑五金,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,81,\"39,566.66\",\"¥27,160.76\",\"￥21,685.65\",2026.11.26,已结清,30,27,63200.00,待财务复核成本\nFS26-0803-204,宁波北仑海达五金商行,304不锈钢铰链,FS-H304-01 304阻尼液压铰链·110°,399,\"¥11,452.00\",\"￥9,148.27\",2303.73,2026-08-03,已回款,30,32,\"18,600.00\",\nFS26-0802-205,德国汉堡NordicFit进口,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,72,\"￥23,705.54\",19615.89,\"4,089.65\",2026/08/02,已付,45,41,\"¥51,200.00\",\nFS26-0828-206,西安未央宏图门窗厂,硅胶密封与阻尼,FS-SL08-02 气压支撑杆·120N缓冲,118,5059.77,\"3,701.50\",\"¥1,358.27\",2026.08.28,逾期催收中,45,63,\"￥27,100\",\nFS26-1110-207, 迪拜杰贝阿里海湾五金 ,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,223,\"15,563.82\",\"¥9,448.13\",\"￥6,115.69\",2026-11-10,已回款,30,24,31800.00,\nFS26-0831-208,西安未央宏图门窗厂  ,法兰高压球阀,FS-VF05-03 铸铁老型号闸阀·DN80,25,\"¥4,578.92\",\"￥3,217.30\",1361.62,2026/08/31,待回款,45,246,\"106,300.00\",承诺月底电汇\nFS26-1102-209,西安未央宏图门窗厂,铝合金幕墙角码,FS-AL04-01 6063-T5加强角码·定制孔位,509,\"￥16,681.74\",13859.75,\"2,821.99\",2026.11.02,已付,45,22,\"¥19,500.00\",\nFS26-1003-210,深圳前海跨境易通贸易,黄铜温控阀芯,FS-BV01-03 老款欧标角阀·G1/2非标,378,15409.48,\"10,979.77\",\"¥4,429.71\",2026-10-03,已回款,45,142,\"￥68,500\",\nFS26-0925-211,中山古镇亮锋灯饰配件,外贸定制拉手,FS-EX06-01 哑金轻奢橱柜拉手·320mm,407,\"17,107.13\",\"¥13,759.87\",\"￥3,347.26\",2026/09/25,已结清,45,16,24600.00,季度返利核算\nFS26-1024-212,迪拜杰贝阿里海湾五金,法兰高压球阀,FS-VF05-02 锻钢高温高压球阀·PN63,34,\"¥21,323.48\",\"￥12,543.16\",8780.32,2026.10.24,已结清,30,39,\"71,000.00\",阿联酋长期月结·外贸高溢价\nFS26-0806-213,越南胡志明安达贸易,外贸定制拉手,FS-EX06-03 电镀玫瑰金老款拉手·库存,205,\"￥7,624.48\",6204.76,\"1,419.72\",2026-08-06,已回款,45,154,\"¥58,900.00\",边贸信用证\nFS26-1214-214,迪拜杰贝阿里海湾五金,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,530,34068.98,\"19,488.31\",\"¥14,580.67\",2026/12/14,待回款,30,24,\"￥31,800\",\nFS26-0807-215,迪拜杰贝阿里海湾五金,外贸定制拉手,FS-EX06-01 哑金轻奢橱柜拉手·320mm,371,\"15,957.39\",\"¥10,749.59\",\"￥5,207.80\",2026.08.07,已回款,30,16,24600.00,阿联酋长期月结·外贸高溢价\nFS26-1111-216, 郑州管城万达建材批发 ,热镀锌膨胀螺栓,FS-BT07-02 M16化学锚栓套装·过季批次,285,\"¥6,100.53\",\"￥5,133.24\",967.29,2026-11-11,已结清,60,129,\"64,700.00\",低价走量含返点\nFS26-1107-217,德国汉堡NordicFit进口,法兰高压球阀,FS-VF05-03 铸铁老型号闸阀·DN80,46,\"￥8,847.81\",7269.98,\"1,577.83\",2026/11/07,已回款,45,246,\"¥106,300.00\",\nFS26-1025-218,义乌福田恒盛进出口,外贸定制拉手,FS-EX06-03 电镀玫瑰金老款拉手·库存,104,3558.51,\"2,882.29\",¥676.22,2026.10.25,已付,30,154,\"￥58,900\",历史多次延期未清\nFS26-0725-219,中山古镇亮锋灯饰配件,304不锈钢铰链,FS-H304-02 304厚重门合页·4寸拉丝,167,\"7,538.56\",\"¥5,925.34\",\"￥1,613.22\",2026-07-25,已回款,45,26,21400.00,\nFS26-1123-220,顺德区联达卫浴配件厂,外贸定制拉手,FS-EX06-01 哑金轻奢橱柜拉手·320mm,94,\"¥3,804.71\",\"￥2,450.26\",1354.45,2026/11/23,已付,30,16,\"24,600.00\",\nFS26-1021-221,迪拜杰贝阿里海湾五金  ,硅胶密封与阻尼,FS-SL08-03 旧版液压闭门器·工程退货,23,\"￥2,608.54\",1860.67,747.87,2026.10.21,部分回款,30,268,\"¥89,200.00\",阿联酋长期月结·外贸高溢价\nFS26-1128-222,杭州滨江创客供应链,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,134,9621.94,\"5,414.08\",\"¥4,207.86\",2026-11-28,未回款,30,24,\"￥31,800\",\nFS26-0821-223,东莞厚街耀鑫五金,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,137,\"9,763.05\",\"¥7,720.59\",\"￥2,042.46\",2026/08/21,已付,45,24,31800.00,\nFS26-0919-224,顺德区联达卫浴配件厂,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,514,\"¥34,616.85\",\"￥21,903.46\",12713.39,2026.09.19,已付,30,24,\"31,800.00\",\nFS26-0910-225, 杭州滨江创客供应链 ,重型隐形导轨,FS-DR02-03 超重型工业滑轨·700mm滞销,71,\"￥15,255.12\",12243.01,\"3,012.11\",2026-09-10,已回款,30,214,\"¥138,400.00\",\nFS26-0727-226,新加坡海星建筑五金,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,150,20327.78,\"11,674.15\",\"¥8,653.63\",2026/07/27,已回款,30,19,\"￥42,800\",海运FOB准点电汇\nFS26-0627-227,迪拜杰贝阿里海湾五金,法兰高压球阀,FS-VF05-02 锻钢高温高压球阀·PN63,117,\"72,974.87\",\"¥47,277.61\",\"￥25,697.26\",2026.06.27,已结清,30,39,71000.00,阿联酋长期月结·外贸高溢价\nFS26-1122-228,郑州管城万达建材批发,重型隐形导轨,FS-DR02-03 超重型工业滑轨·700mm滞销,44,\"¥10,436.51\",\"￥8,819.53\",1616.98,2026-11-22,已结清,60,214,\"138,400.00\",\nFS26-1130-229,深圳前海跨境易通贸易,硅胶密封与阻尼,FS-SL08-02 气压支撑杆·120N缓冲,397,\"￥16,044.27\",11602.59,\"4,441.68\",2026/11/30,已结清,45,63,\"¥27,100.00\",\nFS26-1209-230,顺德区联达卫浴配件厂,外贸定制拉手,FS-EX06-01 哑金轻奢橱柜拉手·320mm,288,12565.06,\"8,628.97\",\"¥3,936.09\",2026.12.09,已结清,30,16,\"￥24,600\",\nFS26-1015-231,杭州滨江创客供应链,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,211,\"30,657.92\",\"¥17,508.06\",\"￥13,149.86\",2026-10-15,逾期催收中,30,19,42800.00,设计款拉手独家供货\nFS26-0818-232,新加坡海星建筑五金,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,125,\"¥17,426.77\",\"￥10,024.28\",7402.49,2026/08/18,已回款,30,19,\"42,800.00\",\nFS26-0911-233,广州花都博雅建材,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,89,\"￥27,654.49\",21021.64,\"6,632.85\",2026.09.11,已结清,30,41,\"¥51,200.00\",工程回款拖延\nFS26-1110-234, 郑州管城万达建材批发 ,304不锈钢铰链,FS-H304-03 外贸加厚T型铰链·旧款黑钛,244,19236.99,\"16,102.33\",\"¥3,134.66\",2026-11-10,已回款,60,168,\"￥94,600\",\nFS26-0922-235,天津滨海盛泰工程配套,外贸定制拉手,FS-EX06-01 哑金轻奢橱柜拉手·320mm,303,\"11,458.64\",\"¥9,158.85\",\"￥2,299.79\",2026/09/22,已回款,60,16,24600.00,招投标最低价中标\nFS26-1218-236,新加坡海星建筑五金,重型隐形导轨,FS-DR02-01 三节缓冲隐藏轨·450mm,246,\"¥15,989.24\",\"￥11,472.87\",4516.37,2026.12.18,未回款,30,35,\"34,000.00\",\nFS26-1120-237,东莞长安精密模具行,黄铜温控阀芯,FS-BV01-03 老款欧标角阀·G1/2非标,471,\"￥20,899.20\",16475.93,\"4,423.27\",2026-11-20,待回款,60,142,\"¥68,500.00\",\nFS26-0914-238,德国汉堡NordicFit进口,外贸定制拉手,FS-EX06-02 滚花实心铜拉手·定制出口,344,21870.58,\"14,862.17\",\"¥7,008.41\",2026/09/14,未回款,45,24,\"￥31,800\",\nFS26-1212-239,宁波北仑海达五金商行,铝合金幕墙角码,FS-AL04-01 6063-T5加强角码·定制孔位,369,\"11,999.97\",\"¥9,373.92\",\"￥2,626.05\",2026.12.12,待回款,30,22,19500.00,常规补货\nFS26-0628-240,长沙雨花联发家居城,铝合金幕墙角码,FS-AL04-01 6063-T5加强角码·定制孔位,288,\"¥10,957.60\",\"￥9,048.19\",1909.41,2026-06-28,已回款,30,22,\"19,500.00\",\nFS26-0907-241,广州花都博雅建材,黄铜温控阀芯,FS-BV01-03 老款欧标角阀·G1/2非标,429,\"￥18,228.62\",13056.61,\"5,172.01\",2026/09/07,已结清,30,142,\"¥68,500.00\",\nFS26-1018-242,顺德区联达卫浴配件厂,304不锈钢铰链,FS-H304-01 304阻尼液压铰链·110°,427,13295.83,\"10,487.81\",\"¥2,808.02\",2026.10.18,已结清,30,32,\"￥18,600\",\nFS26-1030-243, 迪拜杰贝阿里海湾五金 ,法兰高压球阀,FS-VF05-02 锻钢高温高压球阀·PN63,96,\"64,259.74\",\"¥41,261.24\",\"￥22,998.50\",2026-10-30,已回款,30,39,71000.00,\nFS26-1203-244,广州花都博雅建材,304不锈钢铰链,FS-H304-03 外贸加厚T型铰链·旧款黑钛,147,\"¥10,974.87\",\"￥7,855.17\",3119.70,2026/12/03,待回款,30,168,\"94,600.00\",工程回款拖延\nFS26-1204-245,德国汉堡NordicFit进口,黄铜温控阀芯,FS-BV01-02 精密分水器铜阀体·6路,33,\"￥11,387.93\",6977.32,\"4,410.61\",2026.12.04,待回款,45,41,\"¥51,200.00\",欧标CE检验免检批次\nFS26-0927-246,长沙雨花联发家居城,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,77,10577.54,\"8,319.84\",\"¥2,257.70\",2026-09-27,已回款,30,19,\"￥42,800\",\nFS26-0928-247,迪拜杰贝阿里海湾五金  ,重型隐形导轨,FS-DR02-01 三节缓冲隐藏轨·450mm,364,\"24,179.67\",\"¥18,466.91\",\"￥5,712.76\",2026/09/28,未回款,30,35,34000.00,阿联酋长期月结·外贸高溢价\nFS26-1213-248,西安未央宏图门窗厂,黄铜温控阀芯,FS-BV01-03 老款欧标角阀·G1/2非标,125,\"¥4,903.60\",\"￥4,130.14\",773.46,2026.12.13,已回款,45,142,\"68,500.00\",承诺月底电汇\nFS26-0728-249,西安未央宏图门窗厂,硅胶密封与阻尼,FS-SL08-02 气压支撑杆·120N缓冲,131,\"￥5,709.17\",4242.00,\"1,467.17\",2026-07-28,已付,45,63,\"¥27,100.00\",承诺月底电汇\nFS26-1202-250,天津滨海盛泰工程配套,重型隐形导轨,FS-DR02-03 超重型工业滑轨·700mm滞销,62,13116.16,\"9,792.48\",\"¥3,323.68\",2026/12/02,已付,60,214,\"￥138,400\",招投标最低价中标\nFS26-1114-251,长沙雨花联发家居城,黄铜温控阀芯,FS-BV01-01 CW617N恒温混水阀芯·DN20,94,\"13,759.81\",\"¥10,233.99\",\"￥3,525.82\",2026.11.14,未回款,30,19,42800.00,对账争议挂账\nFS26-1030-252, 佛山禅城恒丰不锈钢 ,法兰高压球阀,FS-VF05-01 316不锈钢法兰球阀·DN50,84,\"¥36,542.45\",\"￥29,503.25\",7039.20,2026-10-30,已回款,30,27,\"63,200.00\",\n";

  // 初始化
  bindEvents();
  loadSampleCsv();
})();
