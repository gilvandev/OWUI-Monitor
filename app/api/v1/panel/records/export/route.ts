import { ensureSchema, query } from '@/lib/db/client'
import { NextResponse } from 'next/server'
import { verifyApiToken } from '@/lib/auth'

function csvField(value: unknown): string {
    let text = String(value ?? '')
    // Prevents spreadsheet formula injection from user-controlled names.
    if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) {
        text = `'${text}`
    }
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export async function GET(req: Request) {
    const authError = await verifyApiToken(req)
    if (authError) {
        return authError
    }

    try {
        await ensureSchema()
        const records = await query(`
      SELECT 
        nickname,
        use_time,
        model_name,
        input_tokens,
        output_tokens,
        image_count,
        image_cost,
        cost,
        balance_after
      FROM user_usage_records
      ORDER BY use_time DESC
    `)

        const csvHeaders = [
            'User',
            'Time',
            'Model',
            'Input tokens',
            'Output tokens',
            'Images',
            'Image cost',
            'Cost',
            'Balance',
        ]
        const rows = records.rows.map((record) => [
            record.nickname,
            new Date(record.use_time).toISOString(),
            record.model_name,
            record.input_tokens,
            record.output_tokens,
            record.image_count ?? 0,
            Number(record.image_cost ?? 0).toFixed(4),
            Number(record.cost).toFixed(4),
            Number(record.balance_after).toFixed(4),
        ])

        const csvContent =
            '\uFEFF' +
            [csvHeaders, ...rows]
                .map((row) => row.map(csvField).join(','))
                .join('\n')

        const responseHeaders = new Headers()
        responseHeaders.set('Content-Type', 'text/csv; charset=utf-8')
        responseHeaders.set(
            'Content-Disposition',
            'attachment; filename=usage_records.csv'
        )

        return new Response(csvContent, {
            headers: responseHeaders,
        })
    } catch (error) {
        console.error('Fail to export records:', error)
        return NextResponse.json(
            { error: 'Fail to export records' },
            { status: 500 }
        )
    }
}
