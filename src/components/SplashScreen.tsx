import { ArrowRight, Phone } from 'lucide-react';
import { motion } from 'motion/react';
import { BrandMark } from './BrandMark';
import {
  BismillahDuroodBanner,
  OFFICIAL_DEVELOPER_CREDIT,
} from './BismillahDuroodBanner';

interface SplashScreenProps {
  shopName?: string;
  designerName?: string;
  logoUrl?: string;
  showBismillahDurood?: boolean;
  onContinue: () => void;
}

export function SplashScreen({
  shopName = 'MUZAMMIL COLLECTION',
  designerName = 'Malik Hassan Ayub',
  logoUrl,
  showBismillahDurood = true,
  onContinue,
}: SplashScreenProps) {
  return (
    <motion.div
      initial={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-50 bg-[#050608] text-white flex flex-col items-center justify-center p-4 sm:p-8 overflow-y-auto select-none"
    >
      {/* Subtle radial warm-gold ambient lighting */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 38%, rgba(212, 175, 55, 0.2) 0%, rgba(168, 130, 26, 0.08) 38%, rgba(5, 6, 8, 0.98) 78%)',
        }}
      />

      {/* Architectural hairline frame */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-3 sm:inset-7 rounded-2xl border border-[#D4AF37]/20"
      />

      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 flex flex-col items-center text-center max-w-2xl w-full px-3 py-5"
      >
        <BismillahDuroodBanner variant="splash" enabled={showBismillahDurood} className="mb-5" />

        <div className="relative">
          <div aria-hidden="true" className="absolute -inset-3 rounded-2xl bg-[#D4AF37]/25 blur-xl" />
          <div className="relative rounded-2xl p-1 bg-gradient-to-br from-[#F6E27A] via-[#D4AF37] to-[#8B6914] shadow-2xl">
            <BrandMark logoUrl={logoUrl} size="lg" />
          </div>
        </div>

        <h1 className="mt-5 font-display text-3xl sm:text-5xl font-bold tracking-[0.06em] bg-gradient-to-r from-[#FFF2B2] via-[#D4AF37] to-[#B08314] bg-clip-text text-transparent text-balance leading-tight">
          {shopName}
        </h1>

        <div className="mt-3 flex items-center gap-3 w-full max-w-xs justify-center">
          <span className="h-px flex-1 bg-gradient-to-r from-transparent to-[#D4AF37]/50" />
          <span className="h-1.5 w-1.5 rotate-45 bg-[#D4AF37]" />
          <span className="h-px flex-1 bg-gradient-to-l from-transparent to-[#D4AF37]/50" />
        </div>

        <p className="mt-2.5 text-xs sm:text-sm font-semibold tracking-[0.14em] text-[#F1DF9F]">
          {OFFICIAL_DEVELOPER_CREDIT}
        </p>
        <p className="mt-0.5 text-[10px] tracking-[0.2em] uppercase text-[#D4AF37]/75">
          Created by Malik Hassan Ayub · {designerName ? 'Official Platform' : 'Muzammil Collection'}
        </p>

        {/* Prominent Center Mobile Number Card */}
        <div className="mt-7 w-full max-w-sm rounded-2xl bg-[#0C1018]/90 border border-[#D4AF37]/45 px-5 py-4 shadow-xl">
          <div className="flex items-center justify-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#E8D595]/80">
            <Phone className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Official Contact Number</span>
          </div>
          <div className="mt-1.5 font-mono tabular-nums text-3xl sm:text-4xl font-extrabold tracking-wider bg-gradient-to-r from-[#FFF7CE] via-[#F6E27A] to-[#D4AF37] bg-clip-text text-transparent">
            03028808901
          </div>
        </div>

        <button
          type="button"
          onClick={onContinue}
          className="mt-7 w-full max-w-xs min-h-[50px] px-7 py-3.5 rounded-xl bg-gradient-to-r from-[#F6E27A] via-[#D4AF37] to-[#B8891B] hover:brightness-105 active:scale-[0.98] text-[#050608] font-bold text-base tracking-wide flex items-center justify-center gap-2.5 shadow-[0_8px_30px_rgba(212,175,55,0.28)] transition-all cursor-pointer"
        >
          <span>Continue</span>
          <ArrowRight className="w-5 h-5" />
        </button>
      </motion.div>
    </motion.div>
  );
}
