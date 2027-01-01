import { NextResponse } from 'next/server'
import { verifyApiToken } from '@/lib/auth'
import { ensureSchema } from '@/lib/db/client'
import { getCurrencySettings, saveCurrencySettings } from '@/lib/db/settings'
import { parseCurrencySettings } from '@/lib/currency-config'
import { PublicError, errorResponse } from '@/lib/utils/api-error'

export async function GET(req: Request) {
    const authError = await verifyApiToken(req)
    if (authError) {
        return authError
    }

    try {
        await ensureSchema()
        const currency = await getCurrencySettings()
        return NextResponse.json({ success: true, currency })
    } catch (error) {
        return errorResponse('Fail to read currency', error)
    }
}

export async function PUT(req: Request) {
    const authError = await verifyApiToken(req)
    if (authError) {
        return authError
    }

    try {
        const parsed = parseCurrencySettings(await req.json())
        if (!parsed.ok) {
            throw new PublicError(parsed.error)
        }
        await ensureSchema()
        const currency = await saveCurrencySettings(parsed.value)
        return NextResponse.json({ success: true, currency })
    } catch (error) {
        return errorResponse('Fail to save currency', error)
    }
}
