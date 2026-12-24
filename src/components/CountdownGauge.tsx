interface CountdownGaugeProps {
  /** Exact elapsed count value in [0, 3]. 0 = fresh, 1 = Going Once, 2 = Going Twice, 3 = Sold/Unsold */
  countProgress: number;
  isPaused: boolean;
  isActive: boolean;
  resetPulseKey: number;
  hasBids: boolean;
  stepSeconds: number;
}

export function CountdownGauge({
  countProgress,
  isPaused,
  isActive,
  resetPulseKey,
  hasBids,
  stepSeconds,
}: CountdownGaugeProps) {
  // Discrete spoken call: 0 (Open), 1 (Going Once), 2 (Going Twice), 3 (Final Call)
  const displayStep =
    countProgress >= 2.0 ? 3 : countProgress >= 1.0 ? 2 : countProgress > 0.02 ? 1 : 0;

  const totalFraction = Math.min(1, Math.max(0, countProgress / 3));
  const radius = 84;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - totalFraction);

  const stageLabel = !isActive
    ? 'Ready'
    : isPaused
      ? 'Paused'
      : displayStep === 0
        ? hasBids
          ? 'Bid Live'
          : 'Open Floor'
        : displayStep === 1
          ? 'Going Once'
          : displayStep === 2
            ? 'Going Twice'
            : 'Final Call';

  const colorStroke =
    !isActive || isPaused
      ? '#64748B'
      : displayStep === 3
        ? '#DC2626'
        : displayStep === 2
          ? '#D97706'
          : '#047857';

  const textColor =
    !isActive || isPaused
      ? 'text-slate-600'
      : displayStep === 3
        ? 'text-red-600'
        : displayStep === 2
          ? 'text-amber-700'
          : 'text-emerald-700';

  const remainingSeconds = Math.max(0, (3 - countProgress) * stepSeconds);

  return (
    <div
      key={resetPulseKey}
      className={`flex flex-col items-center gap-4 rounded-xl p-4 transition-colors ${
        resetPulseKey > 0 ? 'animate-bid-reset' : ''
      }`}
    >
      <div className="relative w-[200px] h-[200px] flex items-center justify-center">
        <svg className="w-full h-full -rotate-90" viewBox="0 0 200 200" aria-hidden="true">
          {/* Background track */}
          <circle
            cx="100"
            cy="100"
            r={radius}
            fill="none"
            stroke="#E2E8F0"
            strokeWidth="12"
          />
          {/* Progress arc */}
          <circle
            cx="100"
            cy="100"
            r={radius}
            fill="none"
            stroke={colorStroke}
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
          />
          {/* Tick marks for 1, 2, 3 */}
          {[1, 2, 3].map((tick) => {
            const angle = (tick / 3) * Math.PI * 2;
            const x1 = 100 + Math.cos(angle) * (radius - 10);
            const y1 = 100 + Math.sin(angle) * (radius - 10);
            const x2 = 100 + Math.cos(angle) * (radius + 10);
            const y2 = 100 + Math.sin(angle) * (radius + 10);
            return (
              <line
                key={tick}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="#FFFFFF"
                strokeWidth="3"
              />
            );
          })}
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span
            className={`font-display font-bold text-7xl leading-none tabular-nums ${textColor}`}
          >
            {displayStep}
          </span>
          <span className={`text-xs font-semibold tracking-wide mt-1 ${textColor}`}>
            {stageLabel}
          </span>
          <span className="text-[11px] font-mono tabular-nums text-slate-500 mt-1">
            {remainingSeconds.toFixed(1)}s left
          </span>
        </div>
      </div>

      {/* Explicit 1 - 2 - 3 horizontal step indicator */}
      <div className="grid grid-cols-3 gap-2 w-full max-w-[260px]">
        {[1, 2, 3].map((step) => {
          const reached = displayStep >= step && isActive;
          const isCurrent = displayStep === step && isActive;
          const bgClass = !reached
            ? 'bg-slate-100 text-slate-400 border-slate-200'
            : step === 3
              ? 'bg-red-600 text-white border-red-600'
              : step === 2
                ? 'bg-amber-600 text-white border-amber-600'
                : 'bg-emerald-700 text-white border-emerald-700';
          return (
            <div
              key={step}
              className={`h-9 rounded-lg border flex items-center justify-center font-display font-bold text-lg tabular-nums transition-colors ${bgClass} ${
                isCurrent ? 'ring-2 ring-offset-1 ring-slate-300' : ''
              }`}
            >
              {step}
            </div>
          );
        })}
      </div>

      <p className="text-xs text-slate-500 text-center max-w-[260px]">
        {hasBids
          ? 'Any higher bid before 3 completes resets the count back to 0.'
          : 'Waiting for the opening bid. If 3 completes, player goes unsold.'}
      </p>
    </div>
  );
}
