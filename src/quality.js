// quality.js: phones and tablets get lighter graphics. ?lite=1 or ?lite=0 in the address overrides the guess.
const asked = new URLSearchParams(location.search).get('lite');
export const TOUCH = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1 && !matchMedia('(pointer: fine)').matches;
export const LITE = asked !== null ? asked !== '0' : TOUCH;
export const Q = LITE
  ? { pixels: 1.5, shadow: 1024, near: 24, mid: 85, grass: 9000, wilds: 4000, edge: 700, flakes: 4000, ground: 2048, plow: 2048, window: 1024, links: 2 }
  : { pixels: 1.75, shadow: 2048, near: 46, mid: 150, grass: 70000, wilds: 12000, edge: 3200, flakes: 9000, ground: 4096, plow: 4096, window: 2048, links: 1 };
