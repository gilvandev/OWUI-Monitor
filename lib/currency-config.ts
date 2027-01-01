/**
 * Display currency shared by the server and the browser. Every amount in the
 * database is in US dollars; `rate` is how many units of `code` one dollar
 * buys, and only changes how amounts are shown and typed.
 */
export interface CurrencySettings {
    code: string
    rate: number
}

export const BASE_CURRENCY = 'USD'
export const MAX_EXCHANGE_RATE = 1_000_000

export const CURRENCIES = [
    'USD',
    'BRL',
    'EUR',
    'GBP',
    'CNY',
    'JPY',
    'ARS',
    'MXN',
    'CLP',
    'COP',
    'PEN',
    'UYU',
    'CAD',
    'AUD',
    'CHF',
    'INR',
] as const

export const DEFAULT_CURRENCY: CurrencySettings = {
    code: BASE_CURRENCY,
    rate: 1,
}

function isCurrencyCode(code: string): boolean {
    if (!/^[A-Z]{3}$/.test(code)) return false
    const supported = (
        Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
    ).supportedValuesOf
    return supported ? supported('currency').includes(code) : true
}

export function parseCurrencySettings(
    raw: unknown
): { ok: true; value: CurrencySettings } | { ok: false; error: string } {
    if (!raw || typeof raw !== 'object') {
        return { ok: false, error: 'Expected { code, rate }' }
    }
    const item = raw as Record<string, unknown>
    const code = typeof item.code === 'string' ? item.code.toUpperCase() : ''
    if (!isCurrencyCode(code)) {
        return { ok: false, error: 'Invalid ISO 4217 currency code' }
    }
    const rate = code === BASE_CURRENCY ? 1 : Number(item.rate)
    if (!Number.isFinite(rate) || rate <= 0 || rate > MAX_EXCHANGE_RATE) {
        return {
            ok: false,
            error: `Exchange rate must be greater than 0 and at most ${MAX_EXCHANGE_RATE}`,
        }
    }
    return { ok: true, value: { code, rate } }
}
