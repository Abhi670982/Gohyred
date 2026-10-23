'use client';

import { useState, useEffect } from 'react';
import { useSignIn, useUser } from '@clerk/nextjs';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Eye, EyeOff, ArrowRight, Lock, Mail, CheckCircle2, AlertCircle, ShieldCheck, Clock, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { mapSignInError } from '@/lib/auth-errors';
import { validateEmailInput, validatePasswordInput } from '@/lib/auth-validation';
import TurnstileChallenge from '@/components/security/turnstile-challenge';
import {
  getAuthSecurityConfig,
  requestSignInPermit,
  reportSignInFailure,
  requestEmailDispatchPermit,
  reportAuthEvent,
} from '@/lib/security/client-gates';
import { GohyredLogo } from '@/components/ui/gohyred-logo';
import { AuthIllustration } from '@/components/auth-illustration';

const GoogleIcon = () => (
  <svg className="w-5 h-5 mr-2" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" fill="#FBBC05" />
    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" fill="#EA4335" />
  </svg>
);

export default function CustomSignInPage() {
  const { signIn, fetchStatus } = useSignIn();
  const { isLoaded: isUserLoaded, isSignedIn } = useUser();
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectUrl = searchParams.get('redirect_url') || '/dashboard';

  const [dynamicRedirect, setDynamicRedirect] = useState(redirectUrl);

  useEffect(() => {
    const explicitRedirect = searchParams.get('redirect_url');
    if (!explicitRedirect) {
      const guestSearchStr = sessionStorage.getItem('guestSearch');
      if (guestSearchStr) {
        try {
          const { role, location } = JSON.parse(guestSearchStr);
          setDynamicRedirect(`/jobs?q=${encodeURIComponent(role || '')}&location=${encodeURIComponent(location || '')}`);
        } catch { }
      }
    }
  }, [searchParams]);

  const [show, setShow] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isPasswordFocused, setIsPasswordFocused] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Required Field Validation Errors
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');

  // Brute-force throttling state.
  //
  // SECURITY: this used to be a `localStorage` counter + lockout timer, which is
  // not a control at all — clearing site data (or any other browser) produced a
  // fresh budget, and the client decided whether to call Clerk. The budget is
  // now owned by the server (`/api/security/auth-throttle`, Redis-backed, keyed
  // on the TRUSTED client IP and the canonical email). This component only asks,
  // then obeys.
  const [isThrottled, setIsThrottled] = useState(false);
  const [throttleRetryAfter, setThrottleRetryAfter] = useState(0);
  const [captchaRequired, setCaptchaRequired] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaSiteKey, setCaptchaSiteKey] = useState<string | null>(null);
  const isLockedOut = isThrottled;

  // Verification step state (for needs_client_trust / needs_second_factor)
  const [verificationStep, setVerificationStep] = useState(false);
  const [verificationCode, setVerificationCode] = useState('');
  const [verificationMethod, setVerificationMethod] = useState<'email' | 'phone' | 'totp'>('email');

  // Live Password Requirements evaluation
  const reqMinLen = password.length >= 8;
  const reqUpper = /[A-Z]/.test(password);
  const reqLower = /[a-z]/.test(password);
  const reqNum = /[0-9]/.test(password);
  const reqSpecial = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password);
  const isPasswordValid = reqMinLen && reqUpper && reqLower && reqNum && reqSpecial;

  // Load the Remember Me preference and the server-side challenge configuration.
  //
  // NOTE: no lockout is restored from local storage any more. A throttle that
  // the client can erase is not a throttle, so the only state kept here is a
  // cosmetic preference.
  useEffect(() => {
    const savedRemember = localStorage.getItem('jf_remember_me');
    if (savedRemember === 'true') {
      setRememberMe(true);
    }
    void getAuthSecurityConfig().then((config) => {
      if (!config) return;
      setCaptchaSiteKey(config.siteKey ?? null);
      setCaptchaRequired(config.requiresCaptcha.login);
    });
  }, []);

  // Server-driven throttle countdown (display only — enforcement is server-side).
  useEffect(() => {
    if (!isThrottled || throttleRetryAfter <= 0) return;
    const interval = setInterval(() => {
      setThrottleRetryAfter((prev) => {
        if (prev <= 1) {
          setIsThrottled(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [isThrottled, throttleRetryAfter]);

  /**
   * Consult the server before the credential ever leaves the browser. Returns
   * true when Clerk may be called.
   */
  const ensureSignInPermit = async (targetEmail: string, token?: string): Promise<boolean> => {
    const verdict = await requestSignInPermit(targetEmail, token);

    if (verdict.unreachable) {
      setError('Unable to verify your request right now. Please try again in a moment.');
      return false;
    }
    if (verdict.requiresCaptcha && !token) {
      setCaptchaRequired(true);
      setError('Please complete the security verification to continue.');
      return false;
    }
    if (!verdict.allowed) {
      setIsThrottled(true);
      setThrottleRetryAfter(verdict.retryAfter ?? 60);
      setError('Too many sign-in attempts. Please wait a moment and try again.');
      return false;
    }
    setIsThrottled(false);
    setThrottleRetryAfter(0);
    setCaptchaRequired(false);
    // Turnstile tokens are single-use; the server burns them, so the browser
    // must not hold a spent one for a later attempt.
    setCaptchaToken('');
    return true;
  };

  // Handle a failed sign-in: report it so the server trail and risk counters
  // observe the failure. The lockout itself is the server's decision.
  const handleFailedAttempt = (targetEmail?: string) => {
    const target = (targetEmail ?? email).trim();
    if (target) void reportSignInFailure(target);
  };

  // Clear per-session state on success.
  const handleSuccessfulAuth = async () => {
    if (rememberMe) {
      localStorage.setItem('jf_remember_me', 'true');
    } else {
      localStorage.removeItem('jf_remember_me');
    }
    const target = email.trim();
    if (target) void reportAuthEvent('LOGIN_SUCCESS', target);
  };

  // Redirect if already signed in
  useEffect(() => {
    if (isUserLoaded && isSignedIn) {
      router.push(dynamicRedirect);
    }
  }, [isUserLoaded, isSignedIn, router, dynamicRedirect]);

  // Helper to finalize sign-in and navigate
  const finalizeAndNavigate = async () => {
    if (!signIn) return;
    await handleSuccessfulAuth();
    sessionStorage.setItem('auth_action', 'login');
    sessionStorage.setItem('auth_method', 'email');
    await signIn.finalize({
      navigate: ({ session, decorateUrl }) => {
        if (session?.currentTask) {
          const url = decorateUrl(`/sign-in/tasks/${session.currentTask.key}`);
          if (url.startsWith('http')) {
            window.location.href = url;
          } else {
            router.push(url);
          }
          return;
        }
        const url = decorateUrl(dynamicRedirect);
        if (url.startsWith('http')) {
          window.location.href = url;
        } else {
          router.push(url);
        }
      },
    });
  };

  // Handle post-authentication status
  const handlePostAuthStatus = async () => {
    if (!signIn) return;

    if (signIn.status === 'complete') {
      await finalizeAndNavigate();
      return;
    }

    // Email verification required or New device trust / MFA required
    if (signIn.status === 'needs_first_factor' || signIn.status === 'needs_client_trust' || signIn.status === 'needs_second_factor') {
      // Try to send an email verification code first
      try {
        if (signIn.status === 'needs_first_factor') {
          await signIn.emailCode.sendCode();
        } else {
          await signIn.mfa.sendEmailCode();
        }
        setVerificationMethod('email');
      } catch {
        // If email code isn't available, try phone
        try {
          if (signIn.status === 'needs_first_factor') {
            await signIn.phoneCode.sendCode();
          } else {
            await signIn.mfa.sendPhoneCode();
          }
          setVerificationMethod('phone');
        } catch {
          // Fallback to TOTP (authenticator app) — user enters code from app
          setVerificationMethod('totp');
        }
      }
      setVerificationStep(true);
      setLoading(false);
      return;
    }

    // Unexpected status
    setError(`Sign in requires additional steps (status: ${signIn.status}). Please try again.`);
    handleFailedAttempt();
    setLoading(false);
  };
  const handleGoogleSignIn = async () => {
    if (!signIn || isLockedOut) return;
    setLoading(true);
    setError('');

    try {
      sessionStorage.setItem('auth_action', 'login');
      sessionStorage.setItem('auth_method', 'google');
      const { error: ssoErr } = await signIn.sso({
        strategy: 'oauth_google',
        redirectUrl: dynamicRedirect,
        redirectCallbackUrl: '/sso-callback',
      });
      if (ssoErr) {
        setError(mapSignInError(ssoErr));
        setLoading(false);
      }
    } catch (err: any) {
      console.error('Google sign-in error:', err);
      setError(mapSignInError(err));
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signIn || isLockedOut) return;

    // Reset inline field errors
    setEmailError('');
    setPasswordError('');
    setError('');

    let hasValidationError = false;
    if (!email.trim()) {
      setEmailError('Email is required.');
      hasValidationError = true;
    } else if (!/\S+@\S+\.\S+/.test(email.trim())) {
      setEmailError('Please enter a valid email address.');
      hasValidationError = true;
    }

    if (!password || !isPasswordValid) {
      setPasswordError('Please complete the password requirements before continuing.');
      hasValidationError = true;
    }

    if (hasValidationError) {
      return;
    }

    const emailVal = validateEmailInput(email, true);
    if (!emailVal.isValid) {
      setError(emailVal.error || 'Email or password is incorrect.');
      return;
    }

    const passVal = validatePasswordInput(password, true);
    if (!passVal.isValid) {
      setError(passVal.error || 'Email or password is incorrect.');
      return;
    }

    setLoading(true);

    try {
      // Server-side budget check BEFORE the credential is submitted. A source
      // or account that has exhausted its budget never reaches Clerk.
      const permitted = await ensureSignInPermit(email.trim(), captchaToken || undefined);
      if (!permitted) {
        setLoading(false);
        return;
      }

      const { error: signInErr } = await signIn.password({
        identifier: email.trim(),
        password: password,
      });

      if (signInErr) {
        setError(mapSignInError(signInErr));
        handleFailedAttempt(email.trim());
        setLoading(false);
        return;
      }

      await handlePostAuthStatus();
    } catch (err: any) {
      console.error('Email sign-in error:', err);
      setError(mapSignInError(err));
      handleFailedAttempt(email.trim());
      setLoading(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signIn) return;

    setLoading(true);
    setError('');

    // Bound verification-code guessing server-side (the browser holds no
    // counter of its own any more).
    const codePermit = await requestEmailDispatchPermit('code_attempt', email.trim());
    if (!codePermit.allowed) {
      setError(
        codePermit.retryAfter
          ? `Too many verification attempts. Please wait ${codePermit.retryAfter}s and try again.`
          : codePermit.message
      );
      setLoading(false);
      return;
    }

    try {
      let verifyResult;
      if (verificationMethod === 'totp') {
        verifyResult = await signIn.mfa.verifyTOTP({ code: verificationCode });
      } else if (verificationMethod === 'phone') {
        verifyResult = signIn.status === 'needs_first_factor'
          ? await signIn.phoneCode.verifyCode({ code: verificationCode })
          : await signIn.mfa.verifyPhoneCode({ code: verificationCode });
      } else {
        verifyResult = signIn.status === 'needs_first_factor'
          ? await signIn.emailCode.verifyCode({ code: verificationCode })
          : await signIn.mfa.verifyEmailCode({ code: verificationCode });
      }

      if (verifyResult?.error) {
        setError(verifyResult.error.message || 'Invalid verification code.');
        setLoading(false);
        return;
      }

      if (signIn.status === 'complete') {
        await finalizeAndNavigate();
      } else {
        setError('Verification succeeded but sign-in is not yet complete. Please try again.');
        setLoading(false);
      }
    } catch (err: any) {
      console.error('Verification error:', err);
      setError(err.message || 'Verification failed.');
      setLoading(false);
    }
  };

  // Resend verification code
  const handleResendCode = async () => {
    if (!signIn) return;
    setError('');

    // Server-side resend budget: a client cooldown is trivially bypassed, so
    // the recipient/IP budget is enforced here instead.
    const permit = await requestEmailDispatchPermit('signin_code', email.trim());
    if (!permit.allowed) {
      setError(
        permit.retryAfter
          ? `A code was already sent. Please wait ${permit.retryAfter}s before requesting another.`
          : permit.message
      );
      return;
    }

    try {
      if (verificationMethod === 'phone') {
        if (signIn.status === 'needs_first_factor') {
          await signIn.phoneCode.sendCode();
        } else {
          await signIn.mfa.sendPhoneCode();
        }
      } else if (verificationMethod === 'email') {
        if (signIn.status === 'needs_first_factor') {
          await signIn.emailCode.sendCode();
        } else {
          await signIn.mfa.sendEmailCode();
        }
      }
    } catch {
      setError('Failed to resend verification code. Please try again.');
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-background lg:h-screen lg:overflow-hidden">
      {/* Left Panel */}
      <div className="hidden lg:flex flex-col justify-between p-6 xl:p-10 gradient-brand relative overflow-hidden h-full">
        <GohyredLogo href="/" variant="auth-desktop" size="lg" className="relative z-10" />

        <AuthIllustration />

        <p className="text-white/50 text-xs xl:text-sm relative z-10">© 2026 Gohyred Inc.</p>
      </div>

      {/* Right Panel */}
      <div className="flex flex-col items-center p-4 xl:p-8 bg-background h-full overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-[380px] xl:max-w-md my-auto"
        >
          <GohyredLogo href="/" variant="auth-mobile" size="md" className="lg:hidden mb-6" />

          {/* ── VERIFICATION CODE STEP ── */}
          {verificationStep ? (
            <>
              <div className="mb-5 xl:mb-6">
                <div className="flex items-center gap-2 mb-1.5">
                  <ShieldCheck className="w-5 h-5 xl:w-6 xl:h-6 text-primary" />
                  <h1 className="text-2xl xl:text-3xl font-bold font-sans">Verify your identity</h1>
                </div>
                <p className="text-xs xl:text-sm text-muted-foreground">
                  {verificationMethod === 'totp'
                    ? 'Enter the 6-digit code from your authenticator app.'
                    : `We sent a verification code to your ${verificationMethod === 'email' ? 'email address' : 'phone number'}. Enter it below to complete sign-in.`
                  }
                </p>
              </div>

              {error && (
                <div className="p-2.5 mb-4 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs xl:text-sm flex items-start gap-2 animate-shake">
                  <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleVerifyCode} className="space-y-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="verification-code" className="text-xs xl:text-sm">Verification Code</Label>
                  <Input
                    id="verification-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="Enter 6-digit code"
                    value={verificationCode}
                    onChange={(e) => setVerificationCode(e.target.value)}
                    className="rounded-xl h-10 xl:h-11 text-center text-base xl:text-lg tracking-[0.3em] font-mono border-border focus-visible:ring-primary focus-visible:border-primary"
                    required
                    maxLength={6}
                    disabled={loading}
                    autoFocus
                  />
                </div>

                <Button
                  type="submit"
                  className="w-full h-9.5 xl:h-10 rounded-xl gradient-brand text-white border-0 font-semibold text-xs xl:text-sm hover:opacity-90 shadow-md hover:shadow-lg transition-all"
                  disabled={loading || !verificationCode || verificationCode.length < 6}
                >
                  {loading ? (
                    <div className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                  ) : (
                    <>
                      Verify & Sign In
                      <ArrowRight className="w-3.5 h-3.5 xl:w-4 xl:h-4 ml-2" />
                    </>
                  )}
                </Button>
              </form>

              {verificationMethod !== 'totp' && (
                <p className="text-center text-xs xl:text-sm text-muted-foreground mt-3">
                  Didn&apos;t receive a code?{' '}
                  <button
                    type="button"
                    onClick={handleResendCode}
                    className="text-primary font-semibold hover:underline"
                  >
                    Resend code
                  </button>
                </p>
              )}

              <p className="text-center text-xs xl:text-sm text-muted-foreground mt-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setVerificationStep(false);
                    setVerificationCode('');
                    setError('');
                    signIn?.reset();
                  }}
                  className="text-primary font-semibold hover:underline"
                >
                  ← Back to sign in
                </button>
              </p>
            </>
          ) : (
            /* ── MAIN SIGN-IN FORM ── */
            <>
              <div className="mb-5 xl:mb-6">
                <h1 className="text-2xl xl:text-3xl font-bold mb-1 xl:mb-1.5 font-sans">Welcome back</h1>
                <p className="text-xs xl:text-sm text-muted-foreground">Sign in to your account to continue</p>
              </div>

              {/* ── SERVER-SIDE THROTTLE NOTIFICATION ── */}
              {isThrottled ? (
                <div className="p-3.5 mb-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-foreground space-y-2 animate-fade-in">
                  <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-bold text-xs xl:text-sm">
                    <ShieldAlert className="w-4.5 h-4.5 flex-shrink-0" />
                    <h2>Too Many Login Attempts</h2>
                  </div>
                  <p className="text-[11px] xl:text-xs text-muted-foreground leading-relaxed">
                    We noticed several unsuccessful sign-in attempts. For your account&apos;s security, further attempts are temporarily paused. Please verify your credentials and try again shortly.
                  </p>
                  <div className="flex items-center justify-between pt-1.5 border-t border-amber-500/20 text-[11px] xl:text-xs">
                    <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold">
                      <Clock className="w-3.5 h-3.5 animate-spin" />
                      Sign-in Temporarily Paused
                    </span>
                    {throttleRetryAfter > 0 && (
                      <span className="font-mono font-bold text-amber-600 dark:text-amber-400 bg-amber-500/15 px-2 py-0.5 rounded-full">
                        {throttleRetryAfter}s remaining
                      </span>
                    )}
                  </div>
                </div>
              ) : error ? (
                <div className="p-2.5 mb-4 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs xl:text-sm flex items-start gap-2 animate-shake">
                  <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  <span>{error}</span>
                </div>
              ) : null}

              {/* Social login */}
              <Button
                type="button"
                variant="outline"
                className="w-full h-9.5 xl:h-10 rounded-xl mb-3 font-medium text-xs xl:text-sm transition-all duration-200 border-border hover:bg-accent cursor-pointer"
                onClick={handleGoogleSignIn}
                disabled={loading || fetchStatus === 'fetching' || !signIn || isLockedOut}
              >
                <GoogleIcon />
                Continue with Google
              </Button>

              <div className="flex items-center gap-3 my-3 xl:my-4">
                <div className="h-px flex-1 bg-border/60" />
                <span className="text-[10px] xl:text-xs text-muted-foreground uppercase font-semibold">Or email</span>
                <div className="h-px flex-1 bg-border/60" />
              </div>

              {/* Form */}
              <form onSubmit={handleSubmit} noValidate className="space-y-3 xl:space-y-3.5">
                <div className="space-y-1">
                  <Label htmlFor="email" className="text-xs xl:text-sm">Email address</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input
                      id="email"
                      type="email"
                      placeholder="you@example.com"
                      maxLength={254}
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (emailError) setEmailError('');
                      }}
                      className={`pl-9 rounded-xl h-9.5 xl:h-10 text-xs xl:text-sm border-border focus-visible:ring-primary focus-visible:border-primary ${emailError ? 'border-destructive focus-visible:ring-destructive' : ''
                        }`}
                      disabled={loading || isLockedOut}
                    />
                  </div>
                  {emailError && (
                    <p className="text-[11px] xl:text-xs text-destructive flex items-center gap-1 mt-0.5 font-medium">
                      <AlertCircle className="w-3 h-3 flex-shrink-0" />
                      {emailError}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label htmlFor="password" className="text-xs xl:text-sm">Password</Label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input
                      id="password"
                      type={show ? 'text' : 'password'}
                      placeholder="••••••••"
                      maxLength={128}
                      value={password}
                      onFocus={() => setIsPasswordFocused(true)}
                      onBlur={() => setIsPasswordFocused(false)}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (passwordError) setPasswordError('');
                      }}
                      className={`pl-9 pr-9 rounded-xl h-9.5 xl:h-10 text-xs xl:text-sm border-border focus-visible:ring-primary focus-visible:border-primary ${passwordError ? 'border-destructive focus-visible:ring-destructive' : ''
                        }`}
                      disabled={loading || isLockedOut}
                    />
                    <button
                      type="button"
                      onClick={() => setShow(!show)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                      disabled={loading || isLockedOut}
                    >
                      {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {passwordError && (
                    <p className="text-[11px] xl:text-xs text-destructive flex items-center gap-1 mt-0.5 font-medium">
                      <AlertCircle className="w-3 h-3 flex-shrink-0" />
                      {passwordError}
                    </p>
                  )}

                  {/* ── LIVE PASSWORD REQUIREMENTS CHECKER ── */}
                  {(isPasswordFocused || password.length > 0) && (
                    <motion.div
                      initial={{ opacity: 0, height: 0, marginTop: 0 }}
                      animate={{ opacity: 1, height: 'auto', marginTop: 4 }}
                      exit={{ opacity: 0, height: 0, marginTop: 0 }}
                      className="p-1.5 px-2.5 rounded-lg bg-accent/40 border border-border/50 text-[10px] xl:text-[11px] overflow-hidden"
                    >
                      <p className="font-semibold text-muted-foreground mb-0.5 text-[10px]">Password requirements:</p>
                      <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
                        {[
                          { label: 'Min 8 characters', met: reqMinLen },
                          { label: 'One uppercase', met: reqUpper },
                          { label: 'One lowercase', met: reqLower },
                          { label: 'One number', met: reqNum },
                          { label: 'One special char', met: reqSpecial },
                        ].map((req, idx) => (
                          <div key={idx} className={`flex items-center gap-1 transition-colors ${req.met ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-muted-foreground'}`}>
                            {req.met ? (
                              <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                            ) : (
                              <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/40 ml-0.5 mr-1 flex-shrink-0" />
                            )}
                            <span className="truncate">{req.label}</span>
                          </div>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-0.5">
                  <div className="flex items-center gap-2.5">
                    <Checkbox
                      id="rememberMe"
                      checked={rememberMe}
                      onCheckedChange={(checked) => setRememberMe(!!checked)}
                      disabled={loading || isLockedOut}
                    />
                    <Label htmlFor="rememberMe" className="text-sm text-muted-foreground hover:text-foreground cursor-pointer select-none font-medium transition-colors">
                      Remember Me
                    </Label>
                  </div>
                  <Link href="/auth/forgot-password" className="text-sm text-primary hover:underline font-medium">
                    Forgot password?
                  </Link>
                </div>

                {/* ── SERVER-VERIFIED HUMAN CHALLENGE ── */}
                {captchaRequired && (
                  <TurnstileChallenge
                    siteKey={captchaSiteKey}
                    action="login"
                    onToken={setCaptchaToken}
                    onError={setError}
                  />
                )}

                <Button
                  type="submit"
                  className="w-full h-9.5 xl:h-10 rounded-xl gradient-brand text-white border-0 font-semibold text-xs xl:text-sm hover:opacity-90 shadow-md hover:shadow-lg transition-all mt-1"
                  disabled={loading || fetchStatus === 'fetching' || !signIn || isLockedOut || (captchaRequired && !captchaToken)}
                >
                  {loading ? (
                    <div className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                  ) : (
                    <>
                      Sign In
                      <ArrowRight className="w-3.5 h-3.5 xl:w-4 xl:h-4 ml-2" />
                    </>
                  )}
                </Button>
              </form>

              <p className="text-center text-xs xl:text-sm text-muted-foreground mt-4 xl:mt-5">
                Don&apos;t have an account?{' '}
                <Link href="/sign-up" className="text-primary font-semibold hover:underline">Create one free</Link>
              </p>
            </>
          )}
        </motion.div>
      </div>
    </div>
  );
}


