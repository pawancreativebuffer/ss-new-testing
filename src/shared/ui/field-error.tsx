/**
 * What is wrong with this field, said under this field.
 *
 * Validation used to arrive two ways in this app: some forms marked the box and
 * wrote the reason beneath it, others threw a toast into the corner — which
 * names a problem while pointing at nothing, and is gone before the person has
 * found the field it meant. Every form says it the same way now, and this is
 * the way.
 *
 * A toast is still right for what happens *after* a form is sent — saved,
 * removed, or refused by the server for a reason no single field owns.
 */
export function FieldError({ children }: { children?: string | null }) {
  if (!children) return null;
  return (
    <p className="text-sm text-destructive" role="alert">
      {children}
    </p>
  );
}
