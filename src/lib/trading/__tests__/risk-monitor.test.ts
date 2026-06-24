import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../execution/broker", () => {
  const positions: Array<{
    symbol: string;
    side: "long" | "short";
    quantity: number;
    entryPrice: number;
    currentPrice: number;
    unrealizedPnl: number;
    entryTime: string;
  }> = [];

  return {
    broker: {
      getPositions: vi.fn(() => Promise.resolve([...positions])),
      closeAll: vi.fn(() => {
        positions.length = 0;
        return Promise.resolve();
      }),
      sendOrders: vi.fn(() => Promise.resolve([])),
      _setPositions: (pos: typeof positions) => {
        positions.length = 0;
        positions.push(...pos);
      },
    },
  };
});

vi.mock("../state", () => ({
  state: {
    read: vi.fn(() => Promise.resolve(null)),
    write: vi.fn(() => Promise.resolve()),
    append: vi.fn(() => Promise.resolve()),
  },
}));

import { monitorRisk } from "../risk/monitor";
import { broker } from "../execution/broker";
import { state } from "../state";

const mockBroker = broker as typeof broker & {
  _setPositions: (pos: Array<{
    symbol: string;
    side: "long" | "short";
    quantity: number;
    entryPrice: number;
    currentPrice: number;
    unrealizedPnl: number;
    entryTime: string;
  }>) => void;
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("monitorRisk", () => {
  it("returns zero drawdown with no positions", async () => {
    mockBroker._setPositions([]);
    const result = await monitorRisk();

    expect(result.drawdown).toBe(0);
    expect(result.triggered).toBe(false);
    expect(result.positionCount).toBe(0);
  });

  it("does not trigger when drawdown is below threshold", async () => {
    mockBroker._setPositions([
      {
        symbol: "AAPL",
        side: "long",
        quantity: 100,
        entryPrice: 150,
        currentPrice: 148,
        unrealizedPnl: -200,
        entryTime: new Date().toISOString(),
      },
    ]);

    const result = await monitorRisk();

    expect(result.triggered).toBe(false);
    expect(result.drawdown).toBeLessThan(0.05);
  });

  it("triggers closeAll when drawdown exceeds threshold", async () => {
    mockBroker._setPositions([
      {
        symbol: "AAPL",
        side: "long",
        quantity: 100,
        entryPrice: 150,
        currentPrice: 140,
        unrealizedPnl: -1000,
        entryTime: new Date().toISOString(),
      },
    ]);

    const result = await monitorRisk();

    expect(result.triggered).toBe(true);
    expect(result.drawdown).toBeGreaterThan(0.05);
    expect(broker.closeAll).toHaveBeenCalledOnce();
    expect(state.append).toHaveBeenCalledWith(
      "STATE.md",
      expect.stringContaining("Drawdown trigger hit")
    );
  });
});
