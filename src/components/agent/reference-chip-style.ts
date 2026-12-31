/** Shared appearance for compact chips in sent user messages. */
export const SENT_MESSAGE_CHIP_CLASS =
	"mx-0.5 inline-flex max-w-[12rem] min-w-0 shrink-0 items-center gap-0.5 rounded-md border border-border/80 bg-muted/40 px-1 align-middle text-[0.8125em] leading-[1.25] text-foreground transition-colors duration-150 hover:bg-primary/10";

/** Shared appearance for composer and sent-message annotation references. */
export const REFERENCE_CHIP_CLASS =
	"composer-inline-chip mx-0.5 inline-block max-w-[min(14rem,calc(100%-6rem))] align-middle overflow-hidden whitespace-nowrap rounded-md border border-primary/30 bg-primary/10 px-1 text-[0.8125em] leading-[1.25] text-foreground hover:bg-primary/20";

/** Shared hover tooltip timing and card styling for composer and sent chips. */
export const CHIP_TOOLTIP_DELAY_MS = 250;
export const CHIP_TOOLTIP_CONTENT_CLASS =
	"max-w-[min(20rem,calc(100vw-1rem))] rounded-md bg-popover px-3 py-2 text-popover-foreground text-xs shadow-raised ring-1 ring-foreground/10";
export const CHIP_TOOLTIP_ICON_CLASS = "size-3.5 shrink-0 opacity-80";
export const CHIP_TOOLTIP_DESCRIPTION_CLASS =
	"mt-1.5 line-clamp-4 break-words text-muted-foreground text-xs leading-relaxed";
