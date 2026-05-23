"use client";

interface TagCloudProps {
  type: "atmosphere" | "themes" | "cinematography";
  tags: string[];
  onTagClick?: (tag: string) => void;
}

const TYPE_LABELS: Record<TagCloudProps["type"], string> = {
  atmosphere: "Atmosfer",
  themes: "Temalar",
  cinematography: "Sinematografi",
};

export default function TagCloud({ type, tags, onTagClick }: TagCloudProps) {
  if (!tags || tags.length === 0) return null;

  const label = TYPE_LABELS[type];

  return (
    <div className="flex flex-col gap-1">
      <p className="font-sans text-[8px] tracking-[0.12em] uppercase text-text-tertiary">{label}</p>
      <div className="inline-flex flex-wrap gap-1.5">
        {tags.map((tag) => (
          <span
            key={tag}
            onClick={onTagClick ? () => onTagClick(tag) : undefined}
            className={`px-2 py-0.5 rounded-full bg-white/5 text-xs hover:bg-white/10 text-text-secondary border border-border/40 text-[9px] transition-colors ${
              onTagClick ? "cursor-pointer" : ""
            }`}
          >
            {tag}
          </span>
        ))}
      </div>
    </div>
  );
}
