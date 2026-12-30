let context: AudioContext | null = null;

function tone(frequency: number, start: number, length: number, volume = 0.15) {
  if (!context) return;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const at = context.currentTime + start;
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + 0.01);
  gain.gain.linearRampToValueAtTime(0, at + length);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(at);
  oscillator.stop(at + length + 0.02);
}

/** Short sounds for moments when speech would be too slow. */
export function play(sound: "working" | "captured" | "done" | "problem") {
  try {
    context ??= new AudioContext();
    void context.resume();
    if (sound === "working") tone(440, 0, 0.06, 0.06);
    if (sound === "captured") {
      tone(660, 0, 0.1);
      tone(990, 0.12, 0.16);
      navigator.vibrate?.(150);
    }
    if (sound === "done") {
      tone(523, 0, 0.12);
      tone(659, 0.12, 0.12);
      tone(784, 0.24, 0.2);
      navigator.vibrate?.([80, 60, 80]);
    }
    if (sound === "problem") {
      tone(330, 0, 0.18);
      tone(247, 0.2, 0.28);
      navigator.vibrate?.(400);
    }
  } catch {
    // Sound is an extra; the same information is always given as text
  }
}
