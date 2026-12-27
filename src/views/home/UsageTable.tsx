import type { AgentKind } from "@/bindings/AgentKind";
import type { UsageRange } from "@/bindings/UsageRange";
import { isEstimatedAgent } from "@/components/ui/costDisplay";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { t } from "@/i18n";
import { agentMeta } from "@/lib/agents";
import { bucketTitle } from "@/lib/format";
import { METRICS, type UsageMetric } from "./usageMetric";
import type { UsageRow } from "./useUsageChartData";

interface UsageTableProps {
  rows: UsageRow[];
  presentAgents: AgentKind[];
  range: UsageRange;
  metric: UsageMetric;
}

export function UsageTable({ rows, presentAgents, range, metric }: UsageTableProps) {
  const { format } = METRICS[metric];
  return (
    <div className="max-h-[260px] overflow-auto rounded-lg border">
      <Table>
        <caption className="sr-only">{t("home.tableCaption")}</caption>
        <TableHeader className="bg-muted/50">
          <TableRow>
            <TableHead>{t("home.colPeriod")}</TableHead>
            {presentAgents.map((agent) => (
              <TableHead key={agent} className="text-right">
                {agentMeta(agent).label}
              </TableHead>
            ))}
            <TableHead className="text-right">{t("home.total")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const totalEstimated =
              metric === "cost" &&
              row.total > 0 &&
              presentAgents.some((a) => isEstimatedAgent(a) && row[a] > 0);
            return (
              <TableRow key={row.key}>
                <TableCell>{bucketTitle(row.key, range)}</TableCell>
                {presentAgents.map((agent) => {
                  const estimated = metric === "cost" && row[agent] > 0 && isEstimatedAgent(agent);
                  const cellTitle =
                    metric === "cost"
                      ? isEstimatedAgent(agent)
                        ? t("shell.costEstimated")
                        : agent === "claude_code"
                          ? t("shell.costReported")
                          : undefined
                      : undefined;
                  return (
                    <TableCell key={agent} className="text-right font-mono tabular-nums" title={cellTitle}>
                      {estimated ? `≈ ${format(row[agent])}` : format(row[agent])}
                    </TableCell>
                  );
                })}
                <TableCell
                  className="text-right font-mono font-medium tabular-nums"
                  title={metric === "cost" ? t("home.costHint") : undefined}
                >
                  {totalEstimated ? `≈ ${format(row.total)}` : format(row.total)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
