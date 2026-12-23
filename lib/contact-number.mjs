/** Presentation only. Database IDs and capability targets remain unchanged. */
export function contactNumber(number, isTest = false) {
  return isTest === true || isTest === 1 ? `ТЕСТ-${number}` : String(number);
}
