import { NavLinks } from "./nav-links";

/** The tabs of Results (My trainees, for FTOs): who's training, how they're doing, and the work given to them. */
export function ResultsNav({ slug }: { slug: string }) {
  const base = `/a/${slug}`;
  return (
    <NavLinks
      label="Results"
      className="mb-6"
      items={[
        { href: `${base}/trainees`, label: "Trainees", exact: true },
        { href: `${base}/trainees/results`, label: "Progress", also: [`${base}/trainees/mastery`, `${base}/trainees/reviews`] },
        { href: `${base}/test`, label: "Assignments", exact: true, also: [`${base}/test/assignments`] },
      ]}
    />
  );
}
