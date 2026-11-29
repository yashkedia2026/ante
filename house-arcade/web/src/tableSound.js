// Short, synthesized contact sounds. One shared device is unlocked by a user gesture.
let context;
let output;
let noise;

export function setTableSound(enabled) {
  try {
    if (enabled && !context) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      context = new Audio();
      output = context.createGain();
      output.connect(context.destination);
      noise = context.createBuffer(
        1,
        Math.ceil(context.sampleRate * 0.2),
        context.sampleRate,
      );
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++)
        samples[i] = Math.random() * 2 - 1;
    }
    if (output) output.gain.value = enabled ? 0.65 : 0;
    if (enabled && context.state !== "running")
      context.resume().catch(() => {});
  } catch {
    // Audio may be unavailable while the game remains playable.
  }
}

export function startThrowSound(kind, enabled) {
  if (!enabled) return;
  setTableSound(true);
  if (!output || !noise) return;
  const group = context.createGain();
  group.connect(output);
  function strike(at, length, hz, volume, noisy = false) {
    const source = noisy
      ? context.createBufferSource()
      : context.createOscillator();
    const envelope = context.createGain();
    const time = context.currentTime + at;
    if (noisy) {
      const filter = context.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = hz;
      filter.Q.value = 0.8;
      source.buffer = noise;
      source.connect(filter).connect(envelope);
    } else {
      source.frequency.value = hz;
      source.connect(envelope);
    }
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.exponentialRampToValueAtTime(volume, time + 0.003);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + length);
    envelope.connect(group);
    source.start(time);
    source.stop(time + length);
  }
  function clack(at, volume, hz) {
    strike(at, 0.045, hz, volume, true);
    strike(at, 0.055, hz / 5, volume / 3);
  }
  if (kind === "coin") {
    strike(0, 0.11, 1900, 0.11, true);
    strike(0.008, 0.13, 2440, 0.045);
  } else {
    [0, 0.065, 0.105, 0.19].forEach((at, i) => clack(at, 0.17, 1050 + i * 160));
  }
  return {
    land(reduced) {
      if (kind === "coin") {
        const at = reduced ? 0 : 0.29;
        strike(at, 0.06, 800, 0.24, true);
        strike(at, 0.16, 1420, 0.1);
        strike(at, 0.12, 3270, 0.055);
        strike(at + 0.09, 0.08, 2130, 0.038);
      } else {
        const at = reduced ? 0 : 0.2;
        clack(at, 0.34, 1860);
        clack(at + 0.055, 0.27, 1440);
        clack(at + 0.14, 0.13, 2050);
        clack(at + 0.19, 0.08, 1240);
      }
    },
    stop() {
      group.disconnect();
    },
  };
}

export function playCardSlide() {
  if (!context || !noise || context.state !== "running") return;
  const card = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  const now = context.currentTime;
  card.buffer = noise;
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(2700, now);
  filter.frequency.exponentialRampToValueAtTime(720, now + 0.14);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.16, now + 0.025);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
  card.connect(filter).connect(gain).connect(output);
  card.start();
  card.stop(now + 0.15);
}
