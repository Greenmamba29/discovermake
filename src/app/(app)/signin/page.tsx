import type { Metadata } from 'next'
import { SignInScreen } from '@/components/account/sign-in-screen'
import { safeNextPath } from '@/server/auth/cookies'

export const metadata: Metadata = { title: 'Sign in', robots: { index: false } }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null

/**
 * /signin?next=/path&mode=create — email code, passkey, Google / Apple (ADR-0009).
 * `passkey=1` (onboarding's "Save your build with a passkey") offers to add one right after the code.
 */
export default async function SignInPage({ searchParams }: Props) {
    const sp = await searchParams
    return <SignInScreen next={safeNextPath(one(sp.next))} mode={one(sp.mode) === 'create' ? 'create' : 'signin'} offerPasskey={one(sp.passkey) === '1'} error={one(sp.error)} />
}
