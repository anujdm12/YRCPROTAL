import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { YrcLogo } from './GlassUI';

const particles = [
  { x: '8%', y: '18%', delay: 0.1, size: 2 }, { x: '18%', y: '72%', delay: 1.2, size: 3 },
  { x: '27%', y: '34%', delay: 0.8, size: 2 }, { x: '36%', y: '84%', delay: 1.8, size: 2 },
  { x: '44%', y: '15%', delay: 1.5, size: 3 }, { x: '55%', y: '76%', delay: 0.4, size: 2 },
  { x: '64%', y: '23%', delay: 2.1, size: 2 }, { x: '73%', y: '64%', delay: 0.7, size: 3 },
  { x: '83%', y: '31%', delay: 1.7, size: 2 }, { x: '92%', y: '79%', delay: 0.2, size: 2 },
  { x: '13%', y: '48%', delay: 2.4, size: 2 }, { x: '31%', y: '58%', delay: 0.3, size: 2 },
  { x: '69%', y: '44%', delay: 1.1, size: 2 }, { x: '88%', y: '16%', delay: 2.6, size: 3 },
];

export function InitialLoadingScreen({ loading, mode = 'intro' }: { loading: boolean; mode?: 'intro' | 'transition' }) {
  const reduceMotion = useReducedMotion();
  const cinematic = mode === 'intro';
  const exitDuration = reduceMotion ? 0.15 : cinematic ? 0.65 : 0.35;

  return (
    <AnimatePresence>
      {loading && (
        <motion.div
          key="initial-loading-screen"
          role="status"
          aria-label="Initializing Youth Red Cross portal"
          aria-live="polite"
          initial={reduceMotion ? { opacity: 1 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 1.025, filter: 'blur(5px)' }}
          transition={{ duration: exitDuration, ease: [0.22, 1, 0.36, 1] }}
          className="yrc-intro fixed inset-0 z-[100] flex min-h-[100dvh] items-center justify-center overflow-hidden bg-[#08090D]"
        >
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_42%,rgba(200,16,46,.14),transparent_34rem)]" />
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_100%,rgba(245,158,11,.055),transparent_35rem)]" />
          <div className="yrc-intro-grid pointer-events-none absolute inset-0 opacity-30" />

          {!reduceMotion && particles.map((particle, index) => (
            <span
              key={index}
              className="yrc-intro-particle pointer-events-none absolute rounded-full bg-white"
              style={{ left: particle.x, top: particle.y, width: particle.size, height: particle.size, animationDelay: `${particle.delay}s` }}
            />
          ))}

          <div className="relative z-10 flex w-full max-w-2xl flex-col items-center px-6 text-center">
            <motion.div
              initial={reduceMotion ? { opacity: 0 } : cinematic ? { opacity: 0, scale: 0.78, y: 14 } : { opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ duration: reduceMotion ? 0.15 : cinematic ? 1.05 : 0.22, delay: reduceMotion || !cinematic ? 0 : 0.12, ease: [0.16, 1, 0.3, 1] }}
              className="yrc-intro-logo relative mb-8 rounded-[1.75rem] p-3"
            >
              <YrcLogo size={112} className="relative z-10 !rounded-2xl shadow-[0_0_65px_rgba(200,16,46,.24)] sm:h-32 sm:w-32" />
              {!reduceMotion && <span className="yrc-intro-sweep" aria-hidden="true" />}
            </motion.div>

            <motion.p
              initial={reduceMotion ? { opacity: 0 } : cinematic ? { opacity: 0, y: 8 } : { opacity: 0 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduceMotion ? 0.15 : cinematic ? 0.7 : 0.16, delay: reduceMotion || !cinematic ? 0 : 0.52 }}
              className="font-display text-[10px] font-semibold tracking-[.42em] text-[#f59e0b] sm:text-xs sm:tracking-[.55em]"
            >
              SERVICE BEFORE SELF.
            </motion.p>

            <motion.h1
              initial={reduceMotion ? { opacity: 0 } : cinematic ? { opacity: 0, y: 12, filter: 'blur(8px)' } : { opacity: 0 }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              transition={{ duration: reduceMotion ? 0.15 : cinematic ? 0.85 : 0.2, delay: reduceMotion || !cinematic ? 0 : 0.78, ease: [0.16, 1, 0.3, 1] }}
              className="mt-5 font-display text-3xl font-semibold tracking-[-.04em] text-white sm:text-5xl"
            >
              Youth Red Cross
            </motion.h1>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: reduceMotion ? 0.15 : cinematic ? 0.6 : 0.16, delay: reduceMotion || !cinematic ? 0 : 1.12 }}
              className="mt-3 flex items-center gap-2.5 text-[9px] font-medium uppercase tracking-[.28em] text-zinc-500 sm:text-[10px]"
            >
              <span className="h-px w-6 bg-white/15 sm:w-10" />
              KJU Institutional Portal
              <span className="h-px w-6 bg-white/15 sm:w-10" />
            </motion.div>

            <div className="mt-12 w-48 max-w-[55vw] sm:mt-14 sm:w-56">
              <div className="yrc-intro-progress-track overflow-hidden rounded-full bg-white/[.09]">
                <span className={`yrc-intro-progress ${reduceMotion ? 'yrc-intro-progress-static' : ''}`} />
              </div>
              <p className="mt-3 text-[9px] font-medium uppercase tracking-[.24em] text-zinc-500">Initializing portal</p>
            </div>
          </div>
          <div className="pointer-events-none absolute bottom-6 text-[8px] font-medium uppercase tracking-[.24em] text-white/25 sm:bottom-8 sm:text-[9px]">
            YRC SYS 2.0 <span className="mx-2 text-[#c8102e]">·</span> Kristu Jayanti University
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
