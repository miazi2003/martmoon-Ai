import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Web Agent — AI website assistants",
  description: "Build a grounded AI assistant from your website content.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
