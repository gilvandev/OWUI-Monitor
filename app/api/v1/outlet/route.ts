import { NextResponse } from 'next/server'
import { encode } from 'gpt-tokenizer/model/gpt-4'
import { ensureSchema, query, withTransaction } from '@/lib/db/client'
import { getModelImageCost, getModelInletCost } from '@/lib/utils/cost-config'
import { historyText, outputText } from '@/lib/utils/message-text'

interface Usage {
    prompt_tokens?: number
    completion_tokens?: number
    input_tokens?: number
    output_tokens?: number
}

interface Message {
    role: string
    content: unknown
    usage?: Usage
    info?: { usage?: Usage } | null
}

interface ModelPrice {
    id: string
    name: string
    input_price: number
    output_price: number
    per_msg_price: number
}

async function getModelPrice(modelId: string): Promise<ModelPrice | null> {
    const result = await query(
        `SELECT id, name, input_price, output_price, per_msg_price 
     FROM model_prices 
     WHERE id = $1`,
        [modelId]
    )

    if (result.rows[0]) {
        return result.rows[0]
    }

    const defaultInputPrice = parseFloat(
        process.env.DEFAULT_MODEL_INPUT_PRICE || '60'
    )
    const defaultOutputPrice = parseFloat(
        process.env.DEFAULT_MODEL_OUTPUT_PRICE || '60'
    )

    if (
        isNaN(defaultInputPrice) ||
        defaultInputPrice < 0 ||
        isNaN(defaultOutputPrice) ||
        defaultOutputPrice < 0
    ) {
        return null
    }

    return {
        id: modelId,
        name: modelId,
        input_price: defaultInputPrice,
        output_price: defaultOutputPrice,
        per_msg_price: -1,
    }
}

function readUsage(message: Message): { input: number; output: number } | null {
    const usage = message.usage || message.info?.usage
    if (!usage) return null
    const input = Number(usage.prompt_tokens ?? usage.input_tokens)
    const output = Number(usage.completion_tokens ?? usage.output_tokens)
    if (Number.isFinite(input) && Number.isFinite(output) && output > 0) {
        return { input, output }
    }
    return null
}

function countTokens(text: string): number {
    return text ? encode(text).length : 0
}

const MAX_IMAGES_PER_MESSAGE = 100

/**
 * The filter sends one opaque key (a hash) per generated image so an image is
 * never billed twice, e.g. when the user clicks "Continue" on the response.
 */
function parseImageKeys(images: unknown): string[] {
    const keys =
        images && typeof images === 'object' && 'keys' in images
            ? (images as { keys: unknown }).keys
            : null
    if (!Array.isArray(keys)) return []
    const valid = keys.filter(
        (key): key is string =>
            typeof key === 'string' && key.length > 0 && key.length <= 128
    )
    return Array.from(new Set(valid)).slice(0, MAX_IMAGES_PER_MESSAGE)
}

export async function POST(req: Request) {
    try {
        const data = await req.json()
        const modelId: string = data.body?.model
        const userId: string = data.user?.id
        const userName: string = data.user?.name || 'Unknown User'
        const messages: Message[] = Array.isArray(data.body?.messages)
            ? data.body.messages
            : []

        if (!modelId || !userId || messages.length === 0) {
            return NextResponse.json(
                {
                    success: false,
                    error: 'Missing model, user or messages',
                    error_type: 'BAD_REQUEST',
                },
                { status: 400 }
            )
        }

        await ensureSchema()

        const modelPrice = await getModelPrice(modelId)
        if (!modelPrice) {
            throw new Error(`Fail to fetch price info of model ${modelId}`)
        }

        const lastMessage = messages[messages.length - 1]

        let inputTokens: number
        let outputTokens: number
        const usage = readUsage(lastMessage)
        if (usage) {
            inputTokens = usage.input
            outputTokens = usage.output
        } else {
            outputTokens = countTokens(outputText(lastMessage.content))
            inputTokens = messages
                .slice(0, -1)
                .reduce(
                    (sum, msg) => sum + countTokens(historyText(msg.content)),
                    0
                )
        }

        let tokenCost: number
        if (outputTokens === 0) {
            tokenCost = 0
        } else if (Number(modelPrice.per_msg_price) >= 0) {
            tokenCost = Number(modelPrice.per_msg_price)
        } else {
            tokenCost =
                (inputTokens / 1_000_000) * Number(modelPrice.input_price) +
                (outputTokens / 1_000_000) * Number(modelPrice.output_price)
        }

        const imageKeys = parseImageKeys(data.images)
        const pricePerImage = getModelImageCost(modelId)
        const inletCost = getModelInletCost(modelId)

        const { newBalance, imageCount, imageCost, totalCost } =
            await withTransaction(async (tx) => {
                let imageCount = 0
                if (imageKeys.length > 0) {
                    const inserted = await tx(
                        `INSERT INTO image_charges (image_key, user_id)
               SELECT key, $2 FROM UNNEST($1::text[]) AS key
               ON CONFLICT (image_key) DO NOTHING
               RETURNING image_key`,
                        [imageKeys, userId]
                    )
                    imageCount = inserted.rowCount
                }

                const imageCost = imageCount * pricePerImage
                const totalCost = tokenCost + imageCost
                // The inlet already charged this amount in advance.
                const actualCost = totalCost - inletCost

                const userResult = await tx(
                    `UPDATE users 
           SET balance = LEAST(
             balance - CAST($1 AS DECIMAL(16,4)),
             999999.9999
           )
           WHERE id = $2
           RETURNING balance`,
                    [actualCost, userId]
                )

                if (userResult.rows.length === 0) {
                    throw new Error('User does not exist')
                }

                const balance = Number(userResult.rows[0].balance)

                await tx(
                    `INSERT INTO user_usage_records (
            user_id, nickname, model_name, 
            input_tokens, output_tokens, 
            cost, balance_after, image_count, image_cost
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
                    [
                        userId,
                        userName,
                        modelId,
                        inputTokens,
                        outputTokens,
                        totalCost,
                        balance,
                        imageCount,
                        imageCost,
                    ]
                )

                return { newBalance: balance, imageCount, imageCost, totalCost }
            })

        const result = {
            success: true,
            inputTokens,
            outputTokens,
            imageCount,
            imageCost,
            totalCost,
            newBalance,
            message: 'Request successful',
        }
        console.log(JSON.stringify({ userId, modelId, ...result }))

        return NextResponse.json(result)
    } catch (error) {
        console.error('Outlet error:', error)
        return NextResponse.json(
            {
                success: false,
                error:
                    error instanceof Error
                        ? error.message
                        : 'Error processing request',
                error_type:
                    error instanceof Error ? error.name : 'UNKNOWN_ERROR',
            },
            { status: 500 }
        )
    }
}
