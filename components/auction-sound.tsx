'use client';

import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import type { Mode, Purchase, Snapshot } from '../lib/model';

type Note = [pitch: number, offset: number, duration: number];
const cues = {
  enabled: [[659, 0, 0.10], [880, 0.08, 0.18]],
  opening: [[196, 0, 0.34], [262, 0.12, 0.42], [330, 0.28, 0.48], [392, 0.46, 0.64], [523, 0.7, 0.9]],
  transition: [[262, 0, 0.16], [330, 0.12, 0.18], [494, 0.24, 0.28], [659, 0.38, 0.34]],
  bid: [[523, 0, 0.14], [659, 0.10, 0.16], [784, 0.22, 0.22], [1047, 0.38, 0.30]],
  cash: [[784, 0, 0.13], [988, 0.09, 0.16], [1175, 0.2, 0.20], [1568, 0.34, 0.28]],
  sold: [[110, 0, 0.18], [147, 0.18, 0.18], [196, 0.36, 0.22], [392, 0.78, 0.30], [523, 0.94, 0.32], [659, 1.10, 0.38], [784, 1.28, 0.56]],
  final: [[262, 0, 0.30], [330, 0.18, 0.32], [392, 0.36, 0.34], [523, 0.56, 0.38], [659, 0.76, 0.46], [784, 0.98, 0.62], [1047, 1.2, 0.82]],
} satisfies Record<string, Note[]>;

function playCue(context: AudioContext, cue: keyof typeof cues, delay = 0) {
  const start = context.currentTime + delay + 0.012;
  for (const [pitch, offset, duration] of cues[cue]) {
    const tone = context.createOscillator();
    const volume = context.createGain();
    const onset = start + offset;
    const end = onset + duration;
    tone.type = pitch < 200 ? 'triangle' : 'sine';
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(0.001, onset);
    volume.gain.exponentialRampToValueAtTime(pitch < 200 ? 0.14 : 0.085, onset + 0.012);
    volume.gain.exponentialRampToValueAtTime(0.001, end);
    tone.connect(volume).connect(context.destination);
    tone.onended = () => { tone.disconnect(); volume.disconnect(); };
    tone.start(onset);
    tone.stop(end);
  }
}

type Frame = { state: Snapshot; mode: Mode; page: number; heldSale?: Purchase };

export function AuctionSound({ state, mode, page, heldSale, connected }: Omit<Frame, 'state'> & {
  state: Snapshot | null; connected: boolean;
}) {
  const audio = useRef<AudioContext | null>(null);
  const background = useRef<HTMLAudioElement | null>(null);
  const previous = useRef<Frame | null>(null);
  const [status, setStatus] = useState<'off' | 'on' | 'unavailable'>('off');

  useEffect(() => () => {
    const context = audio.current;
    audio.current = null;
    const music = background.current;
    background.current = null;
    if (context) void context.close().catch(() => {});
    if (music) {
      music.pause();
      music.currentTime = 0;
    }
  }, []);

  useEffect(() => {
    const before = previous.current;
    previous.current = state && connected ? { state, mode, page, heldSale } : null;
    const context = audio.current;
    if (!before || !state || !connected || context?.state !== 'running') return;

    const event = state.event?.id !== before.state.event?.id ? state.event?.type : undefined;
    if (event === 'sold') {
      playCue(context, 'sold');
      if (!heldSale) playCue(context, 'cash', 1.05);
      return;
    }
    if (event === 'opening' || event === 'closing') {
      playCue(context, event === 'opening' ? 'opening' : 'final');
      return;
    }
    if (state.id === before.state.id && state.groups.some((group, index) => {
      const prior = before.state.groups[index];
      if (prior?.id !== group.id) return false;
      const hold = heldSale?.groupId === group.id ? heldSale.price : 0;
      const priorHold = before.heldSale?.groupId === group.id ? before.heldSale.price : 0;
      return group.balance + hold !== prior.balance + priorHold;
    })) {
      playCue(context, 'cash');
    } else if (mode !== before.mode || page !== before.page || state.id !== before.state.id ||
      state.lot?.id !== before.state.lot?.id || (state.phase === 'LIVE' && before.state.phase !== 'LIVE')) {
      playCue(context, 'transition');
    } else if (state.phase === 'LIVE' && state.groups.some((group, index) => group.bid !== before.state.groups[index]?.bid)) {
      playCue(context, 'bid');
    }
  }, [connected, heldSale, mode, page, state]);

  async function toggleSound() {
    if (audio.current) {
      const context = audio.current;
      audio.current = null;
      setStatus('off');
      void context.close().catch(() => {});
      return;
    }
    let context: AudioContext | undefined;
    try {
      // Start audio from the button gesture so browser autoplay rules allow playback.
      context = new AudioContext();
      audio.current = context;
      await context.resume();
      if (audio.current !== context) return;
      const music = new Audio('/auction-backsound.mp3');
      music.loop = true;
      music.volume = 0.18;
      background.current = music;
      await music.play();
      playCue(context, 'enabled');
      setStatus('on');
    } catch {
      if (context && audio.current !== context) return;
      audio.current = null;
      const music = background.current;
      background.current = null;
      if (context) void context.close().catch(() => {});
      if (music) music.pause();
      setStatus('unavailable');
    }
  }

  return <>
    <button type="button" className="icon-button sound-effects" onClick={toggleSound}
      aria-label="Sound effects" aria-pressed={status === 'on'}
      title={status === 'on' ? 'Mute sound effects' : 'Enable sound effects'}>
      {status === 'on' ? <Volume2 size={18} /> : <VolumeX size={18} />}
    </button>
    {status === 'unavailable' && <span className="sr-only" role="status">Sound could not start. Try the sound button again.</span>}
  </>;
}
