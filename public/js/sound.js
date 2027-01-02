let audio = null, on = true;
// Browsers allow sound only after the player has touched the page.
addEventListener('pointerdown', () => { audio ||= new AudioContext(); audio.resume(); });
export const soundOn = () => on;
export const toggleSound = () => (on = !on);
export function tone(freq, length, volume = 0.06) {
  if (!on || !audio) return;
  const now = audio.currentTime, osc = audio.createOscillator(), gain = audio.createGain();
  osc.type = 'triangle'; osc.frequency.value = freq;
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + length);
  osc.connect(gain).connect(audio.destination);
  osc.start(now); osc.stop(now + length);
}
