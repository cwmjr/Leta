import { expect, it, vi } from "vitest";
import { isUnavailable } from "./unavailable";

vi.mock("server-only", () => ({}));

it("is what a used-up budget and a missing connection say, without saying why", async () => {
  const { AiBudgetError, AiNotConfiguredError, aiErrorMessage } = await import("./ai/gateway");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  for (const error of [new AiBudgetError("$50.00 of $50.00 used"), new AiNotConfiguredError()]) {
    const message = aiErrorMessage(error, "That didn't finish.");
    expect(isUnavailable(message)).toBe(true);
    expect(message).not.toMatch(/\$|budget|\bAI\b/i);
  }
  // The reason is still in the log.
  expect(log.mock.calls[0][0]).toContain("$50.00 of $50.00");
  expect(isUnavailable(aiErrorMessage(new Error("odd"), "That didn't finish."))).toBe(false);
  expect(isUnavailable(undefined)).toBe(false);
  log.mockRestore();
});
