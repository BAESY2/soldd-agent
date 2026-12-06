#!/usr/bin/env node
/**
 * SolDD MCP Server — Zero-dependency Model Context Protocol (JSON-RPC 2.0 over stdio)
 * Exposes 3 grounded Solana + CoinGecko agent tools to Claude Desktop, Cursor, or any MCP host:
 *   1. solana_token_due_diligence
 *   2. solana_why_did_it_move
 *   3. solana_agent_trade_price_check
 */

import readline from "node:readline";
import { runDueDiligenceAgent } from "../src/agent.mjs";

const TOOLS = [
  {
    name: "solana_token_due_diligence",
    description:
      "Run a grounded multi-source due-diligence audit on any Solana token (ticker or mint address). Combines CoinGecko market data, GeckoTerminal Solana pools, and Solana Mainnet RPC mint/freeze authority and Top-20 holder concentration into a citation-linked memo.",
    inputSchema: {
      type: "object",
      properties: {
        token: { type: "string", description: "Solana ticker (e.g. JUP, RAY, BONK, WIF) or SPL mint address" }
      },
      required: ["token"]
    }
  },
  {
    name: "solana_why_did_it_move",
    description:
      "Explain why a Solana token moved over the last 24h by decomposing its move against SOL L1 beta, same-category peers, and onchain buy/sell pool order flow with live CoinGecko citations.",
    inputSchema: {
      type: "object",
      properties: {
        token: { type: "string", description: "Solana ticker or SPL mint address" }
      },
      required: ["token"]
    }
  },
  {
    name: "solana_agent_trade_price_check",
    description:
      "Pre-trade safety guardrail for autonomous Solana trading agents. Compares an agent's swap quote price against live CoinGecko reference pricing and Solana pool liquidity depth to return SAFE_TO_EXECUTE, WARN_SLIPPAGE, or BLOCK_TRADE.",
    inputSchema: {
      type: "object",
      properties: {
        token: { type: "string", description: "Solana ticker or SPL mint address" },
        quotedPriceUsd: { type: "number", description: "Proposed swap execution price in USD" },
        tradeSizeUsd: { type: "number", description: "Order notional size in USD (default 5000)" }
      },
      required: ["token", "quotedPriceUsd"]
    }
  }
];

function writeMessage(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

export async function handleRpcRequest(req) {
  const { id, method, params } = req;
  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "soldd-agent-mcp", version: "1.0.0" }
      }
    };
  }
  if (method === "notifications/initialized") {
    return null;
  }
  if (method === "tools/list") {
    return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
  }
  if (method === "tools/call") {
    const name = params?.name;
    const args = params?.arguments || {};
    try {
      if (name === "solana_token_due_diligence") {
        const report = await runDueDiligenceAgent(args.token || "JUP");
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: report.markdownMemo }],
            structuredContent: {
              verdict: report.verdict,
              score: report.score,
              flags: report.flags,
              onchain: report.onchain,
              market: report.market
            }
          }
        };
      }
      if (name === "solana_why_did_it_move") {
        const report = await runDueDiligenceAgent(args.token || "JUP");
        const text = `**Why Did $${report.token.symbol} Move?**\n- Primary Driver: ${report.whyDidItMove.primaryDriver}\n- Analysis: ${report.whyDidItMove.summary}\n- Source: ${report.market.cgLink}`;
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text }],
            structuredContent: report.whyDidItMove
          }
        };
      }
      if (name === "solana_agent_trade_price_check") {
        const report = await runDueDiligenceAgent(args.token || "JUP", {
          quotedPriceUsd: Number(args.quotedPriceUsd),
          tradeSizeUsd: Number(args.tradeSizeUsd || 5000)
        });
        const g = report.swapGuard;
        const text = `**Trade Price Check ($${report.token.symbol})**: **${g.status}**\n- CoinGecko Reference: $${g.referencePriceUsd}\n- Quoted Price: $${g.quotedExecutionPriceUsd}\n- Spread: ${g.spreadBps} bps | Est. Pool Impact: ${g.estPoolImpactBps} bps\n- Guidance: ${g.recommendation}`;
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text }],
            structuredContent: g
          }
        };
      }
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown tool: ${name}` } };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        result: { isError: true, content: [{ type: "text", text: `Error: ${err.message}` }] }
      };
    }
  }
  return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } };
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}`) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed);
      const res = await handleRpcRequest(req);
      if (res) writeMessage(res);
    } catch (err) {
      writeMessage({ jsonrpc: "2.0", id: null, error: { code: -32700, message: err.message } });
    }
  });
}
