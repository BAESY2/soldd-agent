# SolDD Agent — Grounded Solana Due-Diligence, "Why Did It Move?" & Pre-Trade Price-Check AI Agent + MCP Server

> Built for the **Superteam Earn × CoinGecko `Long Tail: AI Agents` Hackathon Track**.

**Live Web Agent Console:** [https://baesy2.github.io/soldd-agent/](https://baesy2.github.io/soldd-agent/)

![SolDD Agent Live UI](./demo-screenshot.png)

## What SolDD Agent Does
SolDD Agent executes a deterministic, 5-step autonomous research workflow combining **CoinGecko Market Data**, **CoinGecko Onchain (GeckoTerminal) Solana DEX Pools**, and **Solana Mainnet RPC** (`getAccountInfo` + `getTokenLargestAccounts`) so every single figure in its output is traceable to live data — zero hallucinated numbers:

1. **Token Due-Diligence Agent (`solana_token_due_diligence`)**: Audits any Solana ticker or SPL/Token-2022 mint address for live Mint/Freeze authorities, Top-1 / Top-5 / Top-20 holder concentration, combined Solana DEX liquidity, same-category CoinGecko comparables, and emits a **citation-linked Markdown memo** where every number links to CoinGecko, GeckoTerminal, or Solscan.
2. **"Why Did It Move?" Attribution (`solana_why_did_it_move`)**: Decomposes any token's 24h move against **SOL L1 beta**, **same-category peer average**, and **onchain buy/sell transaction flow** to identify whether a move is macro beta, sector rotation, or token-specific flow.
3. **Agent Pre-Trade Price Guardrail (`solana_agent_trade_price_check`)**: Compares an autonomous trading agent's proposed swap quote against live CoinGecko reference pricing and Solana pool liquidity depth, returning `SAFE_TO_EXECUTE`, `WARN_SLIPPAGE`, or `BLOCK_TRADE` before signing.
4. **Drop-In Native MCP Server (`mcp/server.mjs`)**: Zero-dependency JSON-RPC 2.0 `stdio` Model Context Protocol server ready for Claude Desktop, Cursor, or any MCP-compatible agent host.

## Quick Start (MCP Server & Tests)
```bash
# Run automated live CoinGecko + Solana Mainnet RPC + MCP protocol tests
npm test

# Run the stdio MCP server directly
npm start
```

### Claude Desktop / Cursor MCP Configuration
```json
{
  "mcpServers": {
    "soldd-agent": {
      "command": "node",
      "args": ["mcp/server.mjs"],
      "env": {
        "SOLANA_RPC_URL": "https://solana-rpc.publicnode.com"
      }
    }
  }
}
```

---
**More from the author:** [ZEC Route — non-custodial Zcash swaps](https://zecroute.com) · [ZecPocket — non-custodial ZEC wallet](https://zecpocket.com)
