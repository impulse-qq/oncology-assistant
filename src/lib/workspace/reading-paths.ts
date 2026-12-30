/** Singletons in the main Dockview. Never put selections or questions in layout JSON. */
export const RESEARCH_PATH = "agentero:research";
export const COMPARISON_PATH = "agentero:comparison";

export function isReadingToolPath(path: string): boolean {
	return path === RESEARCH_PATH || path === COMPARISON_PATH;
}
