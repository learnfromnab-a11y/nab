import yahooFinance from "yahoo-finance2";
import type { OHLCV, MarketDataFrame } from "../types";

export async function fetchMarketData(
  symbols: string[],
  lookbackDays: number
): Promise<MarketDataFrame> {
  const endDate = new Date();
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - lookbackDays);

  const period1 = startDate.toISOString().split("T")[0];
  const period2 = endDate.toISOString().split("T")[0];

  const rows: OHLCV[] = [];
  const errors: { symbol: string; error: string }[] = [];

  for (const symbol of symbols) {
    try {
      const result = await yahooFinance.historical(symbol, {
        period1,
        period2,
        interval: "1d",
      }) as Array<{
        date: Date;
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number;
        adjClose?: number;
      }>;

      for (const bar of result) {
        rows.push({
          date: bar.date.toISOString().split("T")[0],
          symbol,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
          adjClose: bar.adjClose ?? bar.close,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push({ symbol, error: msg });
      console.error(`[fetcher] failed to fetch ${symbol}: ${msg}`);
    }
  }

  if (errors.length > 0) {
    console.warn(
      `[fetcher] ${errors.length}/${symbols.length} symbols had errors`
    );
  }

  rows.sort((a, b) => a.date.localeCompare(b.date) || a.symbol.localeCompare(b.symbol));

  return {
    symbols: symbols.filter((s) => !errors.some((e) => e.symbol === s)),
    rows,
    fetchedAt: new Date().toISOString(),
    lookbackDays,
  };
}
