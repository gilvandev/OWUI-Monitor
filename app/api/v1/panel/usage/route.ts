import { NextResponse } from 'next/server'
import { ensureSchema, query } from '@/lib/db/client'
import { verifyApiToken } from '@/lib/auth'

function validTime(value: string | null): string | null {
    return value && !isNaN(Date.parse(value)) ? value : null
}

export async function GET(request: Request) {
    const authError = await verifyApiToken(request)
    if (authError) {
        return authError
    }

    try {
        await ensureSchema()
        const { searchParams } = new URL(request.url)
        const startTime = validTime(searchParams.get('startTime'))
        const endTime = validTime(searchParams.get('endTime'))

        const timeFilter =
            startTime && endTime
                ? `WHERE use_time >= $1 AND use_time <= $2`
                : ''

        const params = startTime && endTime ? [startTime, endTime] : []

        const [modelResult, userResult, timeRangeResult, statsResult] =
            await Promise.all([
                query(
                    `
        SELECT 
          model_name,
          COUNT(*) as total_count,
          COALESCE(SUM(cost), 0) as total_cost
        FROM user_usage_records
        ${timeFilter}
        GROUP BY model_name
        ORDER BY total_cost DESC
      `,
                    params
                ),
                query(
                    `
        SELECT 
          r.user_id,
          COALESCE(MAX(u.name), (ARRAY_AGG(r.nickname ORDER BY r.use_time DESC))[1]) as nickname,
          COUNT(*) as total_count,
          COALESCE(SUM(r.cost), 0) as total_cost
        FROM user_usage_records r
        LEFT JOIN users u ON u.id = r.user_id
        ${timeFilter.replace(/use_time/g, 'r.use_time')}
        GROUP BY r.user_id
        ORDER BY total_cost DESC
      `,
                    params
                ),
                query(`
        SELECT 
          MIN(use_time) as min_time,
          MAX(use_time) as max_time
        FROM user_usage_records
      `),
                query(
                    `
        SELECT 
          COALESCE(SUM(input_tokens + output_tokens), 0) as total_tokens,
          COUNT(*) as total_calls,
          COALESCE(SUM(image_count), 0) as total_images
        FROM user_usage_records
        ${timeFilter}
      `,
                    params
                ),
            ])

        const formattedData = {
            models: modelResult.rows.map((row) => ({
                model_name: row.model_name,
                total_count: parseInt(row.total_count),
                total_cost: parseFloat(row.total_cost),
            })),
            users: userResult.rows.map((row) => ({
                user_id: row.user_id,
                nickname: row.nickname,
                total_count: parseInt(row.total_count),
                total_cost: parseFloat(row.total_cost),
            })),
            timeRange: {
                minTime: timeRangeResult.rows[0].min_time,
                maxTime: timeRangeResult.rows[0].max_time,
            },
            stats: {
                totalTokens: parseInt(statsResult.rows[0].total_tokens),
                totalCalls: parseInt(statsResult.rows[0].total_calls),
                totalImages: parseInt(statsResult.rows[0].total_images),
            },
        }

        return NextResponse.json(formattedData)
    } catch (error) {
        console.error('Fail to fetch usage records:', error)
        if (error instanceof Error) {
            console.error('[DB Query Error]', error)
        }
        return NextResponse.json(
            { error: 'Fail to fetch usage records' },
            { status: 500 }
        )
    }
}
