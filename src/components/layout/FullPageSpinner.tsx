import { Spinner } from "~/components/ui/Spinner";

export function FullPageSpinner() {
  return (
    <div className="flex min-h-dvh items-center justify-center text-accent">
      <Spinner label="Loading" />
    </div>
  );
}
