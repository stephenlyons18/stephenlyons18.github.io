/**
 * The home page's terminal intro: what it prints, and when (R91). The finished text is in the HTML from
 * the start, so it's readable at once by search engines and screen readers, and the box never grows;
 * CSS covers each line and uncovers it on this schedule, as if it were being typed.
 */
export interface HeroLine {
    /** A command typed after the prompt, a character at a time; otherwise a line of output. */
    typed?: boolean;
    text: string;
    /** A pause before the next prompt, with a little space under this line. */
    gap?: boolean;
}

export const HERO_PROMPT = 'stephen@lyons:~$';

export const HERO_LINES: HeroLine[] = [
    { typed: true, text: 'whoami' },
    { text: 'Stephen Lyons — Cybersecurity Engineer', gap: true },
    { typed: true, text: 'cat mission.txt' },
    { text: 'Building secure, resilient systems at Yamaha Motor Corp.' },
    { text: 'Specializing in DevSecOps, Cloud Security & Threat Detection.', gap: true },
    { typed: true, text: 'ls skills/' },
    { text: 'terraform/ ansible/ crowdstrike/ netskope/ zscaler/' },
    { text: 'python/ siem/ aws/ azure/ intune/' },
];

/** Milliseconds: before the first prompt, per typed character, after a command, a line, a gap. */
export const HERO_PACE = { start: 800, char: 70, enter: 300, line: 40, gap: 200 };

/** When each line shows (`at`) and how long it takes to type (`type`, 0 for output). */
export function heroSchedule(lines = HERO_LINES): { at: number; type: number }[] {
    let t = HERO_PACE.start;
    return lines.map((l) => {
        const at = t;
        const type = l.typed ? l.text.length * HERO_PACE.char : 0;
        t += type + (l.typed ? HERO_PACE.enter : HERO_PACE.line) + (l.gap ? HERO_PACE.gap : 0);
        return { at, type };
    });
}
