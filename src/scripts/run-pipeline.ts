import { startPipeline } from "../lib/trading";

const pipeline = startPipeline();

process.on("SIGINT", () => {
  pipeline.stop();
  process.exit(0);
});

process.on("SIGTERM", () => {
  pipeline.stop();
  process.exit(0);
});
