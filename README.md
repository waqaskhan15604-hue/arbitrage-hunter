# Crypto Arbitrage Scanner

A mobile-friendly, read-only cross-exchange spot scanner for Binance, MEXC and Bitget.

## Included files
- `server.js` — Express server and public exchange order-book fetcher
- `public/index.html` — Android-friendly scanner interface
- `package.json` — Node.js dependencies and start command
- `render.yaml` — Render deployment blueprint

## Run locally
Requires Node.js 18 or newer.

```bash
npm install
npm start
```

Open `http://localhost:3000` in a browser.

## Deploy on Render
1. Extract this ZIP and upload the project to a GitHub repository.
2. In Render, choose **New + → Web Service** and connect the repository.
3. Use **Build Command**: `npm install`
4. Use **Start Command**: `npm start`
5. Choose a free/paid instance as available and deploy.
6. Open the Render URL on your Android phone.

You can also use the included `render.yaml` with Render Blueprint deployment.

## How estimates work
For each pair and exchange direction, the server simulates buying the requested USDT notional against asks and selling the acquired base quantity against bids. It estimates weighted average prices, fees and net profit using the fee percentages entered in the interface. It uses public REST order-book snapshots.

## Important limitations
- No orders are placed; no API keys are requested or stored.
- Enter your actual fee tier and discounts manually.
- Withdrawal/deposit network availability is deliberately marked **manual verification required**. Do not infer transfer availability from a trading pair or order book.
- Withdrawal fees, network congestion, transfer delays, account restrictions, deposit holds, minimums, taxes and price changes between legs are not included.
- Public exchange endpoints can rate-limit requests or change. A failed exchange/pair is shown in the order-book table.
- A positive estimate is not a guaranteed profit or guaranteed fill.
