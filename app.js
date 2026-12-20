(() => {
  "use strict";

  const DATA_URL = (window.location.pathname === "/seller" || window.location.pathname.startsWith("/seller/"))
    ? "/seller/data/fees.json"
    : "./data/fees.json";
  const STORAGE_KEY = "studyroom_seller_skus_v1";

  const DEFAULTS = {
    skuName: "실리콘 주방매트",
    monthlyQty: 100,
    salePrice: 24900,
    customerShipping: 0,
    costPrice: 8500,
    packCost: 500,
    adCost: 2000,
    returnRate: 2,
    naverTierId: "micro",
    naverModeId: "platform",
    naverShipCost: 3000,
    coupangCatId: "kitchen",
    coupangRate: 10.8,
    rocketSizeId: "s",
    rgInOut: 650,
    rgShip: 1550,
    rgFeeVat: true,
    rgMonthlyFee: true,
    targetMargin: 20,
    taxReserve: 0,
  };

  let feeData = null;
  let skuList = [];

  const $ = (id) => document.getElementById(id);

  const fmtW = (n) => `${Math.round(n).toLocaleString("ko-KR")}원`;
  const fmtPct = (n) => `${n.toFixed(1)}%`;

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function readInputs() {
    const num = (id, fallback = 0) => {
      const v = Number($(id).value);
      return Number.isFinite(v) && v >= 0 ? v : fallback;
    };
    const tier = feeData.naver_npay_tiers.find((t) => t.id === $("naverTier").value) || feeData.naver_npay_tiers[0];
    const mode = feeData.naver_sales_fee_modes.find((m) => m.id === $("naverMode").value) || feeData.naver_sales_fee_modes[0];

    return {
      skuName: ($("skuName").value || "이름 없는 상품").trim(),
      monthlyQty: Math.max(1, Math.round(num("monthlyQty", 1))),
      salePrice: num("salePrice", 0),
      customerShipping: num("customerShipping", 0),
      costPrice: num("costPrice", 0),
      packCost: num("packCost", 0),
      adCost: num("adCost", 0),
      returnRate: Math.min(50, num("returnRate", 0)),
      naverTierId: tier.id,
      naverNpayRate: tier.rate_pct / 100,
      naverModeId: mode.id,
      naverSalesRate: mode.rate_pct / 100,
      naverShipCost: num("naverShipCost", 0),
      coupangCatId: $("coupangCat").value,
      coupangRate: Math.min(30, num("coupangRate", 10.8)) / 100,
      rocketSizeId: $("rocketSize").value,
      rgInOut: num("rgInOut", 0),
      rgShip: num("rgShip", 0),
      rgFeeVat: $("rgFeeVat").checked,
      rgMonthlyFee: $("rgMonthlyFee").checked,
      targetMargin: Math.min(70, Math.max(1, num("targetMargin", 20))) / 100,
      taxReserve: Math.min(30, num("taxReserve", 0)) / 100,
    };
  }

  function calcNaver(inp, overrideSalePrice = null) {
    const salePrice = overrideSalePrice ?? inp.salePrice;
    const totalPaid = salePrice + inp.customerShipping;
    const npayFee = totalPaid * inp.naverNpayRate;
    const salesFee = salePrice * inp.naverSalesRate;
    const returnLoss = salePrice * (inp.returnRate / 100);
    const taxLoss = salePrice * inp.taxReserve;
    const preAdProfit = totalPaid - inp.costPrice - inp.packCost - inp.naverShipCost - npayFee - salesFee - returnLoss - taxLoss;
    const netProfit = preAdProfit - inp.adCost;
    const marginPct = salePrice > 0 ? (netProfit / salePrice) * 100 : 0;
    const bepCpa = preAdProfit;
    const bepRoas = preAdProfit > 0 ? (salePrice / preAdProfit) * 100 : null;
    return {
      salePrice,
      totalPaid,
      npayFee,
      salesFee,
      shippingCost: inp.naverShipCost,
      returnLoss,
      taxLoss,
      preAdProfit,
      netProfit,
      marginPct,
      bepCpa,
      bepRoas,
    };
  }

  function calcRocket(inp, overrideSalePrice = null) {
    const salePrice = overrideSalePrice ?? inp.salePrice;
    const vatMult = inp.rgFeeVat ? 1.1 : 1.0;
    const salesFee = salePrice * inp.coupangRate * vatMult;
    const fulfillmentFee = (inp.rgInOut + inp.rgShip) * vatMult;
    const monthlyRevenue = salePrice * inp.monthlyQty;
    const fixedPerUnit = (inp.rgMonthlyFee && monthlyRevenue >= 1_000_000)
      ? feeData.coupang_monthly_fee_vat_inc / inp.monthlyQty
      : 0;
    const returnLoss = salePrice * (inp.returnRate / 100);
    const taxLoss = salePrice * inp.taxReserve;
    const preAdProfit = salePrice - inp.costPrice - inp.packCost - salesFee - fulfillmentFee - fixedPerUnit - returnLoss - taxLoss;
    const netProfit = preAdProfit - inp.adCost;
    const marginPct = salePrice > 0 ? (netProfit / salePrice) * 100 : 0;
    const bepCpa = preAdProfit;
    const bepRoas = preAdProfit > 0 ? (salePrice / preAdProfit) * 100 : null;
    return {
      salePrice,
      salesFee,
      fulfillmentFee,
      fixedPerUnit,
      returnLoss,
      taxLoss,
      preAdProfit,
      netProfit,
      marginPct,
      bepCpa,
      bepRoas,
    };
  }

  function solveTargetPrice(inp, channel) {
    // Linear algebra closed-form where possible; safe binary search handles thresholds (like 1M KRW monthly fee)
    const fn = channel === "naver" ? calcNaver : calcRocket;
    let lo = 100;
    let hi = 5_000_000;
    if (fn(inp, hi).marginPct < inp.targetMargin * 100) return null;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (fn(inp, mid).marginPct >= inp.targetMargin * 100) hi = mid;
      else lo = mid;
    }
    return Math.ceil(hi / 100) * 100;
  }

  function setPill(el, marginPct) {
    el.textContent = `마진 ${fmtPct(marginPct)}`;
    if (marginPct >= 20) el.className = "pill pill-good";
    else if (marginPct >= 5) el.className = "pill pill-warn";
    else el.className = "pill pill-bad";
  }

  function rowHtml(label, val, neg = true) {
    const cls = neg && val > 0 ? "" : "muted";
    const prefix = neg && val > 0 ? "−" : "";
    return `<div class="metric-row"><span>${escapeHtml(label)}</span><span class="${cls}">${prefix}${fmtW(Math.abs(val))}</span></div>`;
  }

  function render() {
    const inp = readInputs();
    const nv = calcNaver(inp);
    const rg = calcRocket(inp);
    const nvTarget = solveTargetPrice(inp, "naver");
    const rgTarget = solveTargetPrice(inp, "coupang");

    // Winner banner
    const banner = $("winnerBanner");
    $("cardNaver").className = "card channel-card";
    $("cardCoupang").className = "card channel-card";
    if (nv.netProfit < 0 && rg.netProfit < 0) {
      banner.className = "winner-banner winner-loss";
      banner.textContent = "두 채널 모두 적자입니다. 판매가를 올리거나 원가·광고비를 줄여야 합니다.";
    } else if (nv.netProfit > rg.netProfit) {
      const diff = nv.netProfit - rg.netProfit;
      banner.className = "winner-banner winner-naver";
      banner.textContent = `스마트스토어가 개당 ${fmtW(diff)} 더 남습니다 (월 ${inp.monthlyQty}개 기준 +${fmtW(diff * inp.monthlyQty)})`;
      $("cardNaver").classList.add("is-winner", "win-naver");
    } else if (rg.netProfit > nv.netProfit) {
      const diff = rg.netProfit - nv.netProfit;
      banner.className = "winner-banner winner-coupang";
      banner.textContent = `쿠팡 로켓그로스가 개당 ${fmtW(diff)} 더 남습니다 (월 ${inp.monthlyQty}개 기준 +${fmtW(diff * inp.monthlyQty)})`;
      $("cardCoupang").classList.add("is-winner", "win-coupang");
    } else {
      banner.className = "winner-banner";
      banner.textContent = "두 채널의 개당 순이익이 동일합니다.";
    }

    // Naver card
    $("naverProfit").textContent = fmtW(nv.netProfit);
    $("naverProfit").className = `big-num ${nv.netProfit >= 0 ? "text-good" : "text-bad"}`;
    $("naverMonthlyProfit").textContent = `월 예상 순이익: ${fmtW(nv.netProfit * inp.monthlyQty)}`;
    setPill($("naverMarginPill"), nv.marginPct);
    $("naverBreakdown").innerHTML = [
      rowHtml("총 결제액 (상품가+배송비)", nv.totalPaid, false),
      rowHtml("원가 + 포장·사은품", inp.costPrice + inp.packCost),
      rowHtml("택배 출고비", nv.shippingCost),
      rowHtml(`Npay 주문관리 (${(inp.naverNpayRate * 100).toFixed(3)}%)`, nv.npayFee),
      rowHtml(`판매수수료 (${(inp.naverSalesRate * 100).toFixed(1)}%)`, nv.salesFee),
      rowHtml("광고비", inp.adCost),
      rowHtml(`반품·파손 충당 (${inp.returnRate}%)`, nv.returnLoss),
      inp.taxReserve > 0 ? rowHtml(`세금 예비 (${(inp.taxReserve * 100).toFixed(0)}%)`, nv.taxLoss) : "",
    ].join("");
    $("naverBepCpa").textContent = nv.bepCpa > 0 ? fmtW(nv.bepCpa) : "광고 불가 (적자)";
    $("naverBepRoas").textContent = nv.bepRoas ? `${nv.bepRoas.toFixed(0)}%` : "도달 불가";
    $("naverTargetPrice").textContent = nvTarget ? fmtW(nvTarget) : "달성 불가";

    // RocketGrowth card
    $("rgProfit").textContent = fmtW(rg.netProfit);
    $("rgProfit").className = `big-num ${rg.netProfit >= 0 ? "text-good" : "text-bad"}`;
    $("rgMonthlyProfit").textContent = `월 예상 순이익: ${fmtW(rg.netProfit * inp.monthlyQty)}`;
    setPill($("rgMarginPill"), rg.marginPct);
    $("rgBreakdown").innerHTML = [
      rowHtml("결제 판매가", rg.salePrice, false),
      rowHtml("원가 + 포장·사은품", inp.costPrice + inp.packCost),
      rowHtml(`판매수수료 (${(inp.coupangRate * 100).toFixed(1)}%${inp.rgFeeVat ? ", VAT포함" : ""})`, rg.salesFee),
      rowHtml(`입출고+배송비${inp.rgFeeVat ? " (VAT포함)" : ""}`, rg.fulfillmentFee),
      rg.fixedPerUnit > 0 ? rowHtml("월 이용료 55,000원 분배", rg.fixedPerUnit) : "",
      rowHtml("광고비", inp.adCost),
      rowHtml(`반품·파손 충당 (${inp.returnRate}%)`, rg.returnLoss),
      inp.taxReserve > 0 ? rowHtml(`세금 예비 (${(inp.taxReserve * 100).toFixed(0)}%)`, rg.taxLoss) : "",
    ].join("");
    $("rgBepCpa").textContent = rg.bepCpa > 0 ? fmtW(rg.bepCpa) : "광고 불가 (적자)";
    $("rgBepRoas").textContent = rg.bepRoas ? `${rg.bepRoas.toFixed(0)}%` : "도달 불가";
    $("rgTargetPrice").textContent = rgTarget ? fmtW(rgTarget) : "달성 불가";

    renderSkuTable();
    syncUrl(inp);
  }

  function renderSkuTable() {
    const body = $("skuTableBody");
    if (skuList.length === 0) {
      body.innerHTML = `<tr><td colspan="8" class="muted" style="text-align:center;padding:18px">아직 담긴 상품이 없습니다. 위에서 <strong>+ 현재 상품 담기</strong>를 눌러 여러 상품을 비교해 보세요.</td></tr>`;
      $("skuTotals").innerHTML = `<span>담긴 상품 0개</span>`;
      return;
    }

    let totalNv = 0;
    let totalRg = 0;
    let totalBest = 0;
    body.innerHTML = skuList.map((s, idx) => {
      const nvM = s.naverProfit * s.qty;
      const rgM = s.rgProfit * s.qty;
      const bestM = Math.max(nvM, rgM);
      totalNv += nvM;
      totalRg += rgM;
      totalBest += bestM;
      const bestName = s.naverProfit >= s.rgProfit ? "스마트스토어" : "로켓그로스";
      return `<tr>
        <td>${escapeHtml(s.name)}</td>
        <td class="num">${fmtW(s.salePrice)}</td>
        <td class="num">${fmtW(s.costPrice)}</td>
        <td class="num ${s.naverProfit >= 0 ? "text-good" : "text-bad"}">${fmtW(s.naverProfit)} (${fmtPct(s.naverMargin)})</td>
        <td class="num ${s.rgProfit >= 0 ? "text-good" : "text-bad"}">${fmtW(s.rgProfit)} (${fmtPct(s.rgMargin)})</td>
        <td class="num">${s.qty}개</td>
        <td class="num"><strong>${fmtW(bestM)}</strong> <span class="muted small">(${bestName})</span></td>
        <td class="num"><button type="button" class="btn-ghost" data-del="${idx}" style="padding:3px 7px;font-size:0.75rem">삭제</button></td>
      </tr>`;
    }).join("");

    body.querySelectorAll("[data-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        skuList.splice(Number(btn.getAttribute("data-del")), 1);
        saveSkus();
        renderSkuTable();
      });
    });

    $("skuTotals").innerHTML = [
      `<span>총 ${skuList.length}개 상품</span>`,
      `<span>전부 스마트스토어: ${fmtW(totalNv)}</span>`,
      `<span>전부 로켓그로스: ${fmtW(totalRg)}</span>`,
      `<span class="text-good">최적 조합 월 순이익: ${fmtW(totalBest)}</span>`,
    ].join("");
  }

  function saveSkus() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(skuList)); } catch {}
  }

  function loadSkus() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) skuList = parsed;
      }
    } catch {}
  }

  function exportCsv() {
    const inp = readInputs();
    const nv = calcNaver(inp);
    const rg = calcRocket(inp);
    const rows = skuList.length > 0 ? skuList : [{
      name: inp.skuName,
      salePrice: inp.salePrice,
      costPrice: inp.costPrice,
      packCost: inp.packCost,
      adCost: inp.adCost,
      qty: inp.monthlyQty,
      naverProfit: nv.netProfit,
      naverMargin: nv.marginPct,
      naverBepRoas: nv.bepRoas || 0,
      rgProfit: rg.netProfit,
      rgMargin: rg.marginPct,
      rgBepRoas: rg.bepRoas || 0,
    }];

    const header = [
      "상품명", "판매가", "원가", "포장부자재", "건당광고비", "월수량",
      "스마트스토어_개당순이익", "스마트스토어_마진율(%)", "스마트스토어_BEP_ROAS(%)", "스마트스토어_월순이익",
      "로켓그로스_개당순이익", "로켓그로스_마진율(%)", "로켓그로스_BEP_ROAS(%)", "로켓그로스_월순이익",
      "유리한채널",
    ];
    const lines = [header.join(",")];
    for (const r of rows) {
      const best = r.naverProfit >= r.rgProfit ? "스마트스토어" : "로켓그로스";
      lines.push([
        `"${String(r.name).replace(/"/g, '""')}"`,
        Math.round(r.salePrice),
        Math.round(r.costPrice),
        Math.round(r.packCost || 0),
        Math.round(r.adCost || 0),
        r.qty,
        Math.round(r.naverProfit),
        r.naverMargin.toFixed(1),
        r.naverBepRoas ? r.naverBepRoas.toFixed(0) : "",
        Math.round(r.naverProfit * r.qty),
        Math.round(r.rgProfit),
        r.rgMargin.toFixed(1),
        r.rgBepRoas ? r.rgBepRoas.toFixed(0) : "",
        Math.round(r.rgProfit * r.qty),
        best,
      ].join(","));
    }
    // UTF-8 BOM ensures Korean opens cleanly in Excel & Google Sheets
    const blob = new Blob(["\uFEFF" + lines.join("\n") + "\n"], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `seller-margin-compare-${feeData.verified_date || "export"}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function applyValues(vals) {
    if (vals.skuName !== undefined) $("skuName").value = vals.skuName;
    if (vals.monthlyQty !== undefined) $("monthlyQty").value = String(vals.monthlyQty);
    if (vals.salePrice !== undefined) $("salePrice").value = String(vals.salePrice);
    if (vals.customerShipping !== undefined) $("customerShipping").value = String(vals.customerShipping);
    if (vals.costPrice !== undefined) $("costPrice").value = String(vals.costPrice);
    if (vals.packCost !== undefined) $("packCost").value = String(vals.packCost);
    if (vals.adCost !== undefined) $("adCost").value = String(vals.adCost);
    if (vals.returnRate !== undefined) $("returnRate").value = String(vals.returnRate);
    if (vals.naverTierId) $("naverTier").value = vals.naverTierId;
    if (vals.naverModeId) $("naverMode").value = vals.naverModeId;
    if (vals.naverShipCost !== undefined) $("naverShipCost").value = String(vals.naverShipCost);
    if (vals.coupangCatId) $("coupangCat").value = vals.coupangCatId;
    if (vals.coupangRate !== undefined) $("coupangRate").value = String(vals.coupangRate);
    if (vals.rocketSizeId) $("rocketSize").value = vals.rocketSizeId;
    if (vals.rgInOut !== undefined) $("rgInOut").value = String(vals.rgInOut);
    if (vals.rgShip !== undefined) $("rgShip").value = String(vals.rgShip);
    if (vals.rgFeeVat !== undefined) $("rgFeeVat").checked = Boolean(vals.rgFeeVat);
    if (vals.rgMonthlyFee !== undefined) $("rgMonthlyFee").checked = Boolean(vals.rgMonthlyFee);
    if (vals.targetMargin !== undefined) $("targetMargin").value = String(vals.targetMargin);
    if (vals.taxReserve !== undefined) $("taxReserve").value = String(vals.taxReserve);
  }

  function loadFromUrl() {
    const q = new URLSearchParams(window.location.search);
    const out = {};
    const numKeys = [
      ["qty", "monthlyQty"], ["sp", "salePrice"], ["cs", "customerShipping"],
      ["cp", "costPrice"], ["pk", "packCost"], ["ad", "adCost"],
      ["rr", "returnRate"], ["ns", "naverShipCost"], ["cr", "coupangRate"],
      ["rio", "rgInOut"], ["rs", "rgShip"], ["tm", "targetMargin"], ["tx", "taxReserve"],
    ];
    for (const [pk, field] of numKeys) {
      const raw = q.get(pk);
      if (raw === null || raw === "") continue;
      const v = Number(raw);
      if (Number.isFinite(v) && v >= 0) out[field] = v;
    }
    if (q.get("nt")) out.naverTierId = q.get("nt");
    if (q.get("nm")) out.naverModeId = q.get("nm");
    if (q.get("cc")) out.coupangCatId = q.get("cc");
    if (q.get("sz")) out.rocketSizeId = q.get("sz");
    if (q.get("vat") === "0") out.rgFeeVat = false;
    if (q.get("mf") === "0") out.rgMonthlyFee = false;
    applyValues(out);
  }

  function syncUrl(inp) {
    const q = new URLSearchParams();
    q.set("sp", String(inp.salePrice));
    q.set("cp", String(inp.costPrice));
    q.set("pk", String(inp.packCost));
    q.set("ad", String(inp.adCost));
    q.set("qty", String(inp.monthlyQty));
    q.set("nt", inp.naverTierId);
    q.set("nm", inp.naverModeId);
    q.set("ns", String(inp.naverShipCost));
    q.set("cr", (inp.coupangRate * 100).toFixed(1));
    q.set("sz", inp.rocketSizeId);
    q.set("vat", inp.rgFeeVat ? "1" : "0");
    q.set("mf", inp.rgMonthlyFee ? "1" : "0");
    window.history.replaceState(null, "", `${window.location.pathname}?${q.toString()}`);
  }

  function populateSelects() {
    $("naverTier").innerHTML = feeData.naver_npay_tiers.map((t) =>
      `<option value="${t.id}">${escapeHtml(t.label)} · ${t.rate_pct.toFixed(3)}%</option>`
    ).join("");
    $("naverMode").innerHTML = feeData.naver_sales_fee_modes.map((m) =>
      `<option value="${m.id}">${escapeHtml(m.label)} · ${m.rate_pct.toFixed(1)}%</option>`
    ).join("");
    $("coupangCat").innerHTML = feeData.coupang_categories.map((c) =>
      `<option value="${c.id}">${escapeHtml(c.label)} · ${c.rate_pct.toFixed(1)}%</option>`
    ).join("");
    $("rocketSize").innerHTML = feeData.rocket_sizes.map((s) =>
      `<option value="${s.id}">${escapeHtml(s.label)} (입출고 ${s.inbound_outbound.toLocaleString()} + 배송 ${s.shipping.toLocaleString()})</option>`
    ).join("");
  }

  function bindEvents() {
    const ids = [
      "skuName", "monthlyQty", "salePrice", "customerShipping", "costPrice",
      "packCost", "adCost", "returnRate", "naverTier", "naverMode", "naverShipCost",
      "coupangRate", "rgInOut", "rgShip", "rgFeeVat", "rgMonthlyFee",
      "targetMargin", "taxReserve",
    ];
    ids.forEach((id) => {
      $(id).addEventListener("input", render);
      $(id).addEventListener("change", render);
    });

    $("coupangCat").addEventListener("change", () => {
      const cat = feeData.coupang_categories.find((c) => c.id === $("coupangCat").value);
      if (cat && cat.id !== "custom") $("coupangRate").value = String(cat.rate_pct);
      render();
    });

    $("rocketSize").addEventListener("change", () => {
      const sz = feeData.rocket_sizes.find((s) => s.id === $("rocketSize").value);
      if (sz) {
        $("rgInOut").value = String(sz.inbound_outbound);
        $("rgShip").value = String(sz.shipping);
      }
      render();
    });

    $("addSkuBtn").addEventListener("click", () => {
      const inp = readInputs();
      const nv = calcNaver(inp);
      const rg = calcRocket(inp);
      skuList.push({
        name: inp.skuName,
        salePrice: inp.salePrice,
        costPrice: inp.costPrice,
        packCost: inp.packCost,
        adCost: inp.adCost,
        qty: inp.monthlyQty,
        naverProfit: nv.netProfit,
        naverMargin: nv.marginPct,
        naverBepRoas: nv.bepRoas || 0,
        rgProfit: rg.netProfit,
        rgMargin: rg.marginPct,
        rgBepRoas: rg.bepRoas || 0,
      });
      saveSkus();
      renderSkuTable();
    });

    $("clearSkusBtn").addEventListener("click", () => {
      skuList = [];
      saveSkus();
      renderSkuTable();
    });

    $("exportCsvBtn").addEventListener("click", exportCsv);
    $("resetBtn").addEventListener("click", () => {
      applyValues(DEFAULTS);
      render();
    });
    $("shareBtn").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        $("shareBtn").textContent = "복사됨!";
        setTimeout(() => { $("shareBtn").textContent = "링크 복사"; }, 1400);
      } catch {
        window.prompt("공유 링크:", window.location.href);
      }
    });
  }

  async function init() {
    const res = await fetch(DATA_URL);
    feeData = await res.json();
    $("feeDateBadge").textContent = `요율 기준: ${feeData.verified_date}`;
    $("disclaimerText").textContent = feeData.disclaimer;
    populateSelects();
    applyValues(DEFAULTS);
    loadFromUrl();
    loadSkus();
    bindEvents();
    render();
  }

  init().catch((err) => {
    $("winnerBanner").textContent = `요율 데이터를 불러오지 못했습니다: ${err.message}`;
  });
})();
