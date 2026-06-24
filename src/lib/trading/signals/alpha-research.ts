import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import type { MarketDataFrame, SignalResult, Signal, SkippedSignal, OHLCV } from "../types";
import { FOMC_DATES_2026, MAX_POSITION_SIZE } from "../config";
import { analyzeSymbol, type SymbolAnalysis } from "./linear-regression";

const SKILL_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "alpha-research-skill.md"
);

function isFomcDay(date: string): boolean {
  return FOMC_DATES_2026.includes(date);
}

function isNearEarnings(symbol: string, date: string): boolean {
  void symbol;
  void date;
  return false;
}

function groupBySymbol(rows: OHLCV[]): Map<string, OHLCV[]> {
  const groups = new Map<string, OHLCV[]>();
  for (const row of rows) {
    if (!groups.has(row.symbol)) groups.set(row.symbol, []);
    groups.get(row.symbol)!.push(row);
  }
  return groups;
}

function buildDataSummary(data: MarketDataFrame): string {
  const bySymbol = groupBySymbol(data.rows);
  const summaries: string[] = [];

  for (const [symbol, rows] of bySymbol) {
    const sorted = rows.sort((a, b) => a.date.localeCompare(b.date));
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const returnPct = ((last.close - first.close) / first.close) * 100;
    const avgVolume = rows.reduce((s, r) => s + r.volume, 0) / rows.length;

    const closes = sorted.map((r) => r.close);
    const mean = closes.reduce((s, c) => s + c, 0) / closes.length;
    const variance =
      closes.reduce((s, c) => s + (c - mean) ** 2, 0) / closes.length;
    const volatility = Math.sqrt(variance) / mean;

    summaries.push(
      `${symbol}: ${first.date}→${last.date} | close ${first.close.toFixed(2)}→${last.close.toFixed(2)} (${returnPct.toFixed(1)}%) | avgVol ${(avgVolume / 1e6).toFixed(1)}M | vol ${(volatility * 100).toFixed(1)}%`
    );
  }

  return summaries.join("\n");
}

