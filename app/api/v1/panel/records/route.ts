import { ensureSchema, query } from '@/lib/db/client'
import { NextResponse } from 'next/server'
import { verifyApiToken } from '@/lib/auth'

function validTime(value: string | null): string | null {
    return value && !isNaN(Date.parse(value)) ? value : null
}

export async function GET(req: Request) {
    const authError = await verifyApiToken(req)
    if (authError) {
        return authError
    }

    try {
        await ensureSchema()
        const { searchParams } = new URL(req.url)
        const page = Math.max(1, parseInt(searchParams.get('page') || '1') || 1)
        const pageSize = Math.min(
            200,
            Math.max(1, parseInt(searchParams.get('pageSize') || '10') || 10)
        )
        const sortField = searchParams.get('sortField')
        const sortOrder = searchParams.get('sortOrder')
        const list = (name: string) =>
            (searchParams.get(name) || '')
                .split(',')
                .map((v) => v.trim())
                .filter(Boolean)
                .slice(0, 200)
        const userIds = list('userIds')
        const users = list('users')
        const models = list('models')
        const startDate = validTime(searchParams.get('startDate'))
        const endDate = validTime(searchParams.get('endDate'))

        const conditions = []
        const params = []
        let paramIndex = 1

        // userIds is the reliable filter; users (display names) is kept for
        // old clients and scripts, but two people can share a name.
        if (userIds.length > 0) {
            conditions.push(`user_id = ANY($${paramIndex})`)
            params.push(userIds)
            paramIndex++
        } else if (users.length > 0) {
            conditions.push(`nickname = ANY($${paramIndex})`)
            params.push(users)
            paramIndex++
        }

        if (models.length > 0) {
            conditions.push(`model_name = ANY($${paramIndex})`)
            params.push(models)
            paramIndex++
        }

        if (startDate && endDate) {
            conditions.push(
                `use_time >= $${paramIndex} AND use_time <= $${paramIndex + 1}`
            )
            params.push(startDate)
            params.push(endDate)
            paramIndex += 2
        }

        const whereClause =
            conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

        const sortColumns: Record<string, string> = {
            use_time: 'use_time',
            cost: 'cost',
            balance_after: 'balance_after',
            input_tokens: 'input_tokens',
            tokens: '(input_tokens + output_tokens)',
            image_count: 'image_count',
        }
        const sortColumn = sortField ? sortColumns[sortField] : undefined
        const orderClause = sortColumn
            ? `ORDER BY ${sortColumn} ${sortOrder === 'descend' ? 'DESC' : 'ASC'}`
            : 'ORDER BY use_time DESC'

        const countQuery = `
      SELECT COUNT(*) 
      FROM user_usage_records 
      ${whereClause}
    `
        const countResult = await query(countQuery, params)

        const offset = (page - 1) * pageSize
        const dataQuery = `
      SELECT 
        user_id,
        nickname,
        use_time,
        model_name,
        input_tokens,
        output_tokens,
        cost,
        balance_after,
        image_count,
        image_cost
      FROM user_usage_records 
      ${whereClause}
      ${orderClause}
      LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
    `

        const dataParams = [...params, pageSize, offset]
        const records = await query(dataQuery, dataParams)

        const total = parseInt(countResult.rows[0].count)

        return NextResponse.json({
            records: records.rows,
            total,
        })
    } catch (error) {
        console.error('Fail to fetch usage records:', error)
        return NextResponse.json(
            { error: 'Fail to fetch usage records' },
            { status: 500 }
        )
    }
}
