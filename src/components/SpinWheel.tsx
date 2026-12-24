import { useEffect, useRef } from 'react';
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

const WHEEL_SIZE = 440;
const WHEEL_CX = WHEEL_SIZE / 2;
const WHEEL_CY = WHEEL_SIZE / 2 + 6;
const WHEEL_RADIUS = 194;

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
  const wheelBufferRef = useRef<HTMLCanvasElement | null>(null);
  const statusTextRef = useRef<HTMLSpanElement | null>(null);
  const rotationRef = useRef<number>(0);
  const animFrameRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSliceIdxRef = useRef<number>(-1);
  const flapperAngleRef = useRef<number>(0);
  const lastTriggerRef = useRef<number>(spinTrigger);
  const lastNonceRef = useRef<number>(spinNonce);
  const localSpinActiveRef = useRef<boolean>(false);
  const spinFinishedRef = useRef<boolean>(false);
  const playersRef = useRef<Player[]>(players);
  const currencyRef = useRef<CurrencyConfig>(currency);
  const onSpinStartRef = useRef(onSpinStart);
  const onSpinEndRef = useRef(onSpinEnd);

  playersRef.current = players;
  currencyRef.current = currency;
  onSpinStartRef.current = onSpinStart;
  onSpinEndRef.current = onSpinEnd;

  const count = players.length;

  const clearTimers = () => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  };

  // Pre-render slices, truncated labels, and pegs ONCE onto an offscreen buffer
  // so every 60fps animation frame is just a single GPU-accelerated rotate + drawImage.
  const rebuildWheelBuffer = () => {
    if (typeof document === 'undefined') return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const buffer = wheelBufferRef.current ?? document.createElement('canvas');
    buffer.width = WHEEL_SIZE * dpr;
    buffer.height = WHEEL_SIZE * dpr;
    wheelBufferRef.current = buffer;

    const ctx = buffer.getContext('2d');
    if (!ctx) return;

    const currentPlayers = playersRef.current;
    const currentCurrency = currencyRef.current;
    const currentCount = currentPlayers.length;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, WHEEL_SIZE, WHEEL_SIZE);

    // Outer metallic ring
    ctx.beginPath();
    ctx.arc(WHEEL_CX, WHEEL_CY, WHEEL_RADIUS + 12, 0, Math.PI * 2);
    ctx.fillStyle = '#0F172A';
    ctx.fill();

    if (currentCount === 0) {
      ctx.beginPath();
      ctx.arc(WHEEL_CX, WHEEL_CY, WHEEL_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = '#E2E8F0';
      ctx.fill();
      ctx.fillStyle = '#475569';
      ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('No players left in pool', WHEEL_CX, WHEEL_CY);
      return;
    }

    const sliceAngle = (Math.PI * 2) / currentCount;

    for (let i = 0; i < currentCount; i++) {
      const player = currentPlayers[i];
      const start = i * sliceAngle;
      const end = start + sliceAngle;

      ctx.beginPath();
      ctx.moveTo(WHEEL_CX, WHEEL_CY);
      ctx.arc(WHEEL_CX, WHEEL_CY, WHEEL_RADIUS, start, end);
      ctx.closePath();

      let colorIdx = i % SLICE_PALETTE.length;
      if (i === currentCount - 1 && currentCount > 1 && colorIdx === 0) {
        colorIdx = 2;
      }
      ctx.fillStyle = SLICE_PALETTE[colorIdx];
      ctx.fill();

      ctx.lineWidth = 2;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();

      ctx.save();
      ctx.translate(WHEEL_CX, WHEEL_CY);
      ctx.rotate(start + sliceAngle / 2);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';

      const maxTextWidth = WHEEL_RADIUS - 68;
      const fontSize =
        currentCount > 18 ? 11 : currentCount > 12 ? 12.5 : currentCount > 7 ? 14.5 : 16;
      ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillStyle = '#FFFFFF';

      let label = player.name;
      if (ctx.measureText(label).width > maxTextWidth) {
        while (ctx.measureText(label).width > maxTextWidth && label.length > 4) {
          label = `${label.slice(0, -2)}…`;
        }
      }
      ctx.fillText(label, WHEEL_RADIUS - 22, currentCount <= 10 ? -6 : 0);

      if (currentCount <= 10) {
        ctx.font = '500 11px "IBM Plex Mono", monospace';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
        ctx.fillText(formatMoney(player.basePrice, currentCurrency), WHEEL_RADIUS - 22, 11);
      }

      ctx.restore();
    }

    // Outer pegs
    for (let i = 0; i < currentCount; i++) {
      const pegAngle = i * sliceAngle;
      const px = WHEEL_CX + Math.cos(pegAngle) * (WHEEL_RADIUS + 6);
      const py = WHEEL_CY + Math.sin(pegAngle) * (WHEEL_RADIUS + 6);
      ctx.beginPath();
      ctx.arc(px, py, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
    }

    // Center hub ring
    ctx.beginPath();
    ctx.arc(WHEEL_CX, WHEEL_CY, 38, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#0F172A';
    ctx.stroke();
  };

  const renderFrame = (rot: number, flapperDeg: number) => {
    const canvas = canvasRef.current;
    const buffer = wheelBufferRef.current;
    if (!canvas || !buffer) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetPx = WHEEL_SIZE * dpr;
    if (canvas.width !== targetPx || canvas.height !== targetPx) {
      canvas.width = targetPx;
      canvas.height = targetPx;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, WHEEL_SIZE, WHEEL_SIZE);

    // Draw cached wheel rotated around its exact center
    ctx.save();
    ctx.translate(WHEEL_CX, WHEEL_CY);
    ctx.rotate(rot);
    ctx.drawImage(buffer, -WHEEL_CX, -WHEEL_CY, WHEEL_SIZE, WHEEL_SIZE);
    ctx.restore();

    // Draw top mechanical flapper
    ctx.save();
    ctx.translate(WHEEL_CX, WHEEL_CY - WHEEL_RADIUS - 14);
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

  const setStatusLabel = (text: string) => {
    if (statusTextRef.current) {
      statusTextRef.current.textContent = text;
    }
  };

  const playersSignature = players
    .map((p) => `${p.id}:${p.name}:${p.basePrice}`)
    .join('|');

  useEffect(() => {
    rebuildWheelBuffer();
    renderFrame(rotationRef.current, flapperAngleRef.current);
    if (!localSpinActiveRef.current) {
      setStatusLabel(
        count === 0
          ? 'All players have been drawn.'
          : `${count} ${count === 1 ? 'player' : 'players'} remaining on the wheel`,
      );
    }
  }, [playersSignature, currency.code, currency.symbol, currency.compact, currency.decimals, count]);

  const mountedRef = useRef<boolean>(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      localSpinActiveRef.current = false;
      clearTimers();
    };
  }, []);

  const getIndexAtPointer = (rot: number, totalCount: number): number => {
    if (totalCount === 0) return -1;
    const sliceAngle = (Math.PI * 2) / totalCount;
    const pointerAngleOnWheel =
      ((-Math.PI / 2 - rot) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    return Math.floor(pointerAngleOnWheel / sliceAngle) % totalCount;
  };

  const runSpinAnimation = (preferredPlayerId?: string | null, notifyCallbacks = true) => {
    const activePlayers = playersRef.current.slice();
    const activeCount = activePlayers.length;
    if (activeCount === 0) return;

    clearTimers();

    const preferredIdx = preferredPlayerId
      ? activePlayers.findIndex((p) => p.id === preferredPlayerId)
      : -1;
    const winIdx = preferredIdx >= 0 ? preferredIdx : Math.floor(Math.random() * activeCount);
    const chosenPlayer = activePlayers[winIdx];
    if (!chosenPlayer) return;

    localSpinActiveRef.current = true;
    spinFinishedRef.current = false;

    const sliceAngle = (Math.PI * 2) / activeCount;
    const insideOffset = (0.2 + Math.random() * 0.6) * sliceAngle;
    const desiredPointerAngle = winIdx * sliceAngle + insideOffset;
    const baseFinalRot = -Math.PI / 2 - desiredPointerAngle;

    const currentRot = rotationRef.current;
    const fullTurns = activeCount === 1 ? 3 : 4 + Math.floor(Math.random() * 2);
    const normalizedDelta =
      ((baseFinalRot - currentRot) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    const targetRot = currentRot + fullTurns * Math.PI * 2 + normalizedDelta;

    const durationMs = activeCount === 1 ? 1400 : notifyCallbacks ? 2550 : 2400;
    const startTime = performance.now();
    lastSliceIdxRef.current = getIndexAtPointer(currentRot, activeCount);

    // Ensure wheel buffer matches the locked spin roster
    rebuildWheelBuffer();

    if (notifyCallbacks) {
      onSpinStartRef.current?.(chosenPlayer.id);
    }

    const finalizeSpin = () => {
      if (!mountedRef.current || spinFinishedRef.current) return;
      spinFinishedRef.current = true;
      clearTimers();
      flapperAngleRef.current = 0;
      rotationRef.current = targetRot;
      renderFrame(targetRot, 0);
      localSpinActiveRef.current = false;

      const landedIdx = getIndexAtPointer(targetRot, activePlayers.length);
      const winner = activePlayers[landedIdx] ?? chosenPlayer;
      setStatusLabel(`Selected: ${winner.name}`);
      if (notifyCallbacks) {
        auctionAudio.playReveal();
        onSpinEndRef.current?.(winner);
      }
    };

    // Safety fallback: even if browser throttles rAF in a background tab, wheel never gets stuck
    safetyTimerRef.current = setTimeout(finalizeSpin, durationMs + 220);

    const step = (now: number) => {
      if (!mountedRef.current || spinFinishedRef.current) return;
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      // Crisp ease-out curve that decelerates naturally without crawling at the end
      const ease = 1 - Math.pow(1 - t, 3.4);
      const nextRot = currentRot + (targetRot - currentRot) * ease;
      rotationRef.current = nextRot;

      const idxNow = getIndexAtPointer(nextRot, activePlayers.length);
      if (idxNow !== lastSliceIdxRef.current && idxNow !== -1) {
        lastSliceIdxRef.current = idxNow;
        flapperAngleRef.current = -20;
        if (notifyCallbacks) {
          auctionAudio.playWheelTick();
        }
        setStatusLabel(`Passing: ${activePlayers[idxNow]?.name ?? ''}`);
      } else {
        flapperAngleRef.current *= 0.8;
      }

      renderFrame(nextRot, flapperAngleRef.current);

      if (t < 1) {
        animFrameRef.current = requestAnimationFrame(step);
      } else {
        finalizeSpin();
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

  // Support synced read-only animation for observers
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
        <span ref={statusTextRef} className="font-medium text-slate-800">
          {count === 0
            ? 'All players have been drawn.'
            : `${count} ${count === 1 ? 'player' : 'players'} remaining on the wheel`}
        </span>
      </div>
    </div>
  );
}
