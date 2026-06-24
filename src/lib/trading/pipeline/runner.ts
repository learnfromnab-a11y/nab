import { ingestData } from "../market-data/ingestion";
import { generateSignals } from "../signals/alpha-research";
import { executeSignals } from "../execution/executor";
import { monitorRisk } from "../risk/monitor";
import { state } from "../state";
import {
  INGESTION_INTERVAL_MS,
  RISK_MONITOR_INTERVAL_MS,
} from "../config";
import type { MarketDataFrame, SignalResult } from "../types";

type StopFn = () => void;

function loop(fn: () => Promise<void>, intervalMs: number, label: string): StopFn {
  let running = true;
  let timeoutId: ReturnType<typeof setTimeout>;

  async function tick() {
    if (!running) return;
    try {
      await fn();
    } catch (err) {
      console.error(`[${label}] error:`, err);
    }
    if (running) {
      timeoutId = setTimeout(tick, intervalMs);
    }
  }

  tick();

  return () => {
    running = false;
    clearTimeout(timeoutId);
    console.log(`[${label}] stopped`);
  };
}

async function ingestAndSignal(): Promise<void> {
  const data: MarketDataFrame = await ingestData();

  console.log("[pipeline] data updated — generating signals");

  const signalResult: SignalResult = await generateSignals(data);

  console.log(
    `[pipeline] generated ${signalResult.signals.length} signals, skipped ${signalResult.skipped.length}`
  );

  if (signalResult.signals.length > 0) {
    await state.write("pending_signal.json", signalResult);

    const { executed, rejected } = await executeSignals(
      signalResult.signals,
      data
    );

    console.log(
      `[pipeline] execution complete: ${executed.length} live, ${rejected.length} rejected`
    );

    await state.append(
      "STATE.md",
      `Cycle complete. ${executed.length} signals executed, ${rejected.length} rejected.`
    );
  } else {
    console.log("[pipeline] no actionable signals this cycle");
    await state.append("STATE.md", "Cycle complete. No actionable signals.");
  }
}

export function startPipeline(): { stop: () => void } {
  console.log("=== Trading Pipeline Starting ===");
  console.log(`Data ingestion interval: ${INGESTION_INTERVAL_MS / 1000}s`);
  console.log(`Risk monitor interval: ${RISK_MONITOR_INTERVAL_MS / 1000}s`);

  const stopIngestion = loop(
    ingestAndSignal,
    INGESTION_INTERVAL_MS,
    "ingestion"
  );

  const stopRisk = loop(
    async () => { await monitorRisk(); },
    RISK_MONITOR_INTERVAL_MS,
    "risk-monitor"
  );

  return {
    stop() {
      stopIngestion();
      stopRisk();
      console.log("=== Trading Pipeline Stopped ===");
    },
  };
}
