'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/**
 * Says so, before anyone uploads, when no active partner shop can price a part (the catalog has no
 * materials). Renders nothing while loading, on an error, and as soon as one shop is live.
 */
export function QuoteStatus() {
    const { data } = useQuery({ queryKey: ['catalog'], queryFn: api.catalog, staleTime: 5 * 60_000 });
    if (!data || data.materials.length > 0) return null;
    return (
        <p className="mt-3 rounded-xl bg-[#fbeecb] px-4 py-3 text-sm leading-relaxed text-ink" data-testid="quotes-closed" role="status">
            <strong className="font-semibold">Instant prices are not open yet.</strong> No partner shop is taking orders right now. You can still upload a DXF to see your part in 3D, and price it once a shop is live.
        </p>
    );
}
