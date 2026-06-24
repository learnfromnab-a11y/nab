import type { OHLCV } from "../types";

export interface RegressionResult {
  alpha: number;
  beta: number;
  tStatAlpha: number;
  tStatBeta: number;
  rSquared: number;
  residuals: number[];
  prediction: number;
}

export function ols(y: number[], X: number[]): RegressionResult {
  const n = y.length;
  if (n < 3) {
    return {
      alpha: 0,
      beta: 0,
      tStatAlpha: 0,
      tStatBeta: 0,
      rSquared: 0,
      residuals: y.map(() => 0),
      prediction: 0,
    };
  }

  const xMean = X.reduce((s, v) => s + v, 0) / n;
  const yMean = y.reduce((s, v) => s + v, 0) / n;

  let ssXX = 0;
  let ssXY = 0;
  for (let i = 0; i < n; i++) {
    ssXX += (X[i] - xMean) ** 2;
    ssXY += (X[i] - xMean) * (y[i] - yMean);
  }

  const beta = ssXX > 0 ? ssXY / ssXX : 0;
  const alpha = yMean - beta * xMean;

  const residuals = y.map((yi, i) => yi - (alpha + beta * X[i]));
  const sse = residuals.reduce((s, r) => s + r ** 2, 0);
  const sst = y.reduce((s, yi) => s + (yi - yMean) ** 2, 0);
  const rSquared = sst > 0 ? 1 - sse / sst : 0;

  const mse = sse / (n - 2);
  const seAlpha = Math.sqrt(
    mse * (1 / n + xMean ** 2 / ssXX)
  );
  const seBeta = ssXX > 0 ? Math.sqrt(mse / ssXX) : 0;

  const tStatAlpha = seAlpha > 0 ? alpha / seAlpha : 0;
  const tStatBeta = seBeta > 0 ? beta / seBeta : 0;

  const prediction = alpha + beta * (X[n - 1] + 1);

  return { alpha, beta, tStatAlpha, tStatBeta, rSquared, residuals, prediction };
}

export function computeReturns(rows: OHLCV[]): number[] {
  const returns: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    returns.push((rows[i].close - rows[i - 1].close) / rows[i - 1].close);
  }
  return returns;
}

export function computeVolumeChanges(rows: OHLCV[]): number[] {
  const changes: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1].volume || 1;
    changes.push((rows[i].volume - prev) / prev);
  }
  return changes;
}

export interface SymbolAnalysis {
  symbol: string;
  priceRegression: RegressionResult;
  volumeRegression: RegressionResult;
  momentum: number;
  volatility: number;
  avgReturn: number;
  sharpe: number;
}

export function analyzeSymbol(rows: OHLCV[]): SymbolAnalysis {
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const returns = computeReturns(sorted);
  const volumeChanges = computeVolumeChanges(sorted);

  const timeIndex = returns.map((_, i) => i);
  const priceRegression = ols(returns, timeIndex);
  const volumeRegression = ols(
    returns,
    volumeChanges.length === returns.length
      ? volumeChanges
      : timeIndex
  );

  const avgReturn =
    returns.length > 0 ? returns.reduce((s, r) => s + r, 0) / returns.length : 0;
  const variance =
    returns.length > 0
      ? returns.reduce((s, r) => s + (r - avgReturn) ** 2, 0) / returns.length
      : 0;
  const volatility = Math.sqrt(variance);
  const sharpe =
    volatility > 0 ? (avgReturn / volatility) * Math.sqrt(252) : 0;

  const momentum =
    sorted.length >= 2
      ? (sorted[sorted.length - 1].close - sorted[0].close) / sorted[0].close
      : 0;

  return {
    symbol: sorted[0]?.symbol ?? "",
    priceRegression,
    volumeRegression,
    momentum,
    volatility,
    avgReturn,
    sharpe,
  };
}
