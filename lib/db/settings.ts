import { query } from './client'
import {
    CurrencySettings,
    DEFAULT_CURRENCY,
    parseCurrencySettings,
} from '@/lib/currency-config'

const CURRENCY_KEY = 'currency'
const CACHE_MS = 10_000

let cached: { value: CurrencySettings; expires: number } | null = null

/** CURRENCY / EXCHANGE_RATE env vars, used until a value is saved. */
function envDefault(): CurrencySettings {
    if (!process.env.CURRENCY) return DEFAULT_CURRENCY
    const parsed = parseCurrencySettings({
        code: process.env.CURRENCY,
        rate: process.env.EXCHANGE_RATE ?? 1,
    })
    if (!parsed.ok) {
        console.error('Ignoring CURRENCY/EXCHANGE_RATE:', parsed.error)
        return DEFAULT_CURRENCY
    }
    return parsed.value
}

/** Never throws: billing must not fail because of a display setting. */
export async function getCurrencySettings(): Promise<CurrencySettings> {
    if (cached && cached.expires > Date.now()) return cached.value

    let value = envDefault()
    try {
        const result = await query(
            'SELECT value FROM settings WHERE key = $1',
            [CURRENCY_KEY]
        )
        if (result.rows[0]) {
            const parsed = parseCurrencySettings(
                JSON.parse(result.rows[0].value)
            )
            if (parsed.ok) value = parsed.value
        }
    } catch (error) {
        console.error('Failed to read currency settings:', error)
        return value
    }

    cached = { value, expires: Date.now() + CACHE_MS }
    return value
}

export function invalidateSettingsCache() {
    cached = null
}

export async function saveCurrencySettings(
    settings: CurrencySettings
): Promise<CurrencySettings> {
    await query(
        `INSERT INTO settings (key, value, updated_at)
       VALUES ($1, $2, CURRENT_TIMESTAMP)
       ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
        [CURRENCY_KEY, JSON.stringify(settings)]
    )
    cached = null
    return settings
}
