export interface OHLCV {
  date: string;
  symbol: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  adjClose: number;
}

export interface MarketDataFrame {
  symbols: string[];
  rows: OHLCV[];
  fetchedAt: string;
  lookbackDays: number;
}

export interface Signal {
  id: string;
  symbol: string;
  direction: "long" | "short";
  strength: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  positionSize: number;
  generatedAt: string;
  metadata: Record<string, unknown>;
}

export interface SignalResult {
  signals: Signal[];
  skipped: SkippedSignal[];
  model: string;
  generatedAt: string;
}

export interface SkippedSignal {
  symbol: string;
  reason: string;
}

export interface BacktestResult {
  sharpeRatio: number;
  maxDrawdown: number;
  neweyWestTStat: number;
  outOfSampleYears: number;
  totalReturn: number;
  winRate: number;
  period: { start: string; end: string };
}

export interface VerificationVerdict {
  pass: boolean;
  results: BacktestResult[];
  failedRules: string[];
  summary: string;
}

export interface Position {
  symbol: string;
  side: "long" | "short";
  quantity: number;
  entryPrice: number;
  currentPrice: number;
  unrealizedPnl: number;
  entryTime: string;
}

export interface BrokerInterface {
  sendOrders(signals: Signal[], maxPosition: number): Promise<string[]>;
  getPositions(): Promise<Position[]>;
  closeAll(): Promise<void>;
}

export interface PipelineState {
  read<T>(key: string): Promise<T | null>;
  write<T>(key: string, data: T): Promise<void>;
  append(key: string, text: string): Promise<void>;
}
