export const BOSQUE_OPENING = '2026-12-26';

const listings = ['1824217507955797836', '1824222408068926525', '1824222877567065968', '1824223360511209608'];

export function airbnbUrl(id: string) {
  const number = listings.indexOf(id) + 1;
  return number ? `https://airbnb.com/h/casabosquemontoya${number}?currency=USD`
    : `https://www.airbnb.com/rooms/${encodeURIComponent(id)}?currency=USD`;
}
