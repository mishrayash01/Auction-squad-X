import { useState } from 'react';
import { Plus, Trash2, Check, ArrowRight, Upload, RotateCcw } from 'lucide-react';
import { AuctionSettings, Player, Team } from '../types';
import { CurrencySelector } from './CurrencySelector';
import { formatMoney } from '../data/currencies';
import { SPORTS_PRESETS, TEAM_COLOR_PALETTE } from '../data/starterPreset';

interface SetupViewProps {
  settings: AuctionSettings;
  players: Player[];
  teams: Team[];
  canStart: boolean;
  hasLiveProgress: boolean;
  onUpdateSettings: (patch: Partial<AuctionSettings>) => void;
  onAddPlayer: (name: string, role: string, basePrice: number) => void;
  onBulkAddPlayers: (entries: { name: string; role: string; basePrice: number }[]) => void;
  onUpdatePlayer: (id: string, patch: Partial<Player>) => void;
  onRemovePlayer: (id: string) => void;
  onAddTeam: (name: string, code: string, color: string, startingBudget: number) => void;
  onUpdateTeam: (id: string, patch: Partial<Team>) => void;
  onRemoveTeam: (id: string) => void;
  onStartAuction: () => void;
  onLoadPreset: () => void;
  onClearAll: () => void;
}

