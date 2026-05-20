export default function TasteStatement({
  statement,
}: {
  statement: string | null;
}) {
  if (!statement) return null;

  return (
    <blockquote className="rounded-2xl bg-white border border-[#E5E7EB] p-6 text-sm text-[#111827] italic" style={{ boxShadow: "0 1px 4px oklch(0% 0 0 / 0.06)" }}>
      "{statement}"
    </blockquote>
  );
}
