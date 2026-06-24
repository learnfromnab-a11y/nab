import { generateText } from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import type {
  Signal,
  MarketDataFrame,
  BacktestResult,
  VerificationVerdict,
} from "../types";
import { VERIFICATION_RULES } from "../config";

function runLinearRegressionBacktest(
  signal: Signal,
  data: MarketDataFrame,
  windowOffset: number
): BacktestResult {
  const symbolRows = data.rows
    .filter((r) => r.symbol === signal.symbol)
    .sort((a, b) => a.date.localeCompare(b.date));

  if (symbolRows.length < 10) {
    return {
      sharpeRatio: 0,
      maxDrawdown: 1,
      neweyWestTStat: 0,
      outOfSampleYears: 0,
      totalReturn: 0,
      winRate: 0,
      period: { start: "", end: "" },
    };
  }

  const offset = Math.min(windowOffset, Math.floor(symbolRows.length * 0.2));
  const sliced = symbolRows.slice(offset);

  const dailyReturns: number[] = [];
  for (let i = 1; i < sliced.length; i++) {
    const ret = (sliced[i].close - sliced[i - 1].close) / sliced[i - 1].close;
    dailyReturns.push(signal.direction === "long" ? ret : -ret);
  }

  const meanReturn =
    dailyReturns.reduce((s, r) => s + r, 0) / dailyReturns.length;
  const variance =
    dailyReturns.reduce((s, r) => s + (r - meanReturn) ** 2, 0) /
    dailyReturns.length;
  const stdDev = Math.sqrt(variance);
  const sharpeRatio =
    stdDev > 0 ? (meanReturn / stdDev) * Math.sqrt(252) : 0;

  let peak = 1;
  let maxDrawdown = 0;
  let cumulative = 1;
  for (const ret of dailyReturns) {
    cumulative *= 1 + ret;
    if (cumulative > peak) peak = cumulative;
    const dd = (peak - cumulative) / peak;
    if (dd > maxDrawdown) maxDrawdown = dd;
  }

  const n = dailyReturns.length;
  const tStat = n > 1 ? (meanReturn / (stdDev / Math.sqrt(n))) : 0;
  const lag = Math.min(Math.floor(Math.pow(n, 1 / 3)), 5);
  let nwVariance = variance / n;
  for (let l = 1; l <= lag; l++) {
    let autocovariance = 0;
    for (let i = l; i < n; i++) {
      autocovariance +=
        (dailyReturns[i] - meanReturn) * (dailyReturns[i - l] - meanReturn);
    }
    autocovariance /= n;
    const weight = 1 - l / (lag + 1);
    nwVariance += (2 * weight * autocovariance) / n;
  }
  const neweyWestTStat =
    nwVariance > 0 ? meanReturn / Math.sqrt(nwVariance) : tStat;

  const totalReturn = cumulative - 1;
  const wins = dailyReturns.filter((r) => r > 0).length;
  const winRate = dailyReturns.length > 0 ? wins / dailyReturns.length : 0;
  const tradingDays = sliced.length;
  const outOfSampleYears = tradingDays / 252;

  return {
    sharpeRatio,
    maxDrawdown,
    neweyWestTStat,
    outOfSampleYears,
    totalReturn,
    winRate,
    period: {
      start: sliced[0].date,
      end: sliced[sliced.length - 1].date,
    },
  };
}

export async function verifySignal(
  signal: Signal,
  data: MarketDataFrame
): Promise<VerificationVerdict> {
  const results: BacktestResult[] = [];
  for (let i = 0; i < VERIFICATION_RULES.totalBacktests; i++) {
    results.push(runLinearRegressionBacktest(signal, data, i * 2));
  }

  const failedRules: string[] = [];

  const passingBacktests = results.filter(
    (r) => r.sharpeRatio >= VERIFICATION_RULES.minSharpeRatio
  ).length;
  if (passingBacktests < VERIFICATION_RULES.requiredPassingBacktests) {
    failedRules.push(
      `Sharpe ratio >= ${VERIFICATION_RULES.minSharpeRatio} in only ${passingBacktests}/${VERIFICATION_RULES.totalBacktests} backtests (need ${VERIFICATION_RULES.requiredPassingBacktests})`
    );
  }

  const worstDrawdown = Math.max(...results.map((r) => r.maxDrawdown));
  if (worstDrawdown > VERIFICATION_RULES.maxDrawdown) {
    failedRules.push(
      `Max drawdown ${(worstDrawdown * 100).toFixed(1)}% exceeds ${VERIFICATION_RULES.maxDrawdown * 100}% limit`
    );
  }

  const avgTStat =
    results.reduce((s, r) => s + r.neweyWestTStat, 0) / results.length;
  if (avgTStat < VERIFICATION_RULES.minNeweyWestTStat) {
    failedRules.push(
      `Avg Newey-West t-stat ${avgTStat.toFixed(2)} below ${VERIFICATION_RULES.minNeweyWestTStat} threshold`
    );
  }

  const maxOOS = Math.max(...results.map((r) => r.outOfSampleYears));
  if (maxOOS < VERIFICATION_RULES.minOutOfSampleYears) {
    failedRules.push(
      `Out-of-sample period ${maxOOS.toFixed(1)}y below ${VERIFICATION_RULES.minOutOfSampleYears}y minimum`
    );
  }

  const pass = failedRules.length === 0;

  let summary: string;
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const { text } = await generateText({
        model: anthropic("claude-sonnet-4-6-20250514"),
        prompt: `Summarize this backtest verification for signal ${signal.symbol} ${signal.direction} in 2 sentences.
Pass: ${pass}
Results: ${JSON.stringify(results.map((r) => ({ sharpe: r.sharpeRatio.toFixed(2), dd: (r.maxDrawdown * 100).toFixed(1) + "%", tstat: r.neweyWestTStat.toFixed(2) })))}
Failed rules: ${failedRules.join("; ") || "none"}`,
      });
      summary = text;
    } catch {
      summary = pass
        ? `Signal ${signal.symbol} ${signal.direction} passed all verification checks.`
        : `Signal ${signal.symbol} ${signal.direction} failed: ${failedRules.join("; ")}`;
    }
  } else {
    summary = pass
      ? `Signal ${signal.symbol} ${signal.direction} passed all verification checks.`
      : `Signal ${signal.symbol} ${signal.direction} failed: ${failedRules.join("; ")}`;
  }

  return { pass, results, failedRules, summary };
}
