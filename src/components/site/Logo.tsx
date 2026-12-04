import wolfLogo from "@/assets/wolf-logo.webp";
import wolfLogoSm from "@/assets/wolf-logo-sm.webp";

export function WingMark({
  className = "h-6 w-auto",
  sizes = "(max-width: 640px) 64px, 72px",
}: {
  className?: string;
  sizes?: string;
}) {
  return (
    <img
      src={wolfLogo}
      srcSet={`${wolfLogoSm} 130w, ${wolfLogo} 549w`}
      sizes={sizes}
      alt=""
      aria-hidden
      width={549}
      height={302}
      decoding="async"
      className={`${className} object-contain`}
    />
  );
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2 text-foreground sm:gap-3">
      <WingMark className="h-7 w-auto shrink-0 sm:h-9" />
      {!compact && (
        <span className="whitespace-nowrap font-logo text-sm font-medium tracking-[0.12em] sm:text-xl sm:tracking-brand">
          CAVENHURST
        </span>
      )}
    </span>
  );
}
