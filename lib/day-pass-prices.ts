/** Recognise both the current pass price and a separately configured prior price. */
export function isDayPassPrice(priceId: string | null | undefined, current: string, previous?: string): boolean {
  return !!priceId && (priceId === current || (!!previous && priceId === previous));
}
