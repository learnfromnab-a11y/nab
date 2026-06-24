import { broker } from "../execution/broker";
import { state } from "../state";
import { MAX_DRAWDOWN_THRESHOLD } from "../config";
import type { Position } from "../types";

function calculateDrawdown(positions: Position[]): number {
  if (positions.length === 0) return 0;

  let totalValue = 0;
  let totalCost = 0;

  for (const pos of positions) {
    const multiplier = pos.side === "long" ? 1 : -1;
    const pnl = multiplier * (pos.currentPrice - pos.entryPrice) * pos.quantity;
    totalValue += pos.entryPrice * pos.quantity + pnl;
    totalCost += pos.entryPrice * pos.quantity;
  }

  if (totalCost === 0) return 0;

  const drawdown = (totalCost - totalValue) / totalCost;
  return Math.max(0, drawdown);
}

export async function monitorRisk(): Promise<{
  drawdown: number;
  triggered: boolean;
  positionCount: number;
}> {
  const positions = await broker.getPositions();

  if (positions.length === 0) {
    return { drawdown: 0, triggered: false, positionCount: 0 };
  }

  const drawdown = calculateDrawdown(positions);

  console.log(
    `[risk] drawdown: ${(drawdown * 100).toFixed(2)}% | positions: ${positions.length} | threshold: ${(MAX_DRAWDOWN_THRESHOLD * 100).toFixed(0)}%`
  );

  if (drawdown > MAX_DRAWDOWN_THRESHOLD) {
    console.warn(
      `[risk] DRAWDOWN TRIGGER: ${(drawdown * 100).toFixed(2)}% > ${(MAX_DRAWDOWN_THRESHOLD * 100).toFixed(0)}% — closing all positions`
    );

    await broker.closeAll();
    await state.append(
      "STATE.md",
      `Drawdown trigger hit. All positions closed. Drawdown was ${(drawdown * 100).toFixed(2)}%.`
    );

    return { drawdown, triggered: true, positionCount: positions.length };
  }

  return { drawdown, triggered: false, positionCount: positions.length };
}
