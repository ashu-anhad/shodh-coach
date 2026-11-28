import { PageHeader } from "./PageHeader";
import { PageTitle } from "./PageTitle";

/** Stand-in for a screen that a later build round delivers. Tracked in docs/frontend-plan.md. */
export function PlaceholderPage({ title, round, children }: { title: string; round: string; children?: React.ReactNode }) {
  return (
    <>
      <PageTitle>{title}</PageTitle>
      <PageHeader title={title} description={`This screen is planned for build ${round}. See docs/frontend-plan.md.`} />
      {children}
    </>
  );
}
