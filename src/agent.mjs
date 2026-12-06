/**
 * SolDD Agent — Grounded Solana Token Due-Diligence, "Why Did It Move?" Attribution,
 * and Pre-Trade Agent Price-Check Engine powered by CoinGecko API + Solana Mainnet RPC.
 *
 * Every quantitative claim in the output memo links directly to its authoritative source
 * (CoinGecko coin page, GeckoTerminal pool, or Solscan onchain mint account).
 */

const SOLANA_RPC = process.env.SOLANA_RPC_URL || "https://solana-rpc.publicnode.com";
const COINGECKO_BASE = "https://api.coingecko.com/api/v3";
const GECKOTERMINAL_BASE = "https://api.geckoterminal.com/api/v2";

export const SOLANA_TOKENS = [
  { symbol: "JUP", name: "Jupiter", cgId: "jupiter-exchange-solana", category: "DeFi & DEX", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  { symbol: "RAY", name: "Raydium", cgId: "raydium", category: "DeFi & DEX", mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R" },
  { symbol: "ORCA", name: "Orca", cgId: "orca", category: "DeFi & DEX", mint: "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE" },
  { symbol: "DRIFT", name: "Drift Protocol", cgId: "drift-protocol", category: "DeFi & DEX", mint: "DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7" },
  { symbol: "KMNO", name: "Kamino", cgId: "kamino", category: "DeFi & DEX", mint: "KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS" },
  { symbol: "JTO", name: "Jito", cgId: "jito-governance-token", category: "LST & Infra", mint: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL" },
  { symbol: "PYTH", name: "Pyth Network", cgId: "pyth-network", category: "DePIN & Infra", mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3" },
  { symbol: "RENDER", name: "Render", cgId: "render-token", category: "DePIN & Infra", mint: "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof" },
  { symbol: "BONK", name: "Bonk", cgId: "bonk", category: "Memecoins", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
  { symbol: "WIF", name: "dogwifhat", cgId: "dogwifcoin", category: "Memecoins", mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm" },
  { symbol: "POPCAT", name: "Popcat", cgId: "popcat", category: "Memecoins", mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr" }
];

const _cache = new Map();
function getCached(key, ttlMs = 180_000) {
  const hit = _cache.get(key);
  if (hit && Date.now() - hit.ts < ttlMs) return hit.val;
  return null;
}
function setCached(key, val) {
  _cache.set(key, { ts: Date.now(), val });
  return val;
}

function fmtUsd(n) {
  if (n == null || !Number.isFinite(n)) return "N/A";
  const abs = Math.abs(n);
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  if (abs >= 1) return `$${n.toFixed(4)}`;
  if (abs >= 0.0001) return `$${n.toFixed(6)}`;
  return `$${n.toExponential(2)}`;
}

function fmtPct(n) {
  if (n == null || !Number.isFinite(n)) return "N/A";
  return `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
}

export function resolveTokenInput(query) {
  const clean = String(query || "JUP").trim();
  const upper = clean.toUpperCase().replace(/^\$/, "");
  const bySymbol = SOLANA_TOKENS.find((t) => t.symbol === upper || t.name.toUpperCase() === upper || t.cgId === clean.toLowerCase());
  if (bySymbol) return { ...bySymbol, resolvedBy: "directory" };
  const byMint = SOLANA_TOKENS.find((t) => t.mint === clean);
  if (byMint) return { ...byMint, resolvedBy: "mint-directory" };
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(clean)) {
    return { symbol: clean.slice(0, 6) + "…", name: "Custom Solana Mint", cgId: null, category: "Custom Onchain", mint: clean, resolvedBy: "raw-mint" };
  }
  return { ...SOLANA_TOKENS[0], resolvedBy: "default" };
}

export async function fetchCoinGeckoMarketSnapshot() {
  const cached = getCached("cg-markets", 180_000);
  if (cached) return cached;
  const ids = ["solana", ...SOLANA_TOKENS.map((t) => t.cgId)].join(",");
  const url = `${COINGECKO_BASE}/coins/markets?vs_currency=usd&ids=${encodeURIComponent(ids)}&price_change_percentage=24h,7d`;
  const headers = { Accept: "application/json" };
  if (process.env.COINGECKO_API_KEY) {
    headers["x-cg-demo-api-key"] = process.env.COINGECKO_API_KEY;
  }
  const r = await fetch(url, { headers });
  if (!r.ok) {
    throw new Error(`CoinGecko markets HTTP ${r.status}`);
  }
  const rows = await r.json();
  const map = {};
  for (const row of rows) map[row.id] = row;
  return setCached("cg-markets", { fetchedAt: new Date().toISOString(), byId: map, list: rows });
}

export async function fetchSolanaOnchainAudit(mint) {
  const cached = getCached(`rpc-${mint}`, 120_000);
  if (cached) return cached;

  const rpcCall = async (method, params) => {
    const res = await fetch(SOLANA_RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
    });
    if (!res.ok) throw new Error(`Solana RPC ${method} HTTP ${res.status}`);
    const j = await res.json();
    if (j.error) throw new Error(`Solana RPC ${method}: ${j.error.message}`);
    return j.result;
  };

  const [acctRes, largestRes, rugRes] = await Promise.all([
    rpcCall("getAccountInfo", [mint, { encoding: "jsonParsed" }]),
    rpcCall("getTokenLargestAccounts", [mint]).catch(() => ({ value: [] })),
    fetch(`https://api.rugcheck.xyz/v1/tokens/${mint}/report`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
  ]);

  const val = acctRes?.value;
  if (!val) {
    return setCached(`rpc-${mint}`, { exists: false, mint });
  }
  const ownerProgram = val.owner;
  const isToken2022 = ownerProgram === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
  const parsed = val.data?.parsed?.info || {};
  const supplyRaw = Number(parsed.supply || 0);
  const decimals = Number(parsed.decimals || 0);
  const uiSupply = supplyRaw / Math.pow(10, decimals);

  let largest = (largestRes?.value || []).map((x) => ({
    address: x.address,
    uiAmount: Number(x.uiAmount || 0),
    pct: uiSupply > 0 ? (Number(x.uiAmount || 0) / uiSupply) * 100 : 0
  }));
  let holderSource = "Solana Mainnet RPC";
  if (largest.length === 0 && Array.isArray(rugRes?.topHolders) && rugRes.topHolders.length > 0) {
    largest = rugRes.topHolders.map((h) => ({
      address: h.address,
      uiAmount: Number(h.uiAmount || 0),
      pct: Number(h.pct || 0),
      insider: Boolean(h.insider)
    }));
    holderSource = "RugCheck Solana Indexer";
  }

  const top5Pct = largest.slice(0, 5).reduce((s, a) => s + a.pct, 0);
  const top20Pct = largest.slice(0, 20).reduce((s, a) => s + a.pct, 0);
  const top1Pct = largest[0]?.pct || 0;

  return setCached(`rpc-${mint}`, {
    exists: true,
    mint,
    ownerProgram,
    tokenStandard: isToken2022 ? "Token-2022" : "SPL Token",
    mintAuthority: parsed.mintAuthority || null,
    freezeAuthority: parsed.freezeAuthority || null,
    decimals,
    uiSupply,
    holderSource,
    totalHolders: rugRes?.totalHolders ?? null,
    top1Pct: Number(top1Pct.toFixed(2)),
    top5Pct: Number(top5Pct.toFixed(2)),
    top20Pct: Number(top20Pct.toFixed(2)),
    largestAccounts: largest.slice(0, 10),
    solscanUrl: `https://solscan.io/token/${mint}`
  });
}

export async function fetchOnchainDexLiquidity(mint) {
  const cached = getCached(`dex-${mint}`, 120_000);
  if (cached) return cached;

  // Primary: CoinGecko Onchain (GeckoTerminal)
  try {
    const r = await fetch(`${GECKOTERMINAL_BASE}/networks/solana/tokens/${mint}/pools?page=1`, {
      headers: { Accept: "application/json" }
    });
    if (r.ok) {
      const j = await r.json();
      const pools = (j.data || []).slice(0, 5).map((p) => {
        const a = p.attributes || {};
        return {
          poolAddress: a.address,
          name: a.name,
          dex: p.relationships?.dex?.data?.id || "solana-dex",
          priceUsd: Number(a.base_token_price_usd || 0),
          liquidityUsd: Number(a.reserve_in_usd || 0),
          volume24hUsd: Number(a.volume_usd?.h24 || 0),
          priceChange24h: Number(a.price_change_percentage?.h24 || 0),
          buys24h: Number(a.transactions?.h24?.buys || 0),
          sells24h: Number(a.transactions?.h24?.sells || 0),
          url: `https://www.geckoterminal.com/solana/pools/${a.address}`
        };
      });
      if (pools.length > 0) {
        return setCached(`dex-${mint}`, { source: "CoinGecko Onchain (GeckoTerminal)", pools });
      }
    }
  } catch {
    // fallback below
  }

  // Fallback: DexScreener
  const r2 = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${mint}`);
  if (!r2.ok) return { source: "unavailable", pools: [] };
  const j2 = await r2.json();
  const pools = (j2.pairs || [])
    .filter((p) => p.chainId === "solana")
    .sort((a, b) => Number(b.liquidity?.usd || 0) - Number(a.liquidity?.usd || 0))
    .slice(0, 5)
    .map((p) => ({
      poolAddress: p.pairAddress,
      name: `${p.baseToken?.symbol}/${p.quoteToken?.symbol}`,
      dex: p.dexId,
      priceUsd: Number(p.priceUsd || 0),
      liquidityUsd: Number(p.liquidity?.usd || 0),
      volume24hUsd: Number(p.volume?.h24 || 0),
      priceChange24h: Number(p.priceChange?.h24 || 0),
      buys24h: Number(p.txns?.h24?.buys || 0),
      sells24h: Number(p.txns?.h24?.sells || 0),
      url: p.url || `https://www.geckoterminal.com/solana/pools/${p.pairAddress}`
    }));
  return setCached(`dex-${mint}`, { source: "DexScreener fallback", pools });
}

export function evaluateSwapPriceGuard({ referencePriceUsd, quotedExecutionPriceUsd, tradeSizeUsd = 5000, topPoolLiquidityUsd = 0 }) {
  if (!referencePriceUsd || !quotedExecutionPriceUsd) {
    return { status: "UNKNOWN", spreadBps: null, estPoolImpactBps: null, recommendation: "Insufficient price data" };
  }
  const spreadBps = ((quotedExecutionPriceUsd - referencePriceUsd) / referencePriceUsd) * 10_000;
  const absSpread = Math.abs(spreadBps);
  const estPoolImpactBps = topPoolLiquidityUsd > 0 ? (tradeSizeUsd / (topPoolLiquidityUsd * 0.5)) * 10_000 : null;

  let status = "SAFE_TO_EXECUTE";
  let recommendation = "Quote aligns with CoinGecko reference market price within normal DEX tolerances.";
  if (absSpread > 250 || (estPoolImpactBps != null && estPoolImpactBps > 300)) {
    status = "BLOCK_TRADE";
    recommendation = "Quote deviates sharply from CoinGecko reference or exceeds safe liquidity impact (>250 bps). Split order or abort.";
  } else if (absSpread > 75 || (estPoolImpactBps != null && estPoolImpactBps > 100)) {
    status = "WARN_SLIPPAGE";
    recommendation = "Moderate deviation (75-250 bps) vs CoinGecko market reference. Tighten slippage tolerance or route via Jupiter.";
  }

  return {
    status,
    referencePriceUsd,
    quotedExecutionPriceUsd,
    spreadBps: Number(spreadBps.toFixed(1)),
    tradeSizeUsd,
    estPoolImpactBps: estPoolImpactBps != null ? Number(estPoolImpactBps.toFixed(1)) : null,
    recommendation
  };
}

export async function runDueDiligenceAgent(query, options = {}) {
  const startedAt = Date.now();
  const steps = [];
  const token = resolveTokenInput(query);
  steps.push({ step: 1, tool: "resolve_token_identity", status: "ok", detail: `Resolved ${token.symbol} (${token.mint.slice(0, 6)}…${token.mint.slice(-4)}) in category "${token.category}"` });

  let marketSnap = null;
  try {
    marketSnap = await fetchCoinGeckoMarketSnapshot();
    steps.push({ step: 2, tool: "coingecko_markets_api", status: "ok", detail: `Fetched live CoinGecko markets snapshot (${marketSnap.list.length} Solana benchmark assets)` });
  } catch (err) {
    steps.push({ step: 2, tool: "coingecko_markets_api", status: "degraded", detail: err.message });
  }

  const [onchain, dex] = await Promise.all([
    fetchSolanaOnchainAudit(token.mint),
    fetchOnchainDexLiquidity(token.mint)
  ]);

  steps.push({
    step: 3,
    tool: "solana_mainnet_rpc",
    status: onchain.exists ? "ok" : "warn",
    detail: onchain.exists
      ? `${onchain.tokenStandard} verified | MintAuth=${onchain.mintAuthority ? "LIVE" : "REVOKED"} | FreezeAuth=${onchain.freezeAuthority ? "LIVE" : "REVOKED"} | Top-20=${onchain.top20Pct}%`
      : "Mint account not found on Solana Mainnet"
  });

  const topPool = dex.pools[0] || null;
  const totalLiquidityUsd = dex.pools.reduce((s, p) => s + p.liquidityUsd, 0);
  const totalDexVol24h = dex.pools.reduce((s, p) => s + p.volume24hUsd, 0);
  const totalBuys = dex.pools.reduce((s, p) => s + p.buys24h, 0);
  const totalSells = dex.pools.reduce((s, p) => s + p.sells24h, 0);
  const buyRatioPct = totalBuys + totalSells > 0 ? (totalBuys / (totalBuys + totalSells)) * 100 : 50;

  steps.push({
    step: 4,
    tool: "coingecko_onchain_pools",
    status: dex.pools.length ? "ok" : "warn",
    detail: `${dex.source}: ${dex.pools.length} top Solana pools | Combined Liq ${fmtUsd(totalLiquidityUsd)} | 24h Buy Flow ${buyRatioPct.toFixed(1)}%`
  });

  const cgRow = token.cgId && marketSnap?.byId?.[token.cgId] ? marketSnap.byId[token.cgId] : null;
  const solRow = marketSnap?.byId?.solana || null;

  const priceUsd = cgRow?.current_price ?? topPool?.priceUsd ?? null;
  const chg24h = cgRow?.price_change_percentage_24h ?? topPool?.priceChange24h ?? null;
  const chg7d = cgRow?.price_change_percentage_7d_in_currency ?? null;
  const mcapUsd = cgRow?.market_cap ?? null;
  const vol24hUsd = cgRow?.total_volume ?? totalDexVol24h;

  // Same-category comparables
  const peers = SOLANA_TOKENS.filter((t) => t.category === token.category && t.mint !== token.mint && marketSnap?.byId?.[t.cgId]).map((t) => {
    const r = marketSnap.byId[t.cgId];
    return {
      symbol: t.symbol,
      name: t.name,
      cgUrl: `https://www.coingecko.com/en/coins/${t.cgId}`,
      priceUsd: r.current_price,
      mcapUsd: r.market_cap,
      chg24h: r.price_change_percentage_24h,
      chg7d: r.price_change_percentage_7d_in_currency
    };
  });

  const solChg24h = solRow?.price_change_percentage_24h ?? null;
  const peerAvg24h = peers.length ? peers.reduce((s, p) => s + (p.chg24h || 0), 0) / peers.length : null;
  const vsSol24h = chg24h != null && solChg24h != null ? chg24h - solChg24h : null;
  const vsSector24h = chg24h != null && peerAvg24h != null ? chg24h - peerAvg24h : null;

  // Risk & Grounded Score (0-100)
  let score = 100;
  const flags = [];
  if (!onchain.exists) {
    score -= 60;
    flags.push({ severity: "HIGH", code: "MINT_NOT_FOUND", message: "Mint account does not exist on Solana Mainnet." });
  } else {
    if (onchain.mintAuthority) {
      score -= 25;
      flags.push({ severity: "HIGH", code: "MINT_AUTH_LIVE", message: `Mint authority is still active (${onchain.mintAuthority.slice(0, 8)}…) — supply can be inflated.` });
    }
    if (onchain.freezeAuthority) {
      score -= 20;
      flags.push({ severity: "HIGH", code: "FREEZE_AUTH_LIVE", message: `Freeze authority is active (${onchain.freezeAuthority.slice(0, 8)}…) — holder accounts can be frozen.` });
    }
    if (onchain.top5Pct > 65) {
      score -= 15;
      flags.push({ severity: "MEDIUM", code: "CONCENTRATED_TOP5", message: `Top-5 token accounts hold ${onchain.top5Pct}% of supply (note: may include CEX vaults/bridges/LP).` });
    }
  }
  if (totalLiquidityUsd < 100_000) {
    score -= 25;
    flags.push({ severity: "HIGH", code: "THIN_LIQUIDITY", message: `Combined top-5 Solana DEX liquidity is only ${fmtUsd(totalLiquidityUsd)} — high slippage risk.` });
  } else if (totalLiquidityUsd < 1_000_000) {
    score -= 10;
    flags.push({ severity: "MEDIUM", code: "MODERATE_LIQUIDITY", message: `Top-5 Solana DEX liquidity is ${fmtUsd(totalLiquidityUsd)}.` });
  }
  if (mcapUsd && vol24hUsd && vol24hUsd / mcapUsd > 1.5) {
    flags.push({ severity: "INFO", code: "HIGH_TURNOVER", message: `Elevated 24h turnover (${((vol24hUsd / mcapUsd) * 100).toFixed(1)}% Vol/MCap) indicates active catalyst or speculative flow.` });
  }
  score = Math.max(0, Math.min(100, score));
  const verdict = score >= 80 ? "PASS" : score >= 55 ? "CAUTION" : "HIGH_RISK";

  // "Why Did It Move?" attribution
  let primaryDriver = "Broad Solana L1 Beta";
  if (vsSol24h != null && Math.abs(vsSol24h) >= 4) {
    if (vsSector24h != null && Math.abs(vsSector24h) < Math.abs(vsSol24h) * 0.5) {
      primaryDriver = `Sector Rotation (${token.category})`;
    } else {
      primaryDriver = chg24h >= 0 ? "Token-Specific Inflow / Catalyst" : "Token-Specific Outflow / Profit-Taking";
    }
  }
  const whySummary =
    chg24h == null
      ? "24h price-change data unavailable."
      : `${token.symbol} moved ${fmtPct(chg24h)} over 24h vs SOL (${fmtPct(solChg24h)})` +
        (peerAvg24h != null ? ` and ${token.category} peers (${fmtPct(peerAvg24h)} avg)` : "") +
        `. Primary attribution: ${primaryDriver}. Onchain top pools show ${buyRatioPct.toFixed(1)}% buy-side transaction share (${totalBuys} buys vs ${totalSells} sells) across ${fmtUsd(totalDexVol24h)} DEX volume.`;

  // Pre-trade Agent Price Check (compare top DEX pool price or user-supplied quote vs CoinGecko market reference)
  const quotedPrice = options.quotedPriceUsd ?? topPool?.priceUsd ?? priceUsd;
  const swapGuard = evaluateSwapPriceGuard({
    referencePriceUsd: priceUsd,
    quotedExecutionPriceUsd: quotedPrice,
    tradeSizeUsd: options.tradeSizeUsd ?? 5000,
    topPoolLiquidityUsd: topPool?.liquidityUsd ?? totalLiquidityUsd
  });

  steps.push({
    step: 5,
    tool: "synthesize_grounded_memo",
    status: "ok",
    detail: `Verdict=${verdict} (${score}/100) | TradeGuard=${swapGuard.status} | Completed in ${Date.now() - startedAt}ms`
  });

  const cgLink = token.cgId ? `https://www.coingecko.com/en/coins/${token.cgId}` : topPool?.url || onchain.solscanUrl;
  const poolLink = topPool?.url || `https://www.geckoterminal.com/solana/tokens/${token.mint}`;

  const markdownMemo = [
    `# SolDD Agent Memo: ${token.name} ($${token.symbol})`,
    `_Generated ${new Date().toISOString()} · Verdict: **${verdict} (${score}/100)**_`,
    ``,
    `## 1. Grounded Market Snapshot`,
    `- **Spot Price:** [${fmtUsd(priceUsd)}](${cgLink}) ([24h: ${fmtPct(chg24h)}](${cgLink}) | 7d: ${fmtPct(chg7d)})`,
    `- **Market Cap / 24h Vol:** [${fmtUsd(mcapUsd)}](${cgLink}) / [${fmtUsd(vol24hUsd)}](${cgLink})`,
    `- **Top Solana DEX Pool:** [${topPool ? `${topPool.name} on ${topPool.dex}` : "N/A"}](${poolLink}) — Liquidity [${fmtUsd(topPool?.liquidityUsd)}](${poolLink}), Combined Top-5 Liquidity [${fmtUsd(totalLiquidityUsd)}](${poolLink})`,
    ``,
    `## 2. "Why Did It Move?" Attribution`,
    `- **Primary Driver:** ${primaryDriver}`,
    `- **Relative Performance (24h):** vs SOL [${fmtPct(vsSol24h)}](https://www.coingecko.com/en/coins/solana) · vs ${token.category} peers [${fmtPct(vsSector24h)}](${cgLink})`,
    `- **Onchain Order Flow (24h):** [${buyRatioPct.toFixed(1)}% buys](${poolLink}) (${totalBuys} buys / ${totalSells} sells)`,
    ``,
    `## 3. Solana Mainnet Onchain Security & Concentration`,
    `- **Token Program:** [${onchain.tokenStandard || "Unknown"}](${onchain.solscanUrl})`,
    `- **Mint Authority:** [${onchain.mintAuthority ? "ACTIVE (" + onchain.mintAuthority.slice(0, 8) + "…)" : "REVOKED (Safe)"}](${onchain.solscanUrl})`,
    `- **Freeze Authority:** [${onchain.freezeAuthority ? "ACTIVE (" + onchain.freezeAuthority.slice(0, 8) + "…)" : "REVOKED (Safe)"}](${onchain.solscanUrl})`,
    `- **Largest Token Accounts:** Top-1 [${onchain.top1Pct ?? "N/A"}%](${onchain.solscanUrl}) · Top-5 [${onchain.top5Pct ?? "N/A"}%](${onchain.solscanUrl}) · Top-20 [${onchain.top20Pct ?? "N/A"}%](${onchain.solscanUrl})`,
    ``,
    `## 4. Agent Pre-Trade Price Guardrail ($${(options.tradeSizeUsd ?? 5000).toLocaleString()} Order)`,
    `- **Decision:** **${swapGuard.status}** (Spread vs CoinGecko: ${swapGuard.spreadBps ?? "N/A"} bps | Est. Pool Impact: ${swapGuard.estPoolImpactBps ?? "N/A"} bps)`,
    `- **Guidance:** ${swapGuard.recommendation}`,
    ``,
    `## 5. Same-Category Comparables (${token.category})`,
    ...(peers.length
      ? peers.map((p) => `- [**$${p.symbol}**](${p.cgUrl}): ${fmtUsd(p.priceUsd)} | MCap ${fmtUsd(p.mcapUsd)} | 24h ${fmtPct(p.chg24h)} | 7d ${fmtPct(p.chg7d)}`)
      : ["- No directory comparables available for custom mint."]),
    ``,
    `## 6. Risk Flags`,
    ...(flags.length ? flags.map((f) => `- **[${f.severity}] ${f.code}:** ${f.message}`) : ["- No critical onchain or liquidity red flags detected."])
  ].join("\n");

  return {
    token,
    verdict,
    score,
    latencyMs: Date.now() - startedAt,
    steps,
    market: { priceUsd, chg24h, chg7d, mcapUsd, vol24hUsd, solChg24h, peerAvg24h, vsSol24h, vsSector24h, cgLink },
    onchain,
    dex: { source: dex.source, totalLiquidityUsd, totalDexVol24h, totalBuys, totalSells, buyRatioPct: Number(buyRatioPct.toFixed(1)), pools: dex.pools },
    whyDidItMove: { primaryDriver, summary: whySummary },
    swapGuard,
    comparables: peers,
    flags,
    markdownMemo
  };
}
