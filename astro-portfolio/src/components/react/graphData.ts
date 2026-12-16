/** Derived once at module load from the static skills data (src/data/skills.ts). */
import { skills } from '../../data/skills';
import { adjacency, clusterOffsets } from '../../lib/skillGraph/model';

export const SKILL_ADJACENCY = adjacency(skills);
export const CLUSTER_OFFSET = clusterOffsets(skills);
export const SKILL_BY_NAME = new Map(skills.map((s) => [s.name, s]));
