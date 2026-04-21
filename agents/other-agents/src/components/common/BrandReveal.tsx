'use client';

import { useRef, useState, useMemo, useEffect } from 'react';
import gsap from 'gsap';
import QBot from './QBot';

/* ═══════════════════════════════════════════════════════════════════
 *  SplitWord — renders each letter as an individually-animatable span
 * ═══════════════════════════════════════════════════════════════════ */
function SplitWord({
  word,
  id,
  className = '',
  style,
}: {
  word: string;
  id: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <span id={id} className={`br-word ${className}`} style={style} aria-label={word}>
      {word.split('').map((ch, i) => (
        <span key={i} className="br-char" aria-hidden="true">
          {ch}
        </span>
      ))}
    </span>
  );
}

/* ═══════════════════════════════════════════════════════════════════
 *  BrandReveal v5 — 12-second QBot Choreographed Animation
 *
 *  12-second timeline:
 *   0.0 – 1.0s  Act 1:  QBot enters from bottom-right, bouncing walk
 *   1.0 – 2.0s  Act 2:  "Quality Engineering" fades up behind QBot
 *   2.0 – 2.5s  Act 3:  QBot walks to "Engineering", stops
 *   2.5 – 3.5s  Act 4:  QBot swings hammer → BANG! strike-through
 *   3.5 – 4.2s  Act 5:  "Engineering" crumbles away, QBot dusts hands
 *   4.2 – 5.0s  Act 6:  "Intelligence" appears (letter by letter)
 *   5.0 – 6.3s  Act 7:  QBot pull gesture → words slide together
 *   6.3 – 6.8s  Act 8:  QBot wipes forehead (breather beat)
 *   6.8 – 8.0s  Act 9:  QBot taps Quality → "uality" letter-fall
 *   8.0 – 9.0s  Act 10: QBot taps Intelligence → "ntelligence" falls
 *   9.0 – 9.6s  Act 11: QBot pushes Q+I together
 *   9.6 – 10.3s Act 12: "ZenseAI." slides in from left
 *  10.3 – 11.0s Act 13: Glow + tagline + caption
 *  11.0 – 12.0s Act 14: QBot sits on the "Z", waves, idle bounce
 * ═══════════════════════════════════════════════════════════════════ */
