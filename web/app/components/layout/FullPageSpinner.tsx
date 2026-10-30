import { useTranslation } from "react-i18next";

import { Spinner } from "~/components/ui/Spinner";

export function FullPageSpinner() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-dvh items-center justify-center text-accent">
      <Spinner label={t("loading")} />
    </div>
  );
}
