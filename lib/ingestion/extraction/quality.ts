export function contentQuality(text: string, headings: string[] = []): number {
  const lengthScore = Math.min(60, text.trim().length / 20);
  const headingScore = Math.min(20, headings.length * 5);
  const wordScore = Math.min(20, new Set(text.toLowerCase().split(/\s+/).filter(Boolean)).size / 10);
  return Math.round(Math.min(100, lengthScore + headingScore + wordScore));
}

export function hasMeaningfulContent(text: string, minimumCharacters = 80) {
  return text.trim().length >= minimumCharacters;
}
