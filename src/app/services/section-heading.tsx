/**
 * Shared section heading for the Services page dynamic sections.
 * (Split into its own file so both static and dynamic section modules
 * can import it without circular imports.)
 */
export function SectionHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description?: string;
}) {
  return (
    <div className="max-w-2xl mb-12">
      <div className="flex items-center gap-2 mb-3">
        <span className="w-2 h-2 rounded-full bg-primary" />
        <span className="text-xs font-bold tracking-[0.18em] uppercase text-primary">{eyebrow}</span>
      </div>
      <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground">{title}</h2>
      {description && (
        <p className="mt-3 text-muted-foreground leading-relaxed">{description}</p>
      )}
    </div>
  );
}

export default SectionHeading;
