import { useState } from "react";
import type { RemoteHost } from "@/bindings/RemoteHost";
import { t } from "@/i18n";
import { ipcErrorMessage, isTauri } from "@/lib/ipc";
import { useDevices } from "@/stores/devices";
import { toast } from "@/stores/toast";
import { SettingSwitch } from "./SettingSwitch";

/** Adds a paired host's usage to this device's dashboard. */
export function DeviceUsageToggle({ host }: { host: RemoteHost }) {
  const capabilities = useDevices((s) => s.capabilities[host.nodeId]);
  const [pending, setPending] = useState(false);
  // `undefined` = not asked yet (or offline): not a reason to refuse.
  const outdated = host.connected && capabilities !== undefined && !capabilities?.usageExport;
  const labelId = `merge-usage-${host.nodeId}`;

  const change = async (merged: boolean) => {
    setPending(true);
    try {
      await useDevices.getState().setMergeUsage(host.nodeId, merged);
    } catch (err: unknown) {
      toast({ tone: "danger", title: t("settings.saveFailed"), description: ipcErrorMessage(err) });
    } finally {
      setPending(false);
    }
  };

  const hint = outdated
    ? t("settings.devicesUsageOutdated")
    : host.mergeUsage && host.usageSyncedAt === null
      ? t(host.connected ? "settings.devicesUsageSyncing" : "settings.devicesUsageWaiting")
      : t("settings.devicesUsageHint");

  return (
    <div className="flex w-full min-w-0 items-center justify-between gap-3 border-t pt-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-xs font-medium text-foreground">{t("settings.devicesUsageLabel")}</span>
        <span id={labelId} className="text-xs text-muted-foreground">
          {hint}
        </span>
      </div>
      <SettingSwitch
        checked={host.mergeUsage}
        disabled={!isTauri() || pending || (outdated && !host.mergeUsage)}
        aria-label={`${t("settings.devicesUsageLabel")} (${host.name})`}
        aria-describedby={labelId}
        onCheckedChange={(merged) => void change(merged)}
      />
    </div>
  );
}
