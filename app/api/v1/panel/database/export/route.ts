import { ensureSchema, query } from '@/lib/db/client'
import { NextResponse } from 'next/server'
import { verifyApiToken } from '@/lib/auth'

export async function GET(req: Request) {
    const authError = await verifyApiToken(req)
    if (authError) {
        return authError
    }

    try {
        await ensureSchema()
        const users = await query('SELECT * FROM users ORDER BY id')
        const imageCharges = await query(
            'SELECT * FROM image_charges ORDER BY created_at'
        )
        const modelPrices = await query(
            'SELECT * FROM model_prices ORDER BY id'
        )
        const records = await query(
            'SELECT * FROM user_usage_records ORDER BY id'
        )
        const settings = await query(
            'SELECT key, value FROM settings ORDER BY key'
        )

        const exportData = {
            version: '1.0',
            timestamp: new Date().toISOString(),
            data: {
                users: users.rows,
                model_prices: modelPrices.rows,
                image_charges: imageCharges.rows,
                user_usage_records: records.rows,
                settings: settings.rows,
            },
        }

        const headers = new Headers()
        headers.set('Content-Type', 'application/json')
        headers.set(
            'Content-Disposition',
            `attachment; filename=owui_monitor_backup_${
                new Date().toISOString().split('T')[0]
            }.json`
        )

        return new Response(JSON.stringify(exportData, null, 2), {
            headers,
        })
    } catch (error) {
        console.error('Fail to export database:', error)
        return NextResponse.json(
            { error: 'Fail to export database' },
            { status: 500 }
        )
    }
}
