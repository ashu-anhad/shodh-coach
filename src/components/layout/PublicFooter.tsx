"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "~/components/ui/Button";
import { site } from "~/config/site";
import { errorMessage } from "~/lib/services/base";
import { subscribeNewsletter } from "~/lib/services/leads";
import { toast } from "~/lib/toast";

const learn = [
  { href: "/courses", label: "Courses" }, { href: "/bundles", label: "Bundles" }, { href: "/live", label: "Live sessions" },
  { href: "/mentors", label: "Mentors" }, { href: "/resources", label: "Resources" }, { href: "/pricing", label: "Pricing" },
];
const company = [
  { href: "/about", label: "About" }, { href: "/instructors", label: "Instructors" }, { href: "/contact", label: "Contact" },
  { href: "/help", label: "Help centre" }, { href: "/faq", label: "FAQ" },
];
const legal = [
  { href: "/legal/terms", label: "Terms of use" }, { href: "/legal/privacy", label: "Privacy policy" },
  { href: "/legal/refund", label: "Refund policy" }, { href: "/legal/academic-integrity", label: "Academic integrity" },
  { href: "/legal/cookies", label: "Cookie policy" },
];
const linkClass = "inline-flex min-h-tap items-center text-sm text-neutral-200 underline-offset-4 hover:underline";

function Column({ title, links }: { title: string; links: { href: string; label: string }[] }) {
  return (
    <nav aria-label={title}>
      <h2 className="font-sans text-sm font-semibold text-white">{title}</h2>
      <ul className="mt-2">
        {links.map((l) => (
          <li key={l.href}><Link href={l.href} className={linkClass}>{l.label}</Link></li>
        ))}
      </ul>
    </nav>
  );
}

function Newsletter() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="mt-3 flex flex-col gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await subscribeNewsletter(email);
          toast.success("Thanks. You're subscribed.");
          setEmail("");
        } catch (error) {
          toast.error(errorMessage(error));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label htmlFor="newsletter-email" className="sr-only">Email address</label>
      <input
        id="newsletter-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
        placeholder="you@university.edu" className="rounded-md border border-neutral-600 bg-neutral-800 px-3 py-2 text-sm text-white placeholder:text-neutral-400"
      />
      <Button type="submit" size="sm" loading={busy}>Subscribe</Button>
      <p className="text-xs text-neutral-300">Research tips twice a month. Unsubscribe any time.</p>
    </form>
  );
}

export function PublicFooter() {
  return (
    <footer className="mt-auto bg-neutral-900 text-white border-t-4 border-highlight">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-5">
        <div className="lg:col-span-1">
          <p className="font-display text-xl font-semibold">{site.name}</p>
          <p className="mt-2 text-sm text-neutral-200">{site.tagline}</p>
          <h2 className="mt-5 font-sans text-sm font-semibold text-white">Newsletter</h2>
          <Newsletter />
        </div>
        <Column title="Learn" links={learn} />
        <Column title="Company" links={company} />
        <Column title="Legal" links={legal} />
        <div>
          {/* LEG-01 and LEG-05: the grievance officer is published on the site. */}
          <h2 className="font-sans text-sm font-semibold text-white">Grievance officer</h2>
          <p className="mt-2 text-sm text-neutral-200">For complaints about your data or our services, contact {site.grievanceOfficer.name}:</p>
          <a href={`mailto:${site.grievanceOfficer.email}`} className={linkClass}>{site.grievanceOfficer.email}</a>
        </div>
      </div>
      <div className="border-t border-neutral-700">
        <p className="mx-auto max-w-6xl px-4 py-4 text-sm text-neutral-200">© {new Date().getFullYear()} ShodhCoach. All rights reserved. We teach research skills; we never write your thesis.</p>
      </div>
    </footer>
  );
}
