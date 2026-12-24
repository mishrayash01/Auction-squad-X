import { useMemo, useState } from 'react';
import { Download, RefreshCw, Search } from 'lucide-react';
import { AuctionSettings, Player, Team } from '../types';
import { formatMoney } from '../data/currencies';

interface ResultsViewProps {
  settings: AuctionSettings;
  players: Player[];
  teams: Team[];
  onRequeueUnsold: () => void;
  onExportCsv: () => void;
  onResetAuction: () => void;
}

export function ResultsView({
  settings,
  players,
  teams,
  onRequeueUnsold,
  onExportCsv,
  onResetAuction,
}: ResultsViewProps) {
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'lot' | 'price' | 'name'>('lot');

  const soldPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return players
      .filter((p) => p.status === 'sold')
      .filter((p) => {
        if (!q) return true;
        const team = teams.find((t) => t.id === p.soldToTeamId);
        return (
          p.name.toLowerCase().includes(q) ||
          p.role.toLowerCase().includes(q) ||
          (team?.name.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'price') return (b.soldPrice ?? 0) - (a.soldPrice ?? 0);
        if (sortBy === 'name') return a.name.localeCompare(b.name);
        return (a.lotNumber ?? 0) - (b.lotNumber ?? 0);
      });
  }, [players, teams, search, sortBy]);

  const unsoldPlayers = players.filter((p) => p.status === 'unsold');
  const totalSoldCount = players.filter((p) => p.status === 'sold').length;
  const totalSpend = players.reduce((sum, p) => sum + (p.status === 'sold' ? p.soldPrice ?? 0 : 0), 0);
  const highestSale = players
    .filter((p) => p.status === 'sold')
    .sort((a, b) => (b.soldPrice ?? 0) - (a.soldPrice ?? 0))[0];

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="font-display font-bold text-4xl text-slate-900 tracking-tight">
            Auction Results
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {settings.title} · {settings.sport} · {settings.currency.name}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onExportCsv}
            disabled={totalSoldCount === 0 && unsoldPlayers.length === 0}
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={onResetAuction}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:border-red-300 hover:text-red-700 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            Reset Progress
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Total Spent</div>
          <div className="font-mono font-semibold text-2xl text-slate-900 tabular-nums mt-1">
            {formatMoney(totalSpend, settings.currency)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Players Sold</div>
          <div className="font-mono font-semibold text-2xl text-slate-900 tabular-nums mt-1">
            {totalSoldCount} / {players.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Unsold</div>
          <div className="font-mono font-semibold text-2xl text-slate-900 tabular-nums mt-1">
            {unsoldPlayers.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Highest Sale</div>
          <div className="font-mono font-semibold text-2xl text-slate-900 tabular-nums mt-1">
            {highestSale ? formatMoney(highestSale.soldPrice ?? 0, settings.currency) : '—'}
          </div>
          {highestSale && (
            <div className="text-xs text-slate-500 truncate mt-0.5">{highestSale.name}</div>
          )}
        </div>
      </div>

      {/* Sold Ledger Table */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900">Sold Ledger</h2>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search player or team..."
                className="h-9 pl-8 pr-3 text-xs rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
              />
            </div>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'lot' | 'price' | 'name')}
              className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
              aria-label="Sort sold players"
            >
              <option value="lot">Sort: Lot Order</option>
              <option value="price">Sort: Highest Price</option>
              <option value="name">Sort: Name</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto border-t border-slate-200 -mx-6 px-6">
          {soldPlayers.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              {totalSoldCount === 0
                ? 'No players have been sold yet. Run a live auction round to fill the ledger.'
                : 'No sold players match your search.'}
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="py-2.5 pr-3">Lot</th>
                  <th className="py-2.5 px-3">Player</th>
                  <th className="py-2.5 px-3">Role</th>
                  <th className="py-2.5 px-3">Winning Team</th>
                  <th className="py-2.5 px-3 text-right">Base</th>
                  <th className="py-2.5 pl-3 text-right">Sold Price</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {soldPlayers.map((p) => {
                  const team = teams.find((t) => t.id === p.soldToTeamId);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5 pr-3 font-mono text-xs text-slate-500 tabular-nums">
                        {String(p.lotNumber ?? 0).padStart(2, '0')}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">{p.name}</td>
                      <td className="py-2.5 px-3 text-xs text-slate-600">{p.role}</td>
                      <td className="py-2.5 px-3">
                        {team ? (
                          <span className="inline-flex items-center gap-2 text-slate-800">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: team.color }}
                            />
                            {team.name}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs text-slate-500 tabular-nums">
                        {formatMoney(p.basePrice, settings.currency)}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                        {formatMoney(p.soldPrice ?? 0, settings.currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Unsold Players Section */}
      {unsoldPlayers.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Unsold Players ({unsoldPlayers.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Return unsold players back to the wheel to run a second chance round.
              </p>
            </div>
            <button
              type="button"
              onClick={onRequeueUnsold}
              className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Return All to Wheel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2 border-t border-slate-100 pt-4 text-sm">
            {unsoldPlayers.map((p) => (
              <div key={p.id} className="flex items-baseline justify-between gap-2 py-1 border-b border-slate-100">
                <span className="text-slate-900 font-medium truncate">
                  {p.name}
                  <span className="text-xs text-slate-500 font-normal ml-2">{p.role}</span>
                </span>
                <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                  {formatMoney(p.basePrice, settings.currency)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
