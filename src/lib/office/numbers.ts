// List numbers as letters and roman numerals.

export function roman(n: number): string {
  if (n < 1 || n > 3999) return String(n);
  let out = '';
  for (const [value, mark] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as const) {
    while (n >= value) { out += mark; n -= value; }
  }
  return out;
}
/** 1 is a, 26 is z, 27 is aa, 28 is bb: how Word counts with letters. */
export const letters = (n: number) => (n < 1 || n > 780 ? String(n) : String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.ceil(n / 26)));
