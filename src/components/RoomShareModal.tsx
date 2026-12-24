import { useState } from 'react';
import { Copy, Check, ExternalLink, X, Users, Eye } from 'lucide-react';
import { Team, TeamPresence } from '../types';

interface RoomShareModalProps {
  roomCode: string | null;
  spectatorCode: string | null;
  creating: boolean;
  createError: string;
  teams: Team[];
  maxTeams: number;
  presence: TeamPresence[];
  spectatorCount: number;
  onCreateRoom: () => void;
  onReleaseOwner: (teamId: string) => void;
  onClose: () => void;
}

export function RoomShareModal({
  roomCode,
  spectatorCode,
  creating,
  createError,
  teams,
  maxTeams,
  presence,
  spectatorCount,
  onCreateRoom,
  onReleaseOwner,
  onClose,
}: RoomShareModalProps) {
  const [copiedKey, setCopiedKey] = useState<'owner' | 'ownerCode' | 'spectator' | 'spectatorCode' | null>(null);

  const isPrivatePreview =
    typeof window !== 'undefined' && window.location.hostname.startsWith('ais-dev-');

  const ownerUrl = roomCode
    ? `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomCode)}&role=owner`
    : '';
  const spectatorUrl = spectatorCode
    ? `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(spectatorCode)}&role=spectator`
    : '';

  const handleCopy = async (
    value: string,
    key: 'owner' | 'ownerCode' | 'spectator' | 'spectatorCode',
  ) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setCopiedKey(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="room-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="room-modal-title" className="text-lg font-bold text-slate-900">
              Share Live Auction Room
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Give team owners the bidding link, and give viewers the read-only spectator link.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isPrivatePreview && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed">
            <span className="font-semibold block mb-0.5">Private preview link detected</span>
            This preview URL only opens for your signed-in account and returns a 403 error on other devices. Publish or open the shared app URL first, then create the room there so owners and spectators can join.
          </div>
        )}

        {!roomCode ? (
          <div className="space-y-4 pt-2">
            <p className="text-sm text-slate-600 leading-relaxed">
              Create a live room to generate separate share links for team owners and spectators. Everyone sees the same player, live bids, and 1–2–3 countdown in real time.
            </p>
            {createError && <p className="text-xs text-red-600">{createError}</p>}
            <button
              type="button"
              onClick={onCreateRoom}
              disabled={creating}
              className="w-full h-11 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <Users className="w-4 h-4" />
              {creating ? 'Creating Room...' : 'Create Live Room'}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Live Attendance Summary */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 font-mono tabular-nums border-y border-slate-100 py-2.5">
              <span>{teams.length} / {maxTeams} teams joined</span>
              <span>
                {presence.filter((p) => p.claimed).length} owners joined
                {spectatorCount > 0 ? ` · ${spectatorCount} watching` : ' · Firestore live sync'}
              </span>
            </div>

            {/* Private Team Owner Code & Link */}
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-emerald-900">
                    Private Owner Room Code
                  </div>
                  <div className="text-[11px] text-emerald-800/80 mt-0.5">
                    Share ONLY with bidding team owners (max {maxTeams} teams).
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(roomCode, 'ownerCode')}
                  className="font-mono font-bold text-2xl tracking-widest text-slate-900 hover:text-emerald-800 cursor-pointer inline-flex items-center gap-1.5 shrink-0"
                  title="Copy Owner Room Code"
                >
                  {roomCode}
                  {copiedKey === 'ownerCode' ? (
                    <Check className="w-4 h-4 text-emerald-700" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                  )}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={ownerUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 h-9 px-3 text-xs font-mono rounded-lg border border-emerald-200 bg-white text-slate-800"
                />
                <button
                  type="button"
                  onClick={() => handleCopy(ownerUrl, 'owner')}
                  className="h-9 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  {copiedKey === 'owner' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'owner' ? 'Copied' : 'Copy Link'}
                </button>
                <a
                  href={ownerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-2.5 rounded-lg border border-emerald-200 bg-white hover:bg-emerald-50 text-emerald-800 inline-flex items-center justify-center shrink-0"
                  aria-label="Open owner link"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            {/* Public Spectator Code & Link */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-slate-500" />
                    Public Spectator Code
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    View-only code. Cannot be used to join as a team owner.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(spectatorCode || '', 'spectatorCode')}
                  className="font-mono font-bold text-2xl tracking-widest text-slate-900 hover:text-slate-700 cursor-pointer inline-flex items-center gap-1.5 shrink-0"
                  title="Copy Spectator Room Code"
                >
                  {spectatorCode || '—'}
                  {copiedKey === 'spectatorCode' ? (
                    <Check className="w-4 h-4 text-emerald-700" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                  )}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={spectatorUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 h-9 px-3 text-xs font-mono rounded-lg border border-slate-300 bg-white text-slate-800"
                />
                <button
                  type="button"
                  onClick={() => handleCopy(spectatorUrl, 'spectator')}
                  className="h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  {copiedKey === 'spectator' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'spectator' ? 'Copied' : 'Copy Link'}
                </button>
                <a
                  href={spectatorUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 inline-flex items-center justify-center shrink-0"
                  aria-label="Open spectator link"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            {/* Owner Connection Status per Team */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-600">
                Registered Teams &amp; Owners ({teams.length}/{maxTeams})
              </div>
              {teams.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-center text-xs text-slate-500">
                  No teams joined yet. Share the Team Owner Link or Room Code above—owners pick their team name with no login needed.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-52 overflow-y-auto">
                  {teams.map((t) => {
                    const p = presence.find((x) => x.teamId === t.id);
                    const claimed = Boolean(p?.claimed);
                    const connected = Boolean(p?.connected);
                    return (
                      <div key={t.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-7 h-7 rounded text-white font-display font-bold text-[11px] flex items-center justify-center shrink-0"
                            style={{ backgroundColor: t.color }}
                          >
                            {t.code.slice(0, 3)}
                          </span>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">{t.name}</div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {connected
                                ? `Online · ${p?.ownerDisplayName || 'Owner'}${p?.ownerEmail ? ` (${p.ownerEmail})` : ''}`
                                : claimed
                                  ? `Registered · ${p?.ownerDisplayName || 'Owner'}${p?.ownerEmail ? ` (${p.ownerEmail})` : ''} (offline)`
                                  : 'Pre-added · Waiting for owner'}
                            </div>
                          </div>
                        </div>
                        {claimed && (
                          <button
                            type="button"
                            onClick={() => onReleaseOwner(t.id)}
                            className="text-xs font-medium text-slate-500 hover:text-red-600 cursor-pointer shrink-0"
                          >
                            Release
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
