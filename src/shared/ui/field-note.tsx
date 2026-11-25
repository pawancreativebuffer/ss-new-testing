import { Info } from "lucide-react";

/**
 * Something worth knowing about this field, said under this field.
 *
 * Not a complaint — `FieldError` is for those, and it is red because something
 * has to be put right before the form will save. This is the other kind of
 * thing a form has to say: the person you are typing in already works here,
 * your number is about to change, this will take a while. The form saves either
 * way, so it must not look like a wall.
 */
export function FieldNote({ children }: { children?: string | null }) {
  if (!children) return null;
  return (
    <p className="flex items-start gap-2 rounded-chip bg-primary/5 px-3 py-2 text-xs text-foreground">
      <Info className="mt-0.5 size-3.5 shrink-0 text-primary" />
      <span>{children}</span>
    </p>
  );
}
