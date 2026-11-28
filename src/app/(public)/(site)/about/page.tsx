import { PageHeader } from "~/components/layout/PageHeader";
import { PageTitle } from "~/components/layout/PageTitle";
import { Button } from "~/components/ui/Button";

export default function AboutPage() {
  return (
    <div className="max-w-3xl">
      <PageTitle>About</PageTitle>
      <PageHeader title="About One Academy" description="Learning and support for PhD scholars in India." />
      <section aria-labelledby="mission"><h2 id="mission" className="text-xl font-semibold">Why we exist</h2>
        <p className="mt-2">A PhD is lonely and the path is rarely explained. We organise learning by the stage you are in, add live help when you are stuck, and teach you to do your own research.</p></section>
      <section aria-labelledby="how" className="mt-6"><h2 id="how" className="text-xl font-semibold">How we work</h2>
        <ul className="mt-2 list-disc pl-5"><li>Courses taught by PhD-qualified experts</li><li>Live sessions, clinics and writing circles</li><li>1:1 mentoring when you need a person</li><li>A firm rule: we never do your research for you</li></ul></section>
      <div className="mt-8 flex flex-wrap gap-3"><Button href="/roadmap">See the roadmap</Button><Button variant="secondary" href="/contact">Talk to us</Button></div>
    </div>
  );
}
