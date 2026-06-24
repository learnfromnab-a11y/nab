import { NextResponse } from "next/server";
import { ingestData } from "@/lib/trading/market-data/ingestion";
import { generateSignals } from "@/lib/trading/signals/alpha-research";
import { executeSignals } from "@/lib/trading/execution/executor";
import { monitorRisk } from "@/lib/trading/risk/monitor";
import { state } from "@/lib/trading/state";
import type { MarketDataFrame, SignalResult } from "@/lib/trading/types";

export async function POST(request: Request) {
  const { action } = (await request.json()) as { action: string };

  switch (action) {
    case "ingest": {
      const data = await ingestData();
      return NextResponse.json({
        status: "ok",
        symbols: data.symbols.length,
        rows: data.rows.length,
        fetchedAt: data.fetchedAt,
      });
    }

    case "signal": {
      const data = await state.read<MarketDataFrame>("latest_data.parquet");
      if (!data) {
        return NextResponse.json(
          { error: "no market data — run ingest first" },
          { status: 400 }
        );
      }
      const result: SignalResult = await generateSignals(data);
      await state.write("pending_signal.json", result);
      return NextResponse.json({
        status: "ok",
        signals: result.signals.length,
        skipped: result.skipped.length,
      });
    }

    case "execute": {
      const data = await state.read<MarketDataFrame>("latest_data.parquet");
      const pending = await state.read<SignalResult>("pending_signal.json");
      if (!data || !pending) {
        return NextResponse.json(
          { error: "missing data or pending signals" },
          { status: 400 }
        );
      }
      const { executed, rejected } = await executeSignals(
        pending.signals,
        data
      );
      return NextResponse.json({
        status: "ok",
        executed: executed.length,
        rejected: rejected.length,
      });
    }

    case "risk": {
      const result = await monitorRisk();
      return NextResponse.json({ status: "ok", ...result });
    }

    case "cycle": {
      const data: MarketDataFrame = await ingestData();
      const signalResult: SignalResult = await generateSignals(data);
      if (signalResult.signals.length > 0) {
        await state.write("pending_signal.json", signalResult);
        const { executed, rejected } = await executeSignals(
          signalResult.signals,
          data
        );
        const risk = await monitorRisk();
        return NextResponse.json({
          status: "ok",
          rows: data.rows.length,
          signals: signalResult.signals.length,
          executed: executed.length,
          rejected: rejected.length,
          drawdown: risk.drawdown,
        });
      }
      return NextResponse.json({
        status: "ok",
        rows: data.rows.length,
        signals: 0,
        executed: 0,
        rejected: 0,
      });
    }

    default:
      return NextResponse.json(
        { error: `unknown action: ${action}` },
        { status: 400 }
      );
  }
}
