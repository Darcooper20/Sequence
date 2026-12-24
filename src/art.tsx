import { isJack, isWildJack, rankLabel, type Card } from '../shared/board.ts';
import { PICTURES } from '../shared/protocol.ts';
import { store } from './store.ts';

const SUIT_PATHS: Record<string, string> = {
  S: 'M12 2C9 7 3 10 3 15a4.6 4.6 0 0 0 7.6 3.4L9 22h6l-1.6-3.6A4.6 4.6 0 0 0 21 15c0-5-6-8-9-13Z',
  H: 'M12 21.5C6 16.5 2 12.8 2 8.300A5.300 5.300 0 0 1 12 5.800 5.300 5.300 0 0 1 22 8.300c0 4.500-4 8.200-10 13.200Z',
  C: 'M12 2a4.700 4.700 0 0 0-3.900 7.300A4.700 4.700 0 1 0 10.700 17L9 22h6l-1.700-5a4.700 4.700 0 1 0 2.600-7.700A4.700 4.700 0 0 0 12 2Z',
  D: 'M12 1.500 20.500 12 12 22.500 3.500 12Z',
};

export const isRed = (card: Card) => card[1] === 'H' || card[1] === 'D';

export function Suit({ suit }: { suit: string }) {
  return <svg class="suit" viewBox="0 0 24 24" aria-hidden="true"><path d={SUIT_PATHS[suit]} fill="currentColor" /></svg>;
}

export const SIDE_NAMES = ['Blue', 'Red', 'Black'];

export const CHIP_DESIGNS = ['Classic', 'Bold', 'Faces', 'Sky'] as const;
let design = store.chips(CHIP_DESIGNS.length);
export const chipDesign = () => design;
export function setChipDesign(n: number) { design = n; store.setChips(n); }

/** In every design, teams differ by mark as well as colour, so nobody relies on colour alone. */
const MARKS = [
  [
    <circle cx="20" cy="20" r="6" />,
    <path d="M20 11 29 20 20 29 11 20Z" />,
    <path d="M20 11.500 28.500 26.500H11.500Z" />,
  ],
  [
    <path fill-rule="evenodd" d="M20 7a13 13 0 1 0 0 26 13 13 0 0 0 0-26Zm0 7a6 6 0 1 1 0 12 6 6 0 0 1 0-12Z" />,
    <path d="M20 5 35 20 20 35 5 20Z" />,
    <path d="M20 6 34 30H6Z" />,
  ],
  [
    <><circle cx="13.500" cy="15.500" r="3" /><circle cx="26.500" cy="15.500" r="3" /><path d="M10 22H30Q29 32 20 32T10 22Z" /></>,
    <><path d="M8 11 17 15V19H9ZM32 11 23 15V19H31Z" /><path d="M11 25H29V30H25V28H22V30H18V28H15V30H11Z" /></>,
    <><path d="M5 11 35 9V12L20 13.500Q20 21 13.500 21T8 14L5 14Z" /><circle cx="27" cy="17.500" r="3" /><path d="M13 27Q21 31 28 25L30 28Q21 35 12 30Z" /></>,
  ],
  [
    <path d="m20 5 4.400 10.100 11 1-8.300 7.200 2.500 10.700L20 28.300 10.400 34l2.500-10.700-8.300-7.200 11-1Z" />,
    <><circle cx="20" cy="20" r="7.500" /><path d="M18 4h4v6h-4ZM18 30h4v6h-4ZM4 18h6v4H4ZM30 18h6v4h-6ZM7.300 10.100l2.800-2.800 4.200 4.200-2.800 2.800ZM25.700 28.500l2.800-2.800 4.200 4.200-2.800 2.800ZM29.900 7.300l2.800 2.800-4.200 4.200-2.800-2.800ZM11.500 25.700l2.800 2.800-4.200 4.200-2.800-2.800Z" /></>,
    <path d="M25 6A14.500 14.500 0 1 0 34 27 12.500 12.500 0 0 1 25 6Z" />,
  ],
];

export function Chip({ side, design: shown = design }: { side: number; design?: number }) {
  return (
    <svg class={`chip side-${side}`} viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="18.500" fill="var(--side)" stroke="#fff" stroke-width="1.500" />
      {shown === 0 && <circle cx="20" cy="20" r="15" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="5.800 9.900" />}
      <g fill="#fff">{MARKS[shown]![side]}</g>
    </svg>
  );
}

export const Picture = ({ pic }: { pic: number }) => <span class="pic" aria-hidden="true">{PICTURES[pic] ?? '🤖'}</span>;

const ICONS = {
  rotate: <path d="M20 12a8 8 0 1 1-2.600-5.900M20 3v5h-5" />,
  sound: <path d="M4 9.500v5h3.500L13 19V5L7.500 9.500ZM16.500 9a4.200 4.200 0 0 1 0 6M19 6.500a8 8 0 0 1 0 11" />,
  mute: <path d="M4 9.500v5h3.500L13 19V5L7.500 9.500ZM16.500 9.500l5 5M21.500 9.500l-5 5" />,
  help: <path d="M8.500 9a3.500 3.500 0 1 1 5.200 3.100C12.500 12.800 12 13.400 12 15M12 19v.01" />,
  chat: <path d="M4 5h16v11h-9l-4.500 4v-4H4Z" />,
};
export function Icon({ name }: { name: keyof typeof ICONS }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.300" stroke-linecap="round" stroke-linejoin="round">{ICONS[name]}</svg>;
}

/** A jack's eyes are its rule: two eyes places anywhere, one eye removes. */
export function JackFace({ card }: { card: Card }) {
  const hat = isRed(card) ? 'var(--red)' : 'var(--ink)';
  const twoEyes = isWildJack(card);
  return (
    <svg class="jack" viewBox="0 0 60 62" aria-hidden="true">
      <g stroke="var(--ink)" stroke-width="2.500" stroke-linejoin="round" stroke-linecap="round">
        <path d="M11 25Q12 6 31 6L51 2Q47 11 50 25Z" fill={hat} />
        {twoEyes
          ? <path d="M13 29H47V41Q47 58 30 58T13 41Z" fill="var(--sun)" />
          : <path d="M13 29H45V36L53 43 45 45V48Q43 58 30 58 13 58 13 41Z" fill="var(--sun)" />}
        <rect x="8" y="23" width="44" height="7" rx="3" fill="var(--blue)" />
        <path d={twoEyes ? 'M19 47Q25 52 30 47 35 52 41 47' : 'M29 49Q35 53 41 48'} fill="none" />
      </g>
      {twoEyes && <circle cx="23" cy="38" r="3.400" fill="var(--ink)" />}
      <circle cx="37" cy="38" r="3.400" fill="var(--ink)" />
    </svg>
  );
}

export function CardFace({ card }: { card: Card }) {
  return (
    <span class={`face ${isRed(card) ? 'red' : ''}`}>
      <span class="corner"><b>{rankLabel(card)}</b><Suit suit={card[1]!} /></span>
      {isJack(card)
        ? <><JackFace card={card} /><span class="power">{isWildJack(card) ? 'Wild' : 'Remove'}</span></>
        : <span class="pip"><Suit suit={card[1]!} /></span>}
    </span>
  );
}
