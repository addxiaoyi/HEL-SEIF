import { t } from "@/lib/i18n";
import { BRAND_MARK } from "@/lib/brand-mark.mjs";

export function LogoMark({ className = "size-9" }: { className?: string }) {
  const { markViewBox, main, inset, corner, tilt, insetColor } = BRAND_MARK;
  return (
    <svg viewBox={markViewBox} className={className} fill="none" aria-hidden="true" data-brand-mark>
      <g transform={tilt}>
        {main.map((box) => (
          <rect key={box.width} {...box} rx={corner} fill="currentColor" />
        ))}
        {inset.map((box) => (
          <rect key={box.width} {...box} rx={corner} fill={insetColor} />
        ))}
      </g>
    </svg>
  );
}

export function LogoWord() {
  return (
    <div className="flex items-center gap-3">
      <LogoMark />
      <div className="leading-tight">
        <div className="text-lg font-bold tracking-wordmark">{t("Helself")}</div>
        <div className="text-2xs text-muted">{t("个人知识与资产空间")}</div>
      </div>
    </div>
  );
}
