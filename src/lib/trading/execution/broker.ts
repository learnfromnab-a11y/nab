import type { BrokerInterface, Signal, Position } from "../types";

const activePositions = new Map<string, Position>();

export const broker: BrokerInterface = {
  async sendOrders(
    signals: Signal[],
    maxPosition: number
  ): Promise<string[]> {
    const orderIds: string[] = [];

    for (const signal of signals) {
      if (signal.positionSize > maxPosition) {
        console.warn(
          `[broker] skipping ${signal.symbol}: position size ${signal.positionSize} > max ${maxPosition}`
        );
        continue;
      }

      const orderId = `ORD-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      const position: Position = {
        symbol: signal.symbol,
        side: signal.direction,
        quantity: signal.positionSize,
        entryPrice: signal.entryPrice,
        currentPrice: signal.entryPrice,
        unrealizedPnl: 0,
        entryTime: new Date().toISOString(),
      };

      activePositions.set(signal.symbol, position);
      orderIds.push(orderId);

      console.log(
        `[broker] order ${orderId}: ${signal.direction} ${signal.symbol} @ ${signal.entryPrice} (size: ${signal.positionSize})`
      );
    }

    return orderIds;
  },

  async getPositions(): Promise<Position[]> {
    return Array.from(activePositions.values());
  },

  async closeAll(): Promise<void> {
    const count = activePositions.size;
    activePositions.clear();
    console.log(`[broker] closed all ${count} positions`);
  },
};
