// @vitest-environment jsdom
/** Sign-in screen: a new visitor who asked for a passkey gets one after confirming their email. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
    replace: vi.fn(),
    me: vi.fn(),
    emailStart: vi.fn(),
    emailVerify: vi.fn(),
    addPasskey: vi.fn(),
    signInWithPasskey: vi.fn(),
    supported: true,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: h.replace, refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('./account-api', () => ({
    accountApi: { me: h.me, emailStart: h.emailStart, emailVerify: h.emailVerify },
    useMe: () => ({ data: undefined }),
    useInvalidateAccount: () => async () => {},
}));
vi.mock('./passkey-client', async (original) => ({
    ...(await original<typeof import('./passkey-client')>()),
    addPasskey: h.addPasskey,
    signInWithPasskey: h.signInWithPasskey,
    passkeysSupported: () => h.supported,
}));

import { SignInScreen } from './sign-in-screen';

const cancelled = () => Object.assign(new Error('cancelled'), { name: 'NotAllowedError' });

async function confirmEmail(props: Partial<Parameters<typeof SignInScreen>[0]> = {}) {
    render(
        <QueryClientProvider client={new QueryClient()}>
            <SignInScreen next="/builds" mode="create" error={null} offerPasskey {...props} />
        </QueryClientProvider>,
    );
    fireEvent.change(screen.getByTestId('signin-email'), { target: { value: 'new@example.com' } });
    fireEvent.click(screen.getByTestId('signin-email-submit'));
    fireEvent.change(await screen.findByTestId('signin-code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByTestId('signin-code-submit'));
}

beforeEach(() => {
    h.supported = true;
    h.me.mockResolvedValue({ passkeys: [] });
    h.emailStart.mockResolvedValue({ challengeId: 'chl_1' });
    h.emailVerify.mockResolvedValue({});
});
afterEach(() => {
    cleanup();
    vi.resetAllMocks();
});

describe('SignInScreen with a passkey offer', () => {
    it('offers the passkey only after the email is confirmed, then continues', async () => {
        h.addPasskey.mockResolvedValue('pk_1');
        await confirmEmail();
        const add = await screen.findByTestId('signin-add-passkey');
        expect(h.emailVerify).toHaveBeenCalledWith('chl_1', '123456');
        expect(h.replace).not.toHaveBeenCalled();
        fireEvent.click(add);
        await waitFor(() => expect(h.replace).toHaveBeenCalledWith('/builds'));
        expect(h.addPasskey).toHaveBeenCalledTimes(1);
    });

    it('a cancelled passkey explains itself and "Not now" still continues', async () => {
        h.addPasskey.mockRejectedValue(cancelled());
        await confirmEmail();
        fireEvent.click(await screen.findByTestId('signin-add-passkey'));
        expect((await screen.findByTestId('signin-error')).textContent).toMatch(/your account is ready either way/i);
        expect(h.replace).not.toHaveBeenCalled();
        fireEvent.click(screen.getByTestId('signin-skip-passkey'));
        await waitFor(() => expect(h.replace).toHaveBeenCalledWith('/builds'));
    });

    it.each([
        ['the account already has a passkey', {}, () => h.me.mockResolvedValue({ passkeys: [{ id: 'pk_1' }] })],
        ['the browser has no passkeys', {}, () => void (h.supported = false)],
        ['the account check fails', {}, () => h.me.mockRejectedValue(new Error('offline'))],
        ['nobody asked for one', { offerPasskey: false }, () => {}],
    ])('goes straight on when %s', async (_name, props, arrange) => {
        arrange();
        await confirmEmail(props);
        await waitFor(() => expect(h.replace).toHaveBeenCalledWith('/builds'));
        expect(screen.queryByTestId('signin-add-passkey')).toBeNull();
    });

    it('a new visitor who tries an existing passkey first is pointed to email', async () => {
        h.signInWithPasskey.mockRejectedValue(cancelled());
        render(<SignInScreen next="/builds" mode="create" error={null} offerPasskey />);
        expect(screen.getByTestId('signin-passkey').textContent).toBe('I already have a passkey');
        fireEvent.click(screen.getByTestId('signin-passkey'));
        expect((await screen.findByTestId('signin-error')).textContent).toMatch(/continue with your email first/i);
    });
});
