import { NextResponse } from 'next/server'
import { encode } from 'gpt-tokenizer/model/gpt-4'
import { ensureSchema, query, withTransaction } from '@/lib/db/client'
import { getModelImageCost, getModelInletCost } from '@/lib/utils/cost-config'
import { historyText, outputText } from '@/lib/utils/message-text'
import { PublicError, errorResponse } from '@/lib/utils/api-error'
import { getCurrencySettings } from '@/lib/db/settings'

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
    image_price?: number | string | null
}

async function getModelPrice(modelId: string): Promise<ModelPrice | null> {
    const result = await query(
        `SELECT id, name, input_price, output_price, per_msg_price, image_price 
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

// Larger than any real context window; anything above is treated as forged.
const MAX_TOKENS = 10_000_000

function isTokenCount(value: number): boolean {
    return Number.isInteger(value) && value >= 0 && value <= MAX_TOKENS
}

/**
 * Provider usage from the last message. The outlet body can be supplied by the
 * Open WebUI client (e.g. the legacy /api/chat/completed route), so invalid
 * values are discarded and the tokens are counted locally instead.
 */
function readUsage(message: Message): { input: number; output: number } | null {
    const usage = message.usage || message.info?.usage
    if (!usage || typeof usage !== 'object') return null
    const input = Number(usage.prompt_tokens ?? usage.input_tokens)
    const output = Number(usage.completion_tokens ?? usage.output_tokens)
    if (isTokenCount(input) && isTokenCount(output) && output > 0) {
        return { input, output }
    }
    return null
}

function nonNegative(value: number): number {
    return Number.isFinite(value) && value > 0 ? value : 0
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
        const str = (value: unknown, max: number) =>
            typeof value === 'string' ? value.trim().slice(0, max) : ''
        const modelId = str(data?.body?.model, 255)
        const userId = str(data?.user?.id, 255)
        const userName = str(data?.user?.name, 255) || 'Unknown User'
        const messages: Message[] = Array.isArray(data?.body?.messages)
            ? data.body.messages.filter(
                  (m: unknown): m is Message => !!m && typeof m === 'object'
              )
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
            throw new PublicError(
                `No price configured for model ${modelId}`,
                422,
                'NO_PRICE'
            )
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
                (inputTokens / 1_000_000) *
                    nonNegative(Number(modelPrice.input_price)) +
                (outputTokens / 1_000_000) *
                    nonNegative(Number(modelPrice.output_price))
        }
        // A charge can never add money to the balance.
        tokenCost = nonNegative(tokenCost)

        const imageKeys = parseImageKeys(data.images)
        const storedImagePrice =
            modelPrice.image_price === null ||
            modelPrice.image_price === undefined
                ? NaN
                : Number(modelPrice.image_price)
        // The price saved on the model wins; otherwise COST_PER_IMAGE.
        const pricePerImage =
            Number.isFinite(storedImagePrice) && storedImagePrice >= 0
                ? storedImagePrice
                : getModelImageCost(modelId)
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

                const imageCost = imageCount * nonNegative(pricePerImage)
                const totalCost = tokenCost + imageCost
                // The inlet already charged COST_ON_INLET. The outlet only
                // charges what exceeds it and never refunds: an outlet can be
                // triggered without an inlet (legacy /api/chat/completed), so
                // a refund would let users mint balance. COST_ON_INLET thus
                // works as a minimum charge per message.
                const actualCost = Math.max(totalCost - inletCost, 0)

                const userResult = await tx(
                    `UPDATE users 
           SET balance = LEAST(
             balance - CAST($1 AS DECIMAL(16,6)),
             999999.9999
           )
           WHERE id = $2
           RETURNING balance`,
                    [actualCost, userId]
                )

                if (userResult.rows.length === 0) {
                    throw new PublicError(
                        'User does not exist',
                        404,
                        'USER_NOT_FOUND'
                    )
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
            currency: await getCurrencySettings(),
            message: 'Request successful',
        }
        console.log(JSON.stringify({ userId, modelId, ...result }))

        return NextResponse.json(result)
    } catch (error) {
        return errorResponse('Outlet error', error, 'Error processing request')
    }
}
