/** Where the digits of `now` differ from `old`, lined up from the right so 9.80 -> 10.20 compares cents with cents. */
export function changedDigits(old, now) {
  const shift = old.length - now.length;
  return [...now].flatMap((c, i) => (/\d/.test(c) && c !== old[i + shift] ? [i] : []));
}
