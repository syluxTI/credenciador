const MIME_BY_EXTENSION: Record<string, readonly string[]> = {
  '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  '.csv': ['text/csv', 'text/comma-separated-values', 'application/csv', 'application/vnd.ms-excel'],
};

export function pickerAccept(extensions: readonly string[], userAgent: string): string | undefined {
  if (/Android/i.test(userAgent)) return undefined;
  const values = extensions.flatMap((extension) => [extension, ...(MIME_BY_EXTENSION[extension] ?? [])]);
  return values.length > 0 ? [...new Set(values)].join(',') : undefined;
}
