import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db/client'
import { ensureUserTableExists, toLikePattern } from '@/lib/db/users'
import { verifyApiToken } from '@/lib/auth'

const SORTABLE_FIELDS = ['balance', 'name', 'email', 'role', 'created_at']

export async function GET(req: NextRequest) {
    const authError = await verifyApiToken(req)
    if (authError) {
        return authError
    }

    try {
        await ensureUserTableExists()

        const { searchParams } = new URL(req.url)
        const page = Math.max(1, parseInt(searchParams.get('page') || '1') || 1)
        const pageSize = Math.min(
            200,
            Math.max(1, parseInt(searchParams.get('pageSize') || '20') || 20)
        )
        const sortField = searchParams.get('sortField')
        const sortOrder = searchParams.get('sortOrder')
        const search = (searchParams.get('search') || '').trim()
        const deleted = searchParams.get('deleted') === 'true'

        const params: unknown[] = [deleted]
        const conditions = ['COALESCE(deleted, FALSE) = $1']

        // Every word must appear in the name or e-mail, in any order, so
        // "Surname, Givenname" also finds "Givenname Surname".
        const terms = search
            .replace(/[*%,;]+/g, ' ')
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 10)
        for (const term of terms) {
            params.push(toLikePattern(term))
            const p = `$${params.length}`
            conditions.push(
                `(LOWER(name) LIKE ${p} ESCAPE '\\' OR LOWER(email) LIKE ${p} ESCAPE '\\' OR LOWER(id) LIKE ${p} ESCAPE '\\')`
            )
        }

        const whereClause = `WHERE ${conditions.join(' AND ')}`

        const countResult = await query(
            `SELECT COUNT(*) FROM users ${whereClause}`,
            params
        )
        const total = parseInt(countResult.rows[0].count)

        const orderClause =
            sortField && SORTABLE_FIELDS.includes(sortField)
                ? `ORDER BY ${sortField} ${sortOrder === 'descend' ? 'DESC' : 'ASC'}`
                : 'ORDER BY created_at DESC'

        const result = await query(
            `SELECT id, email, name, role, balance, deleted, created_at 
       FROM users 
       ${whereClause} 
       ${orderClause}
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            [...params, pageSize, (page - 1) * pageSize]
        )

        return NextResponse.json({
            users: result.rows,
            total,
            page,
            pageSize,
        })
    } catch (error) {
        console.error('Failed to fetch users:', error)
        return NextResponse.json(
            { error: 'Failed to fetch users' },
            { status: 500 }
        )
    }
}
