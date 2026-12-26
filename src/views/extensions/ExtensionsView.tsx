import { ExtensionsBrowser } from "@/components/extensions/ExtensionsBrowser";
import { t } from "@/i18n";
import type { ExtensionsTab } from "@/stores/ui";

interface ExtensionsViewProps {
  tab?: ExtensionsTab;
}

/** Extensions page: installed plugins, skills and MCP servers of every agent on this device. */
export function ExtensionsView({ tab }: ExtensionsViewProps) {
  return (
    <div data-view="extensions" className="@container/extensions flex min-w-0 flex-col gap-4 p-3 sm:p-4 md:gap-6 md:p-6">
      <header className="flex min-w-0 flex-col gap-1">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">{t("extensions.viewTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("extensions.viewSubtitle")}</p>
      </header>
      <div className="w-full min-w-0 max-w-4xl">
        <ExtensionsBrowser mode="global" initialTab={tab} />
      </div>
    </div>
  );
}
