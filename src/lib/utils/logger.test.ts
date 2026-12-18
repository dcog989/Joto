import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { Logger } from "./logger";

describe("Logger", () => {
  beforeEach(() => {
    invoke.mockReset();
    invoke.mockResolvedValue(undefined);
  });

  it("keeps interleaved levels in emission order when flushing", async () => {
    const logger = new Logger();
    logger.startBatching();
    logger.app.debug("first");
    logger.app.warn("second");
    logger.app.debug("third");

    await logger.flush();

    expect(invoke.mock.calls).toEqual([
      ["log_frontend", { level: "debug", message: "[App] first" }],
      ["log_frontend", { level: "warn", message: "[App] second" }],
      ["log_frontend", { level: "debug", message: "[App] third" }],
    ]);
  });

  it("serializes a later error flush behind an in-flight flush", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const logger = new Logger();
    logger.startBatching();
    logger.app.debug("first");
    invoke.mockImplementationOnce(async () => {
      await gate;
    });

    const first = logger.flush();
    logger.app.error("second");
    const second = logger.flush();
    await Promise.resolve();
    expect(invoke).toHaveBeenCalledTimes(1);

    release();
    await Promise.all([first, second]);
    expect(invoke.mock.calls).toEqual([
      ["log_frontend", { level: "debug", message: "[App] first" }],
      ["log_frontend", { level: "error", message: "[App] second" }],
    ]);
  });
});
