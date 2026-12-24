import { useEffect, useRef, useState } from 'react';
import { CurrencyConfig, Player } from '../types';
import { formatMoney } from '../data/currencies';
import { auctionAudio } from '../utils/audio';

interface SpinWheelProps {
  players: Player[];
  currency: CurrencyConfig;
  isSpinning: boolean;
  onSpinStart?: (targetPlayerId?: string) => void;
  onSpinEnd?: (player: Player) => void;
  disabled?: boolean;
  spinTrigger?: number;
  readOnly?: boolean;
  targetPlayerId?: string | null;
  spinNonce?: number;
}

const SLICE_PALETTE = [
  '#0F766E', // Deep Teal
  '#1E293B', // Slate Navy
  '#047857', // Stadium Emerald
  '#334155', // Graphite
  '#B45309', // Championship Amber
  '#1D4ED8', // Royal Cobalt
  '#475569', // Cool Slate
  '#9F1239', // Deep Rose
];

export function SpinWheel({
  players,
  currency,
  isSpinning,
  onSpinStart,
  onSpinEnd,
  disabled = false,
  spinTrigger = 0,
  readOnly = false,
  targetPlayerId = null,
  spinNonce = 0,
}: SpinWheelProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rotationRef = useRef<number>(0);
  const animFrameRef = useRef<number | null>(null);
  const lastSliceIdxRef = useRef<number>(-1);
  const flapperAngleRef = useRef<number>(0);
  const lastTriggerRef = useRef<number>(spinTrigger);
  const lastNonceRef = useRef<number>(spinNonce);
  const localSpinActiveRef = useRef<boolean>(false);
  const wasExternalSpinningRef = useRef<boolean>(isSpinning);
  const playersRef = useRef<Player[]>(players);
  const currencyRef = useRef<CurrencyConfig>(currency);
  const [hoverPlayer, setHoverPlayer] = useState<string | null>(null);

  playersRef.current = players;
  currencyRef.current = currency;

  const count = players.length;

  const drawWheel = (rot: number, flapperDeg: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const currentPlayers = playersRef.current;
    const currentCurrency = currencyRef.current;
    const currentCount = currentPlayers.length;

    const dpr = window.devicePixelRatio || 1;
    const size = 440;
    if (canvas.width !== size * dpr || canvas.height !== size * dpr) {
      canvas.width = size * dpr;
      canvas.height = size * dpr;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2 + 6;
    const radius = 194;

    // Outer subtle metallic ring shadow
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 12, 0, Math.PI * 2);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.restore();

    if (currentCount === 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = '#E2E8F0';
      ctx.fill();
      ctx.fillStyle = '#475569';
      ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('No players left in pool', cx, cy);
      return;
    }

    const sliceAngle = (Math.PI * 2) / currentCount;

    // Draw player slices
    for (let i = 0; i < currentCount; i++) {
      const player = currentPlayers[i];
      const start = rot + i * sliceAngle;
      const end = start + sliceAngle;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, start, end);
      ctx.closePath();

      // Avoid matching adjacent colors for first & last slice when count >= 3
      let colorIdx = i % SLICE_PALETTE.length;
      if (i === currentCount - 1 && currentCount > 1 && colorIdx === 0) {
        colorIdx = 2;
      }
      ctx.fillStyle = SLICE_PALETTE[colorIdx];
      ctx.fill();

      ctx.lineWidth = 2;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();

      // Player label & base price inside slice
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(start + sliceAngle / 2);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';

      const maxTextWidth = radius - 68;
      const fontSize = currentCount > 18 ? 11 : currentCount > 12 ? 12.5 : currentCount > 7 ? 14.5 : 16;
      ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillStyle = '#FFFFFF';

      let label = player.name;
      while (ctx.measureText(label).width > maxTextWidth && label.length > 4) {
        label = `${label.slice(0, -2)}…`;
      }
      ctx.fillText(label, radius - 22, currentCount <= 10 ? -6 : 0);

      if (currentCount <= 10) {
        ctx.font = '500 11px "IBM Plex Mono", monospace';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
        ctx.fillText(formatMoney(player.basePrice, currentCurrency), radius - 22, 11);
      }

      ctx.restore();
    }

    // Outer brass/steel rim pegs
    for (let i = 0; i < currentCount; i++) {
      const pegAngle = rot + i * sliceAngle;
      const px = cx + Math.cos(pegAngle) * (radius + 6);
      const py = cy + Math.sin(pegAngle) * (radius + 6);
      ctx.beginPath();
      ctx.arc(px, py, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
    }

    // Center hub ring
    ctx.beginPath();
    ctx.arc(cx, cy, 38, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#0F172A';
    ctx.stroke();

    // Top mechanical pointer flapper
    ctx.save();
    ctx.translate(cx, cy - radius - 14);
    ctx.rotate((flapperDeg * Math.PI) / 180);
    ctx.beginPath();
    ctx.moveTo(-13, -10);
    ctx.lineTo(13, -10);
    ctx.lineTo(0, 24);
    ctx.closePath();
    ctx.fillStyle = '#D97706';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -4, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.restore();
  };

  useEffect(() => {
    drawWheel(rotationRef.current, flapperAngleRef.current);
  }, [players, currency]);

  const mountedRef = useRef<boolean>(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      localSpinActiveRef.current = false;
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
    };
  }, []);

  // Cancel any in-flight spin animation if parent externally resets spinning -> false
  useEffect(() => {
    if (wasExternalSpinningRef.current && !isSpinning && animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
      localSpinActiveRef.current = false;
      flapperAngleRef.current = 0;
      drawWheel(rotationRef.current, 0);
    }
    wasExternalSpinningRef.current = isSpinning;
  }, [isSpinning]);

  const getIndexAtPointer = (rot: number, totalCount: number): number => {
    if (totalCount === 0) return -1;
    const sliceAngle = (Math.PI * 2) / totalCount;
    const pointerAngleOnWheel =
      ((-Math.PI / 2 - rot) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    return Math.floor(pointerAngleOnWheel / sliceAngle) % totalCount;
  };

  const runSpinAnimation = (preferredPlayerId?: string | null, notifyCallbacks = true) => {
    const activePlayers = playersRef.current;
    const activeCount = activePlayers.length;
    if (activeCount === 0) return;

    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }

    const preferredIdx = preferredPlayerId
      ? activePlayers.findIndex((p) => p.id === preferredPlayerId)
      : -1;
    const winIdx = preferredIdx >= 0 ? preferredIdx : Math.floor(Math.random() * activeCount);
    const chosenPlayer = activePlayers[winIdx];

    localSpinActiveRef.current = true;
    if (notifyCallbacks) {
      onSpinStart?.(chosenPlayer?.id);
    }
    setHoverPlayer(null);

    const sliceAngle = (Math.PI * 2) / activeCount;
    // Land strictly inside [0.18, 0.82] of the chosen slice to stay well clear of dividers
    const insideOffset = (0.18 + Math.random() * 0.64) * sliceAngle;
    const desiredPointerAngle = winIdx * sliceAngle + insideOffset;
    const baseFinalRot = -Math.PI / 2 - desiredPointerAngle;

    const currentRot = rotationRef.current;
    const fullTurns = activeCount === 1 ? 3 : 5 + Math.floor(Math.random() * 2);
    const normalizedDelta =
      ((baseFinalRot - currentRot) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    const targetRot = currentRot + fullTurns * Math.PI * 2 + normalizedDelta;

    const durationMs = activeCount === 1 ? 2400 : notifyCallbacks ? 4200 + Math.random() * 600 : 4000;
    const startTime = performance.now();
    lastSliceIdxRef.current = getIndexAtPointer(currentRot, activeCount);

    const step = (now: number) => {
      if (!mountedRef.current || !localSpinActiveRef.current) return;
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      // Smooth ease-out quintic deceleration
      const ease = 1 - Math.pow(1 - t, 4.4);
      const nextRot = currentRot + (targetRot - currentRot) * ease;
      rotationRef.current = nextRot;

      const idxNow = getIndexAtPointer(nextRot, activePlayers.length);
      if (idxNow !== lastSliceIdxRef.current && idxNow !== -1) {
        lastSliceIdxRef.current = idxNow;
        flapperAngleRef.current = -22;
        if (notifyCallbacks) {
          auctionAudio.playWheelTick();
        }
        setHoverPlayer(activePlayers[idxNow]?.name ?? null);
      } else {
        flapperAngleRef.current *= 0.82;
      }

      drawWheel(nextRot, flapperAngleRef.current);

      if (t < 1) {
        animFrameRef.current = requestAnimationFrame(step);
      } else {
        flapperAngleRef.current = 0;
        rotationRef.current = nextRot;
        drawWheel(nextRot, 0);
        animFrameRef.current = null;
        localSpinActiveRef.current = false;
        const landedIdx = getIndexAtPointer(nextRot, activePlayers.length);
        const winner = activePlayers[landedIdx] ?? chosenPlayer;
        if (!winner) return;
        setHoverPlayer(winner.name);
        if (notifyCallbacks) {
          auctionAudio.playReveal();
          onSpinEnd?.(winner);
        }
      }
    };

    animFrameRef.current = requestAnimationFrame(step);
  };

  const triggerSpin = () => {
    if (readOnly || isSpinning || localSpinActiveRef.current || disabled || count === 0) return;
    runSpinAnimation(null, true);
  };

  // Support external Spin button / Spacebar trigger (host mode)
  useEffect(() => {
    if (readOnly) return;
    if (spinTrigger !== lastTriggerRef.current) {
      lastTriggerRef.current = spinTrigger;
      triggerSpin();
    }
  }, [spinTrigger, readOnly]);

  // Support synced read-only animation for spectators & team owners
  useEffect(() => {
    if (!readOnly) return;
    if (isSpinning && spinNonce !== lastNonceRef.current) {
      lastNonceRef.current = spinNonce;
      runSpinAnimation(targetPlayerId, false);
    } else if (isSpinning && !localSpinActiveRef.current && animFrameRef.current === null) {
      runSpinAnimation(targetPlayerId, false);
    }
  }, [readOnly, isSpinning, spinNonce, targetPlayerId]);

  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative w-full max-w-[440px] aspect-square flex items-center justify-center select-none">
        <canvas
          ref={canvasRef}
          className="w-full h-full block"
          aria-label="Spin the wheel to select the next player"
        />
        {readOnly ? (
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 mt-[6px] w-[70px] h-[70px] rounded-full bg-slate-900 text-white font-display font-bold text-sm tracking-wide flex items-center justify-center">
            {isSpinning ? '···' : 'LIVE'}
          </div>
        ) : (
          <button
            type="button"
            onClick={triggerSpin}
            disabled={isSpinning || disabled || count === 0}
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 mt-[6px] w-[70px] h-[70px] rounded-full bg-emerald-700 hover:bg-emerald-800 active:scale-95 disabled:bg-slate-400 disabled:cursor-not-allowed text-white font-display font-bold text-lg tracking-wide transition-all cursor-pointer flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
          >
            {isSpinning ? '···' : 'Spin'}
          </button>
        )}
      </div>

      <div className="h-7 flex items-center justify-center text-sm text-slate-600">
        {isSpinning && hoverPlayer ? (
          <span className="font-medium text-slate-900">
            Passing: {hoverPlayer}
          </span>
        ) : count === 0 ? (
          <span>All players have been drawn.</span>
        ) : (
          <span>
            {count} {count === 1 ? 'player' : 'players'} remaining on the wheel
          </span>
        )}
      </div>
    </div>
  );
}
