'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, getApiErrorMessage } from '@/lib/api';
import { getHomeRouteForRole } from '@/lib/hooks/use-auth';
import { extractZodFieldErrors, loginSchema } from '@/lib/validations';
import type { User } from '@/types';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { FieldError, FieldLabel, fieldErrorClass } from '@/components/ui/field-label';
import { AlertCircle, ArrowLeft, PawPrint } from 'lucide-react';

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const initialEmail = searchParams.get('email') || '';

  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loginMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post<{ user: User; token: string }>('/auth/login', {
        email,
        password,
      });
      return res.data;
    },
    onSuccess: (data) => {
      queryClient.clear();
      queryClient.setQueryData(['auth-me'], data.user);
      router.push(getHomeRouteForRole(data.user.role));
    },
    onError: (err) => {
      setErrorMessage(getApiErrorMessage(err, 'Invalid email or password'));
    },
  });

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setFieldErrors({});
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setFieldErrors(extractZodFieldErrors(parsed.error));
      return;
    }
    loginMutation.mutate();
  };

  return (
    <div className="min-h-[100dvh] w-full max-w-[100vw] overflow-x-hidden flex flex-col items-center justify-center py-3 px-4 bg-slate-50">
      <div className="w-full max-w-[24rem] space-y-2.5">
        <Link
          href="/"
          className="text-xs font-semibold text-slate-500 hover:text-emerald-600 inline-flex items-center gap-1 min-h-[36px]"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Home
        </Link>

        <Card className="w-full">
          <CardHeader className="text-center space-y-1 pb-3 pt-4">
            <div className="text-xl font-bold text-emerald-600 flex items-center justify-center gap-2">
              <PawPrint className="h-5 w-5 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>Petta</span>
            </div>
            <CardTitle className="text-lg">Sign in to your account</CardTitle>
            <p className="text-xs text-slate-500">
              Sign in required to view pet health records and appointments
            </p>
          </CardHeader>
          <CardContent className="space-y-3 pb-4">
            {errorMessage && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <form onSubmit={handleLogin} noValidate className="space-y-2.5">
              <div className="space-y-1">
                <FieldLabel required htmlFor="email">
                  Email
                </FieldLabel>
                <Input
                  id="email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={`h-11 sm:h-10 ${fieldErrorClass(Boolean(fieldErrors.email))}`}
                />
                <FieldError message={fieldErrors.email} />
              </div>
              <div className="space-y-1">
                <FieldLabel required htmlFor="password">
                  Password
                </FieldLabel>
                <PasswordInput
                  id="password"
                  placeholder="••••••••"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`h-11 sm:h-10 ${fieldErrorClass(Boolean(fieldErrors.password))}`}
                />
                <FieldError message={fieldErrors.password} />
              </div>
              <Button type="submit" className="w-full h-11 sm:h-10 transition-colors duration-200" disabled={loginMutation.isPending}>
                {loginMutation.isPending ? 'Signing In...' : 'Sign In'}
              </Button>
            </form>

            <div className="text-center text-xs text-slate-500">
              Don&apos;t have an account?{' '}
              <Link href="/register" className="font-semibold text-emerald-700 hover:underline">
                Register
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-xs text-slate-500">
          Loading sign in...
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
