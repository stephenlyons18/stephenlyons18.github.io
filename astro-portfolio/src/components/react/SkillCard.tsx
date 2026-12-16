import { CATEGORY_META, type Skill } from '../../data/skills';
import { JOBS_BY_SKILL } from '../../data/experience';
import { SKILL_ADJACENCY } from './graphData';

/**
 * Skill card, shared by the graph and the list: weight, category, the jobs that used the skill
 * ("Used at"), related projects and connection count. Positioned by the caller through `style`.
 */
export default function SkillCard({
    skill,
    cardRef,
    id,
    style,
}: {
    skill: Skill;
    cardRef: React.Ref<HTMLDivElement>;
    id?: string;
    style?: React.CSSProperties;
}) {
    const meta = CATEGORY_META[skill.category];
    const jobs = JOBS_BY_SKILL.get(skill.name) ?? [];
    const projects = [...new Set(skill.relatedProjects ?? [])];
    const links = SKILL_ADJACENCY.get(skill.name)?.size ?? 0;
    return (
        <div
            ref={cardRef}
            id={id}
            role="tooltip"
            className="skill-card"
            style={{ ...style, ['--cat' as string]: meta.color }}
        >
            <div className="skill-card__head">
                <strong className="skill-card__name">{skill.name}</strong>
                <span className="skill-card__weight" aria-label={`${skill.weight} out of 10`}>
                    {'█'.repeat(skill.weight)}
                    <span aria-hidden="true">{'░'.repeat(10 - skill.weight)}</span>
                </span>
            </div>
            <div className="skill-card__cat">{meta.label}</div>
            {jobs.length > 0 && (
                <div className="skill-card__section">
                    <div className="skill-card__label">Used at</div>
                    <ul>
                        {jobs.map((j) => (
                            <li key={j.id}>
                                <span className="skill-card__role">{j.role}</span> · {j.shortOrg}
                                <span className="skill-card__date"> {j.date.split(' & ')[0]}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            {projects.length > 0 && (
                <div className="skill-card__section">
                    <div className="skill-card__label">Projects</div>
                    <ul>
                        {projects.map((p) => (
                            <li key={p}>› {p}</li>
                        ))}
                    </ul>
                </div>
            )}
            {links > 0 && (
                <div className="skill-card__foot">
                    {links} connection{links !== 1 ? 's' : ''}
                </div>
            )}
        </div>
    );
}
