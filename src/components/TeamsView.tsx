import { AuctionSettings, Player, Team } from '../types';
import { formatMoney } from '../data/currencies';

interface TeamsViewProps {
  settings: AuctionSettings;
  teams: Team[];
  players: Player[];
}

export function TeamsView({ settings, teams, players }: TeamsViewProps) {
  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="font-display font-bold text-4xl text-slate-900 tracking-tight">
          Teams &amp; Squads
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Live purse balances and players acquired by each participating team.
        </p>
      </div>

      {teams.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          No teams configured yet. Head to Setup to add participating teams.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {teams.map((team) => {
            const roster = players
              .filter((p) => p.soldToTeamId === team.id)
              .sort((a, b) => (b.soldPrice ?? 0) - (a.soldPrice ?? 0));
            const spent = team.startingBudget - team.remainingBudget;
            const pctSpent =
              team.startingBudget > 0
                ? Math.min(100, Math.round((spent / team.startingBudget) * 100))
                : 0;
            const avgBuy = roster.length > 0 ? Math.round(spent / roster.length) : 0;

            return (
              <section
                key={team.id}
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col gap-5"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-12 h-12 rounded-lg text-white font-display font-bold text-lg flex items-center justify-center shrink-0"
                      style={{ backgroundColor: team.color }}
                    >
                      {team.code.slice(0, 3)}
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-lg font-bold text-slate-900 truncate">{team.name}</h2>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {roster.length} {roster.length === 1 ? 'player' : 'players'}
                        {settings.maxSquadSize > 0 ? ` / ${settings.maxSquadSize}` : ''} · {pctSpent}% spent
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[11px] text-slate-500">Remaining</div>
                    <div className="font-mono font-semibold text-xl text-slate-900 tabular-nums">
                      {formatMoney(team.remainingBudget, settings.currency)}
                    </div>
                  </div>
                </div>

                {/* Budget bar */}
                <div className="space-y-1.5">
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full transition-all duration-300"
                      style={{ width: `${pctSpent}%`, backgroundColor: team.color }}
                    />
                  </div>
                  <div className="flex justify-between text-xs text-slate-500 font-mono tabular-nums">
                    <span>Spent {formatMoney(spent, settings.currency)}</span>
                    <span>Avg {formatMoney(avgBuy, settings.currency)}</span>
                    <span>Budget {formatMoney(team.startingBudget, settings.currency)}</span>
                  </div>
                </div>

                {/* Acquired Roster */}
                <div className="border-t border-slate-100 pt-4 flex-1">
                  {roster.length === 0 ? (
                    <p className="text-sm text-slate-400 py-4 text-center">
                      No players acquired yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 text-sm">
                      {roster.map((player) => (
                        <div
                          key={player.id}
                          className="py-2 flex items-baseline justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <span className="font-medium text-slate-900">{player.name}</span>
                            <span className="text-xs text-slate-500 ml-2">{player.role}</span>
                          </div>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                            {formatMoney(player.soldPrice ?? 0, settings.currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
