import { describe, expect, it } from "vitest";
import { redactRpcSecrets } from "@/lib/pmamm/redact";

describe("redactRpcSecrets", () => {
  it("removes query-string API keys", () => {
    const output = redactRpcSecrets(
      "fetch failed: https://devnet.helius-rpc.com/?api-key=super-secret",
    );
    expect(output).not.toContain("super-secret");
    expect(output).toContain("https://devnet.helius-rpc.com/[redacted]");
  });

  it("removes path-based API keys", () => {
    const output = redactRpcSecrets(
      "request to https://rpc.example.com/v1/abc123XYZ failed",
    );
    expect(output).not.toContain("abc123XYZ");
    expect(output).toContain("https://rpc.example.com/[redacted]");
  });

  it("keeps ordinary error text", () => {
    expect(redactRpcSecrets(new Error("Account not found"))).toBe(
      "Account not found",
    );
  });

  it("caps very long details", () => {
    const output = redactRpcSecrets("x".repeat(2_000));
    expect(output).toHaveLength(500);
  });
});
