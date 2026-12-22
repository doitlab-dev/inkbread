/** ISBN에서 숫자만 남긴다. 자릿수나 검사 숫자가 틀리면 null */
export function cleanIsbn(text: string): string | null {
  const s = text.replace(/[\s-]/g, '').toUpperCase();
  const sum = (weight: (i: number) => number) => [...s].reduce((n, c, i) => n + (c === 'X' ? 10 : Number(c)) * weight(i), 0);
  if (/^97[89]\d{10}$/.test(s)) return sum((i) => (i % 2 ? 3 : 1)) % 10 === 0 ? s : null;
  if (/^\d{9}[\dX]$/.test(s)) return sum((i) => 10 - i) % 11 === 0 ? s : null;
  return null;
}