export function SetupView({
  settings,
  players,
  teams,
  canStart,
  hasLiveProgress,
  onUpdateSettings,
  onAddPlayer,
  onBulkAddPlayers,
  onUpdatePlayer,
  onRemovePlayer,
  onAddTeam,
  onUpdateTeam,
  onRemoveTeam,
  onStartAuction,
  onLoadPreset,
  onClearAll,
}: SetupViewProps) {
  // Add player form state
  const [playerName, setPlayerName] = useState('');
  const [playerRole, setPlayerRole] = useState('');
  const [playerBasePrice, setPlayerBasePrice] = useState(String(settings.defaultBasePrice));
  const [showBulk, setShowBulk] = useState(false);
  const [bulkText, setBulkText] = useState('');

  // Add team form state
  const [teamName, setTeamName] = useState('');
  const [teamCode, setTeamCode] = useState('');
  const [teamBudget, setTeamBudget] = useState('5000');
  const [teamColor, setTeamColor] = useState(TEAM_COLOR_PALETTE[teams.length % TEAM_COLOR_PALETTE.length]);

  const [playerError, setPlayerError] = useState('');
  const [teamError, setTeamError] = useState('');

  const handleAddPlayer = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = playerName.trim();
    if (!trimmed) {
      setPlayerError('Enter a player name.');
      return;
    }
    const base = Number(playerBasePrice);
    if (!Number.isFinite(base) || base < 0) {
      setPlayerError('Enter a valid base price (0 or more).');
      return;
    }
    setPlayerError('');
    onAddPlayer(trimmed, playerRole.trim() || 'Player', base);
    setPlayerName('');
    setPlayerRole('');
    setPlayerBasePrice(String(settings.defaultBasePrice));
  };

  const handleBulkSubmit = () => {
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const entries = lines
      .map((line) => {
        const parts = line.split(',').map((p) => p.trim());
        const name = parts[0] || '';
        const role = parts[1] || 'Player';
        const parsedBase = parts[2] !== undefined ? Number(parts[2]) : NaN;
        const basePrice = Number.isFinite(parsedBase) && parsedBase >= 0 ? parsedBase : settings.defaultBasePrice;
        return { name, role, basePrice };
      })
      .filter((entry) => entry.name.length > 0);

    if (entries.length > 0) {
      onBulkAddPlayers(entries);
      setBulkText('');
      setShowBulk(false);
    }
  };

  const handleAddTeam = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = teamName.trim();
    if (!trimmed) {
      setTeamError('Enter a team name.');
      return;
    }
    const budget = Number(teamBudget);
    if (!Number.isFinite(budget) || budget <= 0) {
      setTeamError('Starting budget must be greater than 0.');
      return;
    }
    setTeamError('');
    const autoCode =
      teamCode.trim().toUpperCase().slice(0, 4) ||
      trimmed
        .split(/\s+/)
        .map((w) => w[0])
        .join('')
        .toUpperCase()
        .slice(0, 3) ||
      'TM';
    onAddTeam(trimmed, autoCode, teamColor, budget);
    setTeamName('');
    setTeamCode('');
    setTeamColor(TEAM_COLOR_PALETTE[(teams.length + 1) % TEAM_COLOR_PALETTE.length]);
  };

  const missingPlayers = Math.max(0, 2 - players.length);
  const maxTeams = settings.maxTeams ?? 8;
  const defaultTeamBudget = settings.defaultTeamBudget ?? 5000;
  const allowOwnerSelfRegister = settings.allowOwnerSelfRegister !== false;

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Intro Heading Row */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <h1 className="font-display font-bold text-4xl sm:text-5xl tracking-tight text-slate-900 leading-[1.05]">
            Auction Setup
          </h1>
          <p className="text-sm text-slate-600 mt-2 max-w-2xl">
            Add your players, set the team limit and budget, then share the room code or owner link so teams join instantly with no login—or pre-add teams manually below.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onLoadPreset}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Load Sample Roster
          </button>
          <button
            type="button"
            onClick={onClearAll}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:text-red-700 hover:border-red-300 transition-colors cursor-pointer whitespace-nowrap"
          >
            Clear All
          </button>
        </div>
      </div>

      {/* Event Details, Currency & Rules Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Currency & Credit Config */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Event &amp; Currency</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Choose any world currency or create your own custom credit unit.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 block mb-1">Auction Title</span>
              <input
                type="text"
                value={settings.title}
                onChange={(e) => onUpdateSettings({ title: e.target.value })}
                placeholder="e.g. Summer Cricket Auction"
                className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 block mb-1">Sport</span>
              <select
                value={settings.sport}
                onChange={(e) => onUpdateSettings({ sport: e.target.value })}
                className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
              >
                {SPORTS_PRESETS.map((sport) => (
                  <option key={sport} value={sport}>
                    {sport}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="border-t border-slate-100 pt-5">
            <CurrencySelector
              currency={settings.currency}
              onChange={(currency) => onUpdateSettings({ currency })}
            />
          </div>
        </section>

        {/* Auction Floor Rules */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Bidding Rules</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              The auto counter counts 1, 2, 3 and resets to 0 on every new bid.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 block mb-1">
                Default Base Price
              </span>
              <input
                type="number"
                min={0}
                value={settings.defaultBasePrice}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  onUpdateSettings({ defaultBasePrice: val });
                  setPlayerBasePrice(String(val));
                }}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 block mb-1">
                Bid Increment
              </span>
              <input
                type="number"
                min={1}
                value={settings.bidIncrement}
                onChange={(e) =>
                  onUpdateSettings({ bidIncrement: Math.max(1, Number(e.target.value) || 1) })
                }
                className="w-full h-10 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 block mb-1">
                Seconds Per Count
              </span>
              <select
                value={settings.countStepSeconds}
                onChange={(e) => onUpdateSettings({ countStepSeconds: Number(e.target.value) })}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
              >
                <option value={1.5}>1.5s (Fast · 4.5s total)</option>
                <option value={2}>2.0s (Quick · 6s total)</option>
                <option value={2.5}>2.5s (Standard · 7.5s)</option>
                <option value={3}>3.0s (Measured · 9s total)</option>
                <option value={4}>4.0s (Relaxed · 12s total)</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 block mb-1">
                Max Squad Size
              </span>
              <input
                type="number"
                min={0}
                value={settings.maxSquadSize}
                onChange={(e) =>
                  onUpdateSettings({ maxSquadSize: Math.max(0, Number(e.target.value) || 0) })
                }
                placeholder="0 = unlimited"
                className="w-full h-10 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-600 block mb-1">
                Max Teams Limit
              </span>
              <input
                type="number"
                min={2}
                max={32}
                value={maxTeams}
                onChange={(e) =>
                  onUpdateSettings({
                    maxTeams: Math.min(32, Math.max(2, Number(e.target.value) || 2)),
                  })
                }
                className="w-full h-10 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 block mb-1">
                Default Owner Budget
              </span>
              <input
                type="number"
                min={1}
                value={defaultTeamBudget}
                onChange={(e) => {
                  const val = Math.max(1, Number(e.target.value) || 1);
                  onUpdateSettings({ defaultTeamBudget: val });
                  setTeamBudget(String(val));
                }}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
              />
            </label>
          </div>

          <div className="space-y-2.5 pt-1 border-t border-slate-100 text-xs text-slate-700">
            <label className="flex items-center gap-2.5 cursor-pointer select-none pt-2">
              <input
                type="checkbox"
                checked={allowOwnerSelfRegister}
                onChange={(e) => onUpdateSettings({ allowOwnerSelfRegister: e.target.checked })}
                className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
              />
              <span>Allow owners to register their own team name (up to {maxTeams})</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={settings.autoStartAfterSpin}
                onChange={(e) => onUpdateSettings({ autoStartAfterSpin: e.target.checked })}
                className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
              />
              <span>Automatically start 1-2-3 bidding right after wheel lands</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={settings.soundEnabled}
                onChange={(e) => onUpdateSettings({ soundEnabled: e.target.checked })}
                className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
              />
              <span>Play sound cues for wheel ticks, countdown, and sold gavel</span>
            </label>
          </div>
        </section>
      </div>

      {/* Players & Teams Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Players Roster Manager */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Players Roster
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {players.length} added · Minimum 2 players required
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowBulk((v) => !v)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              {showBulk ? 'Hide Bulk Add' : 'Bulk Paste'}
            </button>
          </div>

          {/* Add single player */}
          <form onSubmit={handleAddPlayer} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <input
              type="text"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              placeholder="Player name"
              className="sm:col-span-5 h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
            />
            <input
              type="text"
              value={playerRole}
              onChange={(e) => setPlayerRole(e.target.value)}
              placeholder="Role (optional)"
              className="sm:col-span-3 h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
            />
            <input
              type="number"
              min={0}
              value={playerBasePrice}
              onChange={(e) => setPlayerBasePrice(e.target.value)}
              placeholder="Base price"
              aria-label="Base price"
              className="sm:col-span-2 h-10 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
            />
            <button
              type="submit"
              className="sm:col-span-2 h-10 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add
            </button>
          </form>
          {playerError && <p className="text-xs text-red-600">{playerError}</p>}

          {showBulk && (
            <div className="space-y-2.5 pt-2 border-t border-slate-100">
              <p className="text-xs text-slate-600">
                Paste one player per line as <span className="font-mono">Name, Role, BasePrice</span> (role and base price are optional).
              </p>
              <textarea
                rows={4}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'Elena Vance, Striker, 1000\nDevon Cole, Midfielder, 750\nSamir Patel'}
                className="w-full p-3 text-sm font-mono rounded-lg border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:border-emerald-700"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleBulkSubmit}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white transition-colors cursor-pointer"
                >
                  Import Players
                </button>
              </div>
            </div>
          )}

          {/* Players table */}
          <div className="overflow-x-auto border-t border-slate-200 -mx-6 px-6">
            {players.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                No players added yet. Add at least 2 players with their base prices above.
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                    <th className="py-2.5 pr-3">Player</th>
                    <th className="py-2.5 px-3">Role</th>
                    <th className="py-2.5 px-3 text-right">Base Price</th>
                    <th className="py-2.5 px-3 text-right">Status</th>
                    <th className="py-2.5 pl-2 w-9" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {players.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2 pr-3">
                        <input
                          type="text"
                          value={p.name}
                          onChange={(e) => onUpdatePlayer(p.id, { name: e.target.value })}
                          className="w-full min-w-[130px] bg-transparent text-slate-900 font-medium focus:outline-none focus:underline"
                          aria-label={`Player name ${p.name}`}
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          value={p.role}
                          onChange={(e) => onUpdatePlayer(p.id, { role: e.target.value })}
                          className="w-full min-w-[100px] bg-transparent text-slate-600 text-xs focus:outline-none focus:underline"
                          aria-label={`Role for ${p.name}`}
                        />
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          min={0}
                          value={p.basePrice}
                          disabled={p.status === 'sold'}
                          onChange={(e) =>
                            onUpdatePlayer(p.id, {
                              basePrice: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-24 text-right bg-transparent font-mono tabular-nums text-slate-900 focus:outline-none focus:underline disabled:text-slate-400"
                          aria-label={`Base price for ${p.name}`}
                        />
                      </td>
                      <td className="py-2 px-3 text-right text-xs whitespace-nowrap">
                        {p.status === 'sold' ? (
                          <span className="text-emerald-700 font-semibold">Sold</span>
                        ) : p.status === 'unsold' ? (
                          <span className="text-amber-700 font-medium">Unsold</span>
                        ) : (
                          <span className="text-slate-500">On Wheel</span>
                        )}
                      </td>
                      <td className="py-2 pl-2 text-right">
                        <button
                          type="button"
                          onClick={() => onRemovePlayer(p.id)}
                          disabled={p.status === 'sold'}
                          title={p.status === 'sold' ? 'Sold players cannot be removed' : 'Remove player'}
                          className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                          aria-label={`Remove ${p.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>

        {/* Teams Manager */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Participating Teams (Optional)</h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {teams.length} / {maxTeams} joined · Owners can register themselves via the Owner Link
            </p>
          </div>

          <form onSubmit={handleAddTeam} className="space-y-3">
            <div className="grid grid-cols-12 gap-2">
              <input
                type="text"
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="Team name"
                className="col-span-8 h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
              />
              <input
                type="text"
                value={teamCode}
                maxLength={4}
                onChange={(e) => setTeamCode(e.target.value.toUpperCase())}
                placeholder="Code"
                aria-label="Team short code"
                className="col-span-4 h-10 px-3 text-sm font-mono uppercase rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                min={1}
                value={teamBudget}
                onChange={(e) => setTeamBudget(e.target.value)}
                placeholder="Starting budget"
                aria-label="Team starting budget"
                className="flex-1 min-w-[120px] h-10 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
              />
              <div className="flex items-center gap-1" role="group" aria-label="Team color">
                {TEAM_COLOR_PALETTE.slice(0, 6).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setTeamColor(c)}
                    className={`w-6 h-6 rounded-md transition-transform cursor-pointer ${
                      teamColor === c ? 'ring-2 ring-offset-1 ring-slate-900 scale-110' : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Select color ${c}`}
                  />
                ))}
              </div>
              <button
                type="submit"
                className="h-10 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Add
              </button>
            </div>
          </form>
          {teamError && <p className="text-xs text-red-600">{teamError}</p>}

          <div className="divide-y divide-slate-100 border-t border-slate-200 -mx-6 px-6">
            {teams.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                No teams pre-added. Open the Live Auction and share the Owner Link or Room Code so owners can join and create their own team (up to {maxTeams}).
              </div>
            ) : (
              teams.map((t) => {
                const wonCount = players.filter((p) => p.soldToTeamId === t.id).length;
                const spent = t.startingBudget - t.remainingBudget;
                return (
                  <div key={t.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-9 h-9 rounded-lg text-white font-display font-bold text-sm flex items-center justify-center shrink-0 tracking-wide"
                        style={{ backgroundColor: t.color }}
                      >
                        {t.code.slice(0, 3)}
                      </span>
                      <div className="min-w-0">
                        <input
                          type="text"
                          value={t.name}
                          onChange={(e) => onUpdateTeam(t.id, { name: e.target.value })}
                          className="w-full bg-transparent text-sm font-semibold text-slate-900 truncate focus:outline-none focus:underline"
                          aria-label={`Team name ${t.name}`}
                        />
                        <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                          {formatMoney(t.remainingBudget, settings.currency)} left · {wonCount} won
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        min={Math.max(1, spent)}
                        value={t.startingBudget}
                        onChange={(e) => {
                          const nextBudget = Math.max(spent, Number(e.target.value) || 0);
                          onUpdateTeam(t.id, {
                            startingBudget: nextBudget,
                            remainingBudget: nextBudget - spent,
                          });
                        }}
                        title="Starting budget"
                        aria-label={`Starting budget for ${t.name}`}
                        className="w-24 h-8 px-2 text-right text-xs font-mono tabular-nums rounded-md border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-emerald-700"
                      />
                      <button
                        type="button"
                        onClick={() => onRemoveTeam(t.id)}
                        disabled={wonCount > 0}
                        title={wonCount > 0 ? 'Teams with won players cannot be removed' : 'Remove team'}
                        className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                        aria-label={`Remove ${t.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Bottom Readiness & Launch Bar */}
      <div className="bg-white border border-slate-200 rounded-xl px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="text-sm text-slate-700 flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Check className={`w-4 h-4 ${missingPlayers === 0 ? 'text-emerald-700' : 'text-slate-300'}`} />
            {missingPlayers === 0
              ? `${players.length} players ready`
              : `Add ${missingPlayers} more player${missingPlayers > 1 ? 's' : ''}`}
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Check className={`w-4 h-4 ${teams.length >= 2 ? 'text-emerald-700' : 'text-slate-400'}`} />
            {teams.length} / {maxTeams} teams
            {teams.length < 2 ? ' (owners can join via link)' : ''}
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className="text-slate-500 font-mono text-xs tabular-nums">
            +{formatMoney(settings.bidIncrement, settings.currency)} increment · {settings.countStepSeconds}s/count
          </span>
        </div>

        <button
          type="button"
          onClick={onStartAuction}
          disabled={!canStart}
          className="px-6 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          {hasLiveProgress ? 'Resume Live Auction' : 'Start Live Auction'}
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
