export type StructuredRecord = Record<string, unknown>;

export type ExtractedPage = {
  title?: string;
  description?: string;
  headings: string[];
  text: string;
  metadata: {
    openGraph?: Record<string, string>;
    jsonLd?: StructuredRecord[];
    product?: StructuredRecord[];
    article?: StructuredRecord[];
    feeds?: string[];
  };
  quality: number;
};
