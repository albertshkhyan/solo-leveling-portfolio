import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { projects } from '@/data/projects';
import { EvolutionToggle, ProjectCarousel, ProjectDetailModal, ProjectsScenery, ProjectsSky, TechStackBar } from './projects';
import type { ProjectCarouselHandle } from './projects/ProjectCarousel';
import { wrap } from './projects/coverflow';

type ViewMode = 'business' | 'engineering';

/** The title's metal: bright above, a dark band across its middle, as polished steel catches a light. */
const STEEL = 'linear-gradient(180deg, #FFFFFF 0%, #E4E9F4 34%, #8F98AE 50%, #CDD4E3 58%, #F4F6FB 78%, #B9C1D3 100%)';

export function ProjectsSection() {
  const [viewMode, setViewMode] = useState<ViewMode>('business');
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const reducedMotion = useReducedMotion() ?? false;
  const carousel = useRef<ProjectCarouselHandle>(null);

  const close = useCallback(() => {
    setOpen(false);
    carousel.current?.focusCentre();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, close]);

  return (
    <section id="projects" className="relative overflow-hidden py-20 sm:py-24 md:py-28">
      <ProjectsSky />

      <div className="relative z-10 mx-auto max-w-[1400px] px-4 sm:px-6 md:px-8">
        <motion.header
          className="text-center"
          initial={reducedMotion ? false : { opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
        >
          <p className="flex items-center justify-center gap-3 text-[11px] font-semibold uppercase tracking-[0.42em] text-[#A5B4FC] sm:gap-4 sm:text-xs">
            <span aria-hidden="true" className="flex items-center gap-1.5">
              <span className="h-px w-8 bg-gradient-to-r from-transparent to-[#A78BFA]/70 sm:w-16" />
              <span className="h-1.5 w-1.5 rotate-45 bg-[#A78BFA] shadow-[0_0_6px_#A78BFA]" />
            </span>
            {/* Its last letter's spacing taken back, so the lines sit evenly to either side */}
            <span className="-mr-[0.42em]">
              System <span className="text-[#A78BFA]/60">{'//'}</span> Portfolio
            </span>
            <span aria-hidden="true" className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rotate-45 bg-[#A78BFA] shadow-[0_0_6px_#A78BFA]" />
              <span className="h-px w-8 bg-gradient-to-l from-transparent to-[#A78BFA]/70 sm:w-16" />
            </span>
          </p>
          <h2
            className="mt-3 bg-clip-text font-title text-[40px] font-bold uppercase leading-none tracking-[0.08em] text-transparent sm:text-[64px] md:text-[78px]"
            style={{ backgroundImage: STEEL, filter: 'drop-shadow(0 2px 2px rgba(0, 0, 0, 0.6)) drop-shadow(0 0 22px rgba(139, 92, 246, 0.5))' }}
          >
            Projects
          </h2>
          <p className="mt-4 text-[11px] font-medium uppercase tracking-[0.3em] text-[#C7CEE0] sm:text-[13px]">
            <span aria-hidden="true" className="text-[#A78BFA]">◆&ensp;</span>
            Real products I’ve built
            <span aria-hidden="true" className="text-[#A78BFA]">&ensp;◆</span>
          </p>
          <div className="mt-6">
            <EvolutionToggle viewMode={viewMode} onViewModeChange={setViewMode} />
          </div>
        </motion.header>

        <div className="mt-10 sm:mt-14">
          <ProjectCarousel
            ref={carousel}
            projects={projects}
            viewMode={viewMode}
            index={index}
            onIndexChange={setIndex}
            onOpen={(i) => {
              setIndex(i);
              setOpen(true);
            }}
            reducedMotion={reducedMotion}
            backdrop={<ProjectsScenery />}
          />
        </div>

        <TechStackBar projects={projects} />
      </div>

      <AnimatePresence>
        {open && (
          <ProjectDetailModal
            project={projects[index]}
            projects={projects}
            viewMode={viewMode}
            onClose={close}
            onPrev={() => setIndex((i) => wrap(i - 1, projects.length))}
            onNext={() => setIndex((i) => wrap(i + 1, projects.length))}
          />
        )}
      </AnimatePresence>
    </section>
  );
}
