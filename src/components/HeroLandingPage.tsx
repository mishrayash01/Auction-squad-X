import { useState } from 'react';
import { ArrowRight, Eye, Gavel, Shield, X } from 'lucide-react';

interface HeroLandingPageProps {
  isAuthenticated: boolean;
  onCreateAsAuctioneer: () => void;
  onJoinRoom: (roomCode: string, role: 'owner' | 'spectator') => void;
}

const MARQUEE_SPORTS = [
  'Cricket',
  'Football',
  'Hockey',
  'Badminton',
  'Kabaddi',
  'Basketball',
  'Volleyball',
  'Rugby',
  'Tennis',
  'Esports',
];

export function HeroLandingPage({
  isAuthenticated,
  onCreateAsAuctioneer,
  onJoinRoom,
}: HeroLandingPageProps) {
  const [joinRole, setJoinRole] = useState<'owner' | 'spectator' | null>(null);
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [codeError, setCodeError] = useState('');

  const handleOpenJoin = (role: 'owner' | 'spectator') => {
    setJoinRole(role);
    setRoomCodeInput('');
    setCodeError('');
  };

  const handleSubmitRoomCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinRole) return;
    const cleaned = roomCodeInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length < 4 || cleaned.length > 10) {
      setCodeError('Enter the 6-character room code shared by your auctioneer.');
      return;
    }
    const targetRole = joinRole;
    setJoinRole(null);
    onJoinRoom(cleaned, targetRole);
  };

  return (
    <div className="min-h-screen bg-[#D9D7D4] text-slate-900 flex flex-col overflow-x-clip">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 h-16 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
        <a
          href="#top"
          className="font-display font-bold text-2xl tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          Squad X
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
          <a href="#sports" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            Sports
          </a>
          <a href="#how-it-works" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            How It Works
          </a>
          <a href="#about" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            About Us
          </a>
          <a
            href="https://portfolio-navy-chi-383nn8ane7.vercel.app"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-emerald-700 transition-colors whitespace-nowrap shrink-0"
          >
            About the Developer
          </a>
        </nav>

        <button
          type="button"
          onClick={onCreateAsAuctioneer}
          className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
        >
          <Gavel className="w-3.5 h-3.5 shrink-0" />
          {isAuthenticated ? 'Open Console' : 'Auctioneer Login'}
        </button>
      </header>

      {/* Hero Section */}
      <main id="top" className="flex-1">
        <section className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-14 lg:pt-14 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            {/* Left Content & 3 Entry Actions */}
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <div className="space-y-4">
                <p className="text-xs font-semibold text-emerald-700 tracking-wide">
                  Cricket · Football · Hockey · Badminton · Kabaddi
                </p>
                <h1 className="font-display font-bold text-[clamp(2.8rem,5.2vw,4.5rem)] leading-[0.98] tracking-tight text-slate-900 text-balance">
                  Live Team Auctions Built for Every Sport
                </h1>
                <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                  Spin the draft wheel, run real-time 1–2–3 countdown bidding, and track every squad purse across devices. Team owners and spectators join instantly with just a room code—no account needed.
                </p>
              </div>

              {/* 3 Entry Buttons — 1 Primary + 2 Unified Secondary */}
              <div className="flex flex-col gap-6 pt-2 max-w-md">
                <button
                  type="button"
                  onClick={onCreateAsAuctioneer}
                  className="w-full h-12 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center justify-between gap-3"
                >
                  <span className="inline-flex items-center gap-2.5 whitespace-nowrap">
                    <Gavel className="w-4 h-4 shrink-0" />
                    {isAuthenticated ? 'Continue to Auction Console' : 'Create a Room as Auctioneer'}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => handleOpenJoin('owner')}
                    className="h-11 px-4 rounded-lg border border-slate-900 bg-white hover:bg-slate-100 text-slate-900 text-sm font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <Shield className="w-4 h-4 shrink-0" />
                    Join as Owner
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenJoin('spectator')}
                    className="h-11 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 text-sm font-medium transition-colors cursor-pointer inline-flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <Eye className="w-4 h-4 shrink-0" />
                    Join as Spectator
                  </button>
                </div>
              </div>

              <p className="text-xs text-slate-500">
                No sign-in required for owners or spectators. Only auctioneers log in to create and save rooms.
              </p>
            </div>

            {/* Right Animated Multi-Sport Arena */}
            <div className="lg:col-span-6 flex items-stretch">
              <div className="relative w-full min-h-[380px] sm:min-h-[440px] rounded-2xl bg-[#0f172a] border border-slate-800 overflow-hidden p-6 flex flex-col justify-between">
                {/* Subtle Court & Pitch Markings SVG Background */}
                <svg
                  viewBox="0 0 600 460"
                  className="absolute inset-0 w-full h-full pointer-events-none opacity-25"
                  aria-hidden="true"
                >
                  <rect x="28" y="28" width="544" height="404" rx="14" fill="none" stroke="#94a3b8" strokeWidth="1.5" />
                  <line x1="300" y1="28" x2="300" y2="432" stroke="#94a3b8" strokeWidth="1.2" strokeDasharray="6 6" />
                  <circle cx="300" cy="230" r="92" fill="none" stroke="#10b981" strokeWidth="1.5" />
                  <circle cx="300" cy="230" r="132" fill="none" stroke="#64748b" strokeWidth="1" strokeDasharray="4 8" />
                  <rect x="28" y="135" width="90" height="190" fill="none" stroke="#94a3b8" strokeWidth="1.2" />
                  <rect x="482" y="135" width="90" height="190" fill="none" stroke="#94a3b8" strokeWidth="1.2" />
                </svg>

                {/* Top Label inside Arena */}
                <div className="relative z-10 flex items-center justify-between text-xs text-slate-300 font-medium">
                  <span>Multi-Sport Draft Arena</span>
                  <span className="font-mono text-emerald-400">Live Bidding</span>
                </div>

                {/* Moving Sport Elements Center Stage */}
                <div className="relative z-10 flex-1 flex items-center justify-center my-4">
                  {/* Center Orbit Ring + Moving Balls */}
                  <div className="relative w-[280px] h-[280px] sm:w-[320px] sm:h-[320px] flex items-center justify-center">
                    {/* Orbiting Cricket Ball */}
                    <div className="absolute inset-0 flex items-center justify-center animate-orbit pointer-events-none">
                      <div className="w-11 h-11 rounded-full bg-red-600 border-2 border-red-200/80 shadow-lg flex items-center justify-center" title="Cricket">
                        <svg viewBox="0 0 36 36" className="w-7 h-7 animate-ball-spin" aria-hidden="true">
                          <path d="M6 12 C14 18, 22 18, 30 12" fill="none" stroke="#fde68a" strokeWidth="2" strokeDasharray="2.5 2" />
                          <path d="M6 24 C14 18, 22 18, 30 24" fill="none" stroke="#fde68a" strokeWidth="2" strokeDasharray="2.5 2" />
                        </svg>
                      </div>
                    </div>

                    {/* Orbiting Football */}
                    <div className="absolute inset-0 flex items-center justify-center animate-orbit-reverse pointer-events-none">
                      <div className="w-11 h-11 rounded-full bg-white border-2 border-slate-200 shadow-lg flex items-center justify-center" title="Football">
                        <svg viewBox="0 0 36 36" className="w-8 h-8 animate-ball-spin" aria-hidden="true">
                          <polygon points="18,11 24,15 22,22 14,22 12,15" fill="#0f172a" />
                          <line x1="18" y1="11" x2="18" y2="3" stroke="#0f172a" strokeWidth="1.6" />
                          <line x1="24" y1="15" x2="32" y2="12" stroke="#0f172a" strokeWidth="1.6" />
                          <line x1="22" y1="22" x2="27" y2="30" stroke="#0f172a" strokeWidth="1.6" />
                          <line x1="14" y1="22" x2="9" y2="30" stroke="#0f172a" strokeWidth="1.6" />
                          <line x1="12" y1="15" x2="4" y2="12" stroke="#0f172a" strokeWidth="1.6" />
                        </svg>
                      </div>
                    </div>

                    {/* Center Draft Emblem */}
                    <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-slate-800/90 border border-emerald-500/40 flex flex-col items-center justify-center text-center shadow-inner">
                      <span className="font-display font-bold text-4xl sm:text-5xl leading-none text-white tracking-tight">
                        1·2·3
                      </span>
                      <span className="text-xs text-emerald-300 font-medium mt-1">
                        Sold or Unsold
                      </span>
                    </div>

                    {/* Floating Hockey Stick & Ball (Top Left) */}
                    <div className="absolute -top-3 -left-6 sm:-left-10 bg-slate-800/90 border border-slate-700 rounded-xl px-3 py-2 flex items-center gap-2 animate-hockey shadow-md">
                      <svg viewBox="0 0 32 32" className="w-6 h-6 shrink-0" aria-hidden="true">
                        <path d="M22 4 L12 24 C10 28 5 28 4 24" fill="none" stroke="#38bdf8" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
                        <circle cx="20" cy="25" r="3.5" fill="#f8fafc" />
                      </svg>
                      <span className="text-xs font-semibold text-white whitespace-nowrap">Hockey</span>
                    </div>

                    {/* Floating Badminton Shuttlecock (Top Right) */}
                    <div className="absolute -top-2 -right-6 sm:-right-10 bg-slate-800/90 border border-slate-700 rounded-xl px-3 py-2 flex items-center gap-2 animate-shuttle shadow-md">
                      <svg viewBox="0 0 32 32" className="w-6 h-6 shrink-0" aria-hidden="true">
                        <path d="M8 22 L19 7 L25 13 L10 24 Z" fill="none" stroke="#fde047" strokeWidth="1.8" strokeLinejoin="round" />
                        <line x1="14" y1="14" x2="20" y2="20" stroke="#fde047" strokeWidth="1.5" />
                        <circle cx="9" cy="23" r="3.2" fill="#f8fafc" />
                      </svg>
                      <span className="text-xs font-semibold text-white whitespace-nowrap">Badminton</span>
                    </div>

                    {/* Floating Kabaddi Raid Figure (Bottom Left) */}
                    <div className="absolute -bottom-3 -left-5 sm:-left-9 bg-slate-800/90 border border-slate-700 rounded-xl px-3 py-2 flex items-center gap-2 animate-raid shadow-md">
                      <svg viewBox="0 0 32 32" className="w-6 h-6 shrink-0" aria-hidden="true">
                        <circle cx="17" cy="7" r="3" fill="#fb923c" />
                        <path d="M10 15 L17 12 L25 16 M17 12 L14 21 L8 27 M14 21 L22 25" fill="none" stroke="#fb923c" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      <span className="text-xs font-semibold text-white whitespace-nowrap">Kabaddi</span>
                    </div>

                    {/* Floating Cricket Bat Tag (Bottom Right) */}
                    <div className="absolute -bottom-2 -right-5 sm:-right-9 bg-slate-800/90 border border-slate-700 rounded-xl px-3 py-2 flex items-center gap-2 animate-float-delayed shadow-md">
                      <svg viewBox="0 0 32 32" className="w-6 h-6 shrink-0" aria-hidden="true">
                        <rect x="13" y="4" width="6" height="8" rx="1.5" fill="#e2e8f0" transform="rotate(28 16 8)" />
                        <rect x="9" y="10" width="9" height="17" rx="2" fill="#f59e0b" transform="rotate(28 14 18)" />
                        <circle cx="24" cy="24" r="3.2" fill="#ef4444" />
                      </svg>
                      <span className="text-xs font-semibold text-white whitespace-nowrap">Cricket</span>
                    </div>
                  </div>
                </div>

                {/* Bottom Legend inside Arena */}
                <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300 border-t border-slate-800 pt-3">
                  <span>One room code for owners and fans</span>
                  <span className="font-mono text-slate-200">Football · Hockey · Badminton · Kabaddi</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Moving Sports Marquee */}
        <section
          id="sports"
          className="border-y border-slate-200 bg-white py-5 overflow-hidden"
          aria-label="Supported team sports"
        >
          <div className="flex w-max animate-marquee">
            {[...MARQUEE_SPORTS, ...MARQUEE_SPORTS].map((sport, i) => (
              <div
                key={`${sport}-${i}`}
                className="flex items-center gap-8 px-8 font-display font-bold text-2xl sm:text-3xl tracking-tight text-slate-900 whitespace-nowrap"
              >
                <span>{sport}</span>
                <span className="text-emerald-700 text-lg" aria-hidden="true">·</span>
              </div>
            ))}
          </div>
        </section>

        {/* Simple 3-Step Flow */}
        <section id="how-it-works" className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 pt-20 pb-16">
          <div className="max-w-xl mb-8">
            <h2 className="font-display font-bold text-4xl text-slate-900 tracking-tight">
              How a Squad X Auction Runs
            </h2>
            <p className="text-sm text-slate-600 mt-2">
              Three clean roles keep every live draft fast, fair, and easy to follow on any device.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 border-t border-slate-200 pt-8">
            <div className="space-y-2.5">
              <div className="font-mono text-xs text-emerald-700 font-semibold">01. Auctioneer</div>
              <h3 className="text-lg font-semibold text-slate-900">Sign in &amp; create your room</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Log in with Google, email, or anonymously. Add your players, set the team cap and budget, spin the draw wheel, and save dated results to History.
              </p>
            </div>

            <div className="space-y-2.5">
              <div className="font-mono text-xs text-emerald-700 font-semibold">02. Team Owners</div>
              <h3 className="text-lg font-semibold text-slate-900">Join instantly with a code</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                No login required. Enter the room code or open the owner link, pick your team name, and bid live as your purse updates automatically.
              </p>
            </div>

            <div className="space-y-2.5">
              <div className="font-mono text-xs text-emerald-700 font-semibold">03. Spectators</div>
              <h3 className="text-lg font-semibold text-slate-900">Watch every bid live</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Share the spectator link or room code with fans and players. Anyone can watch the active player, countdown gauge, and winning squads read-only.
              </p>
            </div>
          </div>
        </section>

        {/* About Us Section */}
        <section id="about" className="bg-white border-t border-slate-200">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20 space-y-12">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
              <div className="lg:col-span-5 space-y-3">
                <p className="text-xs font-semibold text-emerald-700">About Us</p>
                <h2 className="font-display font-bold text-4xl sm:text-5xl text-slate-900 leading-[1.02] tracking-tight text-balance">
                  Everything a Live Player Auction Needs, Without the Friction
                </h2>
              </div>

              <div className="lg:col-span-7 space-y-4 text-sm sm:text-base text-slate-600 leading-relaxed">
                <p>
                  Squad X is a real-time, multi-sport player auction platform built for tournaments, local clubs, college leagues, corporate championships, and community drafts. Whether you are drafting rosters for cricket, football, hockey, badminton, kabaddi, or any team sport, Squad X turns a chaotic spreadsheet or chat-group draft into a structured, live auction room that everyone can follow at the same instant.
                </p>
                <p>
                  Instead of forcing every participant through slow sign-up walls or clunky manual tracking, Squad X separates every role cleanly: only the auctioneer signs in to create and save the event, while team owners and spectators step straight into the live floor with a single room code or link. Every bid, countdown reset, sold gavel, and remaining purse stays synchronized across phones, tablets, and laptops in real time.
                </p>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-10 space-y-6">
              <h3 className="text-lg font-semibold text-slate-900">
                Why Choose Squad X
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-10 gap-y-8">
                <div className="space-y-1.5">
                  <div className="font-mono text-xs text-emerald-700 font-semibold">01. Zero-Login Joining</div>
                  <h4 className="text-base font-semibold text-slate-900">Instant access for owners &amp; fans</h4>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    While traditional auction setups make everyone create accounts and verify passwords before bidding starts, Squad X lets owners and spectators join in seconds with just a room code or share link.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="font-mono text-xs text-emerald-700 font-semibold">02. Auctioneer-First Fairness</div>
                  <h4 className="text-base font-semibold text-slate-900">Spin wheel stays on the host desk</h4>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    The player draw wheel, pause controls, undo bid, and gavel actions stay strictly on the auctioneer&apos;s screen so team owners stay focused on bidding strategy with no clutter or accidental triggers.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="font-mono text-xs text-emerald-700 font-semibold">03. Fair 1–2–3 Countdown</div>
                  <h4 className="text-base font-semibold text-slate-900">Server-synced timer that resets on bids</h4>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Manual bidding often suffers from missed calls and time disputes. Every new bid automatically resets the live countdown back to zero across every connected device at once.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="font-mono text-xs text-emerald-700 font-semibold">04. Smart Team Protection</div>
                  <h4 className="text-base font-semibold text-slate-900">Auto-registration with team limits</h4>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Set your maximum team count and starting budget once. Owners choose their own unique team name automatically, claimed teams are locked to their active session, and duplicate names are blocked.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="font-mono text-xs text-emerald-700 font-semibold">05. Built for Any Sport or Budget</div>
                  <h4 className="text-base font-semibold text-slate-900">World currencies or custom credits</h4>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Run auctions in real currencies or invent your own points system, customize bid increments and squad caps, bulk-paste player rosters, and manage remaining purses automatically.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="font-mono text-xs text-emerald-700 font-semibold">06. Dated Cloud History</div>
                  <h4 className="text-base font-semibold text-slate-900">Permanent, shareable results</h4>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Every auctioneer gets a private cloud History tab storing dated snapshots of completed auctions with clean read-only results and one-click CSV exports whenever you need to revisit a draft.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-[#D9D7D4] px-4 sm:px-6 lg:px-8 py-8">
        <div className="max-w-[1280px] mx-auto flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
            <span className="font-display font-bold text-lg text-slate-900">Squad X</span>
            <div className="flex flex-wrap items-center justify-center gap-5">
              <a href="#sports" className="hover:text-slate-900 transition-colors">
                Sports
              </a>
              <a href="#how-it-works" className="hover:text-slate-900 transition-colors">
                How It Works
              </a>
              <a href="#about" className="hover:text-slate-900 transition-colors">
                About Us
              </a>
              <a
                href="https://portfolio-navy-chi-383nn8ane7.vercel.app"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-emerald-700 transition-colors"
              >
                About the Developer
              </a>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 text-center text-xs text-slate-500">
            Developed by{' '}
            <a
              href="https://portfolio-navy-chi-383nn8ane7.vercel.app"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-slate-800 hover:text-emerald-700 transition-colors"
            >
              Yash Mishra
            </a>
          </div>
        </div>
      </footer>

      {/* Room Code Modal for Frictionless Owner / Spectator Entry */}
      {joinRole && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="hero-join-title"
        >
          <form
            onSubmit={handleSubmitRoomCode}
            className="bg-white border border-slate-200 rounded-xl max-w-sm w-full p-6 space-y-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="hero-join-title" className="text-lg font-bold text-slate-900">
                  {joinRole === 'owner' ? 'Join as Team Owner' : 'Join as Spectator'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {joinRole === 'owner'
                    ? 'No login needed. Enter the private Owner code shared by your auctioneer.'
                    : 'No login needed. Enter the Spectator code to watch live (view only).'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setJoinRole(null)}
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1.5">
                {joinRole === 'owner' ? 'Owner Room Code' : 'Spectator Room Code'}
              </span>
              <input
                type="text"
                value={roomCodeInput}
                onChange={(e) => {
                  setRoomCodeInput(e.target.value.toUpperCase());
                  setCodeError('');
                }}
                placeholder="e.g. A7K9P2"
                maxLength={10}
                autoFocus
                className="w-full h-12 px-4 text-center font-mono text-xl font-bold tracking-[0.2em] uppercase rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
              />
            </label>

            {codeError && <p className="text-xs text-red-600">{codeError}</p>}

            <button
              type="submit"
              className={`w-full h-11 rounded-lg text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-2 ${
                joinRole === 'owner'
                  ? 'bg-emerald-700 hover:bg-emerald-800'
                  : 'bg-slate-900 hover:bg-slate-800'
              }`}
            >
              {joinRole === 'owner' ? 'Enter Bidding Room' : 'Watch Live Room'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
