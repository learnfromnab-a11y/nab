export const UNIVERSE = [
  "AAPL",
  "MSFT",
  "GOOGL",
  "AMZN",
  "NVDA",
  "META",
  "TSLA",
  "BRK-B",
  "JPM",
  "V",
  "UNH",
  "XOM",
  "JNJ",
  "WMT",
  "PG",
  "MA",
  "HD",
  "CVX",
  "LLY",
  "ABBV",
];

export const INGESTION_INTERVAL_MS = 60 * 60 * 1000; // 1 hour
export const RISK_MONITOR_INTERVAL_MS = 60 * 1000; // 1 minute
export const LOOKBACK_DAYS = 30;
export const MAX_POSITION_SIZE = 0.02; // 2% of capital
export const MAX_DRAWDOWN_THRESHOLD = 0.05; // 5%
export const MAX_SECTOR_EXPOSURE = 0.30; // 30%

export const FOMC_DATES_2026 = [
  "2026-01-28",
  "2026-03-18",
  "2026-05-06",
  "2026-06-17",
  "2026-07-29",
  "2026-09-16",
  "2026-11-04",
  "2026-12-16",
];

export const VERIFICATION_RULES = {
  minSharpeRatio: 1.5,
  maxDrawdown: 0.10,
  minNeweyWestTStat: 2.0,
  minOutOfSampleYears: 2,
  requiredPassingBacktests: 3,
  totalBacktests: 5,
} as const;

export const DATA_DIR = process.env.TRADING_DATA_DIR || "./data/trading";
