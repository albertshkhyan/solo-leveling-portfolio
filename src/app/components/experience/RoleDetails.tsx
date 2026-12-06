import { AnimatePresence, motion } from 'motion/react';
import { Check, X } from 'lucide-react';
import { useModalA11y } from '@/hooks/useModalA11y';
import type { PathRole } from './career';
import { LevelHex, TechChip } from './RoleCard';

/** Everything about a role (its card shows only its title, company, period and first technologies), over the page. */
export function RoleDetails({ entry, onClose }: { entry: PathRole | null; onClose: () => void }) {
  useModalA11y(entry !== null, onClose);
  return (
    <AnimatePresence>
      {entry && (
        <motion.div
          key={entry.role.id}
          className="fixed inset-0 z-[95] flex items-center justify-center p-3 sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <div className="absolute inset-0 bg-[#05040F]/80 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="role-details-title"
            className="relative max-h-[88vh] w-full max-w-[700px] overflow-y-auto overscroll-contain rounded-2xl border border-[#8B5CF6]/55 bg-[linear-gradient(165deg,#1B1544_0%,#100C2A_55%,#0C0A22_100%)] p-5 shadow-[0_0_0_1px_rgba(139,92,246,0.2),0_0_60px_rgba(139,92,246,0.35)] sm:p-8"
            initial={{ y: 24, scale: 0.97 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: 12, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 320, damping: 30 }}
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full border border-[#A78BFA]/40 text-[#DDD6FE] transition-colors hover:border-[#C4B5FD] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF] sm:right-4 sm:top-4"
            >
              <X size={18} strokeWidth={2.2} />
            </button>

            <div className="flex items-start gap-4 pr-10">
              <LevelHex level={entry.level} size={64} />
              <div className="min-w-0 pt-1">
                <h3 id="role-details-title" className="text-[21px] font-semibold leading-tight text-white sm:text-[25px]">
                  <span className="sr-only">Level {entry.level}: </span>
                  {entry.role.title}
                </h3>
                {entry.role.company && <p className="mt-1 text-[16px] font-medium text-[#4DA3FF]">{entry.role.company}</p>}
                <p className="mt-0.5 text-[13.5px] text-[#CBD2E3]">{entry.role.period}</p>
              </div>
            </div>

            {entry.role.shortDescription && <p className="mt-5 text-[15px] leading-relaxed text-[#C7CCE0]">{entry.role.shortDescription}</p>}

            {entry.role.techStack.length > 0 && (
              <ul aria-label="Tech stack" className="mt-5 flex flex-wrap gap-1.5">
                {entry.role.techStack.map((name) => (
                  <TechChip key={name} name={name} small />
                ))}
              </ul>
            )}

            {entry.role.responsibilities.length > 0 && (
              <>
                <h4 className="mt-7 text-[11.5px] font-semibold uppercase tracking-[0.3em] text-[#B4A6FF]">What I did</h4>
                <ul className="mt-3 space-y-2">
                  {entry.role.responsibilities.map((item) => (
                    <li key={item} className="flex gap-3 text-[14.5px] leading-relaxed text-[#E2E8F0]">
                      <span aria-hidden="true" className="mt-[9px] h-[7px] w-[7px] shrink-0 rotate-45 bg-[#A78BFA] shadow-[0_0_6px_#A78BFA]" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {entry.role.impact.length > 0 && (
              <>
                <h4 className="mt-7 text-[11.5px] font-semibold uppercase tracking-[0.3em] text-[#B4A6FF]">Impact</h4>
                <ul className="mt-3 space-y-2">
                  {entry.role.impact.map((item) => (
                    <li key={item} className="flex gap-3 text-[14.5px] leading-relaxed text-[#E2E8F0]">
                      <Check aria-hidden="true" className="mt-[3px] h-[18px] w-[18px] shrink-0 text-[#4ADE80]" strokeWidth={2.5} />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
