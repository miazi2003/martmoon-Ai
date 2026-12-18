import { createServer } from "node:http";
import { once } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";

const { resolveSafeUrl } = vi.hoisted(() => ({ resolveSafeUrl: vi.fn() }));
vi.mock("../lib/ingestion/url-safety", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/ingestion/url-safety")>(),
  resolveSafeUrl,
}));

import { fetchSafe } from "../lib/ingestion/fetch-safe";

describe("bounded safe fetch", () => {
  afterEach(() => resolveSafeUrl.mockReset());

  it("revalidates a redirect destination and refuses a blocked resolved address", async () => {
    const server = createServer((_request, response) => {
      response.writeHead(302, { location: "/blocked" }).end();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = (server.address() as { port: number }).port;
    const origin = `http://crawler.test:${port}`;
    resolveSafeUrl
      .mockResolvedValueOnce({ url: new URL(`${origin}/start`), address: "127.0.0.1" })
      .mockRejectedValueOnce(new Error("Private, special-use, or non-public network addresses are not allowed"));
    try {
      await expect(fetchSafe(`${origin}/start`, origin)).rejects.toThrow("Website request failed");
      expect(resolveSafeUrl).toHaveBeenCalledTimes(2);
      expect(resolveSafeUrl.mock.calls[1][0]).toBe(`${origin}/blocked`);
      expect(resolveSafeUrl.mock.calls[1][1]).toBe(origin);
    } finally {
      server.close();
      await once(server, "close");
    }
  });

  it.each([
    ["blocks", "/blocked", false],
    ["allows", "/allowed", true],
  ])("%s a redirect destination according to the cached robots policy", async (_case, destination, allowed) => {
    const requestedPaths: string[] = [];
    const server = createServer((request, response) => {
      requestedPaths.push(request.url ?? "");
      if (request.url === "/start") response.writeHead(302, { location: destination }).end();
      else response.end("destination body");
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = (server.address() as { port: number }).port;
    const origin = `http://crawler.test:${port}`;
    resolveSafeUrl.mockImplementation(async (value: string) => ({ url: new URL(value), address: "127.0.0.1" }));
    try {
      const request = fetchSafe(`${origin}/start`, origin, {
        allowUrl: (url) => url.pathname !== "/blocked",
      });
      if (allowed) {
        await expect(request).resolves.toMatchObject({ body: "destination body" });
        expect(requestedPaths).toEqual(["/start", destination]);
      } else {
        await expect(request).rejects.toMatchObject({ status: 403 });
        expect(requestedPaths).toEqual(["/start"]);
      }
    } finally {
      server.close();
      await once(server, "close");
    }
  });

  it("bounds a redirect chain with one total operation timeout", async () => {
    const server = createServer((request, response) => {
      if (request.url === "/start") response.writeHead(302, { location: "/slow" }).end();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = (server.address() as { port: number }).port;
    const origin = `http://crawler.test:${port}`;
    resolveSafeUrl.mockImplementation(async (value: string) => ({ url: new URL(value), address: "127.0.0.1" }));
    try {
      await expect(fetchSafe(`${origin}/start`, origin, { timeoutMs: 25 })).rejects.toThrow("Website request timed out");
    } finally {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    }
  });
});
