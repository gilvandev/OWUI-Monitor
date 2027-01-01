import { NextResponse } from 'next/server'
import { verifyApiToken } from '@/lib/auth'
import { ensureSchema, query } from '@/lib/db/client'
import { purgeUsers } from '@/lib/db/users'
import { PublicError, errorResponse } from '@/lib/utils/api-error'

const MAX_IDS = 1000
const ACTIONS = ['block', 'unblock', 'delete'] as const
type BulkAction = (typeof ACTIONS)[number]

/** Blocks, unblocks or permanently deletes several users at once. */
export async function POST(req: Request) {
    const authError = await verifyApiToken(req)
    if (authError) {
        return authError
    }

    try {
        const data = await req.json()
        const action = data?.action as BulkAction
        if (!ACTIONS.includes(action)) {
            throw new PublicError(
                `"action" must be one of ${ACTIONS.join(', ')}`
            )
        }
        const ids: string[] = Array.isArray(data?.ids)
            ? Array.from(
                  new Set(
                      data.ids.filter(
                          (id: unknown): id is string =>
                              typeof id === 'string' && id.length > 0
                      )
                  )
              )
            : []
        if (ids.length === 0 || ids.length > MAX_IDS) {
            throw new PublicError(
                `"ids" must be a list of 1 to ${MAX_IDS} user IDs`
            )
        }

        await ensureSchema()

        let affected: string[]
        if (action === 'delete') {
            affected = await purgeUsers(ids)
        } else {
            const result = await query(
                'UPDATE users SET deleted = $1 WHERE id = ANY($2) RETURNING id',
                [action === 'block', ids]
            )
            affected = result.rows.map((row: { id: string }) => row.id)
        }

        return NextResponse.json({
            success: true,
            action,
            count: affected.length,
            ids: affected,
        })
    } catch (error) {
        return errorResponse('Bulk user action failed', error)
    }
}
