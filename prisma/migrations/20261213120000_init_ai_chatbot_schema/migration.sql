CREATE EXTENSION IF NOT EXISTS vector;

CREATE SCHEMA IF NOT EXISTS "public";
CREATE TYPE "WebsiteStatus" AS ENUM ('ACTIVE', 'PAUSED', 'CRAWLING', 'ERROR');
CREATE TYPE "CrawlStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');
CREATE TYPE "MessageRole" AS ENUM ('USER', 'ASSISTANT', 'SYSTEM');

CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Website" (
    "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "name" TEXT NOT NULL, "url" TEXT NOT NULL,
    "normalizedUrl" TEXT NOT NULL, "status" "WebsiteStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastCrawledAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "Website_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Document" (
    "id" TEXT NOT NULL, "websiteId" TEXT NOT NULL, "sourceUrl" TEXT NOT NULL, "title" TEXT,
    "content" TEXT NOT NULL, "contentHash" TEXT NOT NULL, "chunkIndex" INTEGER NOT NULL DEFAULT 0,
    "embedding" vector(3072), "metadata" JSONB, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ApiKey" (
    "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "websiteId" TEXT, "name" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL, "keyPrefix" TEXT NOT NULL, "lastUsedAt" TIMESTAMP(3), "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "ApiKey_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "CrawlJob" (
    "id" TEXT NOT NULL, "websiteId" TEXT NOT NULL, "status" "CrawlStatus" NOT NULL DEFAULT 'QUEUED',
    "startedAt" TIMESTAMP(3), "completedAt" TIMESTAMP(3), "pagesFound" INTEGER NOT NULL DEFAULT 0,
    "pagesCrawled" INTEGER NOT NULL DEFAULT 0, "errorMessage" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "CrawlJob_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Conversation" (
    "id" TEXT NOT NULL, "userId" TEXT, "websiteId" TEXT NOT NULL, "sessionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Message" (
    "id" TEXT NOT NULL, "conversationId" TEXT NOT NULL, "role" "MessageRole" NOT NULL,
    "content" TEXT NOT NULL, "tokenCount" INTEGER, "model" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "UsageRecord" (
    "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "websiteId" TEXT, "apiKeyId" TEXT,
    "periodStart" TIMESTAMP(3) NOT NULL, "requestCount" INTEGER NOT NULL DEFAULT 0, "tokenCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "UsageRecord_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE INDEX "User_createdAt_idx" ON "User"("createdAt");
CREATE UNIQUE INDEX "Website_userId_normalizedUrl_key" ON "Website"("userId", "normalizedUrl");
CREATE INDEX "Website_userId_status_idx" ON "Website"("userId", "status");
CREATE UNIQUE INDEX "Document_websiteId_contentHash_chunkIndex_key" ON "Document"("websiteId", "contentHash", "chunkIndex");
CREATE INDEX "Document_websiteId_sourceUrl_idx" ON "Document"("websiteId", "sourceUrl");
CREATE UNIQUE INDEX "ApiKey_keyHash_key" ON "ApiKey"("keyHash");
CREATE INDEX "ApiKey_userId_revokedAt_idx" ON "ApiKey"("userId", "revokedAt");
CREATE INDEX "ApiKey_websiteId_revokedAt_idx" ON "ApiKey"("websiteId", "revokedAt");
CREATE INDEX "CrawlJob_websiteId_status_idx" ON "CrawlJob"("websiteId", "status");
CREATE INDEX "CrawlJob_createdAt_idx" ON "CrawlJob"("createdAt");
CREATE UNIQUE INDEX "Conversation_websiteId_sessionId_key" ON "Conversation"("websiteId", "sessionId");
CREATE INDEX "Conversation_userId_createdAt_idx" ON "Conversation"("userId", "createdAt");
CREATE INDEX "Conversation_websiteId_createdAt_idx" ON "Conversation"("websiteId", "createdAt");
CREATE INDEX "Message_conversationId_createdAt_idx" ON "Message"("conversationId", "createdAt");
CREATE UNIQUE INDEX "UsageRecord_userId_websiteId_apiKeyId_periodStart_key" ON "UsageRecord"("userId", "websiteId", "apiKeyId", "periodStart");
CREATE INDEX "UsageRecord_userId_periodStart_idx" ON "UsageRecord"("userId", "periodStart");
CREATE INDEX "UsageRecord_websiteId_periodStart_idx" ON "UsageRecord"("websiteId", "periodStart");

ALTER TABLE "Website" ADD CONSTRAINT "Website_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Document" ADD CONSTRAINT "Document_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CrawlJob" ADD CONSTRAINT "CrawlJob_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Message" ADD CONSTRAINT "Message_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UsageRecord" ADD CONSTRAINT "UsageRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
