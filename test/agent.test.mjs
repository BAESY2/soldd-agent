import test from "node:test";
import assert from "node:assert/strict";
import { runDueDiligenceAgent, evaluateSwapPriceGuard } from "../src/agent.mjs";
import { handleRpcRequest } from "../mcp/server.mjs";

test("Swap price guardrail flags extreme slippage & approves tight quote", () => {
  const safe = evaluateSwapPriceGuard({
    referencePriceUsd: 1.0,
    quotedExecutionPriceUsd: 1.002,
    tradeSizeUsd: 2000,
    topPoolLiquidityUsd: 5_000_000
  });
  assert.equal(safe.status, "SAFE_TO_EXECUTE");

  const blocked = evaluateSwapPriceGuard({
    referencePriceUsd: 1.0,
    quotedExecutionPriceUsd: 1.05,
    tradeSizeUsd: 50_000,
    topPoolLiquidityUsd: 100_000
  });
  assert.equal(blocked.status, "BLOCK_TRADE");
});

test("Live due-diligence agent audits JUP with CoinGecko + Solana Mainnet RPC", async () => {
  const report = await runDueDiligenceAgent("JUP", { tradeSizeUsd: 5000 });
  assert.equal(report.token.symbol, "JUP");
  assert.equal(report.onchain.exists, true);
  assert.equal(report.onchain.mintAuthority, null);
  assert.ok(report.score >= 50 && report.score <= 100);
  assert.ok(report.steps.length === 5);
  assert.ok(report.markdownMemo.includes("SolDD Agent Memo: Jupiter ($JUP)"));
  assert.ok(report.markdownMemo.includes("https://solscan.io/token/JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN"));
});

test("MCP server lists 3 tools and executes solana_agent_trade_price_check", async () => {
  const listRes = await handleRpcRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.equal(listRes.result.tools.length, 3);
  const callRes = await handleRpcRequest({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      name: "solana_agent_trade_price_check",
      arguments: { token: "RAY", quotedPriceUsd: 999.0, tradeSizeUsd: 10000 }
    }
  });
  assert.equal(callRes.result.structuredContent.status, "BLOCK_TRADE");
  assert.ok(callRes.result.content[0].text.includes("BLOCK_TRADE"));
});
