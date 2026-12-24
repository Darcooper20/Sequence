import { useRef } from 'preact/hooks';
import { CardFace, Icon } from './art.tsx';

export function RulesButton({ icon }: { icon?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" class={icon ? 'icon' : 'btn quiet'} aria-label="How to play" onClick={() => ref.current?.showModal()}>
        {icon ? <Icon name="help" /> : 'How to play'}
      </button>
      <dialog ref={ref} class="rules" aria-label="How to play">
        {/* Focus the heading, or the dialog opens scrolled down to its Close button. */}
        <h2 tabIndex={-1} autofocus>How to play</h2>
        <p>Pick a card from your hand, then tap a matching space to place your chip. Every card is on the board twice. You draw a new card automatically.</p>
        <p>Get five of your team's chips in a row, across, down or diagonally. The four corners count for everyone.</p>
        <div class="rule-jacks">
          <div class="card"><CardFace card="JD" /></div>
          <p><b>Two-eyed jacks are wild.</b> Place a chip on any open space.</p>
          <div class="card"><CardFace card="JS" /></div>
          <p><b>One-eyed jacks remove.</b> Take away a rival chip, unless it is part of a finished five.</p>
        </div>
        <p><b>To win:</b> with two teams, make two rows of five. They can share one chip. With three teams, one row wins.</p>
        <p><b>Dead cards:</b> if both spaces for a card are taken, swap it for a new one. You can do this once per turn.</p>
        <form method="dialog"><button class="btn">Close</button></form>
      </dialog>
    </>
  );
}
