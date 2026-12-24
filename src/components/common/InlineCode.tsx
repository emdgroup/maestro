/** One line of text an agent or the user wrote, with its `backticked` parts drawn as code. */
export function InlineCode({ text }: { text?: string | null }) {
  // The capture group puts what was between backticks at every odd index.
  return (text ?? "").split(/`([^`\n]+)`/).map((part, index) =>
    index % 2 === 1 ? (
      <code key={index} className="rounded-md bg-foreground/10 px-1 font-mono text-[0.9em]">
        {part}
      </code>
    ) : (
      part
    ),
  );
}
