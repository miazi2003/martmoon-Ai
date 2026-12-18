import { beforeEach, describe, expect, it, vi } from "vitest";

const { websiteFindFirst, jobCreate, jobFindFirst, getCurrentUser, authenticateApiKey, getDatabaseDiagnostics } = vi.hoisted(() => ({ websiteFindFirst: vi.fn(), jobCreate: vi.fn(), jobFindFirst: vi.fn(), getCurrentUser: vi.fn(), authenticateApiKey: vi.fn(), getDatabaseDiagnostics: vi.fn() }));
vi.mock("../lib/db", () => ({ prisma: { website: { findFirst: websiteFindFirst }, crawlJob: { create: jobCreate, findFirst: jobFindFirst } } }));
vi.mock("../lib/db-diagnostics", () => ({ getDatabaseDiagnostics }));
vi.mock("../lib/auth/session", () => ({ getCurrentUser }));
vi.mock("../lib/security/api-key", () => ({ authenticateApiKey }));
vi.mock("../lib/security/same-origin", () => ({ sameOriginMutation: () => true }));
import { POST as dashboardPost } from "../app/api/dashboard/websites/[websiteId]/ingest/route";
import { POST as apiPost } from "../app/api/websites/[websiteId]/ingest/route";

describe("ingestion API queue dispatch", () => {
  beforeEach(() => { websiteFindFirst.mockReset(); jobCreate.mockReset(); jobFindFirst.mockReset(); getCurrentUser.mockReset(); authenticateApiKey.mockReset(); getDatabaseDiagnostics.mockReset().mockResolvedValue({ databaseFingerprint: "test-fingerprint", eligibleQueuedCount: 1 }); websiteFindFirst.mockResolvedValue({ id: "site" }); jobCreate.mockResolvedValue({ id: "job-1", status: "QUEUED" }); });

  it("dashboard endpoint only persists a queued job and returns its ID", async () => {
    getCurrentUser.mockResolvedValue({ id: "tenant" });
    const response = await dashboardPost(new Request("https://app.example/api", { method: "POST", headers: { origin: "https://app.example" } }), { params: Promise.resolve({ websiteId: "site" }) });
    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({ jobId: "job-1", status: "QUEUED" });
    expect(jobCreate).toHaveBeenCalledWith({ data: { websiteId: "site", status: "QUEUED" } });
    expect(jobCreate).toHaveBeenCalledOnce();
  });

  it("API endpoint enqueues for the authenticated tenant and returns immediately", async () => {
    authenticateApiKey.mockResolvedValue({ userId: "tenant", websiteId: "site" });
    const response = await apiPost(new Request("https://app.example/api", { method: "POST", headers: { "x-api-key": "test", "content-type": "application/json" }, body: "{}" }), { params: Promise.resolve({ websiteId: "site" }) });
    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({ jobId: "job-1", status: "QUEUED" });
    expect(jobCreate).toHaveBeenCalledWith({ data: { websiteId: "site", status: "QUEUED" } });
    expect(jobCreate).toHaveBeenCalledOnce();
  });

  it("rejects dashboard enqueue when the website is outside the authenticated tenant", async () => {
    getCurrentUser.mockResolvedValue({ id: "tenant-a" });
    websiteFindFirst.mockResolvedValue(null);
    const response = await dashboardPost(new Request("https://app.example/api", { method: "POST", headers: { origin: "https://app.example" } }), { params: Promise.resolve({ websiteId: "tenant-b-site" }) });
    expect(response.status).toBe(404);
    expect(jobCreate).not.toHaveBeenCalled();
  });

  it("returns the existing queued job when a concurrent dashboard request hits the unique index", async () => {
    getCurrentUser.mockResolvedValue({ id: "tenant" });
    jobCreate.mockRejectedValueOnce({ code: "P2002" });
    jobFindFirst.mockResolvedValueOnce({ id: "job-existing", status: "RUNNING" });
    const response = await dashboardPost(new Request("https://app.example/api", { method: "POST", headers: { origin: "https://app.example" } }), { params: Promise.resolve({ websiteId: "site" }) });
    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({ jobId: "job-existing", status: "RUNNING" });
    expect(jobFindFirst).toHaveBeenCalledWith({ where: { websiteId: "site", status: { in: ["QUEUED", "RUNNING"] } }, orderBy: { createdAt: "asc" } });
  });

  it("returns the existing queued job when a concurrent API-key request hits the unique index", async () => {
    authenticateApiKey.mockResolvedValue({ userId: "tenant", websiteId: "site" });
    jobCreate.mockRejectedValueOnce({ code: "P2002" });
    jobFindFirst.mockResolvedValueOnce({ id: "job-existing", status: "QUEUED" });
    const response = await apiPost(new Request("https://app.example/api", { method: "POST", headers: { "x-api-key": "test", "content-type": "application/json" }, body: "{}" }), { params: Promise.resolve({ websiteId: "site" }) });
    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({ jobId: "job-existing", status: "QUEUED" });
  });
});
