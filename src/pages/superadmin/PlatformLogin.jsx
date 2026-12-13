import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Shield, LogIn, Loader2, AlertCircle, ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { usePlatformAuth } from '@/lib/platformAuth.jsx';
import { clearThemeColor } from '@/lib/themeColor';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { platformLoginFormSchema } from '@/lib/schemas';

export default function PlatformLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const { platformLogin } = usePlatformAuth();
  const navigate = useNavigate();

  useEffect(() => { clearThemeColor(); }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    if (loading) return;
    const parsed = platformLoginFormSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || 'Please enter your email address and password.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await platformLogin(email.trim(), password);
      navigate('/superadmin');
    } catch (err) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-background flex flex-col">
      <nav className="h-14 sm:h-16 px-4 sm:px-6 flex items-center justify-between safe-area-top">
        <Link to="/" className="flex items-center gap-2.5 group min-w-0">
          <div className="w-9 h-9 shrink-0 rounded-xl bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground flex items-center justify-center">
            <Shield className="w-5 h-5" strokeWidth={1.75} />
          </div>
          <span className="font-bold text-base sm:text-lg text-foreground tracking-tight truncate">PaxoraEdu</span>
        </Link>
        <Link
          to="/"
          aria-label="Back to home"
          className="inline-flex items-center gap-1.5 h-10 px-3 rounded-full text-xs sm:text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="hidden sm:inline">Back to home</span>
        </Link>
      </nav>

      <div className="flex-1 flex items-center justify-center px-4 sm:px-6 py-4 pb-10 safe-area-bottom">
        <div className="w-full max-w-sm min-w-0">
          <div className="text-center mb-6">
            <h1 className="text-2xl font-bold text-foreground tracking-tight">Platform Admin</h1>
            <p className="text-sm text-muted-foreground mt-1">Sign in to manage all schools on the platform</p>
          </div>

          <div className="rounded-3xl bg-card border border-border/90 p-5 sm:p-6 shadow-sm">
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="form-field">
                <Label htmlFor="platform-email" className="form-label">Email</Label>
                <Input
                  id="platform-email"
                  type="email"
                  placeholder="admin@platform.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoFocus
                  className="h-11 rounded-xl"
                />
              </div>
              <div className="form-field">
                <Label htmlFor="platform-password" className="form-label">Password</Label>
                <div className="relative">
                  <Input
                    id="platform-password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="h-11 rounded-xl pr-11"
                  />
                  <button
                    type="button"
                    data-compact="true"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground transition-colors"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div role="alert" className="flex items-start gap-2 p-3 rounded-xl bg-destructive/10 text-destructive text-sm">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-full bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50 transition-opacity mt-2"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
                <span>Sign In</span>
              </button>
            </form>
          </div>

          <p className="text-center text-xs text-muted-foreground mt-6">
            Authorized personnel only.
          </p>
        </div>
      </div>
    </div>
  );
}