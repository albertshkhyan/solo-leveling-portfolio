import { useId, useMemo, useState } from 'react';
import type { Project } from '@/types';
import { TechLogo } from '../TechLogo';
import { techByUse } from './techStack';

/** How many technologies show before "+ more". */
const SHOWN = 6;

/** What the projects were built with: the most used first, the rest behind "+ more". */
export function TechStackBar({ projects }: { projects: Project[] }) {
  const stack = useMemo(() => techByUse(projects), [projects]);
  const [all, setAll] = useState(false);
  const listId = useId();
  const shown = all ? stack : stack.slice(0, SHOWN);
  const more = stack.length - SHOWN;
  return (
    <div
      className={`relative z-10 mx-auto mt-8 flex w-fit max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-2xl border border-[#A78BFA]/25 bg-[#0B0D22]/75 px-4 py-3 shadow-[0_0_30px_rgba(139,92,246,0.12),inset_0_1px_0_rgba(255,255,255,0.04)] sm:mt-10 sm:px-6 ${all ? 'sm:rounded-3xl' : 'sm:rounded-full'}`}
    >
      <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.28em] text-[#A5B4FC]">Tech stack</h3>
      {!all && <span aria-hidden="true" className="hidden h-5 w-px bg-[#A78BFA]/30 sm:block" />}
      <ul id={listId} className="flex flex-wrap items-center justify-center gap-1.5">
        {shown.map(({ name, count }) => (
          <li
            key={name}
            title={`Used in ${count} of ${projects.length} projects`}
            className="flex h-8 items-center gap-1.5 rounded-full border border-white/[0.07] bg-white/[0.03] px-2.5 text-[12.5px] font-medium text-[#E2E8F0]"
          >
            <TechLogo name={name} />
            {name}
          </li>
        ))}
      </ul>
      {more > 0 && (
        <button
          type="button"
          aria-expanded={all}
          aria-controls={listId}
          onClick={() => setAll((v) => !v)}
          className="flex h-8 items-center rounded-full border border-[#A78BFA]/40 px-3 text-[12.5px] font-semibold text-[#C4B5FD] transition-colors hover:border-[#C4B5FD] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0F1F] touch-manipulation"
        >
          {all ? 'Show less' : `+ ${more} more`}
        </button>
      )}
    </div>
  );
}
