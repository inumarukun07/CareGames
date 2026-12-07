'use client';

import { useEffect, useRef, useState } from 'react';
import { animate, useReducedMotion } from 'motion/react';
import { money } from '../lib/model';

export function Wordmark({ large = false }: { large?: boolean }) {
  return <div className={'wordmark' + (large ? ' wordmark-large' : '')} aria-label="CARE AUCTION">
    <span className="wordmark-care"><i />CARE<i /></span><span className="wordmark-auction">AUCTION</span>
  </div>;
}

export function Money({ value, duration = 0.4, pulse = false }: { value: number; duration?: number; pulse?: boolean }) {
  const reduced = useReducedMotion();
  const current = useRef(value);
  const element = useRef<HTMLSpanElement>(null);
  const [display, setDisplay] = useState(value);
  useEffect(() => {
    if (current.current === value) return;
    const emphasis = !reduced && pulse && element.current ? animate(element.current, { opacity: [0.72, 1] }, { duration }) : null;
    const animation = animate(current.current, value, {
      duration: reduced ? 0 : duration,
      onUpdate: next => {
        current.current = next;
        setDisplay(Math.round(next));
      },
    });
    return () => { animation.stop(); emphasis?.stop(); };
  }, [duration, pulse, reduced, value]);
  return <span ref={element} className="money" aria-label={money(value)}>{money(display)}</span>;
}
