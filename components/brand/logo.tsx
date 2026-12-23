import { cn } from "@/lib/utils";

type LogoMarkProps = {
  className?: string;
  size?: number;
  /** Render the M mark alone (no tile) using currentColor. */
  bare?: boolean;
  /** Alias for `bare`. */
  monochrome?: boolean;
};

export function LogoMark({ className, size = 36, bare = false, monochrome = false }: LogoMarkProps) {
  const isBare = bare || monochrome;

  if (isBare) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        className={cn("shrink-0", className)}
        aria-hidden="true"
      >
        <path
          d="M30 74V27h11l9 14.5L59 27h11v47H58V47.5L50 60l-8-12.5V74z"
          fill="currentColor"
        />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={cn("shrink-0", className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="mizan-tile" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#5cf3c6" />
          <stop offset="55%" stopColor="#2fe3a8" />
          <stop offset="100%" stopColor="#0b9c78" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="100" height="100" rx="27" fill="url(#mizan-tile)" />
      <rect x="10" y="10" width="80" height="80" rx="21" fill="none" stroke="#04180f" strokeOpacity="0.12" />
      <path
        d="M30 74V27h11l9 14.5L59 27h11v47H58V47.5L50 60l-8-12.5V74z"
        fill="#04180f"
      />
    </svg>
  );
}

export function Wordmark({ className, tone = "ink" }: { className?: string; tone?: "ink" | "brand" }) {
  return (
    <span
      className={cn(
        "font-display text-[15px] font-extrabold uppercase leading-none tracking-[0.34em]",
        tone === "brand" ? "text-brand" : "text-ink",
        className,
      )}
    >
      Mizan
    </span>
  );
}

export function BrandLockup({
  size = 34,
  className,
  showTagline = false,
  bare,
  monochrome,
}: {
  size?: number;
  className?: string;
  showTagline?: boolean;
  bare?: boolean;
  monochrome?: boolean;
}) {
  const isBare = bare || monochrome;
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <LogoMark size={size} bare={isBare} monochrome={isBare} />
      <div className="leading-none">
        <Wordmark />
        {showTagline && (
          <p className="mt-1.5 text-[10px] font-medium tracking-[0.12em] text-faint">MONEY, IN BALANCE</p>
        )}
      </div>
    </div>
  );
}
