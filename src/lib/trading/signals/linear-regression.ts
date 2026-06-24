import type { OHLCV } from "../types";

export interface RegressionResult {
  alpha: number;
  beta: number;
  tStatAlpha: number;
  tStatBeta: number;
  hacTStatAlpha: number;
  hacTStatBeta: number;
  rSquared: number;
  residuals: number[];
  prediction: number;
}

function bartlettWeight(lag: number, maxLags: number): number {
  return 1 - lag / (maxLags + 1);
}

/**
 * HAC (Newey-West) covariance matrix for OLS with constant + 1 regressor.
 * Matches statsmodels OLS().fit(cov_type='HAC', cov_kwds={'maxlags': maxLags}).
 *
 * For the model y = a + b*x + e with design matrix Z = [1, x]:
 *   V_HAC = (Z'Z)^{-1} S (Z'Z)^{-1}
 * where S = Gamma_0 + sum_{l=1}^{maxLags} w(l) * (Gamma_l + Gamma_l')
 * and Gamma_l = sum_{t=l+1}^{n} (z_t * e_t) (z_{t-l} * e_{t-l})'
 */
function hacCovariance(
  X: number[],
  residuals: number[],
  maxLags: number
): { seAlpha: number; seBeta: number } {
  const n = residuals.length;

  // Z'Z and its inverse for [1, x] design
  let s00 = 0, s01 = 0, s11 = 0;
  for (let i = 0; i < n; i++) {
    s00 += 1;
    s01 += X[i];
    s11 += X[i] * X[i];
  }
  const det = s00 * s11 - s01 * s01;
  if (Math.abs(det) < 1e-15) {
    return { seAlpha: 0, seBeta: 0 };
  }
  // (Z'Z)^{-1}
  const inv00 = s11 / det;
  const inv01 = -s01 / det;
  const inv11 = s00 / det;

  // S = Gamma_0 + sum of weighted (Gamma_l + Gamma_l')
  // Each Gamma_l is 2x2: sum_t z_t*e_t * z_{t-l}*e_{t-l}'
  let g00 = 0, g01 = 0, g10 = 0, g11 = 0;

  // Gamma_0
  for (let t = 0; t < n; t++) {
    const ze0 = residuals[t];        // 1 * e_t
    const ze1 = X[t] * residuals[t]; // x_t * e_t
    g00 += ze0 * ze0;
    g01 += ze0 * ze1;
    g10 += ze1 * ze0;
    g11 += ze1 * ze1;
  }

  // Lag terms with Bartlett kernel
  for (let l = 1; l <= maxLags; l++) {
    const w = bartlettWeight(l, maxLags);
    let gl00 = 0, gl01 = 0, gl10 = 0, gl11 = 0;

    for (let t = l; t < n; t++) {
      const ze0_t = residuals[t];
      const ze1_t = X[t] * residuals[t];
      const ze0_tl = residuals[t - l];
      const ze1_tl = X[t - l] * residuals[t - l];

      gl00 += ze0_t * ze0_tl;
      gl01 += ze0_t * ze1_tl;
      gl10 += ze1_t * ze0_tl;
      gl11 += ze1_t * ze1_tl;
    }

    // S += w * (Gamma_l + Gamma_l')
    g00 += w * 2 * gl00;
    g01 += w * (gl01 + gl10);
    g10 += w * (gl10 + gl01);
    g11 += w * 2 * gl11;
  }

  // V = (Z'Z)^{-1} S (Z'Z)^{-1}
  // First compute A = S * (Z'Z)^{-1}
  const a00 = g00 * inv00 + g01 * inv01;
  const a01 = g00 * inv01 + g01 * inv11;
  const a10 = g10 * inv00 + g11 * inv01;
  const a11 = g10 * inv01 + g11 * inv11;

  // V = (Z'Z)^{-1} * A
  const v00 = inv00 * a00 + inv01 * a10;
  const v11 = inv01 * a01 + inv11 * a11;

  return {
    seAlpha: v00 > 0 ? Math.sqrt(v00) : 0,
    seBeta: v11 > 0 ? Math.sqrt(v11) : 0,
  };
}

export function ols(
  y: number[],
  X: number[],
  options: { maxLags?: number } = {}
): RegressionResult {
  const n = y.length;
  if (n < 3) {
    return {
      alpha: 0,
      beta: 0,
      tStatAlpha: 0,
      tStatBeta: 0,
      hacTStatAlpha: 0,
      hacTStatBeta: 0,
      rSquared: 0,
      residuals: y.map(() => 0),
      prediction: 0,
    };
  }

  const maxLags = options.maxLags ?? Math.min(Math.floor(Math.pow(n, 1 / 3)), 5);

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

  // Classical (homoskedastic) standard errors
  const mse = sse / (n - 2);
  const seAlpha = Math.sqrt(mse * (1 / n + xMean ** 2 / ssXX));
  const seBeta = ssXX > 0 ? Math.sqrt(mse / ssXX) : 0;
  const tStatAlpha = seAlpha > 0 ? alpha / seAlpha : 0;
  const tStatBeta = seBeta > 0 ? beta / seBeta : 0;

  // HAC (Newey-West) standard errors
  const hac = hacCovariance(X, residuals, maxLags);
  const hacTStatAlpha = hac.seAlpha > 0 ? alpha / hac.seAlpha : tStatAlpha;
  const hacTStatBeta = hac.seBeta > 0 ? beta / hac.seBeta : tStatBeta;

  const prediction = alpha + beta * (X[n - 1] + 1);

  return {
    alpha,
    beta,
    tStatAlpha,
    tStatBeta,
    hacTStatAlpha,
    hacTStatBeta,
    rSquared,
    residuals,
    prediction,
  };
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
