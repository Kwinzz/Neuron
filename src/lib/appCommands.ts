/** Slash commands Neuron runs itself, whatever the agent: they act on the app, not on the CLI. */

export type AppCommandName = "new" | "plan";

export interface AppCommand {
  name: AppCommandName;
  /** What follows the command (`/plan refais le menu` → « refais le menu »). */
  rest: string;
}

/** Exact names only: `/planning` or `/new-feature` belong to the CLI (skills). */
export function parseAppCommand(text: string): AppCommand | null {
  const match = /^\/(new|plan)(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if (!match) return null;
  return { name: match[1]?.toLowerCase() === "new" ? "new" : "plan", rest: match[2]?.trim() ?? "" };
}
