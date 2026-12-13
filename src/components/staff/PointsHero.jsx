import React from 'react';
import { motion, MotionConfig } from 'framer-motion';
import { Star, TrendingUp, Trophy, Award, Zap } from 'lucide-react';

/**
 * Mobile-app-style rewards hero card.
 * Big gradient card with circular progress ring, prominent total points,
 * and quick stat chips — feels like a loyalty/rewards app dashboard.
 */
export default function PointsHero({ monthPoints, lifetimePoints, myRank, bonusAmount, progressPct, maxBonus, target, monthLabel }) {
  const ringRadius = 70;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (progressPct / 100) * ringCircumference;

  return (
    <MotionConfig reducedMotion="user">
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-indigo-700 to-purple-800 text-white shadow-xl"
    >
      {/* Decorative glows */}
      <div className="absolute -top-16 -right-10 w-48 h-48 bg-white/10 rounded-full blur-2xl" />
      <div className="absolute -bottom-20 -left-10 w-56 h-56 bg-amber-400/20 rounded-full blur-3xl" />

      <div className="relative p-5 sm:p-6">
        {/* Header row */}
        <div className="flex items-center justify-between mb-5">
          <div>
            <p className="text-xs font-medium text-white/70">{monthLabel} Points</p>
            <p className="text-sm font-semibold text-white/90 flex items-center gap-1.5 mt-0.5">
              <Zap className="w-3.5 h-3.5 text-amber-300" /> Performance Rewards
            </p>
          </div>
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/15 backdrop-blur-sm">
            <Trophy className="w-4 h-4 text-amber-300" />
            <span className="text-sm font-bold">{myRank > 0 ? `Rank #${myRank}` : 'Unranked'}</span>
          </div>
        </div>

        {/* Circular progress + big number */}
        <div className="flex items-center gap-5 sm:gap-6">
          <div className="relative shrink-0">
            <svg width="160" height="160" viewBox="0 0 160 160" className="-rotate-90">
              <circle cx="80" cy="80" r={ringRadius} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="12" />
              <motion.circle
                cx="80" cy="80" r={ringRadius} fill="none" stroke="url(#ringGrad)" strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                initial={{ strokeDashoffset: ringCircumference }}
                animate={{ strokeDashoffset: ringOffset }}
                transition={{ duration: 1, ease: 'easeOut' }}
              />
              <defs>
                <linearGradient id="ringGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#fbbf24" />
                  <stop offset="100%" stopColor="#f59e0b" />
                </linearGradient>
              </defs>
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <motion.span
                initial={{ scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: 0.3, type: 'spring' }}
                className="text-3xl sm:text-4xl font-extrabold leading-none"
              >
                {monthPoints.toLocaleString()}
              </motion.span>
              <span className="text-[10px] font-medium text-white/60 mt-1 uppercase tracking-wide">points</span>
            </div>
          </div>

          {/* Bonus tier info */}
          <div className="flex-1 min-w-0 space-y-3">
            <div className="rounded-2xl bg-white/10 backdrop-blur-sm p-3">
              <div className="flex items-center gap-2 mb-0.5">
                <Award className="w-4 h-4 text-amber-300" />
                <p className="text-xs text-white/70">Monthly Bonus</p>
              </div>
              <p className="text-2xl font-extrabold">₦{bonusAmount.toLocaleString()}</p>
            </div>
            <div className="flex items-center gap-3 text-xs text-white/80">
              <span>{progressPct}% to {target}</span>
              <span className="text-white/40">•</span>
              <span>Max ₦{maxBonus.toLocaleString()}</span>
            </div>
          </div>
        </div>

        {/* Bottom stat chips */}
        <div className="grid grid-cols-2 gap-3 mt-5">
          <motion.div
            initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 }}
            className="flex items-center gap-2.5 rounded-2xl bg-white/10 backdrop-blur-sm px-3 py-2.5"
          >
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Star className="w-4 h-4 text-amber-300" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] text-white/60 uppercase tracking-wide">This Month</p>
              <p className="text-base font-bold truncate">{monthPoints.toLocaleString()}</p>
            </div>
          </motion.div>
          <motion.div
            initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.25 }}
            className="flex items-center gap-2.5 rounded-2xl bg-white/10 backdrop-blur-sm px-3 py-2.5"
          >
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4 text-emerald-300" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] text-white/60 uppercase tracking-wide">Lifetime</p>
              <p className="text-base font-bold truncate">{lifetimePoints.toLocaleString()}</p>
            </div>
          </motion.div>
        </div>
      </div>
    </motion.div>
    </MotionConfig>
  );
}