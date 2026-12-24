import { store } from './store.ts';

/** Short sounds made on the phone, so there is nothing to download. */
let audio: AudioContext | null = null;
let muted = store.muted();

export const isMuted = () => muted;
export function setMuted(v: boolean) {
  muted = v;
  store.setMuted(v);
  if (!v) play('message');
}

/** [pitch, start, length, loudness, pitch to slide to] with times in seconds. */
type Note = [number, number, number, number, number?];
const SOUNDS = {
  place: [[190, 0, 0.09, 0.5, 90], [900, 0, 0.03, 0.12]],
  remove: [[520, 0, 0.22, 0.25, 130]],
  swap: [[420, 0, 0.07, 0.18], [560, 0.08, 0.07, 0.18]],
  turn: [[660, 0.22, 0.12, 0.2], [880, 0.34, 0.2, 0.2]],
  message: [[740, 0, 0.09, 0.18, 990]],
  five: [[523, 0, 0.12, 0.25], [659, 0.1, 0.12, 0.25], [784, 0.2, 0.25, 0.25]],
  win: [[523, 0, 0.15, 0.28], [659, 0.14, 0.15, 0.28], [784, 0.28, 0.15, 0.28], [1047, 0.42, 0.5, 0.28]],
  lose: [[440, 0, 0.2, 0.2], [370, 0.2, 0.2, 0.2], [294, 0.4, 0.45, 0.2]],
} satisfies Record<string, Note[]>;
export type Sound = keyof typeof SOUNDS;

export function play(name: Sound) {
  // Browsers only allow sound once the page has been touched.
  if (muted || document.visibilityState !== 'visible' || !navigator.userActivation?.hasBeenActive) return;
  try {
    audio ??= new AudioContext();
    if (audio.state !== 'running') void audio.resume();
    for (const [pitch, start, length, loud, slide] of SOUNDS[name] as Note[]) {
      const t = audio.currentTime + start;
      const tone = audio.createOscillator();
      const level = audio.createGain();
      tone.type = 'triangle';
      tone.frequency.setValueAtTime(pitch, t);
      if (slide) tone.frequency.exponentialRampToValueAtTime(slide, t + length);
      level.gain.setValueAtTime(0.0001, t);
      level.gain.exponentialRampToValueAtTime(loud, t + 0.008);
      level.gain.exponentialRampToValueAtTime(0.0001, t + length);
      tone.connect(level).connect(audio.destination);
      tone.start(t);
      tone.stop(t + length + 0.02);
    }
  } catch { /* no sound on this device */ }
}
