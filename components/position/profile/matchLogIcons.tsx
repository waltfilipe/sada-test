type IconProps = {
  size?: number;
  className?: string;
  x?: number;
  y?: number;
};

const BALL_CENTER = "12,7.8 16,10.7 14.5,15.4 9.5,15.4 8,10.7";

function polar(radius: number, degrees: number): [number, number] {
  const rad = (degrees * Math.PI) / 180;
  return [12 + radius * Math.cos(rad), 12 + radius * Math.sin(rad)];
}

const BALL_SEAMS = Array.from({ length: 5 }, (_, k) => {
  const base = -90 + 72 * k;
  const [vx, vy] = polar(4.2, base);
  const [jx, jy] = polar(7.2, base);
  const [ax, ay] = polar(8.7, base - 15);
  const [bx, by] = polar(8.7, base + 15);
  return `M${vx.toFixed(2)} ${vy.toFixed(2)}L${jx.toFixed(2)} ${jy.toFixed(2)}M${jx.toFixed(2)} ${jy.toFixed(2)}L${ax.toFixed(2)} ${ay.toFixed(2)}M${jx.toFixed(2)} ${jy.toFixed(2)}L${bx.toFixed(2)} ${by.toFixed(2)}`;
}).join("");

const BALL_PATCHES = Array.from({ length: 5 }, (_, k) => {
  const mid = -90 + 36 + 72 * k;
  return [
    polar(8.7, mid - 21),
    polar(11.2, mid - 12),
    polar(11.2, mid + 12),
    polar(8.7, mid + 21),
  ]
    .map(([px, py]) => `${px.toFixed(2)},${py.toFixed(2)}`)
    .join(" ");
});

export function BallIcon({ size = 14, className, x, y }: IconProps) {
  return (
    <svg
      x={x}
      y={y}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="11" fill="#f8fafc" />
      <path d={BALL_SEAMS} fill="none" stroke="#334155" strokeWidth="0.9" strokeLinecap="round" />
      {BALL_PATCHES.map((points) => (
        <polygon key={points} points={points} fill="#1e293b" />
      ))}
      <polygon points={BALL_CENTER} fill="#0f172a" stroke="#0f172a" strokeWidth="0.6" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="11" fill="none" stroke="#0f172a" strokeWidth="1.2" />
    </svg>
  );
}

export function BootIcon({ size = 14, className, x, y }: IconProps) {
  return (
    <svg
      x={x}
      y={y}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M2.5 4.2h7.2l.5 5.2c1.6 1.5 4.3 1.9 7.6 3 2.4.8 4 1.8 4 3.6v1.5H2.5z"
        fill="#7dd3fc"
        stroke="#0ea5e9"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
      <path d="M2.5 15.6h19.3v2.3H2.5z" fill="#0369a1" />
      <path
        d="M11.6 10.6l1.7-1.5M13.2 12l1.7-1.5M14.8 13.2l1.7-1.5"
        stroke="#0c4a6e"
        strokeWidth="1"
        strokeLinecap="round"
      />
      <path d="M2.5 6.4h7" stroke="#e0f2fe" strokeWidth="1" strokeLinecap="round" opacity="0.8" />
      <path
        d="M5 17.9h2.2l-.5 3H5.5zM10 17.9h2.2l-.5 3h-1.2zM15.4 17.9h2.2l-.5 3h-1.2zM19.6 17.9h1.8l-.4 2.6h-1z"
        fill="#e0f2fe"
        stroke="#0369a1"
        strokeWidth="0.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}
