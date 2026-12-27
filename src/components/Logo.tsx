import Link from "next/link";
import { cn } from "@/lib/cn";

type Tone = "dark" | "light";

export function LogoMark({
  className,
  tone = "dark",
}: {
  className?: string;
  tone?: Tone;
}) {
  const tile = tone === "light" ? "#f4efe2" : "#17150f";
  const line = tone === "light" ? "#17150f" : "#f4efe2";
  const center = tone === "light" ? "#17150f" : "#f4efe2";

  return (
    <svg
      viewBox="0 0 32 32"
      className={cn("shrink-0", className)}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="9" fill={tile} />
      <path
        d="M9.2 20.6L15.9 9.1L22.8 19.7"
        fill="none"
        stroke={line}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="9.2" cy="20.8" r="3.1" fill="#e5522d" />
      <circle cx="16" cy="8.8" r="2.5" fill={center} />
      <circle cx="23" cy="20" r="3.1" fill="#b9d354" />
      <circle cx="23" cy="20" r="1" fill={tile} />
    </svg>
  );
}

export function Logo({
  className,
  tone = "dark",
  href = "/",
  showWordmark = true,
}: {
  className?: string;
  tone?: Tone;
  href?: string;
  showWordmark?: boolean;
}) {
  return (
    <Link
      href={href}
      aria-label="Molecule 首页"
      className={cn("inline-flex items-center gap-2.5", className)}
    >
      <LogoMark tone={tone} className="h-8 w-8" />
      {showWordmark ? (
        <span
          className={cn(
            "font-display text-[26px] leading-none tracking-[-0.01em]",
            tone === "light" ? "text-paper" : "text-ink",
          )}
        >
          Molecule
        </span>
      ) : null}
    </Link>
  );
}
