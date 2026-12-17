const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
app.use(express.static(path.join(__dirname, "public")));

const DEFAULT_SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT", "DOGEUSDT"];
const EXCHANGES = ["Binance", "MEXC", "Bitget"];

async function jsonFetch(url) {
  const response = await fetch(url, { headers: { "User-Agent": "ReadOnly-Arbitrage-Scanner/1.0" } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function getBook(exchange, symbol) {
  let url;
  if (exchange === "Binance") {
    url = `https://api.binance.com/api/v3/depth?symbol=${encodeURIComponent(symbol)}&limit=100`;
  } else if (exchange === "MEXC") {
    url = `https://api.mexc.com/api/v3/depth?symbol=${encodeURIComponent(symbol)}&limit=100`;
  } else {
    url = `https://api.bitget.com/api/v2/spot/market/orderbook?symbol=${encodeURIComponent(symbol)}&type=step0&limit=100`;
  }
  const data = await jsonFetch(url);
  if (exchange === "Bitget") {
    if (data.code !== "00000" || !data.data) throw new Error(data.msg || "Bitget returned no order book");
    return { bids: data.data.bids || [], asks: data.data.asks || [] };
  }
  return { bids: data.bids || [], asks: data.asks || [] };
}

function vwap(levels, target) {
  let remaining = target, quote = 0, base = 0;
  for (const level of levels) {
    const price = Number(level[0]), qty = Number(level[1]);
    if (!(price > 0 && qty > 0)) continue;
    const take = Math.min(remaining, qty);
    quote += take * price;
    base += take;
    remaining -= take;
    if (remaining <= 1e-12) break;
  }
  if (remaining > 1e-8 || base <= 0) return null;
  return { average: quote / base, base, quote };
}

function topPrice(levels) { return levels.length ? Number(levels[0][0]) : null; }

app.get("/api/health", (_req, res) => res.json({ ok: true, exchanges: EXCHANGES }));

app.get("/api/scan", async (req, res) => {
  const symbols = (req.query.symbols || DEFAULT_SYMBOLS.join(","))
    .split(",").map(s => s.trim().toUpperCase()).filter(s => /^[A-Z0-9]{5,20}$/.test(s)).slice(0, 12);
  const amount = Math.max(10, Math.min(100000, Number(req.query.amount) || 100));
  const fees = {
    Binance: Math.max(0, Number(req.query.binanceFee) ?? 0.1) / 100,
    MEXC: Math.max(0, Number(req.query.mexcFee) ?? 0.1) / 100,
    Bitget: Math.max(0, Number(req.query.bitgetFee) ?? 0.1) / 100
  };

  const tasks = [];
  for (const symbol of symbols) for (const exchange of EXCHANGES) {
    tasks.push((async () => {
      try {
        const book = await getBook(exchange, symbol);
        return { exchange, symbol, ...book, error: null };
      } catch (e) {
        return { exchange, symbol, bids: [], asks: [], error: e.message };
      }
    })());
  }
  const results = await Promise.all(tasks);
  const books = {};
  for (const b of results) books[`${b.symbol}:${b.exchange}`] = b;

  const opportunities = [];
  for (const symbol of symbols) {
    for (const buyExchange of EXCHANGES) for (const sellExchange of EXCHANGES) {
      if (buyExchange === sellExchange) continue;
      const buy = books[`${symbol}:${buyExchange}`], sell = books[`${symbol}:${sellExchange}`];
      if (!buy || !sell || buy.error || sell.error || !buy.asks.length || !sell.bids.length) continue;

      // Spend the requested quote-currency amount against asks, then sell the acquired base quantity against bids.
      let remainingQuote = amount, acquiredBase = 0, buyCost = 0, buyLevels = 0;
      for (const [p0, q0] of buy.asks) {
        const p = Number(p0), q = Number(q0);
        if (!(p > 0 && q > 0)) continue;
        const spend = Math.min(remainingQuote, p * q);
        acquiredBase += spend / p;
        buyCost += spend;
        remainingQuote -= spend;
        buyLevels++;
        if (remainingQuote <= 1e-8) break;
      }
      if (remainingQuote > 1e-6 || acquiredBase <= 0) continue;

      let remainingBase = acquiredBase, sellRevenue = 0, sellLevels = 0;
      for (const [p0, q0] of sell.bids) {
        const p = Number(p0), q = Number(q0);
        if (!(p > 0 && q > 0)) continue;
        const take = Math.min(remainingBase, q);
        sellRevenue += take * p;
        remainingBase -= take;
        sellLevels++;
        if (remainingBase <= 1e-12) break;
      }
      if (remainingBase > 1e-8) continue;

      const buyFee = buyCost * fees[buyExchange];
      const sellFee = sellRevenue * fees[sellExchange];
      const net = sellRevenue - sellFee - buyCost - buyFee;
      const gross = sellRevenue - buyCost;
      opportunities.push({
        symbol, buyExchange, sellExchange,
        buyPrice: buyCost / acquiredBase,
        sellPrice: sellRevenue / acquiredBase,
        amount, baseAmount: acquiredBase,
        grossProfit: gross, fees: buyFee + sellFee, netProfit: net,
        netPercent: net / amount * 100,
        buyLevels, sellLevels,
        buyBestAsk: topPrice(buy.asks), sellBestBid: topPrice(sell.bids)
      });
    }
  }
  opportunities.sort((a, b) => b.netProfit - a.netProfit);
  res.json({
    updatedAt: new Date().toISOString(), amount, symbols,
    books: results.map(b => ({
      exchange: b.exchange, symbol: b.symbol, error: b.error,
      bestBid: topPrice(b.bids), bestAsk: topPrice(b.asks),
      bidLiquidityTop: b.bids.slice(0, 10).reduce((s, x) => s + Number(x[0]) * Number(x[1]), 0),
      askLiquidityTop: b.asks.slice(0, 10).reduce((s, x) => s + Number(x[0]) * Number(x[1]), 0)
    })),
    opportunities,
    notice: "Estimates use public order-book snapshots and the fee rates entered in the app. They exclude transfer costs, funding/withdrawal delays, taxes and price movement between execution legs."
  });
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.listen(PORT, () => console.log(`Scanner running on port ${PORT}`));
