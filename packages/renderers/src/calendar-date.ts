export function hasValidCalendarDate(value: string): boolean {
  // Date.parse can roll an out-of-range day into the following month.
  const match = /^\s*([+-]\d{6}|\d{4})-(\d{2})-(\d{2})(?=$|[Tt\s])/.exec(value);
  if (match === null) {
    return true;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day > 0 && day <= (daysInMonth[month - 1] ?? 0);
}