function generateSignalsFromRegression(
  data: MarketDataFrame
): Signal[] {
  const bySymbol = groupBySymbol(data.rows);
  const analyses: SymbolAnalysis[] = [];

  for (const [, rows] of bySymbol) {
    if (rows.length < 5) continue;
    analyses.push(analyzeSymbol(rows));
  }

  const signals: Signal[] = [];

  for (const analysis of analyses) {
    const { priceRegression, volumeRegression, sharpe, momentum } = analysis;
    const symbolRows = bySymbol.get(analysis.symbol)!;
    const lastRow = symbolRows.sort((a, b) => b.date.localeCompare(a.date))[0];

    const trendStrength = Math.abs(priceRegression.hacTStatBeta);
    const volumeConfirmation = Math.abs(volumeRegression.hacTStatBeta) > 1.5;
    const alphaSignificant = Math.abs(priceRegression.hacTStatAlpha) > 2.0;

    if (trendStrength < 1.5 && !alphaSignificant) continue;

    const direction: "long" | "short" =
      priceRegression.beta > 0 && momentum > 0 ? "long" : "short";

    let strength = Math.min(1, trendStrength / 4);
    if (volumeConfirmation) strength = Math.min(1, strength + 0.15);
    if (alphaSignificant) strength = Math.min(1, strength + 0.1);
    if (Math.abs(sharpe) > 1.5) strength = Math.min(1, strength + 0.1);

    if (strength < 0.6) continue;

    const atr = lastRow.high - lastRow.low;
    const stopDistance = atr * 2;
    const targetDistance = atr * 3;

    signals.push({
      id: `${analysis.symbol}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      symbol: analysis.symbol,
      direction,
      strength,
      entryPrice: lastRow.close,
      stopLoss:
        direction === "long"
          ? lastRow.close - stopDistance
          : lastRow.close + stopDistance,
      takeProfit:
        direction === "long"
          ? lastRow.close + targetDistance
          : lastRow.close - targetDistance,
      positionSize: MAX_POSITION_SIZE,
      generatedAt: new Date().toISOString(),
      metadata: {
        alpha: priceRegression.alpha,
        beta: priceRegression.beta,
        tStatAlpha: priceRegression.tStatAlpha,
        tStatBeta: priceRegression.tStatBeta,
        rSquared: priceRegression.rSquared,
        sharpe,
        momentum,
      },
    });
  }

  return signals.sort((a, b) => b.strength - a.strength);
}

async function generateSignalsWithClaude(
  filteredData: MarketDataFrame,
  today: string
): Promise<Signal[]> {
  const { generateText } = await import("ai");
  const { anthropic } = await import("@ai-sdk/anthropic");

  let skillPrompt: string;
  try {
    skillPrompt = await fs.readFile(SKILL_PATH, "utf-8");
  } catch {
    skillPrompt = `Generate trading signals using linear regression on price and volume data.
Rules: Sharpe > 1.5, position size <= 2% of capital, skip FOMC days, skip 48h before earnings.`;
  }

  const dataSummary = buildDataSummary(filteredData);

  const { text } = await generateText({
    model: anthropic("claude-sonnet-4-6-20250514"),
    system: `You are a quantitative trading signal generator. ${skillPrompt}

Return your analysis as a JSON array of signal objects. Each signal must have:
- symbol: string
- direction: "long" or "short"
- strength: number 0-1 (confidence)
- entryPrice: number
- stopLoss: number
- takeProfit: number

Only include signals with strength >= 0.6. Return ONLY valid JSON, no markdown.`,
    prompt: `Analyze the following ${filteredData.lookbackDays}-day market data and generate trading signals using linear regression on price and volume trends.

Today: ${today}
Position size limit: ${MAX_POSITION_SIZE * 100}% of capital per signal

Market Data Summary:
${dataSummary}

Recent price data (last 5 days per symbol):
${JSON.stringify(
  filteredData.rows
    .sort((a, b) => b.date.localeCompare(a.date))
    .reduce(
      (acc, row) => {
        const count = acc.counts.get(row.symbol) || 0;
        if (count < 5) {
          acc.rows.push(row);
          acc.counts.set(row.symbol, count + 1);
        }
        return acc;
      },
      { rows: [] as typeof filteredData.rows, counts: new Map<string, number>() }
    ).rows,
  null,
  2
)}

Generate signals based on linear regression analysis.`,
  });

  let rawSignals: Array<{
    symbol: string;
    direction: "long" | "short";
    strength: number;
    entryPrice: number;
    stopLoss: number;
    takeProfit: number;
  }>;

  try {
    const cleaned = text.replace(/```json?\n?/g, "").replace(/```/g, "").trim();
    rawSignals = JSON.parse(cleaned);
  } catch {
    console.error("[alpha-research] failed to parse Claude output, falling back to regression");
    return [];
  }

  return rawSignals.map((raw) => ({
    id: `${raw.symbol}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    symbol: raw.symbol,
    direction: raw.direction,
    strength: raw.strength,
    entryPrice: raw.entryPrice,
    stopLoss: raw.stopLoss,
    takeProfit: raw.takeProfit,
    positionSize: MAX_POSITION_SIZE,
    generatedAt: new Date().toISOString(),
    metadata: { source: "claude" },
  }));
}

export async function generateSignals(
  data: MarketDataFrame
): Promise<SignalResult> {
  const today = new Date().toISOString().split("T")[0];

  const skipped: SkippedSignal[] = [];
  const eligibleSymbols = data.symbols.filter((symbol) => {
    if (isFomcDay(today)) {
      skipped.push({ symbol, reason: "FOMC announcement day" });
      return false;
    }
    if (isNearEarnings(symbol, today)) {
      skipped.push({ symbol, reason: "within 48h of earnings release" });
      return false;
    }
    return true;
  });

  if (eligibleSymbols.length === 0) {
    return {
      signals: [],
      skipped,
      model: "none",
      generatedAt: new Date().toISOString(),
    };
  }

  const filteredData: MarketDataFrame = {
    ...data,
    symbols: eligibleSymbols,
    rows: data.rows.filter((r) => eligibleSymbols.includes(r.symbol)),
  };

  let signals: Signal[];
  let model: string;

  if (process.env.ANTHROPIC_API_KEY) {
    console.log("[alpha-research] using Claude for signal generation");
    signals = await generateSignalsWithClaude(filteredData, today);
    model = "claude-sonnet-4-6-20250514";

    if (signals.length === 0) {
      console.log("[alpha-research] Claude returned no signals, falling back to local OLS");
      signals = generateSignalsFromRegression(filteredData);
      model = "local-ols";
    }
  } else {
    console.log("[alpha-research] no API key, using local OLS regression");
    signals = generateSignalsFromRegression(filteredData);
    model = "local-ols";
  }

  console.log(`[alpha-research] generated ${signals.length} signals via ${model}`);

  return {
    signals,
    skipped,
    model,
    generatedAt: new Date().toISOString(),
  };
}
