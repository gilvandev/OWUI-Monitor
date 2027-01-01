import i18next from 'i18next'

import { findLanguage } from '@/lib/languages'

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

/** Currency symbol from the translations plus the localized number. */
export function formatMoney(value: unknown, decimals = 4): string {
    return `${i18next.t('common:common.currency')}${formatNumber(value, decimals)}`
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
