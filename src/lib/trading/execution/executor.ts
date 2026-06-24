import type { Signal, MarketDataFrame, VerificationVerdict } from "../types";
import { verifySignal } from "../verification/checker";
import { broker } from "./broker";
import { state } from "../state";
import { MAX_POSITION_SIZE } from "../config";

export async function executeSignals(
  signals: Signal[],
  data: MarketDataFrame
): Promise<{ executed: Signal[]; rejected: Signal[] }> {
  const executed: Signal[] = [];
  const rejected: Signal[] = [];

  for (const signal of signals) {
    console.log(`[executor] verifying signal ${signal.symbol} ${signal.direction}...`);

    const verdict: VerificationVerdict = await verifySignal(signal, data);
    console.log(`[executor] ${signal.symbol}: ${verdict.summary}`);

    if (verdict.pass) {
      await broker.sendOrders([signal], MAX_POSITION_SIZE);
      executed.push(signal);
      await state.write("active_trades.json", executed);
    } else {
      rejected.push(signal);
    }
  }

  console.log(
    `[executor] ${executed.length} executed, ${rejected.length} rejected`
  );

  return { executed, rejected };
}
