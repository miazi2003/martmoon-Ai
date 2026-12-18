import { describe, expect, it, vi } from "vitest";

const { lookup } = vi.hoisted(() => ({ lookup: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup }));

import { isPublicAddress, resolveSafeUrl } from "../lib/ingestion/url-safety";

describe("public IP classification", () => {
  it.each([
    "100.100.100.200",
    "100.64.0.1",
    "::ffff:127.0.0.1",
    "::ffff:169.254.169.254",
    "fe80::1",
    "fc00::1",
    "fd12:3456::1",
    "ff02::1",
    "224.0.0.1",
    "240.0.0.1",
    "192.0.2.1",
    "198.18.0.1",
    "203.0.113.9",
    "0.0.0.0",
    "255.255.255.255",
  ])("rejects special-use address %s", (address) => expect(isPublicAddress(address)).toBe(false));

  it.each(["8.8.8.8", "93.184.216.34", "2606:4700:4700::1111"])(
    "allows public unicast address %s",
    (address) => expect(isPublicAddress(address)).toBe(true),
  );

  it("rejects malformed and ambiguous URL host forms", async () => {
    await expect(resolveSafeUrl("http://2130706433/")) .rejects.toThrow("non-public");
    await expect(resolveSafeUrl("http://0x7f000001/")) .rejects.toThrow("non-public");
    expect(isPublicAddress("127.000.000.001")).toBe(false);
  });

  it("rejects a DNS response if any resolved address is non-public", async () => {
    lookup.mockResolvedValueOnce([
      { address: "93.184.216.34", family: 4 },
      { address: "100.100.100.200", family: 4 },
    ]);
    await expect(resolveSafeUrl("https://mixed.example")).rejects.toThrow("non-public");
  });

  it("allows only validated public DNS answers and returns a pinned address", async () => {
    lookup.mockResolvedValueOnce([{ address: "93.184.216.34", family: 4 }]);
    await expect(resolveSafeUrl("https://public.example")).resolves.toMatchObject({ address: "93.184.216.34" });
  });

  it("bounds DNS waiting time", async () => {
    lookup.mockReturnValueOnce(new Promise(() => undefined));
    await expect(resolveSafeUrl("https://slow.example", undefined, { dnsTimeoutMs: 5 })).rejects.toThrow("DNS resolution timed out");
  });
});
