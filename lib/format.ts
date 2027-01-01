import i18next from 'i18next'

import { findLanguage } from '@/lib/languages'
import { getCurrentCurrency, toDisplay } from '@/lib/currency'

function locale(): string {
    return findLanguage(i18next.language).html
}

/** Number in the current UI language, with a fixed number of decimals. */
export function formatNumber(value: unknown, decimals = 0): string {
    const num = Number(value)
    return (Number.isFinite(num) ? num : 0).toLocaleString(locale(), {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    })
}

/**
 * Stored US dollars converted to the configured display currency and
 * formatted in the current UI language (R$ 5,5000 / US$ 1.0000).
 */
export function formatMoney(value: unknown, decimals = 4): string {
    const num = Number(value)
    const amount = toDisplay(Number.isFinite(num) ? num : 0)
    try {
        return amount.toLocaleString(locale(), {
            style: 'currency',
            currency: getCurrentCurrency().code,
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
        })
    } catch {
        return `${getCurrentCurrency().code} ${formatNumber(amount, decimals)}`
    }
}

/** Symbol of the display currency in the current UI language (R$, US$, €). */
export function currencySymbol(code = getCurrentCurrency().code): string {
    try {
        return (
            new Intl.NumberFormat(locale(), {
                style: 'currency',
                currency: code,
            })
                .formatToParts(0)
                .find((part) => part.type === 'currency')?.value ?? code
        )
    } catch {
        return code
    }
}

/** Compact form for large counts: 1,2 mil / 3,4 mi (pt-BR), 1.2K / 3.4M (en). */
export function formatCompact(value: unknown): string {
    const num = Number(value)
    return (Number.isFinite(num) ? num : 0).toLocaleString(locale(), {
        notation: 'compact',
        maximumFractionDigits: 1,
    })
}

/** Date and time in the current UI language (DD/MM/YYYY HH:mm:ss in pt-BR). */
export function formatDateTime(value: string | number | Date): string {
    const date = new Date(value)
    if (isNaN(date.getTime())) return '-'
    return date.toLocaleString(locale(), {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    })
}

export function formatDate(value: string | number | Date): string {
    const date = new Date(value)
    if (isNaN(date.getTime())) return '-'
    return date.toLocaleDateString(locale(), {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    })
}
