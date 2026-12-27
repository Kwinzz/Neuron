import type { DeviceUsage } from "@/bindings/DeviceUsage";
import { t } from "@/i18n";
import { METRICS, type UsageMetric } from "./usageMetric";

interface DeviceTotalsProps {
  devices: readonly DeviceUsage[];
  metric: UsageMetric;
}

/** Share of each device when the usage of paired devices is merged (Settings › Devices). */
export function DeviceTotals({ devices, metric }: DeviceTotalsProps) {
  const spec = METRICS[metric];
  return (
    <ul aria-label={t("home.devicesShare")} className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {devices.map((device) => (
        <li key={device.deviceId ?? "local"} className="flex min-w-0 gap-1.5">
          <span className="truncate">{device.name ?? t("chat.thisPc")}</span>
          <span className="shrink-0 font-medium tabular-nums text-foreground">
            {/* Costs may include estimates (Codex, Antigravity). */}
            {metric === "cost" && spec.value(device.sums) > 0 ? "≈ " : ""}
            {spec.format(spec.value(device.sums))}
          </span>
        </li>
      ))}
    </ul>
  );
}
