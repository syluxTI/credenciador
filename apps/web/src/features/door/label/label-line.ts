export function labelLine(label: {
  tier?: string | null;
  category?: string | null;
  area?: string | null;
}): string {
  const parts = [label.tier ?? label.category, label.area]
    .map((part) => (part ?? '').trim())
    .filter((part) => part !== '');
  return parts
    .filter(
      (part, index) =>
        parts.findIndex((other) => other.toLocaleLowerCase('pt-BR') === part.toLocaleLowerCase('pt-BR')) ===
        index,
    )
    .join(' · ');
}