export default function BrandReveal() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [done, setDone] = useState(false);
  const reducedMotion = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      setDone(true);
      return;
    }

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({
        delay: 0.3,
        onComplete: () => {
          // idle bounce loop after animation ends
          gsap.to('#qbot-root', {
            y: '-=4',
            duration: 0.8,
            yoyo: true,
            repeat: -1,
            ease: 'sine.inOut',
          });
          setDone(false); // keep animated state visible (QBot stays)
        },
      });

      /* ─────────────────────────────────────────────────────────
       *  ACT 1 (0.0 – 1.0s): QBot bouncy entrance from bottom-right
       * ───────────────────────────────────────────────────────── */
      // Set initial position off-screen bottom-right
      gsap.set('#qbot-root', { x: 200, y: 120, autoAlpha: 0, scale: 0.7 });
      gsap.set('#qbot-hammer', { rotation: -30 });

      tl.to('#qbot-root', {
        x: 80,
        y: 0,
        autoAlpha: 1,
        scale: 1,
        duration: 0.6,
        ease: 'back.out(1.4)',
      })
      // Walk bob
      .to('#qbot-leg-left', { rotation: 15, duration: 0.1, yoyo: true, repeat: 3 }, '-=0.5')
      .to('#qbot-leg-right', { rotation: -15, duration: 0.1, yoyo: true, repeat: 3 }, '-=0.5')
      // Antenna waggle on landing
      .to('#qbot-antenna', { rotation: 12, duration: 0.15, yoyo: true, repeat: 1, ease: 'power1.inOut' }, '-=0.1')
      // Small bounce on landing
      .to('#qbot-root', { y: 25, duration: 0.15, yoyo: true, repeat: 1, ease: 'power2.out' });

      /* ─────────────────────────────────────────────────────────
       *  ACT 2 (1.0 – 2.0s): "Quality Engineering" fades up
       * ───────────────────────────────────────────────────────── */
      tl.fromTo('#br-quality',
        { autoAlpha: 0, y: 30 },
        { autoAlpha: 1, y: 0, duration: 0.55, ease: 'power3.out' },
      )
      .fromTo('#br-engineering',
        { autoAlpha: 0, y: 30 },
        { autoAlpha: 1, y: 0, duration: 0.55, ease: 'power3.out' },
        '-=0.25',
      )
      .to({}, { duration: 0.15 }); // brief hold

      /* ─────────────────────────────────────────────────────────
       *  ACT 3 (2.0 – 2.5s): QBot walks over to "Engineering"
       * ───────────────────────────────────────────────────────── */
      tl.call(() => {
        // Move QBot near "Engineering" — compute dynamically
        const eng = document.getElementById('br-eng-wrap');
        const container = containerRef.current;
        if (!eng || !container) return;
        const engRect = eng.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        // Position QBot above "Engineering", slightly right
        const targetX = engRect.left - containerRect.left + engRect.width * 0.6;
        const targetY = -10;
        gsap.to('#qbot-root', {
          x: targetX,
          y: targetY,
          duration: 0.45,
          ease: 'power2.inOut',
        });
      })
      // Walk cycle during movement
      .to('#qbot-leg-left', { rotation: 20, duration: 0.1, yoyo: true, repeat: 3 }, '-=0.0')
      .to('#qbot-leg-right', { rotation: -20, duration: 0.1, yoyo: true, repeat: 3 }, '-=0.4')
      .to({}, { duration: 0.15 }); // settle

      /* ─────────────────────────────────────────────────────────
       *  ACT 4 (2.5 – 3.5s): Hammer swing → BANG! Strike-through
       * ───────────────────────────────────────────────────────── */
      // Wind up
      tl.to('#qbot-arm-right', { rotation: -60, duration: 0.3, ease: 'power2.in' })
      .to('#qbot-hammer', { rotation: -90, duration: 0.3, ease: 'power2.in' }, '-=0.3')
      // Body leans back
      .to('#qbot-head', { rotation: -8, duration: 0.2 }, '-=0.2')
      // SWING DOWN!
      .to('#qbot-arm-right', { rotation: 30, duration: 0.15, ease: 'power4.in' })
      .to('#qbot-hammer', { rotation: 15, duration: 0.15, ease: 'power4.in' }, '-=0.15')
      .to('#qbot-head', { rotation: 5, duration: 0.1 }, '-=0.1')
      // ★ Strike through "Engineering" at impact moment
      .to('#br-strike-line', {
        strokeDashoffset: 0,
        duration: 0.2,
        ease: 'power2.out',
      }, '-=0.05')
      // Screen shake on impact
      .to(containerRef.current, {
        x: 3, duration: 0.04, yoyo: true, repeat: 5,
      })
      // Impact particles
      .fromTo('.impact-particle', {
        autoAlpha: 0, scale: 0,
      }, {
        autoAlpha: 1, scale: 1, duration: 0.3,
        stagger: { each: 0.03, from: 'center' },
      }, '-=0.2')
      .to('.impact-particle', {
        autoAlpha: 0, y: -30, x: () => gsap.utils.random(-40, 40),
        duration: 0.4, stagger: 0.02,
      })
      // Arm back to rest
      .to('#qbot-arm-right', { rotation: 0, duration: 0.25, ease: 'power2.out' }, '-=0.2')
      .to('#qbot-hammer', { rotation: -30, duration: 0.25, ease: 'power2.out' }, '-=0.25');

      /* ─────────────────────────────────────────────────────────
       *  ACT 5 (3.5 – 4.2s): "Engineering" crumbles away
       * ───────────────────────────────────────────────────────── */
      tl.to('#br-engineering', {
        autoAlpha: 0.15,
        scale: 0.9,
        duration: 0.25,
      })
      .to('#br-eng-wrap', {
        autoAlpha: 0,
        y: 15,
        scale: 0.7,
        duration: 0.35,
        ease: 'power2.in',
      })
      // QBot dusts hands animation
      .to('#qbot-arm-left', { rotation: 15, duration: 0.12, yoyo: true, repeat: 2 }, '-=0.2')
      .to('#qbot-arm-right', { rotation: -10, duration: 0.12, yoyo: true, repeat: 2 }, '-=0.3')
      .to({}, { duration: 0.05 });

      /* ─────────────────────────────────────────────────────────
       *  ACT 6 (4.2 – 5.0s): "Intelligence" appears letter by letter
       * ───────────────────────────────────────────────────────── */
      tl.fromTo('#br-intelligence',
        { autoAlpha: 0, y: 20 },
        { autoAlpha: 1, y: 0, duration: 0.1 },
      )
      .fromTo('#br-intelligence .br-char', {
        autoAlpha: 0, y: 20, scale: 0.5,
      }, {
        autoAlpha: 1, y: 0, scale: 1,
        duration: 0.35,
        stagger: 0.03,
        ease: 'back.out(1.6)',
      })
      // QBot looks at Intelligence (head turn)
      .to('#qbot-head', { rotation: 8, duration: 0.2 }, '-=0.3')
      .to({}, { duration: 0.15 });

      /* ─────────────────────────────────────────────────────────
       *  ACT 7 (5.0 – 6.3s): QBot pull gesture → words slide together
       * ───────────────────────────────────────────────────────── */
      // Arms spread out (pull stance)
      tl.to('#qbot-arm-left', { rotation: -30, x: -5, duration: 0.25, ease: 'power2.out' })
      .to('#qbot-arm-right', { rotation: 30, x: 5, duration: 0.25, ease: 'power2.out' }, '-=0.25')
      .to('#qbot-head', { rotation: 0, duration: 0.15 }, '-=0.15')
      // Pull gesture — arms come together
      .to('#qbot-arm-left', { rotation: 15, x: 3, duration: 0.4, ease: 'power3.in' })
      .to('#qbot-arm-right', { rotation: -15, x: -3, duration: 0.4, ease: 'power3.in' }, '-=0.4')
      // ★ Words slide together, computed dynamically
      .call(() => {
        const qEl = document.getElementById('br-quality');
        const iEl = document.getElementById('br-intelligence');
        if (!qEl || !iEl) return;
        const qRect = qEl.getBoundingClientRect();
        const iRect = iEl.getBoundingClientRect();
        const gap = iRect.left - qRect.right;
        const move = (gap / 2) - 15; // Leave space between words
        gsap.to(qEl, { x: `+=${move}`, duration: 0.7, ease: 'power2.inOut' });
        gsap.to(iEl, { x: `-=${move}`, duration: 0.7, ease: 'power2.inOut' });
      }, undefined, '-=0.2')
      // Arms back to rest
      .to('#qbot-arm-left', { rotation: 0, x: 0, duration: 0.3 }, '-=0.3')
      .to('#qbot-arm-right', { rotation: 0, x: 0, duration: 0.3 }, '-=0.3')
      .to({}, { duration: 0.35 }); // wait for slide

      /* ─────────────────────────────────────────────────────────
       *  ACT 8 (6.3 – 6.8s): QBot wipes forehead (breather beat)
       * ───────────────────────────────────────────────────────── */
      tl.to('#qbot-arm-left', { rotation: -45, y: -8, duration: 0.2, ease: 'power2.out' })
      .to('#qbot-arm-left', { x: 5, duration: 0.15, yoyo: true, repeat: 1 })
      .to('#qbot-arm-left', { rotation: 0, y: 0, x: 0, duration: 0.2, ease: 'power2.inOut' });

      /* ─────────────────────────────────────────────────────────
       *  ACT 9 (6.8 – 8.0s): QBot taps Quality → "uality" letter-fall
       * ───────────────────────────────────────────────────────── */
      // Small tap with right arm
      tl.to('#qbot-arm-right', { rotation: 20, duration: 0.15 })
      .to('#qbot-arm-right', { rotation: 0, duration: 0.15 })
      // ★ "uality" letters fall
      .to('#br-quality .br-char:not(:first-child)', {
        y: 80,
        autoAlpha: 0,
        rotation: () => gsap.utils.random(-30, 30),
        duration: 0.55,
        stagger: 0.04,
        ease: 'power2.in',
      })
      // QBot watches letters fall (head tilt)
      .to('#qbot-head', { rotation: 10, duration: 0.2 }, '-=0.3')
      .to({}, { duration: 0.15 });

      /* ─────────────────────────────────────────────────────────
       *  ACT 10 (8.0 – 9.0s): QBot taps Intelligence → "ntelligence" falls
       * ───────────────────────────────────────────────────────── */
      tl.to('#qbot-arm-left', { rotation: -20, duration: 0.15 })
      .to('#qbot-arm-left', { rotation: 0, duration: 0.15 })
      // ★ "ntelligence" letters fall
      .to('#br-intelligence .br-char:not(:first-child)', {
        y: 80,
        autoAlpha: 0,
        rotation: () => gsap.utils.random(-30, 30),
        duration: 0.55,
        stagger: 0.03,
        ease: 'power2.in',
      })
      .to('#qbot-head', { rotation: -5, duration: 0.2 }, '-=0.3')
      .to({}, { duration: 0.1 });

      /* ─────────────────────────────────────────────────────────
       *  ACT 11 (9.0 – 9.6s): QBot pushes Q and I together
       * ───────────────────────────────────────────────────────── */
      // Push gesture
      tl.to('#qbot-arm-left', { rotation: 20, x: 4, duration: 0.2 })
      .to('#qbot-arm-right', { rotation: -20, x: -4, duration: 0.2 }, '-=0.2')
      // ★ Q and I slide together
      .call(() => {
        const qChar = document.querySelector('#br-quality .br-char:first-child') as HTMLElement;
        const iChar = document.querySelector('#br-intelligence .br-char:first-child') as HTMLElement;
        if (!qChar || !iChar) return;
        const qRect = qChar.getBoundingClientRect();
        const iRect = iChar.getBoundingClientRect();
        const gap = iRect.left - qRect.right;
        const move = (gap - 2) / 2;
        gsap.to('#br-quality', { x: `+=${move}`, duration: 0.4, ease: 'power3.inOut' });
        gsap.to('#br-intelligence', { x: `-=${move}`, duration: 0.4, ease: 'power3.inOut' });
      })
      // Arms rest
      .to('#qbot-arm-left', { rotation: 0, x: 0, duration: 0.2, delay: 0.1 })
      .to('#qbot-arm-right', { rotation: 0, x: 0, duration: 0.2 }, '-=0.2')
      .to({}, { duration: 0.15 })
      // Crossfade: words layer → brand lockup layer
      .to('#br-words-layer', { autoAlpha: 0, duration: 0.25 })
      .fromTo('#br-qi-combined',
        { autoAlpha: 0, scale: 1.3 },
        { autoAlpha: 1, scale: 1, duration: 0.45, ease: 'expo.out' },
        '-=0.1',
      );

      /* ─────────────────────────────────────────────────────────
       *  ACT 12 (9.6 – 10.3s): "ZenseAI." slides in from left
       * ───────────────────────────────────────────────────────── */
      // QBot flies up as ZenseAI appears
      tl.to('#qbot-root', {
        y: '-=25',
        duration: 0.35,
        ease: 'power2.out'
      })
      .fromTo('#br-zenseai',
        { autoAlpha: 0, x: -50 },
        { autoAlpha: 1, x: 0, duration: 0.45, ease: 'expo.out' },
        '-=0.1'
      )
      .fromTo('#br-dot',
        { autoAlpha: 0, scale: 0 },
        { autoAlpha: 1, scale: 1, duration: 0.25, ease: 'back.out(2.5)' },
        '-=0.15',
      );

      /* ─────────────────────────────────────────────────────────
       *  ACT 13 (10.3 – 11.0s): Glow, tagline, caption
       * ───────────────────────────────────────────────────────── */
      tl.fromTo('#br-glow',
        { autoAlpha: 0, scale: 0.9 },
        { autoAlpha: 1, scale: 1, duration: 0.4, ease: 'power2.out' },
      )
      .fromTo('#br-tagline',
        { autoAlpha: 0, y: 12 },
        { autoAlpha: 1, y: 0, duration: 0.35, ease: 'power3.out' },
        '-=0.15',
      )
      .fromTo('#br-caption',
        { autoAlpha: 0, y: 10 },
        { autoAlpha: 1, y: 0, duration: 0.3, ease: 'power3.out' },
        '-=0.15',
      );

      /* ─────────────────────────────────────────────────────────
       *  ACT 14 (11.0 – 12.0s): QBot sits on "Z", waves, idle
       * ───────────────────────────────────────────────────────── */
      tl.call(() => {
        // Move QBot to sit on the "Z" of ZenseAI (after the fly-up)
        const zEl = document.getElementById('br-zenseai');
        const container = containerRef.current;
        if (!zEl || !container) return;
        const zRect = zEl.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const targetX = zRect.left - containerRect.left + 8;
        const targetY = -22;
        gsap.to('#qbot-root', {
          x: targetX,
          y: targetY,
          scale: 0.55,
          duration: 0.45,
          ease: 'power2.inOut',
        });
      }, undefined, '-=0.2')
      .to({}, { duration: 0.5 }) // let QBot settle
      // Wave animation
      .to('#qbot-arm-left', { rotation: -40, duration: 0.15 })
      .to('#qbot-arm-left', { rotation: -25, duration: 0.12, yoyo: true, repeat: 3 })
      .to('#qbot-arm-left', { rotation: 0, duration: 0.2, ease: 'power2.inOut' })
      // Happy antenna wiggle
      .to('#qbot-antenna', { rotation: 15, duration: 0.1, yoyo: true, repeat: 3 }, '-=0.3')
      // Head nod
      .to('#qbot-head', { rotation: 0, y: -2, duration: 0.15, yoyo: true, repeat: 1 }, '-=0.2');

    }, containerRef);

    return () => ctx.revert();
  }, [reducedMotion]);

  // ── Reduced-motion static state ──────────────────────────────
  if (done) {
    return (
      <div className="text-center mb-16 zqi-fade-in">
        <h1 className="zqi-title mb-3">ZenseAI.QI</h1>
        <p className="zqi-subtitle max-w-xl mx-auto mb-1.5">
          Intelligence That Ships Quality.
        </p>
        <p className="zqi-caption max-w-lg mx-auto">
          AI Agents. Orchestrated. Autonomous.
        </p>
      </div>
    );
  }

  // ── Animated version ──────────────────────────────────────────
  return (
    <div
      ref={containerRef}
      className="text-center mb-16 relative"
      style={{ minHeight: '180px' }}
      aria-label="ZenseAI.QI — Intelligence That Ships Quality"
    >
      {/* ── QBot mascot ── */}
      <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 10 }}>
        <QBot className="w-12 sm:w-14 lg:w-16 absolute" />
      </div>

      {/* ── Impact particles (8 tiny dots for hammer strike) ── */}
      <div
        id="br-impact-particles"
        className="absolute inset-0 pointer-events-none"
        style={{ zIndex: 5 }}
        aria-hidden="true"
      >
        {Array.from({ length: 8 }).map((_, i) => (
          <span
            key={i}
            className="impact-particle absolute rounded-full"
            style={{
              width: `${4 + (i % 3) * 2}px`,
              height: `${4 + (i % 3) * 2}px`,
              background: i % 2 === 0 ? '#fbbf24' : '#f59e0b',
              top: '45%',
              left: '60%',
              visibility: 'hidden',
              opacity: 0,
            }}
          />
        ))}
      </div>

      {/* ── Background glow ── */}
      <div
        id="br-glow"
        className="absolute inset-0 pointer-events-none"
        style={{ visibility: 'hidden', opacity: 0, zIndex: 0 }}
        aria-hidden="true"
      >
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[400px] h-[200px] rounded-full bg-gradient-radial from-indigo-500/15 via-violet-500/8 to-transparent blur-3xl" />
      </div>

      {/* ── Words layer (Acts 2-11): Quality / Engineering / Intelligence ── */}
      <div
        id="br-words-layer"
        className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden"
        style={{ zIndex: 2 }}
      >
        <div className="inline-flex flex-wrap items-center justify-center gap-x-3 sm:gap-x-5">
          {/* "Quality" — each letter is a separate span */}
          <SplitWord
            word="Quality"
            id="br-quality"
            className="text-4xl sm:text-5xl lg:text-6xl font-extrabold text-slate-900 dark:text-white"
            style={{ visibility: 'hidden', opacity: 0 }}
          />

          {/* "Engineering" with strike-through overlay */}
          <span id="br-eng-wrap" className="relative inline-block">
            <span
              id="br-engineering"
              className="text-4xl sm:text-5xl lg:text-6xl font-extrabold text-slate-900 dark:text-white inline-block"
              style={{ visibility: 'hidden', opacity: 0 }}
            >
              Engineering
            </span>
            <svg
              className="absolute top-1/2 left-0 w-full -translate-y-1/2 pointer-events-none"
              viewBox="0 0 100 4"
              preserveAspectRatio="none"
              style={{ height: '5px' }}
              aria-hidden="true"
            >
              <line
                id="br-strike-line"
                x1="0" y1="2" x2="100" y2="2"
                stroke="currentColor"
                className="text-rose-500 dark:text-rose-400"
                strokeWidth="4"
                strokeDasharray="100"
                strokeDashoffset="100"
                strokeLinecap="round"
              />
            </svg>
          </span>

          {/* "Intelligence" — each letter is a separate span */}
          <SplitWord
            word="Intelligence"
            id="br-intelligence"
            className="text-4xl sm:text-5xl lg:text-6xl font-extrabold"
            style={{ visibility: 'hidden', opacity: 0 }}
          />
        </div>
      </div>

      {/* ── Brand lockup layer (Acts 11-14): ZenseAI.QI ── */}
      <div
        className="absolute inset-0 flex items-center justify-center pointer-events-none"
        style={{ zIndex: 3 }}
      >
        <div className="text-center">
          <div className="inline-flex items-baseline justify-center">
            <span
              id="br-zenseai"
              className="text-4xl sm:text-5xl lg:text-6xl font-extrabold text-slate-900 dark:text-white"
              style={{ visibility: 'hidden', opacity: 0 }}
            >
              ZenseAI
            </span>
            <span
              id="br-dot"
              className="text-4xl sm:text-5xl lg:text-6xl font-extrabold bg-gradient-to-r from-indigo-600 to-violet-500 dark:from-indigo-400 dark:to-violet-400 bg-clip-text text-transparent"
              style={{ visibility: 'hidden', opacity: 0 }}
            >
              .
            </span>
            <span
              id="br-qi-combined"
              className="text-4xl sm:text-5xl lg:text-6xl font-extrabold bg-gradient-to-r from-violet-600 via-purple-500 to-fuchsia-500 dark:from-violet-400 dark:via-purple-400 dark:to-fuchsia-400 bg-clip-text text-transparent"
              style={{ visibility: 'hidden', opacity: 0 }}
            >
              QI
            </span>
          </div>

          <p
            id="br-tagline"
            className="mt-3 text-base sm:text-lg text-slate-500 dark:text-slate-400 font-medium tracking-wide"
            style={{ visibility: 'hidden', opacity: 0 }}
          >
            Intelligence That Ships Quality.
          </p>
          <p
            id="br-caption"
            className="mt-1 text-sm text-slate-400 dark:text-slate-500"
            style={{ visibility: 'hidden', opacity: 0 }}
          >
            AI Agents. Orchestrated. Autonomous.
          </p>
        </div>
      </div>
    </div>
  );
}
