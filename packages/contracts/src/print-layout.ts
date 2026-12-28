// Compare dimensions at a common decimal scale, including exponent-form inputs.
export function exceedsPrintDimension(limit: number, parts: number[]): boolean {
  if (![limit, ...parts].every(Number.isFinite)) return false;
  const values = [limit, ...parts].map(value => {
    const [mantissa, exponent = '0'] = String(value).split('e');
    const [whole, fraction = ''] = mantissa!.split('.');
    return {digits: BigInt(whole! + fraction), places: fraction.length - Number(exponent)};
  });
  const scale = Math.max(...values.map(value => value.places));
  const [available, ...used] = values.map(({digits, places}) => digits * 10n ** BigInt(scale - places));
  return used.reduce((sum, value) => sum + value, 0n) > available!;
}
