export type QueuedUrl = { url: string; depth: number };

export class CrawlQueue {
  private readonly pending: QueuedUrl[] = [];
  private readonly queued = new Set<string>();
  private readonly seen = new Set<string>();

  add(url: string, depth: number, maxDepth: number): boolean {
    if (depth > maxDepth || this.queued.has(url) || this.seen.has(url)) return false;
    this.queued.add(url);
    this.pending.push({ url, depth });
    return true;
  }

  take(): QueuedUrl | undefined {
    const item = this.pending.shift();
    if (item) {
      this.queued.delete(item.url);
      this.seen.add(item.url);
    }
    return item;
  }

  get length() { return this.pending.length; }
}
