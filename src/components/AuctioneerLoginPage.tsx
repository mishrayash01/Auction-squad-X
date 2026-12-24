import { useState } from 'react';
import { ArrowLeft, Mail, UserRound } from 'lucide-react';
import { useAuth } from '../contexts/FirebaseContext';

interface AuctioneerLoginPageProps {
  onSuccess: () => void;
  onBackHome: () => void;
}

export function AuctioneerLoginPage({ onSuccess, onBackHome }: AuctioneerLoginPageProps) {
  const {
    signingIn,
    authError,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    signInAsGuest,
    clearAuthError,
  } = useAuth();

  const [emailMode, setEmailMode] = useState<'signin' | 'signup'>('signin');
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [localError, setLocalError] = useState('');

  const handleGoogle = async () => {
    setLocalError('');
    const u = await signInWithGoogle();
    if (u) onSuccess();
  };

  const handleAnonymous = async () => {
    setLocalError('');
    const u = await signInAsGuest();
    if (u) onSuccess();
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    clearAuthError();

    const trimmedEmail = emailInput.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setLocalError('Enter a valid email address.');
      return;
    }
    if (passwordInput.length < 6) {
      setLocalError('Password must be at least 6 characters.');
      return;
    }

    const u =
      emailMode === 'signup'
        ? await signUpWithEmail(trimmedEmail, passwordInput, nameInput.trim())
        : await signInWithEmail(trimmedEmail, passwordInput);
    if (u) onSuccess();
  };

  const activeError = localError || authError;

  return (
    <div className="min-h-screen bg-[#D9D7D4] flex flex-col">
      <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBackHome}
          className="font-display font-bold text-2xl tracking-tight text-slate-900 cursor-pointer whitespace-nowrap"
        >
          Squad X
        </button>

        <button
          type="button"
          onClick={onBackHome}
          className="text-xs font-semibold text-slate-600 hover:text-slate-900 transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Home
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="space-y-1.5 border-b border-slate-100 pb-5">
            <p className="text-xs font-semibold text-emerald-700">Auctioneer Access</p>
            <h1 className="font-display font-bold text-4xl text-slate-900 leading-tight">
              Sign in to Host
            </h1>
            <p className="text-sm text-slate-600">
              Only auctioneers need to sign in to create rooms and keep dated auction history. Owners and spectators never need an account.
            </p>
          </div>

          {/* Google + Anonymous Quick Methods */}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleGoogle}
              disabled={signingIn}
              className="w-full h-11 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-900 text-sm font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-2.5"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
              </svg>
              {signingIn ? 'Signing in...' : 'Continue with Google'}
            </button>

            <button
              type="button"
              onClick={handleAnonymous}
              disabled={signingIn}
              className="w-full h-11 px-4 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-60 text-slate-800 text-sm font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <UserRound className="w-4 h-4 text-slate-600 shrink-0" />
              Continue Anonymously
            </button>
          </div>

          <div className="relative flex items-center gap-3 text-xs text-slate-400">
            <span className="h-px flex-1 bg-slate-200" />
            <span>or use email</span>
            <span className="h-px flex-1 bg-slate-200" />
          </div>

          {/* Email & Password Form */}
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setEmailMode('signin');
                  setLocalError('');
                  clearAuthError();
                }}
                className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  emailMode === 'signin'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setEmailMode('signup');
                  setLocalError('');
                  clearAuthError();
                }}
                className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  emailMode === 'signup'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Create Account
              </button>
            </div>

            <form onSubmit={handleEmailSubmit} className="space-y-3">
              {emailMode === 'signup' && (
                <label className="block">
                  <span className="text-xs font-medium text-slate-600 block mb-1">
                    Name (optional)
                  </span>
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="Auctioneer name"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
                  />
                </label>
              )}

              <label className="block">
                <span className="text-xs font-medium text-slate-600 block mb-1">
                  Email Address
                </span>
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => {
                    setEmailInput(e.target.value);
                    setLocalError('');
                  }}
                  placeholder="you@example.com"
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-600 block mb-1">
                  Password
                </span>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={passwordInput}
                  onChange={(e) => {
                    setPasswordInput(e.target.value);
                    setLocalError('');
                  }}
                  placeholder="Minimum 6 characters"
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
                />
              </label>

              {activeError && (
                <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2 leading-relaxed">
                  {activeError}
                </p>
              )}

              <button
                type="submit"
                disabled={signingIn}
                className="w-full h-11 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <Mail className="w-4 h-4" />
                {signingIn
                  ? 'Please wait...'
                  : emailMode === 'signup'
                    ? 'Create Account & Host'
                    : 'Sign In with Email'}
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
