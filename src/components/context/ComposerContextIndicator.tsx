import { memo } from "react";
import { useLive } from "@/stores/live";
import { ContextIndicator } from "./ContextIndicator";

interface ComposerContextIndicatorProps {
  threadId: string;
}

export const ComposerContextIndicator = memo(function ComposerContextIndicator({
  threadId,
}: ComposerContextIndicatorProps) {
  const hasContext = useLive((s) => s.threads[threadId]?.hasContext ?? false);
  const projectId = useLive((s) => s.threads[threadId]?.projectId ?? null);

  if (!hasContext) return null;
  return <ContextIndicator threadId={threadId} projectId={projectId} />;
});
