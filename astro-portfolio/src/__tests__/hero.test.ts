import { describe, expect, test } from 'vitest';
import { HERO_LINES, HERO_PACE, heroSchedule } from '../data/hero';

describe('hero intro (src/data/hero.ts)', () => {
    test('lines show in order, never before the one above has finished', () => {
        const plan = heroSchedule();
        expect(plan).toHaveLength(HERO_LINES.length);
        expect(plan[0]!.at).toBe(HERO_PACE.start);
        for (let i = 1; i < plan.length; i++)
            expect(plan[i]!.at).toBeGreaterThan(plan[i - 1]!.at + plan[i - 1]!.type);
    });

    test('only commands are typed, and the whole intro is over within 5 seconds', () => {
        const plan = heroSchedule();
        plan.forEach((p, i) => expect(p.type > 0).toBe(!!HERO_LINES[i]!.typed));
        const last = plan.at(-1)!;
        expect(last.at + last.type).toBeLessThan(5000);
    });
});
