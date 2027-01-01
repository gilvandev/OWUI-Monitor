import { NextRequest, NextResponse } from 'next/server'
import {
    ensureSchema,
    parseImagePrice,
    updateModelPrice,
} from '@/lib/db/client'
import { verifyApiToken } from '@/lib/auth'

const MAX_UPDATES = 1000
const MAX_PRICE = 9999

interface PriceUpdate {
    id: string
    input_price: number
    output_price: number
    per_msg_price: number
    /** undefined = keep, null = use COST_PER_IMAGE */
    image_price?: number | null
}

function isValidPrice(price: number, allowNegative = false): boolean {
    return (
        Number.isFinite(price) &&
        price <= MAX_PRICE &&
        (allowNegative ? price >= -MAX_PRICE : price >= 0)
    )
}

function parseUpdate(raw: unknown): PriceUpdate | null {
    if (!raw || typeof raw !== 'object') return null
    const item = raw as Record<string, unknown>
    if (typeof item.id !== 'string' || !item.id) return null

    const update: PriceUpdate = {
        id: item.id,
        input_price: Number(item.input_price),
        output_price: Number(item.output_price),
        per_msg_price: Number(item.per_msg_price ?? -1),
    }
    if (
        !isValidPrice(update.input_price) ||
        !isValidPrice(update.output_price) ||
        !isValidPrice(update.per_msg_price, true)
    ) {
        return null
    }

    if ('image_price' in item) {
        const image = parseImagePrice(item.image_price)
        if (!image.ok) return null
        update.image_price = image.value
    }
    return update
}

export async function POST(request: NextRequest) {
    const authError = await verifyApiToken(request)
    if (authError) {
        return authError
    }

    try {
        const data = await request.json()
        const updates = Array.isArray(data) ? data : data?.updates
        if (!Array.isArray(updates) || updates.length > MAX_UPDATES) {
            return NextResponse.json(
                {
                    success: false,
                    error: `Expected an array of at most ${MAX_UPDATES} updates`,
                },
                { status: 400 }
            )
        }

        await ensureSchema()

        const results = []
        for (const raw of updates) {
            const update = parseUpdate(raw)
            if (!update) {
                results.push({
                    id:
                        raw && typeof raw === 'object' && 'id' in raw
                            ? String((raw as { id: unknown }).id)
                            : null,
                    success: false,
                    error: 'Invalid price values',
                })
                continue
            }
            try {
                const result = await updateModelPrice(
                    update.id,
                    update.input_price,
                    update.output_price,
                    update.per_msg_price,
                    update.image_price
                )
                results.push({
                    id: update.id,
                    success: !!result,
                    data: result,
                    ...(result ? {} : { error: 'Model not found' }),
                })
            } catch (error) {
                console.error('Fail to update price of', update.id, error)
                results.push({
                    id: update.id,
                    success: false,
                    error: 'Database error',
                })
            }
        }

        const successCount = results.filter((r) => r.success).length

        return NextResponse.json({
            success: true,
            message: `Successfully updated prices of ${successCount} models`,
            results,
        })
    } catch (error) {
        console.error('Batch update failed:', error)
        return NextResponse.json(
            { success: false, error: 'Batch update failed' },
            { status: 500 }
        )
    }
}
