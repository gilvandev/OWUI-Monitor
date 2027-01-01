import { ensureSchema, withTransaction } from '@/lib/db/client'
import { NextResponse } from 'next/server'
import { PublicError, errorResponse } from '@/lib/utils/api-error'
import { verifyApiToken } from '@/lib/auth'
import { invalidateSettingsCache } from '@/lib/db/settings'

export async function POST(req: Request) {
    const authError = await verifyApiToken(req)
    if (authError) {
        return authError
    }

    try {
        const data = await req.json()

        if (!data?.version || !data.data || typeof data.data !== 'object') {
            throw new PublicError('Invalid import data format')
        }
        for (const key of [
            'users',
            'model_prices',
            'user_usage_records',
            'image_charges',
            'settings',
        ]) {
            const rows = data.data[key]
            if (rows !== undefined && !Array.isArray(rows)) {
                throw new PublicError(`Invalid import data: ${key}`)
            }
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
                    `INSERT INTO model_prices (id, name, base_model_id, input_price, output_price, per_msg_price, image_price)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                    [
                        price.id,
                        price.name ?? price.id,
                        price.base_model_id ?? null,
                        price.input_price,
                        price.output_price,
                        price.per_msg_price ?? -1,
                        price.image_price ?? null,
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

            // Older backups have no settings: keep the current ones.
            if (Array.isArray(data.data.settings)) {
                await tx('TRUNCATE TABLE settings')
                for (const setting of data.data.settings) {
                    if (
                        typeof setting?.key !== 'string' ||
                        typeof setting?.value !== 'string'
                    ) {
                        throw new PublicError('Invalid import data: settings')
                    }
                    await tx(
                        'INSERT INTO settings (key, value) VALUES ($1, $2)',
                        [setting.key, setting.value]
                    )
                }
            }
        })
        invalidateSettingsCache()

        return NextResponse.json({
            success: true,
            message: 'Data import successful',
        })
    } catch (error) {
        // A failed row usually means a malformed backup: say so, without
        // echoing database internals.
        if (
            !(error instanceof PublicError) &&
            error &&
            typeof error === 'object' &&
            'code' in error
        ) {
            return errorResponse(
                'Fail to import database',
                new PublicError('Backup file has invalid or inconsistent data')
            )
        }
        return errorResponse('Fail to import database', error)
    }
}
