export type WebsiteListItem = {
  id: string;
  name: string;
  url: string;
  status: string;
  documents: number;
  conversations: number;
};

export const WEBSITE_MUTATION_EVENT = "dashboard:website-mutation";
export type WebsiteMutation =
  | { type: "created"; website: WebsiteListItem }
  | { type: "deleted"; websiteId: string }
  | { type: "ingestion-started"; websiteId: string; jobId: string; status: string };

export function announceWebsiteMutation(mutation: WebsiteMutation) {
  window.dispatchEvent(new CustomEvent<WebsiteMutation>(WEBSITE_MUTATION_EVENT, { detail: mutation }));
}
