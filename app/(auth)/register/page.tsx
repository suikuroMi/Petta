'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, getApiErrorMessage } from '@/lib/api';
import { getHomeRouteForRole } from '@/lib/hooks/use-auth';
import { extractZodFieldErrors, registerSchema } from '@/lib/validations';
import type { User } from '@/types';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { FieldError, FieldLabel, fieldErrorClass } from '@/components/ui/field-label';
import { AlertCircle, ArrowLeft, Info, PawPrint } from 'lucide-react';

export default function RegisterPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const registerMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post<{ user: User; token: string }>('/auth/register', {
        full_name: fullName,
        email,
        phone_number: phoneNumber || undefined,
        password,
        role: 'owner',
      });
      return res.data;
    },
    onSuccess: (data) => {
      queryClient.clear();
      queryClient.setQueryData(['auth-me'], data.user);
      router.push(getHomeRouteForRole(data.user.role));
    },
    onError: (err) => {
      setErrorMessage(getApiErrorMessage(err, 'Registration failed'));
    },
  });

  const handleRegister = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setFieldErrors({});
    const parsed = registerSchema.safeParse({
      full_name: fullName,
      email,
      phone_number: phoneNumber || undefined,
      password,
      role: 'owner',
    });
    if (!parsed.success) {
      setFieldErrors(extractZodFieldErrors(parsed.error));
      return;
    }
    registerMutation.mutate();
  };

  return (
    <div className="min-h-[100dvh] w-full max-w-[100vw] overflow-x-hidden flex flex-col items-center justify-center p-[clamp(1rem,3vw,1.5rem)] bg-slate-50">
      <div className="w-full max-w-[28rem] space-y-4">
        <Link
          href="/"
          className="text-xs font-semibold text-slate-500 hover:text-emerald-600 inline-flex items-center gap-1"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Home
        </Link>

        <Card className="w-full">
          <CardHeader className="text-center space-y-1">
            <div className="text-2xl font-bold text-emerald-600 mb-1 flex items-center justify-center gap-2">
              <PawPrint className="h-6 w-6 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>Petta</span>
            </div>
            <CardTitle className="text-xl">Create Pet Owner Account</CardTitle>
            <p className="text-xs text-slate-500">
              Register as a pet owner to manage pets, health ledgers, and appointments
            </p>
          </CardHeader>
          <CardContent>
            {errorMessage && (
              <div className="mb-4 p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <form onSubmit={handleRegister} noValidate className="space-y-3.5">
              <div className="space-y-1.5">
                <FieldLabel required htmlFor="fullName">
                  Full Name
                </FieldLabel>
                <Input
                  id="fullName"
                  placeholder="e.g. Camille Santos"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className={fieldErrorClass(Boolean(fieldErrors.full_name))}
                />
                <FieldError message={fieldErrors.full_name} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <FieldLabel required htmlFor="email">
                    Email
                  </FieldLabel>
                  <Input
                    id="email"
                    type="email"
                    placeholder="camille@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={fieldErrorClass(Boolean(fieldErrors.email))}
                  />
                  <FieldError message={fieldErrors.email} />
                </div>
                <div className="space-y-1.5">
                  <FieldLabel optional htmlFor="phone">
                    Phone Number
                  </FieldLabel>
                  <Input
                    id="phone"
                    placeholder="+63 917 555 0123"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    className={fieldErrorClass(Boolean(fieldErrors.phone_number))}
                  />
                  <FieldError message={fieldErrors.phone_number} />
                </div>
              </div>

              <div className="space-y-1.5">
                <FieldLabel required htmlFor="password">
                  Password (min 6 characters)
                </FieldLabel>
                <PasswordInput
                  id="password"
                  showStrength
                  autoComplete="new-password"
                  placeholder="Create a secure password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={fieldErrorClass(Boolean(fieldErrors.password))}
                />
                <FieldError message={fieldErrors.password} />
              </div>

              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-600 flex items-start gap-2">
                <Info className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  Clinic staff and veterinarian accounts are provisioned and clinic-assigned by a
                  System Administrator.
                </span>
              </div>

              <Button type="submit" className="w-full" disabled={registerMutation.isPending}>
                {registerMutation.isPending ? 'Creating Account...' : 'Create Account'}
              </Button>
            </form>

            <div className="mt-4 text-center text-xs text-slate-500">
              Already registered?{' '}
              <Link href="/login" className="font-semibold text-emerald-700 hover:underline">
                Sign In
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
