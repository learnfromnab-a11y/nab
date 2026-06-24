import { fetchMarketData } from "./fetcher";
import { state } from "../state";
import { UNIVERSE, LOOKBACK_DAYS } from "../config";
import type { MarketDataFrame } from "../types";

export async function ingestData(): Promise<MarketDataFrame> {
  console.log(`[ingest] fetching market data for ${UNIVERSE.length} symbols, lookback=${LOOKBACK_DAYS}d`);

  const data = await fetchMarketData(UNIVERSE, LOOKBACK_DAYS);

  console.log(`[ingest] fetched ${data.rows.length} rows for ${data.symbols.length} symbols`);

  await state.write("latest_data.parquet", data);
  console.log(`[ingest] wrote latest_data.parquet`);

  return data;
}
