/** Inner pages of the public site share one centred container. The home page lays out its own full-width sections. */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-6xl px-4 py-8">{children}</div>;
}
