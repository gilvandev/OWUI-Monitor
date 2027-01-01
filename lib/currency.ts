import { CurrencySettings, DEFAULT_CURRENCY } from '@/lib/currency-config'

let current: CurrencySettings = DEFAULT_CURRENCY

/** Set by CurrencyProvider; read by formatMoney() and the editors. */
export function setCurrentCurrency(settings: CurrencySettings) {
    current = settings
}

export function getCurrentCurrency(): CurrencySettings {
    return current
}

/** Stored US dollars -> amount in the display currency. */
export function toDisplay(usd: number): number {
    return usd * current.rate
}

/** Amount typed in the display currency -> US dollars to store. */
export function fromDisplay(value: number): number {
    return Math.round((value / current.rate) * 1e6) / 1e6
}
