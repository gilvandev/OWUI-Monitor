'use client'

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { useCurrency } from '@/components/CurrencyProvider'
import {
    BASE_CURRENCY,
    CURRENCIES,
    MAX_EXCHANGE_RATE,
} from '@/lib/currency-config'
import { currencySymbol, formatNumber } from '@/lib/format'

interface Props {
    open: boolean
    onClose: () => void
}

const inputClass =
    'w-full rounded-lg border border-border/60 bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50'

export default function CurrencySettingsDialog({ open, onClose }: Props) {
    const { t, i18n } = useTranslation('common')
    const { currency, saveCurrency } = useCurrency()
    const [code, setCode] = useState(currency.code)
    const [rate, setRate] = useState(String(currency.rate))
    const [saving, setSaving] = useState(false)

    const isBase = code === BASE_CURRENCY
    const rateValue = isBase ? 1 : Number(rate.replace(',', '.'))
    const rateValid =
        Number.isFinite(rateValue) &&
        rateValue > 0 &&
        rateValue <= MAX_EXCHANGE_RATE
    const options: string[] = CURRENCIES.includes(
        currency.code as (typeof CURRENCIES)[number]
    )
        ? [...CURRENCIES]
        : [currency.code, ...CURRENCIES]

    const currencyName = (value: string) => {
        try {
            return (
                new Intl.DisplayNames([i18n.language], {
                    type: 'currency',
                }).of(value) ?? value
            )
        } catch {
            return value
        }
    }

    const handleSave = async () => {
        if (!rateValid) {
            toast.error(t('currency.invalidRate', { max: MAX_EXCHANGE_RATE }))
            return
        }
        setSaving(true)
        try {
            await saveCurrency({ code, rate: rateValue })
            toast.success(t('currency.saved'))
            onClose()
        } catch (error) {
            console.error('Failed to save currency:', error)
            toast.error(t('currency.saveError'))
        } finally {
            setSaving(false)
        }
    }

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-lg">
                <DialogHeader>
                    <DialogTitle>{t('currency.title')}</DialogTitle>
                    <DialogDescription>
                        {t('currency.description')}
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
                    <div className="space-y-2">
                        <label
                            htmlFor="currency-code"
                            className="text-sm font-medium"
                        >
                            {t('currency.currency')}
                        </label>
                        <select
                            id="currency-code"
                            value={code}
                            onChange={(e) => {
                                setCode(e.target.value)
                                if (e.target.value === BASE_CURRENCY) {
                                    setRate('1')
                                }
                            }}
                            className={inputClass}
                        >
                            {options.map((value) => (
                                <option key={value} value={value}>
                                    {value} ({currencySymbol(value)}) –{' '}
                                    {currencyName(value)}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="space-y-2">
                        <label
                            htmlFor="currency-rate"
                            className="text-sm font-medium"
                        >
                            {t('currency.rate', { code })}
                        </label>
                        <div className="flex items-center gap-2">
                            <span className="text-sm text-muted-foreground whitespace-nowrap">
                                1 {BASE_CURRENCY} =
                            </span>
                            <input
                                id="currency-rate"
                                inputMode="decimal"
                                value={isBase ? '1' : rate}
                                disabled={isBase}
                                onChange={(e) => setRate(e.target.value)}
                                onKeyDown={(e) =>
                                    e.key === 'Enter' && handleSave()
                                }
                                className={inputClass}
                            />
                            <span className="text-sm text-muted-foreground">
                                {code}
                            </span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                            {isBase
                                ? t('currency.baseHint')
                                : rateValid
                                  ? t('currency.example', {
                                        usd: formatNumber(10, 2),
                                        value: formatNumber(10 * rateValue, 2),
                                        code,
                                    })
                                  : t('currency.invalidRate', {
                                        max: MAX_EXCHANGE_RATE,
                                    })}
                        </p>
                    </div>

                    <p className="text-xs text-muted-foreground rounded-lg bg-muted/50 p-3">
                        {t('currency.storageNote')}
                    </p>
                </div>

                <DialogFooter className="gap-2">
                    <Button variant="outline" onClick={onClose}>
                        {t('common.cancel')}
                    </Button>
                    <Button
                        onClick={handleSave}
                        disabled={saving || !rateValid}
                    >
                        {saving && (
                            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        )}
                        {t('common.save')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
