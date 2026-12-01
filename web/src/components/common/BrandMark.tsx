import { useId } from "react";

export function AgentDeckLogo({
  size = 26,
  variant = "tile",
  className,
}: {
  size?: number;
  variant?: "tile" | "mark";
  className?: string;
}) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");

  const tileBgId = `${uid}-tile-bg`;
  const tileRimId = `${uid}-tile-rim`;
  const glowId = `${uid}-glow`;
  const laneLeftId = `${uid}-lane-left`;
  const laneRightId = `${uid}-lane-right`;
  const pillId = `${uid}-pill`;

  const markPaths = (
    <>
      <path
        d="M11 39.25 L27.5 9.25 L30.5 9.25 L30.5 21.05 L20.5 39.25 Z"
        fill={`url(#${laneLeftId})`}
      />
      <path
        d="M53 39.25 L36.5 9.25 L33.5 9.25 L33.5 21.05 L43.5 39.25 Z"
        fill={`url(#${laneRightId})`}
      />
      <rect
        x="26.5"
        y="32.75"
        width="11"
        height="4.8"
        rx="2.4"
        fill={`url(#${pillId})`}
      />
      <rect x="11" y="43.75" width="42" height="4.5" rx="2.25" fill="#eef1f6" />
      <rect x="18" y="51.25" width="28" height="3.5" rx="1.75" fill="#6f7887" />
    </>
  );

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        {variant === "tile" && (
          <>
            <linearGradient
              id={tileBgId}
              x1="32"
              y1="1"
              x2="32"
              y2="63"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#1a1f29" />
              <stop offset="50%" stopColor="#11151d" />
              <stop offset="100%" stopColor="#0b0d10" />
            </linearGradient>
            <linearGradient
              id={tileRimId}
              x1="32"
              y1="1"
              x2="32"
              y2="63"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="rgba(255,255,255,0.18)" />
              <stop offset="40%" stopColor="rgba(255,255,255,0.06)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0.04)" />
            </linearGradient>
            <radialGradient id={glowId} cx="50%" cy="46%" r="48%">
              <stop offset="0%" stopColor="#34d399" stopOpacity="0.18" />
              <stop offset="65%" stopColor="#10b981" stopOpacity="0.06" />
              <stop offset="100%" stopColor="#0b0d10" stopOpacity="0" />
            </radialGradient>
          </>
        )}
        <linearGradient
          id={laneLeftId}
          x1="20"
          y1="9"
          x2="20"
          y2="40"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#4adeaa" />
          <stop offset="100%" stopColor="#34d399" />
        </linearGradient>
        <linearGradient
          id={laneRightId}
          x1="44"
          y1="9"
          x2="44"
          y2="40"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#34d399" />
          <stop offset="100%" stopColor="#10b981" />
        </linearGradient>
        <linearGradient
          id={pillId}
          x1="26.5"
          y1="35"
          x2="37.5"
          y2="35"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#a7f3d0" />
          <stop offset="100%" stopColor="#4adeaa" />
        </linearGradient>
      </defs>
      {variant === "tile" ? (
        <>
          <rect
            x="0.75"
            y="0.75"
            width="62.5"
            height="62.5"
            rx="14.5"
            fill={`url(#${tileBgId})`}
          />
          <rect
            x="0.75"
            y="0.75"
            width="62.5"
            height="62.5"
            rx="14.5"
            fill={`url(#${glowId})`}
          />
          <rect
            x="0.75"
            y="0.75"
            width="62.5"
            height="62.5"
            rx="14.5"
            stroke={`url(#${tileRimId})`}
            strokeWidth="1.25"
          />
          <g transform="translate(8 8) scale(0.75)">{markPaths}</g>
        </>
      ) : (
        markPaths
      )}
    </svg>
  );
}
