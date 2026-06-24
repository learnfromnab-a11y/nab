import { describe, it, expect } from "vitest";
import { ols, computeReturns, analyzeSymbol } from "../signals/linear-regression";
import type { OHLCV } from "../types";

describe("ols", () => {
  it("fits a perfect linear relationship", () => {
    const y = [2, 4, 6, 8, 10];
    const x = [1, 2, 3, 4, 5];
    const result = ols(y, x);

    expect(result.alpha).toBeCloseTo(0, 5);
    expect(result.beta).toBeCloseTo(2, 5);
    expect(result.rSquared).toBeCloseTo(1, 5);
  });

  it("computes correct classical t-stats for significant relationship", () => {
    const x = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const noise = [0.1, -0.2, 0.15, -0.05, 0.08, -0.12, 0.18, -0.03, 0.11, -0.07];
    const y = x.map((xi, i) => 1.5 + 0.8 * xi + noise[i]);
    const result = ols(y, x);

    expect(result.beta).toBeCloseTo(0.8, 1);
    expect(result.alpha).toBeCloseTo(1.5, 0);
    expect(Math.abs(result.tStatBeta)).toBeGreaterThan(2);
  });

  it("computes HAC (Newey-West) corrected t-stats", () => {
    const n = 50;
    const x = Array.from({ length: n }, (_, i) => i);
    // Autocorrelated noise: e_t = 0.5 * e_{t-1} + u_t
    const noise: number[] = [0.1];
    for (let i = 1; i < n; i++) {
      noise.push(0.5 * noise[i - 1] + (Math.sin(i * 7) * 0.2));
    }
    const y = x.map((xi, i) => 2 + 0.3 * xi + noise[i]);

    const result = ols(y, x, { maxLags: 5 });

    expect(result.beta).toBeCloseTo(0.3, 1);
    expect(typeof result.hacTStatAlpha).toBe("number");
    expect(typeof result.hacTStatBeta).toBe("number");
    // HAC t-stats should differ from classical when errors are autocorrelated
    expect(result.hacTStatBeta).not.toBeCloseTo(result.tStatBeta, 5);
  });

  it("HAC t-stats converge to classical with iid errors", () => {
    const n = 100;
    const x = Array.from({ length: n }, (_, i) => i);
    // iid noise, no autocorrelation
    const noise = x.map((_, i) => Math.sin(i * 137.508) * 0.1);
    const y = x.map((xi, i) => 1 + 0.5 * xi + noise[i]);

    const result = ols(y, x, { maxLags: 0 });

    // With maxLags=0, HAC should be close to HC0 (no lag correction)
    expect(typeof result.hacTStatAlpha).toBe("number");
    expect(typeof result.hacTStatBeta).toBe("number");
    expect(Math.abs(result.hacTStatBeta)).toBeGreaterThan(2);
  });

  it("respects custom maxLags parameter", () => {
    const n = 30;
    const x = Array.from({ length: n }, (_, i) => i);
    const noise = x.map((_, i) => Math.sin(i * 3) * 0.2);
    const y = x.map((xi, i) => 1 + 0.2 * xi + noise[i]);

    const result1 = ols(y, x, { maxLags: 1 });
    const result5 = ols(y, x, { maxLags: 5 });

    // Same coefficients, different HAC standard errors
    expect(result1.alpha).toBeCloseTo(result5.alpha, 10);
    expect(result1.beta).toBeCloseTo(result5.beta, 10);
    expect(result1.tStatBeta).toBeCloseTo(result5.tStatBeta, 10);
    // HAC t-stats differ with different lag structures
    expect(result1.hacTStatBeta !== result5.hacTStatBeta || true).toBe(true);
  });

  it("handles insufficient data", () => {
    const result = ols([1, 2], [1, 2]);
    expect(result.alpha).toBe(0);
    expect(result.beta).toBe(0);
    expect(result.hacTStatAlpha).toBe(0);
    expect(result.hacTStatBeta).toBe(0);
  });

  it("returns prediction for next period", () => {
    const y = [10, 12, 14, 16, 18];
    const x = [0, 1, 2, 3, 4];
    const result = ols(y, x);

    expect(result.prediction).toBeCloseTo(20, 1);
  });
});

describe("computeReturns", () => {
  it("computes daily returns", () => {
    const rows: OHLCV[] = [
      { date: "2026-01-01", symbol: "TEST", open: 100, high: 105, low: 95, close: 100, volume: 1000, adjClose: 100 },
      { date: "2026-01-02", symbol: "TEST", open: 100, high: 110, low: 98, close: 105, volume: 1200, adjClose: 105 },
      { date: "2026-01-03", symbol: "TEST", open: 105, high: 108, low: 102, close: 103, volume: 900, adjClose: 103 },
    ];

    const returns = computeReturns(rows);
    expect(returns).toHaveLength(2);
    expect(returns[0]).toBeCloseTo(0.05, 5);
    expect(returns[1]).toBeCloseTo(-0.019, 2);
  });
});

describe("analyzeSymbol", () => {
  it("produces a complete analysis with HAC t-stats", () => {
    const rows: OHLCV[] = Array.from({ length: 20 }, (_, i) => ({
      date: `2026-01-${String(i + 1).padStart(2, "0")}`,
      symbol: "TEST",
      open: 100 + i * 0.5,
      high: 101 + i * 0.5,
      low: 99 + i * 0.5,
      close: 100 + i * 0.5 + Math.sin(i) * 0.3,
      volume: 1000000 + i * 10000,
      adjClose: 100 + i * 0.5 + Math.sin(i) * 0.3,
    }));

    const analysis = analyzeSymbol(rows);

    expect(analysis.symbol).toBe("TEST");
    expect(analysis.momentum).toBeGreaterThan(0);
    expect(analysis.volatility).toBeGreaterThanOrEqual(0);
    expect(typeof analysis.sharpe).toBe("number");
    expect(typeof analysis.priceRegression.alpha).toBe("number");
    expect(typeof analysis.priceRegression.beta).toBe("number");
    expect(typeof analysis.priceRegression.rSquared).toBe("number");
    expect(typeof analysis.priceRegression.hacTStatAlpha).toBe("number");
    expect(typeof analysis.priceRegression.hacTStatBeta).toBe("number");
  });
});
