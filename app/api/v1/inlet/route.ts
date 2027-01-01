import { NextResponse } from 'next/server'
import { getOrCreateUser } from '@/lib/db/users'
import { ensureSchema, query } from '@/lib/db/client'
import { getModelInletCost } from '@/lib/utils/cost-config'
import { errorResponse } from '@/lib/utils/api-error'
import { getCurrencySettings } from '@/lib/db/settings'

export async function POST(req: Request) {
    try {
        const data = await req.json()
        if (typeof data?.user?.id !== 'string' || !data.user.id.trim()) {
            return NextResponse.json(
                {
                    success: false,
                    error: 'Missing user',
                    error_type: 'BAD_REQUEST',
                },
                { status: 400 }
            )
        }

        await ensureSchema()
        const user = await getOrCreateUser(data.user)
        const modelId = data.body?.model

        if (user.deleted) {
            return NextResponse.json({
                success: true,
                balance: -1,
                message: 'Request successful',
            })
        }

        const inletCost = getModelInletCost(modelId)
        const currency = await getCurrencySettings()

        if (inletCost > 0) {
            const userResult = await query(
                `UPDATE users 
         SET balance = LEAST(
           balance - CAST($1 AS DECIMAL(16,6)),
           999999.9999
         )
         WHERE id = $2 AND NOT deleted
         RETURNING balance`,
                [inletCost, user.id]
            )

            if (userResult.rows.length === 0) {
                throw new Error('Failed to update user balance')
            }

            return NextResponse.json({
                success: true,
                balance: Number(userResult.rows[0].balance),
                inlet_cost: inletCost,
                currency,
                message: 'Request successful',
            })
        }

        return NextResponse.json({
            success: true,
            balance: Number(user.balance),
            currency,
            message: 'Request successful',
        })
    } catch (error) {
        return errorResponse('Inlet error', error, 'Error dealing with request')
    }
}
