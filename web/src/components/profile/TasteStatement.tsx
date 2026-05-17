export default function TasteStatement({
  statement,
}: {
  statement: string | null;
}) {
  if (!statement) return null;

  return (
    <blockquote className="rounded-2xl bg-gradient-to-br from-cyan-500/10 to-purple-500/10 border border-white/10 p-6 text-sm text-white/90 italic">
      "{statement}"
    </blockquote>
  );
}
