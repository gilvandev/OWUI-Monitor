'use client'

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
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
import { fromDisplay } from '@/lib/currency'
import { currencySymbol } from '@/lib/format'

/** Values in US dollars. undefined = keep, image_price null = use default. */
export interface BulkPriceChange {
    input_price?: number
    output_price?: number
    per_msg_price?: number
    image_price?: number | null
}

interface Props {
    open: boolean
    count: number
    onClose: () => void
    onApply: (change: BulkPriceChange) => Promise<void>
}

type Field = 'input_price' | 'output_price' | 'per_msg_price' | 'image_price'

const FIELDS: Field[] = [
    'input_price',
    'output_price',
    'per_msg_price',
    'image_price',
]

const LABELS: Record<Field, string> = {
    input_price: 'models.table.inputPrice',
    output_price: 'models.table.outputPrice',
    per_msg_price: 'models.table.perMsgPrice',
    image_price: 'models.table.imagePrice',
}

const EMPTY: Record<Field, string> = {
    input_price: '',
    output_price: '',
    per_msg_price: '',
    image_price: '',
}

const MAX_PRICE = 9999

export default function BulkPriceDialog({
    open,
    count,
    onClose,
    onApply,
}: Props) {
    const { t } = useTranslation('common')
    const [values, setValues] = useState(EMPTY)
    const [perMsgOff, setPerMsgOff] = useState(false)
    const [imageDefault, setImageDefault] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [saving, setSaving] = useState(false)

    const buildChange = (): BulkPriceChange | string => {
        const change: BulkPriceChange = {}
        for (const field of FIELDS) {
            if (field === 'per_msg_price' && perMsgOff) {
                change.per_msg_price = -1
                continue
            }
            if (field === 'image_price' && imageDefault) {
                change.image_price = null
                continue
            }
            const text = values[field].trim().replace(',', '.')
            if (!text) continue
            const num = Number(text)
            if (!Number.isFinite(num) || num < 0) {
                return t('models.table.nonePositiveNumber')
            }
            const stored = fromDisplay(num)
            if (stored > MAX_PRICE) {
                return t('models.bulk.tooHigh')
            }
            change[field] = stored
        }
        if (Object.keys(change).length === 0) {
            return t('models.bulk.nothingToChange')
        }
        return change
    }

    const handleApply = async () => {
        const change = buildChange()
        if (typeof change === 'string') {
            setError(change)
            return
        }
        setSaving(true)
        try {
            await onApply(change)
            onClose()
        } catch {
            // onApply reports the error itself.
        } finally {
            setSaving(false)
        }
    }

    const symbol = currencySymbol()

    return (
        <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
            <DialogContent className="w-[calc(100%-2rem)] max-w-lg rounded-lg">
                <DialogHeader>
                    <DialogTitle>
                        {t('models.bulk.title', { count })}
                    </DialogTitle>
                    <DialogDescription>
                        {t('models.bulk.description')}
                    </DialogDescription>
                </DialogHeader>

                <div className="grid gap-4 sm:grid-cols-2">
                    {FIELDS.map((field) => {
                        const disabled =
                            (field === 'per_msg_price' && perMsgOff) ||
                            (field === 'image_price' && imageDefault)
                        return (
                            <div key={field} className="space-y-1.5">
                                <label
                                    htmlFor={`bulk-${field}`}
                                    className="text-xs font-medium text-muted-foreground"
                                >
                                    {t(LABELS[field], { currency: symbol })}
                                </label>
                                <input
                                    id={`bulk-${field}`}
                                    inputMode="decimal"
                                    placeholder={t('models.bulk.keep')}
                                    value={disabled ? '' : values[field]}
                                    disabled={disabled}
                                    onChange={(e) => {
                                        setError(null)
                                        setValues((prev) => ({
                                            ...prev,
                                            [field]: e.target.value,
                                        }))
                                    }}
                                    className="w-full rounded-lg border border-border/60 bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50"
                                />
                                {field === 'per_msg_price' && (
                                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                                        <input
                                            type="checkbox"
                                            checked={perMsgOff}
                                            onChange={(e) => {
                                                setError(null)
                                                setPerMsgOff(e.target.checked)
                                            }}
                                        />
                                        {t('models.bulk.perMsgOff')}
                                    </label>
                                )}
                                {field === 'image_price' && (
                                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                                        <input
                                            type="checkbox"
                                            checked={imageDefault}
                                            onChange={(e) => {
                                                setError(null)
                                                setImageDefault(
                                                    e.target.checked
                                                )
                                            }}
                                        />
                                        {t('models.bulk.imageDefault')}
                                    </label>
                                )}
                            </div>
                        )
                    })}
                </div>

                {error && <p className="text-sm text-destructive">{error}</p>}

                <DialogFooter className="gap-2">
                    <Button variant="outline" onClick={onClose}>
                        {t('common.cancel')}
                    </Button>
                    <Button onClick={handleApply} disabled={saving}>
                        {saving && (
                            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        )}
                        {t('models.bulk.apply', { count })}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
