import type { Application, ApplicationStatus, CV } from "../types";

/**
 * The demo dataset, generated in the browser.
 *
 * Deliberately a smaller sibling of the backend's seed-demo-data.sql: the same
 * shape — several CVs with multiple versions, applications spread across every
 * status and site — at a size that generates instantly and reads clearly in a
 * sidebar. Nothing here touches the network or the real database; guest mode
 * exists precisely so that a stranger trying the extension cannot.
 *
 * Fully deterministic. No Math.random anywhere: the same install produces the
 * same demo every time, which makes it something you can talk someone through
 * rather than a surprise.
 */

const DAY = 24 * 60 * 60 * 1000;

/**
 * Picks the nth element, wrapping. Everything below cycles through fixed lists
 * to spread the demo across companies, titles, sites and statuses, and with
 * noUncheckedIndexedAccess an indexed read is `T | undefined` even when the
 * modulo makes that impossible. This states the guarantee once, in the one
 * place it can actually be checked, rather than scattering non-null assertions
 * over every call site.
 */
function cycle<T>(values: readonly T[], index: number): T {
    const value = values[((index % values.length) + values.length) % values.length];
    if (value === undefined) {
        throw new Error("cycle() called with an empty list");
    }
    return value;
}

/** Stable ids so re-seeding never orphans a reference. */
const cvId = (n: number) => `a1000000-0000-4000-8000-00000000000${n}`;
const versionId = (cv: number, v: number) => `b${cv}000000-0000-4000-8000-00000000000${v}`;
const siteId = (n: number) => `c1000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;

const COMPANIES = [
    "Stripe", "Datadog", "Monzo", "Cloudflare", "Vercel", "Notion", "Linear", "Figma",
    "GitHub", "Shopify", "Revolut", "Spotify", "Discord", "Atlassian", "GitLab",
    "HashiCorp", "Snowflake", "MongoDB", "Twilio", "Plaid", "Ramp", "Supabase",
    "Neon", "Sentry",
] as const;

const TITLES = [
    "Backend Engineer", "Platform Engineer", "Software Engineer", "Full Stack Engineer",
    "Infrastructure Engineer", "Site Reliability Engineer", "Systems Engineer", "Go Engineer",
    "Senior Backend Engineer", "Staff Engineer", "Founding Engineer", "DevOps Engineer",
] as const;

const SITE_DOMAINS = [
    "linkedin.com", "indeed.com", "glassdoor.com", "greenhouse.io", "lever.co",
    "wellfound.com", "hired.com", "monster.com", "myworkdayjobs.com", "irishjobs.ie",
    "jobs.ie",
] as const;

const STATUSES: ApplicationStatus[] = [
    "Saved", "In Progress", "Applied", "Acknowledged", "In Review", "Interview Scheduled",
    "Interviewing", "Offer Received", "Accepted", "Rejected", "Withdrawn", "Ghost",
];

const DESCRIPTIONS = [
    "%C is hiring a %T to help build and scale core product infrastructure. Strong communication and collaboration skills expected.",
    "Join %C as a %T working across backend services that support a large and growing user base.",
    "%C is looking for an experienced %T to take ownership of key systems and mentor engineers on the team.",
    "%C's engineering team is expanding and looking for a %T to help ship reliable, well-tested software at scale.",
] as const;

const EXPLANATIONS = [
    "Strong overall match against the stored profile summary.",
    "Good technical overlap; some domain-specific experience is limited.",
    "Solid general backend fit with the responsibilities described.",
    "Close match on the core technical requirements listed.",
    "Reasonable fit; the role leans slightly outside the primary area of experience.",
] as const;

/** Domain → site id. Guest mode has no sites table; these only need to be stable. */
export const guestSiteId = (domain: string): string => {
    const index = SITE_DOMAINS.indexOf(domain as (typeof SITE_DOMAINS)[number]);
    return siteId(index >= 0 ? index + 1 : 99);
};

export function seedCVs(now: number): CV[] {
    const iso = (daysAgo: number) => new Date(now - daysAgo * DAY).toISOString();

    interface SeedVersion {
        v: number;
        daysAgo: number;
        filename: string;
    }
    interface SeedGroup {
        n: number;
        name: string;
        tag: string;
        created: number;
        versions: SeedVersion[];
    }

    const groups: SeedGroup[] = [
        {
            n: 1, name: "Backend CV", tag: "backend", created: 120,
            versions: [
                { v: 1, daysAgo: 120, filename: "Backend_CV_v1.pdf" },
                { v: 2, daysAgo: 80, filename: "Backend_CV_v2.pdf" },
                { v: 3, daysAgo: 40, filename: "Backend_CV_v3.pdf" },
                { v: 4, daysAgo: 10, filename: "Backend_CV_v4.pdf" },
            ],
        },
        {
            n: 2, name: "Full Stack CV", tag: "fullstack", created: 100,
            versions: [
                { v: 1, daysAgo: 100, filename: "FullStack_CV_v1.pdf" },
                { v: 2, daysAgo: 20, filename: "FullStack_CV_v2.pdf" },
            ],
        },
        {
            n: 3, name: "Platform CV", tag: "platform", created: 80,
            versions: [
                { v: 1, daysAgo: 80, filename: "Platform_CV_v1.pdf" },
                { v: 2, daysAgo: 15, filename: "Platform_CV_v2.pdf" },
            ],
        },
        {
            n: 4, name: "Staff CV", tag: "staff", created: 30,
            versions: [
                { v: 1, daysAgo: 30, filename: "Staff_CV_v1.pdf" },
                { v: 2, daysAgo: 5, filename: "Staff_CV_v2.pdf" },
            ],
        },
    ];

    return groups.map((group) => {
        // Every group is written with at least one version above; cycle() states
        // that rather than leaving the last-element read as possibly undefined.
        const newest = cycle(group.versions, group.versions.length - 1);

        return {
            id: cvId(group.n),
            name: group.name,
            tag: group.tag,
            created_at: iso(group.created),
            updated_at: iso(newest.daysAgo),
            versions: group.versions.map((version) => ({
                id: versionId(group.n, version.v),
                cv_id: cvId(group.n),
                // A recognisable placeholder rather than a real digest: nothing in guest
                // mode ever hashes these, and a fake that looks like a hash would only
                // invite someone to trust it.
                sha256_hash: `demo${group.n}${version.v}`.padEnd(64, "0"),
                file_size_bytes: 240_000 + group.n * 4000 + version.v * 1500,
                original_filename: version.filename,
                uploaded_at: iso(version.daysAgo),
            })),
        };
    });
}

/** Every version id, oldest first — applications cycle through these. */
const allVersionIds = (cvs: CV[]): string[] =>
    cvs.flatMap((cv) => (cv.versions ?? []).map((version) => version.id));

export function seedApplications(cvs: CV[], now: number, count = 24): Application[] {
    const versions = allVersionIds(cvs);
    const applications: Application[] = [];

    for (let i = 1; i <= count; i++) {
        const company = cycle(COMPANIES, i - 1);
        const title = cycle(TITLES, i - 1);
        const domain = cycle(SITE_DOMAINS, i - 1);
        const status = cycle(STATUSES, i - 1);
        const unsent = status === "Saved" || status === "In Progress";

        const appliedAt = unsent ? null : new Date(now - (((i * 3) % 90) + 5) * DAY).toISOString();
        const createdAt = appliedAt ?? new Date(now - ((i % 5) + 1) * DAY).toISOString();

        applications.push({
            id: `d0000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
            company_name: company,
            job_title: title,
            job_description: cycle(DESCRIPTIONS, i - 1).replace("%C", company).replace("%T", title),
            job_url: `https://${domain}/jobs/${480_000 + i}`,
            site_id: guestSiteId(domain),
            // versions is never empty — seedCVs always produces ten — but cycle()
            // proves it to the compiler rather than asserting it.
            cv_version_id: unsent ? null : cycle(versions, i - 1),
            status,
            ai_score: unsent ? null : Math.round((6 + ((i * 7) % 40) / 10) * 10) / 10,
            ai_score_explanation: unsent ? null : cycle(EXPLANATIONS, i - 1),
            applied_at: appliedAt,
            created_at: createdAt,
            updated_at: createdAt,
        });
    }

    return applications;
}