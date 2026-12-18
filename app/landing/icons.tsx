export type LandingIconName = "book" | "shield" | "code" | "globe" | "layers" | "spark" | "chat" | "quote" | "chart" | "file" | "check";

export function LandingIcon({ name }: { name: LandingIconName }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" {...common}>
    {name === "book" && <><path d="M4.5 5.5A2.5 2.5 0 0 1 7 3h12v17H7a2.5 2.5 0 0 0-2.5 2z" /><path d="M4.5 5.5V22M8 7h7M8 11h7" /></>}
    {name === "shield" && <><path d="M12 3 20 6v5c0 5-3.3 8.2-8 10-4.7-1.8-8-5-8-10V6z" /><path d="m9 12 2 2 4-4" /></>}
    {name === "code" && <><path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14" /></>}
    {name === "globe" && <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>}
    {name === "layers" && <><path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5" /></>}
    {name === "spark" && <><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z" /><path d="m19 14 .9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9z" /></>}
    {name === "chat" && <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-6.5a7.5 7.5 0 1 1 17-3Z" /><path d="M8 11.5h.01M12 11.5h.01M16 11.5h.01" strokeWidth="2.5" /></>}
    {name === "quote" && <><path d="M10 11H5V6h5v5Zm9 0h-5V6h5v5ZM5 11c0 4 1.7 6.3 5 7M14 11c0 4 1.7 6.3 5 7" /></>}
    {name === "chart" && <><path d="M4 19V5M4 19h17" /><path d="m7 15 4-4 3 2 6-7" /><path d="M17 6h3v3" /></>}
    {name === "file" && <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v5h5M9 12h6M9 16h6" /></>}
    {name === "check" && <path d="m5 12 4 4L19 6" />}
  </svg>;
}
