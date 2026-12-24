/**
 * One part of the agent bar: a trigger as tall as the bar, tinted while its popup is open. Every
 * part takes an equal share of the spare width, so none sits cramped beside an empty one.
 */
export const SEGMENT =
  "flex h-8 min-w-0 grow cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium outline-none select-none transition-colors hover:bg-foreground/7 focus-visible:ring-1 focus-visible:ring-accent data-popup-open:bg-accent/15 disabled:cursor-default disabled:hover:bg-transparent [&_svg]:shrink-0";

export function Divider() {
  return <span aria-hidden className="mx-px h-4 w-px shrink-0 bg-foreground/10" />;
}

/** Marks a value nobody chose here: it is what the agent does by itself. */
export function DefaultTag() {
  return (
    <span className="shrink-0 rounded-md bg-foreground/7 px-1.5 text-[10px] leading-4 font-normal text-muted-foreground">
      Default
    </span>
  );
}
