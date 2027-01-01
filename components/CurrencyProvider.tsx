'use client'

import {
    PropsWithChildren,
    createContext,
    useCallback,
    useContext,
    useEffect,
    useState,
} from 'react'
import { usePathname } from 'next/navigation'
import { CurrencySettings, DEFAULT_CURRENCY } from '@/lib/currency-config'
import { setCurrentCurrency } from '@/lib/currency'

interface CurrencyContextValue {
    currency: CurrencySettings
    saveCurrency: (settings: CurrencySettings) => Promise<CurrencySettings>
}

const CurrencyContext = createContext<CurrencyContextValue>({
    currency: DEFAULT_CURRENCY,
    saveCurrency: async (settings) => settings,
})

export function useCurrency() {
    return useContext(CurrencyContext)
}

function authHeaders(): HeadersInit {
    return { Authorization: `Bearer ${localStorage.getItem('access_token')}` }
}

/**
 * Loads the display currency once and remounts the app when it changes, so
 * every formatted amount and price editor picks up the new rate.
 */
export default function CurrencyProvider({ children }: PropsWithChildren) {
    const pathname = usePathname()
    const [currency, setCurrency] = useState<CurrencySettings | null>(null)

    useEffect(() => {
        if (pathname === '/token' || currency) return
        let cancelled = false
        fetch('/api/v1/config/currency', { headers: authHeaders() })
            .then((res) => (res.ok ? res.json() : null))
            .catch(() => null)
            .then((data) => {
                if (cancelled) return
                const value: CurrencySettings =
                    data?.currency ?? DEFAULT_CURRENCY
                setCurrentCurrency(value)
                setCurrency(value)
            })
        return () => {
            cancelled = true
        }
    }, [pathname, currency])

    const saveCurrency = useCallback(async (settings: CurrencySettings) => {
        const res = await fetch('/api/v1/config/currency', {
            method: 'PUT',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify(settings),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.currency) {
            throw new Error(data.error || `HTTP ${res.status}`)
        }
        setCurrentCurrency(data.currency)
        setCurrency(data.currency)
        return data.currency as CurrencySettings
    }, [])

    if (pathname === '/token') return <>{children}</>
    if (!currency) return null

    return (
        <CurrencyContext.Provider value={{ currency, saveCurrency }}>
            {children}
        </CurrencyContext.Provider>
    )
}

/** Remounts its children when the display currency or rate changes. */
export function CurrencyBoundary({ children }: PropsWithChildren) {
    const { currency } = useCurrency()
    return (
        <div key={`${currency.code}:${currency.rate}`} className="contents">
            {children}
        </div>
    )
}
