import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { GraduationCap, LogIn, Loader2, AlertCircle, Eye, EyeOff, ArrowLeft, CheckCircle2, Mail } from 'lucide-react';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { requestPasswordReset } from '@/lib/passwordSecurity';
import { loginFormSchema, passwordResetFormSchema } from '@/lib/schemas';
import { clearThemeColor } from '@/lib/themeColor';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const portalConfig = {
  admin: {
    label: 'Admin Portal',
    idLabel: 'Email Address',
    idPlaceholder: 'admin@school.com',
    idType: 'email',
  },
  staff: {
    label: 'Staff Portal',
    idLabel: 'Email Address',
    idPlaceholder: 'staff@school.com',
    idType: 'email',
  },
  student: {
    label: 'Student Portal',
    idLabel: 'Admission Number',
    idPlaceholder: 'ACHS/01/2025',
    idType: 'text',
  },
  parent: {
    label: 'Parent Portal',
    idLabel: 'Email Address',
    idPlaceholder: 'parent@email.com',
    idType: 'email',
  },
};

export default function PortalLogin({ portal }) {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [resetMode, setResetMode] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetStatus, setResetStatus] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetting, setResetting] = useState(false);

  const { login } = useSchoolAuth();
  const navigate = useNavigate();
  const config = portalConfig[portal];

  useEffect(() => {
    clearThemeColor();
    setResetMode(false);
    setError('');
    setResetError('');
    setResetStatus('');
  }, [portal]);

  const handleLogin = async (e) => {
    e.preventDefault();
    if (loading) return;
    const parsed = loginFormSchema.safeParse({ login_id: loginId, password });
    if (!parsed.success) {
      setError(`Please enter your ${config.idLabel.toLowerCase()} and password.`);
      return;
    }
    setError('');
    setLoading(true);
    try {
      const user = await login(parsed.data.login_id, parsed.data.password, portal);
      if (user.role === 'admin') navigate('/admin');
      else if (user.role === 'staff') navigate('/staff');
      else if (user.role === 'parent') navigate('/parent');
      else navigate('/student');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordReset = async (e) => {
    e.preventDefault();
    if (resetting) return;
    const parsed = passwordResetFormSchema.safeParse({ email: resetEmail });
    if (!parsed.success) {
      setResetError(parsed.error.issues[0]?.message || 'Enter a valid email address');
      return;
    }
    setResetError('');
    setResetStatus('');
    setResetting(true);
    try {
      const res = await requestPasswordReset(parsed.data.email, window.location.origin);
      setResetStatus(res?.message || 'If an account matches that email, a reset link has been sent.');
    } catch (err) {
      setResetError(err.message || 'Unable to send reset email right now.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-background flex flex-col">
      <nav className="h-14 sm:h-16 px-4 sm:px-6 flex items-center justify-between safe-area-top">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="flex items-center gap-2.5 group min-w-0"
        >
          <div className="w-9 h-9 shrink-0 rounded-xl bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground flex items-center justify-center">
            <GraduationCap className="w-5 h-5" strokeWidth={1.75} />
          </div>
          <span className="font-bold text-base sm:text-lg text-foreground tracking-tight truncate">PaxoraEdu</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/')}
          aria-label="Back to home"
          className="inline-flex items-center gap-1.5 h-10 px-3 rounded-full text-xs sm:text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="hidden sm:inline">Back to home</span>
        </button>
      </nav>

      <div className="flex-1 flex items-center justify-center px-4 sm:px-6 py-4 pb-10 safe-area-bottom">
        <div className="w-full max-w-sm min-w-0">
          <div className="text-center mb-6">
            <h1 className="text-2xl font-bold text-foreground tracking-tight">{config.label}</h1>
            <p className="text-sm text-muted-foreground mt-1">
              {resetMode ? 'Reset your account password' : 'Sign in to access your workspace'}
            </p>
          </div>

          <div className="rounded-3xl bg-card border border-border/90 p-5 sm:p-6 shadow-sm">
            {resetMode ? (
              <form onSubmit={handlePasswordReset} className="space-y-4">
                <div className="form-field">
                  <Label htmlFor="reset_email" className="form-label">Account Email Address</Label>
                  <Input
                    id="reset_email"
                    type="email"
                    placeholder="user@school.com"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    autoComplete="email"
                    className="h-11 rounded-xl"
                  />
                </div>

                {resetError && (
                  <div role="alert" className="flex items-start gap-2 p-3 rounded-xl bg-destructive/10 text-destructive text-sm">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{resetError}</span>
                  </div>
                )}

                {resetStatus && (
                  <div role="status" className="flex items-start gap-2 p-3 rounded-xl bg-emerald-500/10 text-emerald-700 text-sm">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{resetStatus}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={resetting}
                  className="w-full h-11 rounded-full bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50 transition-opacity"
                >
                  {resetting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                  <span>Send Reset Link</span>
                </button>

                <button
                  type="button"
                  onClick={() => { setResetMode(false); setResetError(''); setResetStatus(''); }}
                  className="w-full text-xs font-medium text-muted-foreground hover:text-foreground transition-colors pt-1"
                >
                  Back to Sign In
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-4">
                <div className="form-field">
                  <Label htmlFor="login_id" className="form-label">{config.idLabel}</Label>
                  <Input
                    id="login_id"
                    type={config.idType}
                    placeholder={config.idPlaceholder}
                    value={loginId}
                    onChange={(e) => setLoginId(e.target.value)}
                    autoComplete="username"
                    className="h-11 rounded-xl"
                  />
                </div>

                <div className="form-field">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password" className="form-label">Password</Label>
                    {config.idType === 'email' && (
                      <button
                        type="button"
                        data-compact="true"
                        onClick={() => { setResetMode(true); setResetEmail(loginId.includes('@') ? loginId : ''); }}
                        className="text-xs font-medium text-primary hover:underline py-1"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Enter your password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="current-password"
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
            )}
          </div>

          <p className="text-center text-xs text-muted-foreground mt-6">
            Need help? Contact your school administrator.
          </p>
        </div>
      </div>
    </div>
  );
}