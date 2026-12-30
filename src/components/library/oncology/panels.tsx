import {
	createContext,
	type ReactNode,
	type RefCallback,
	useContext,
	useMemo,
	useState,
} from "react";

export type ReadingSlots = Record<
	"research" | "comparison" | "assistant" | "navigation",
	HTMLDivElement | null
>;
type Bindings = Record<keyof ReadingSlots, RefCallback<HTMLDivElement>>;
const Slots = createContext<Bindings | null>(null);

/** The two docks own placement and visibility. A single local-vault owner
 * provides the contents, sharing one workspace revision and session. */
export function ReadingPanels({
	className,
	children,
	render,
}: {
	className: string;
	children: ReactNode;
	render: (slots: ReadingSlots) => ReactNode;
}) {
	const [research, setResearch] = useState<HTMLDivElement | null>(null);
	const [comparison, setComparison] = useState<HTMLDivElement | null>(null);
	const [assistant, setAssistant] = useState<HTMLDivElement | null>(null);
	const [navigation, setNavigation] = useState<HTMLDivElement | null>(null);
	const bindings = useMemo(
		() => ({
			research: setResearch,
			comparison: setComparison,
			assistant: setAssistant,
			navigation: setNavigation,
		}),
		[],
	);
	return (
		<Slots.Provider value={bindings}>
			<div className={className}>
				{children}
				{render({ research, comparison, assistant, navigation })}
			</div>
		</Slots.Provider>
	);
}

export function ReadingPanel({ slot }: { slot: keyof ReadingSlots }) {
	const bindings = useContext(Slots);
	return (
		<div
			ref={bindings?.[slot]}
			data-reading-panel={slot}
			className={
				slot === "navigation"
					? "contents"
					: "h-full min-h-0 min-w-0 flex-1 overflow-hidden"
			}
		/>
	);
}
