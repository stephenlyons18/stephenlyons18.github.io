import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { CATEGORY_META, skills, type Skill } from '../../data/skills';
import { placeCard } from '../../lib/placeCard';
import { CATEGORY_ORDER } from '../../lib/skillGraph/model';
import { SKILL_ADJACENCY } from './graphData';
import SkillCard from './SkillCard';

/** The list view's card, named by the chip it describes (aria-describedby). */
const CARD_ID = 'skill-list-card';

/**
 * Hover is for real mice only. Touch opens/closes cards via click; on hover-less
 * devices the browser also keeps a virtual pointer at the last tap point and fires
 * enter/leave on whatever scrolls under it, which would swap or close the card.
 */
function isMouseHover(e: React.PointerEvent): boolean {
    return e.pointerType === 'mouse' && window.matchMedia('(hover: hover)').matches;
}

/**
 * Categorised chips, each a button that shows its skill's card on hover, focus or tap. The card is
 * absolutely positioned inside this view's own wrapper (not `position:fixed` in a portal), so it
 * scrolls *with* its chip instead of detaching when the page moves. Placement is recomputed on
 * hover and whenever the wrapper resizes.
 */
export default function ListView() {
    const [hovered, setHovered] = useState<{ skill: Skill; chip: HTMLElement } | null>(null);
    /** Where the card goes, and for which skill: a card is shown only once placed for its own chip. */
    const [placed, setPlaced] = useState<{ name: string; left: number; top: number } | null>(null);
    const wrapRef = useRef<HTMLDivElement>(null);
    const cardRef = useRef<HTMLDivElement>(null);

    const relatedSet: Set<string> | null = hovered
        ? (SKILL_ADJACENCY.get(hovered.skill.name) ?? new Set())
        : null;

    // Measure and place the card (reads the latest hovered chip; called from the effect below).
    const place = useEffectEvent(() => {
        const wrap = wrapRef.current;
        const card = cardRef.current;
        if (!wrap || !card || !hovered) return;
        const w = wrap.getBoundingClientRect();
        const c = hovered.chip.getBoundingClientRect();
        // Prefer below the chip unless that would run off the bottom of the viewport.
        const roomBelow = window.innerHeight - c.bottom;
        const p = placeCard(
            { x: c.left - w.left, y: c.top - w.top, w: c.width, h: c.height },
            { w: card.offsetWidth, h: card.offsetHeight },
            // Bounds: the wrapper's width; vertically, generous (the page scrolls).
            { x: 0, y: -10_000, w: w.width, h: 20_000 },
            { prefer: roomBelow < card.offsetHeight + 16 ? 'above' : 'below', margin: 0 },
        );
        setPlaced({ name: hovered.skill.name, left: p.left, top: p.top });
    });

    // Before paint, so the card never shows at a stale place; again whenever the wrapper resizes.
    useLayoutEffect(() => {
        if (!hovered) return;
        place();
        const ro = new ResizeObserver(() => place());
        if (wrapRef.current) ro.observe(wrapRef.current);
        return () => ro.disconnect();
    }, [hovered]);

    // Tap outside clears a tapped-open card on touch devices.
    useEffect(() => {
        if (!hovered) return;
        const onDown = (e: PointerEvent) => {
            if (!wrapRef.current?.contains(e.target as Node)) setHovered(null);
        };
        document.addEventListener('pointerdown', onDown);
        return () => document.removeEventListener('pointerdown', onDown);
    }, [hovered]);

    // A tap fires focus/mouseenter *and* click; remember when the card opened so
    // the click that belongs to the same tap doesn't immediately close it.
    const openedAt = useRef(0);
    const show = (skill: Skill, chip: HTMLElement) => {
        if (hovered?.skill.name !== skill.name) openedAt.current = performance.now();
        setHovered({ skill, chip });
    };

    const pos = hovered && placed?.name === hovered.skill.name ? placed : null;

    return (
        <div ref={wrapRef} className="skill-list-view" style={{ position: 'relative' }}>
            <div className="skills-grid">
                {CATEGORY_ORDER.map((cat) => (
                    <div key={cat} className="skill-category">
                        <h3 style={{ color: CATEGORY_META[cat].color }}>
                            {CATEGORY_META[cat].label}
                        </h3>
                        <ul className="skill-list">
                            {skills
                                .filter((s) => s.category === cat)
                                .sort((a, b) => b.weight - a.weight)
                                .map((s) => {
                                    const isHovered = hovered?.skill.name === s.name;
                                    const isRelated =
                                        !isHovered && relatedSet !== null && relatedSet.has(s.name);
                                    const isDimmed = hovered !== null && !isHovered && !isRelated;
                                    return (
                                        <li key={s.name}>
                                            <button
                                                type="button"
                                                className={
                                                    isHovered
                                                        ? 'is-active'
                                                        : isRelated
                                                          ? 'is-related'
                                                          : isDimmed
                                                            ? 'is-dimmed'
                                                            : undefined
                                                }
                                                data-skill={s.name}
                                                aria-describedby={isHovered ? CARD_ID : undefined}
                                                style={{
                                                    ['--cat' as string]:
                                                        CATEGORY_META[s.category].color,
                                                }}
                                                // Hover is for real mice only; touch opens/closes via click
                                                // (emulated mouseleave after a tap would close it at once).
                                                onPointerEnter={(e) =>
                                                    isMouseHover(e) && show(s, e.currentTarget)
                                                }
                                                onPointerLeave={(e) =>
                                                    isMouseHover(e) && setHovered(null)
                                                }
                                                onFocus={(e) => show(s, e.currentTarget)}
                                                onBlur={() => setHovered(null)}
                                                // Tap (or Enter / Space) to reveal, again to clear.
                                                onClick={(e) =>
                                                    isHovered &&
                                                    performance.now() - openedAt.current > 400
                                                        ? setHovered(null)
                                                        : show(s, e.currentTarget)
                                                }
                                            >
                                                {s.name}
                                            </button>
                                        </li>
                                    );
                                })}
                        </ul>
                    </div>
                ))}
            </div>
            {hovered && (
                <SkillCard
                    skill={hovered.skill}
                    cardRef={cardRef}
                    id={CARD_ID}
                    style={{
                        position: 'absolute',
                        left: pos?.left ?? 0,
                        top: pos?.top ?? 0,
                        visibility: pos ? 'visible' : 'hidden',
                    }}
                />
            )}
        </div>
    );
}
