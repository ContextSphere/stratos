import { afterEach, describe, expect, it, vi } from "vitest";
import { CopilotProvider } from "../providers/copilot.provider";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const sdk: typeof import("@github/copilot-sdk") = require("@github/copilot-sdk");

describe("CopilotProvider session forking", () => {
  afterEach(() => vi.restoreAllMocks());

  function mockRpc() {
    const save = vi.fn().mockResolvedValue({});
    const fork = vi.fn().mockResolvedValue({ sessionId: "forked-session" });
    const start = vi
      .spyOn(sdk.CopilotClient.prototype, "start")
      .mockResolvedValue();
    vi.spyOn(sdk.CopilotClient.prototype, "rpc", "get").mockReturnValue({
      sessions: { save, fork },
    } as InstanceType<typeof sdk.CopilotClient>["rpc"]);
    return { save, fork, start };
  }

  it("starts the client, flushes history, and returns a distinct session ID", async () => {
    const { save, fork, start } = mockRpc();
    const provider = new CopilotProvider();
    await provider.initialize({ cwd: "/tmp" });
    expect(await provider.forkSession("original")).toBe("forked-session");
    expect(start).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledWith({ sessionId: "original" });
    expect(fork).toHaveBeenCalledWith({ sessionId: "original" });
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(
      fork.mock.invocationCallOrder[0],
    );
  });

  it("rejects empty session IDs without starting the runtime", async () => {
    const { start } = mockRpc();
    await expect(new CopilotProvider().forkSession("  ")).rejects.toThrow(
      "session ID",
    );
    expect(start).not.toHaveBeenCalled();
  });

  it("propagates save errors without forking incomplete history", async () => {
    const { save, fork } = mockRpc();
    save.mockRejectedValueOnce(new Error("flush failed"));
    await expect(new CopilotProvider().forkSession("original")).rejects.toThrow(
      "flush failed",
    );
    expect(fork).not.toHaveBeenCalled();
  });

  it("propagates fork RPC errors", async () => {
    const { fork } = mockRpc();
    fork.mockRejectedValueOnce(new Error("Method not found"));
    await expect(new CopilotProvider().forkSession("original")).rejects.toThrow(
      "Method not found",
    );
  });

  it.each(["", "original"])("rejects invalid fork ID %j", async (sessionId) => {
    const { fork } = mockRpc();
    fork.mockResolvedValueOnce({ sessionId });
    await expect(new CopilotProvider().forkSession("original")).rejects.toThrow(
      "independent",
    );
  });
});
