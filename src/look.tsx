import { useRef, useState } from 'preact/hooks';
import { PICTURES } from '../shared/protocol.ts';
import { CHIP_DESIGNS, Chip, Picture, chipDesign, setChipDesign } from './art.tsx';
import { store } from './store.ts';

/** Choose a picture everyone sees, and how chips look on this phone. */
export function LookButton() {
  const ref = useRef<HTMLDialogElement>(null);
  const [pic, setPic] = useState(store.pic);
  const [design, setDesign] = useState(chipDesign);
  return (
    <>
      <button type="button" class="me" aria-label="Choose your picture and chips" onClick={() => ref.current?.showModal()}>
        <Picture pic={pic} />
      </button>
      <dialog ref={ref} class="look" aria-label="Your picture and chips">
        <h2 tabIndex={-1} autofocus>Your picture</h2>
        <fieldset class="pics" aria-label="Picture">
          {PICTURES.map((p, i) => (
            <label key={p}><input type="radio" name="pic" aria-label={`Picture ${i + 1}`} checked={pic === i}
              onChange={() => { store.setPic(i); setPic(i); }} /><span>{p}</span></label>
          ))}
        </fieldset>
        <h2>Chips on your phone</h2>
        <fieldset class="designs" aria-label="Chip design">
          {CHIP_DESIGNS.map((name, i) => (
            <label key={name}><input type="radio" name="design" checked={design === i}
              onChange={() => { setChipDesign(i); setDesign(i); }} />
              <span><i>{[0, 1, 2].map((s) => <Chip key={s} side={s} design={i} />)}</i>{name}</span></label>
          ))}
        </fieldset>
        <button type="button" class="btn" onClick={() => ref.current?.close()}>Done</button>
      </dialog>
    </>
  );
}
