import fs from "fs/promises";
import path from "path";
import type { PipelineState, MarketDataFrame } from "./types";
import { DATA_DIR } from "./config";

async function ensureDir(dir: string) {
  await fs.mkdir(dir, { recursive: true });
}

function resolvePath(key: string): string {
  return path.resolve(DATA_DIR, key);
}

async function writeParquet(
  filePath: string,
  data: MarketDataFrame
): Promise<void> {
  const parquet = await import("@dsnp/parquetjs");
  const schema = new parquet.ParquetSchema({
    date: { type: "UTF8" },
    symbol: { type: "UTF8" },
    open: { type: "DOUBLE" },
    high: { type: "DOUBLE" },
    low: { type: "DOUBLE" },
    close: { type: "DOUBLE" },
    volume: { type: "INT64" },
    adjClose: { type: "DOUBLE" },
  });

  const writer = await parquet.ParquetWriter.openFile(schema, filePath);
  for (const row of data.rows) {
    await writer.appendRow({
      date: row.date,
      symbol: row.symbol,
      open: row.open,
      high: row.high,
      low: row.low,
      close: row.close,
      volume: BigInt(Math.round(row.volume)),
      adjClose: row.adjClose,
    });
  }
  await writer.close();

  const metaPath = filePath.replace(".parquet", ".meta.json");
  await fs.writeFile(
    metaPath,
    JSON.stringify({
      symbols: data.symbols,
      fetchedAt: data.fetchedAt,
      lookbackDays: data.lookbackDays,
      rowCount: data.rows.length,
    })
  );
}

async function readParquet(filePath: string): Promise<MarketDataFrame> {
  const parquet = await import("@dsnp/parquetjs");
  const reader = await parquet.ParquetReader.openFile(filePath);
  const cursor = reader.getCursor();
  const rows: MarketDataFrame["rows"] = [];

  let row: Record<string, unknown> | null = null;
  while ((row = (await cursor.next()) as Record<string, unknown> | null)) {
    rows.push({
      date: row.date as string,
      symbol: row.symbol as string,
      open: Number(row.open),
      high: Number(row.high),
      low: Number(row.low),
      close: Number(row.close),
      volume: Number(row.volume),
      adjClose: Number(row.adjClose),
    });
  }
  await reader.close();

  const metaPath = filePath.replace(".parquet", ".meta.json");
  let meta = { symbols: [] as string[], fetchedAt: "", lookbackDays: 30 };
  try {
    meta = JSON.parse(await fs.readFile(metaPath, "utf-8"));
  } catch {
    meta.symbols = [...new Set(rows.map((r) => r.symbol))];
    meta.fetchedAt = new Date().toISOString();
  }

  return { ...meta, rows };
}

export const state: PipelineState = {
  async read<T>(key: string): Promise<T | null> {
    const filePath = resolvePath(key);
    try {
      await fs.access(filePath);
    } catch {
      return null;
    }

    if (key.endsWith(".parquet")) {
      return (await readParquet(filePath)) as T;
    }

    const raw = await fs.readFile(filePath, "utf-8");
    if (key.endsWith(".json")) {
      return JSON.parse(raw) as T;
    }
    return raw as T;
  },

  async write<T>(key: string, data: T): Promise<void> {
    const filePath = resolvePath(key);
    await ensureDir(path.dirname(filePath));

    if (key.endsWith(".parquet")) {
      await writeParquet(filePath, data as MarketDataFrame);
      return;
    }

    if (key.endsWith(".json")) {
      await fs.writeFile(filePath, JSON.stringify(data, null, 2));
      return;
    }

    await fs.writeFile(filePath, String(data));
  },

  async append(key: string, text: string): Promise<void> {
    const filePath = resolvePath(key);
    await ensureDir(path.dirname(filePath));
    const timestamp = new Date().toISOString();
    await fs.appendFile(filePath, `\n[${timestamp}] ${text}`);
  },
};
