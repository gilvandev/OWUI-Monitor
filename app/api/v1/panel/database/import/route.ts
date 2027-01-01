import { ensureSchema, withTransaction } from '@/lib/db/client'
import { NextResponse } from 'next/server'
import { verifyApiToken } from '@/lib/auth'

export async function POST(req: Request) {
    const authError = verifyApiToken(req)
    if (authError) {
        return authError
    }

    try {
        const data = await req.json()

        if (!data.version || !data.data) {
            throw new Error('Invalid import data format')
        }

        await ensureSchema()

        await withTransaction(async (tx) => {
            await tx(
                'TRUNCATE TABLE image_charges, user_usage_records, model_prices, users CASCADE'
            )

            for (const user of data.data.users || []) {
                await tx(
                    `INSERT INTO users (id, email, name, role, balance, deleted, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, CURRENT_TIMESTAMP))`,
                    [
                        user.id,
                        user.email ?? '',
                        user.name ?? '',
                        user.role ?? 'user',
                        user.balance ?? 0,
                        user.deleted ?? false,
                        user.created_at ?? null,
                    ]
                )
            }

            for (const price of data.data.model_prices || []) {
                await tx(
                    `INSERT INTO model_prices (id, name, base_model_id, input_price, output_price, per_msg_price)
             VALUES ($1, $2, $3, $4, $5, $6)`,
                    [
                        price.id,
                        price.name ?? price.id,
                        price.base_model_id ?? null,
                        price.input_price,
                        price.output_price,
                        price.per_msg_price ?? -1,
                    ]
                )
            }

            for (const record of data.data.user_usage_records || []) {
                await tx(
                    `INSERT INTO user_usage_records (
              user_id, nickname, use_time, model_name, 
              input_tokens, output_tokens, cost, balance_after,
              image_count, image_cost
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
                    [
                        record.user_id,
                        record.nickname,
                        record.use_time,
                        record.model_name,
                        record.input_tokens,
                        record.output_tokens,
                        record.cost,
                        record.balance_after,
                        record.image_count ?? 0,
                        record.image_cost ?? 0,
                    ]
                )
            }

            for (const charge of data.data.image_charges || []) {
                await tx(
                    `INSERT INTO image_charges (image_key, user_id, created_at)
             VALUES ($1, $2, COALESCE($3, CURRENT_TIMESTAMP))
             ON CONFLICT (image_key) DO NOTHING`,
                    [
                        charge.image_key,
                        charge.user_id,
                        charge.created_at ?? null,
                    ]
                )
            }
        })

        return NextResponse.json({
            success: true,
            message: 'Data import successful',
        })
    } catch (error) {
        console.error('Fail to import database:', error)
        return NextResponse.json(
            {
                success: false,
                error:
                    error instanceof Error
                        ? error.message
                        : 'Fail to import database',
            },
            { status: 500 }
        )
    }
}
