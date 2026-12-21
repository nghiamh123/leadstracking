/** "https://www.GomSu.vn/lien-he" → "gomsu.vn". Domain trong DB có thể được nhập kèm https:// hoặc www. */
export function normalizeDomain(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '');
}
