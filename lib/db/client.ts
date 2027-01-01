import {
    createClient,
    QueryResult as VercelQueryResult,
} from '@vercel/postgres'
import { Pool, PoolClient } from 'pg'

const isVercel = process.env.VERCEL === '1'

let vercelPool: {
    client: ReturnType<typeof createClient>
    isConnected: boolean
} | null = null
let pgPool: Pool | null = null

async function getVercelClient() {
    if (!vercelPool) {
        vercelPool = {
            client: createClient(),
            isConnected: false,
        }
    }

    if (!vercelPool.isConnected) {
        try {
            await vercelPool.client.connect()
            vercelPool.isConnected = true
        } catch (error) {
            console.error('Vercel DB connection error:', error)
            throw error
        }
    }

    return vercelPool.client
}

/**
 * TLS for POSTGRES_URL. The server certificate is verified by default;
 * POSTGRES_CA_CERT (PEM) adds a private CA, and
 * POSTGRES_SSL_REJECT_UNAUTHORIZED=false disables verification explicitly.
 */
function getSslConfig() {
    const ca = process.env.POSTGRES_CA_CERT?.replace(/\\n/g, '\n')
    const reject =
        (process.env.POSTGRES_SSL_REJECT_UNAUTHORIZED || '').toLowerCase() !==
        'false'
    if (!reject) {
        console.warn(
            'POSTGRES_SSL_REJECT_UNAUTHORIZED=false: database certificate is not verified'
        )
    }
    return { rejectUnauthorized: reject, ...(ca ? { ca } : {}) }
}

function getClient() {
    if (isVercel) {
        return getVercelClient()
    } else {
        if (!pgPool) {
            const config = {
                host: process.env.POSTGRES_HOST || 'db',
                user: process.env.POSTGRES_USER || 'postgres',
                password: process.env.POSTGRES_PASSWORD,
                database: process.env.POSTGRES_DATABASE || 'openwebui_monitor',
                port: parseInt(process.env.POSTGRES_PORT || '5432'),
                max: 20,
                idleTimeoutMillis: 30000,
                connectionTimeoutMillis: 30000,
                statement_timeout: 30000,
            }

            if (process.env.POSTGRES_URL) {
                pgPool = new Pool({
                    connectionString: process.env.POSTGRES_URL,
                    ssl: getSslConfig(),
                    max: 20,
                    idleTimeoutMillis: 30000,
                    connectionTimeoutMillis: 30000,
                    statement_timeout: 30000,
                })
            } else {
                pgPool = new Pool(config)
            }

            pgPool.on('error', (err) => {
                console.error('Unexpected error on idle client', err)
                process.exit(-1)
            })
        }
        return pgPool
    }
}

type CommonQueryResult<T = any> = {
    rows: T[]
    rowCount: number
}

export async function query<T = any>(
    text: string,
    params?: any[]
): Promise<CommonQueryResult<T>> {
    const client = await getClient()

    if (isVercel) {
        try {
            const result = await (
                client as ReturnType<typeof createClient>
            ).query({
                text,
                values: params || [],
            })
            return {
                rows: result.rows,
                rowCount: result.rowCount || 0,
            }
        } catch (error) {
            console.error('[DB Query Error]', error)
            if (vercelPool) {
                vercelPool.isConnected = false
            }
            throw error
        }
    } else {
        let pgClient
        try {
            pgClient = await (client as Pool).connect()
            const result = await pgClient.query(text, params)
            return {
                rows: result.rows,
                rowCount: result.rowCount || 0,
            }
        } catch (error) {
            // Params are not logged: they hold user names and e-mails.
            console.error('[DB Query Error]', error)
            console.error(`Query text: ${text.replace(/\s+/g, ' ').trim()}`)
            throw error
        } finally {
            if (pgClient) {
                pgClient.release()
            }
        }
    }
}

if (typeof window === 'undefined') {
    process.on('SIGTERM', async () => {
        console.log('SIGTERM received, closing database connections')
        if (pgPool) {
            await pgPool.end()
        }
        if (vercelPool?.client) {
            await vercelPool.client.end()
            vercelPool.isConnected = false
        }
    })
}

export { getClient }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type TxQuery = <T = any>(
    text: string,
    params?: unknown[]
) => Promise<CommonQueryResult<T>>

/**
 * Runs all queries issued through `tx` on one dedicated connection inside a
 * single BEGIN/COMMIT block. Rolls back if `fn` throws.
 */
export async function withTransaction<T>(
    fn: (tx: TxQuery) => Promise<T>
): Promise<T> {
    if (isVercel) {
        const client = createClient()
        await client.connect()
        const tx: TxQuery = async (text, params) => {
            const result = await client.query(text, params || [])
            return { rows: result.rows, rowCount: result.rowCount || 0 }
        }
        try {
            await tx('BEGIN')
            const result = await fn(tx)
            await tx('COMMIT')
            return result
        } catch (error) {
            await tx('ROLLBACK').catch(() => {})
            throw error
        } finally {
            await client.end().catch(() => {})
        }
    }

    const pgClient = await (getClient() as Pool).connect()
    const tx: TxQuery = async (text, params) => {
        const result = await pgClient.query(text, params)
        return { rows: result.rows, rowCount: result.rowCount || 0 }
    }
    try {
        await tx('BEGIN')
        const result = await fn(tx)
        await tx('COMMIT')
        return result
    } catch (error) {
        await tx('ROLLBACK').catch(() => {})
        throw error
    } finally {
        pgClient.release()
    }
}

export async function ensureTablesExist() {
    try {
        const usersTableExists = await query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_name = 'users'
      );
    `)

        if (!usersTableExists.rows[0].exists) {
            await query(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL,
          name TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'user',
          balance DECIMAL(16, 6) NOT NULL DEFAULT 0,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          deleted BOOLEAN DEFAULT FALSE
        );
      `)
        } else {
            try {
                await query(`
          DO $$ 
          BEGIN 
            BEGIN
              ALTER TABLE users 
              ADD COLUMN deleted BOOLEAN DEFAULT FALSE;
            EXCEPTION 
              WHEN duplicate_column THEN NULL;
            END;
          END $$;
        `)
            } catch (error) {
                console.error(
                    'Error adding deleted column to users table:',
                    error
                )
            }
        }

        const modelPricesTableExists = await query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_name = 'model_prices'
      );
    `)

        const { defaultInputPrice, defaultOutputPrice, defaultPerMsgPrice } =
            getDefaultPrices()

        if (!modelPricesTableExists.rows[0].exists) {
            await query(`
        CREATE TABLE IF NOT EXISTS model_prices (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          base_model_id TEXT,
          input_price NUMERIC(10, 6) DEFAULT ${defaultInputPrice},
          output_price NUMERIC(10, 6) DEFAULT ${defaultOutputPrice},
          per_msg_price NUMERIC(10, 6) DEFAULT ${defaultPerMsgPrice},
          image_price NUMERIC(10, 6),
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
      `)
        } else {
            await query(
                'ALTER TABLE model_prices ADD COLUMN IF NOT EXISTS image_price NUMERIC(10, 6)'
            )

            try {
                await query(`
          DO $$ 
          BEGIN 
            BEGIN
              ALTER TABLE model_prices 
              ADD COLUMN per_msg_price NUMERIC(10, 6) DEFAULT ${defaultPerMsgPrice};
            EXCEPTION 
              WHEN duplicate_column THEN NULL;
            END;
          END $$;
        `)
            } catch (error) {
                console.error('Error adding per_msg_price column:', error)
            }

            try {
                await query(`
          DO $$ 
          BEGIN 
            BEGIN
              ALTER TABLE model_prices 
              ADD COLUMN base_model_id TEXT;
            EXCEPTION 
              WHEN duplicate_column THEN NULL;
            END;
          END $$;
        `)
            } catch (error) {
                console.error('Error adding base_model_id column:', error)
            }
        }

        const userUsageRecordsTableExists = await query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_name = 'user_usage_records'
      );
    `)

        if (!userUsageRecordsTableExists.rows[0].exists) {
            await query(`
        CREATE TABLE IF NOT EXISTS user_usage_records (
          id SERIAL PRIMARY KEY,
          user_id TEXT NOT NULL,
          nickname VARCHAR(255) NOT NULL,
          use_time TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          model_name VARCHAR(255) NOT NULL,
          input_tokens INTEGER NOT NULL,
          output_tokens INTEGER NOT NULL,
          cost DECIMAL(10, 4) NOT NULL,
          balance_after DECIMAL(10, 4) NOT NULL,
          image_count INTEGER NOT NULL DEFAULT 0,
          image_cost DECIMAL(10, 4) NOT NULL DEFAULT 0,
          FOREIGN KEY (user_id) REFERENCES users(id)
        );
      `)
        } else {
            try {
                await query(`
          ALTER TABLE user_usage_records
            ADD COLUMN IF NOT EXISTS image_count INTEGER NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS image_cost DECIMAL(10, 4) NOT NULL DEFAULT 0;
        `)
            } catch (error) {
                console.error('Error adding image columns:', error)
            }
        }

        await query(`
      CREATE TABLE IF NOT EXISTS image_charges (
        image_key TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `)

        await query(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `)

        console.log('Database tables initialized successfully')
    } catch (error) {
        console.error('Failed to initialize database tables:', error)
        throw error
    }
}

let schemaReady: Promise<void> | null = null

/** Runs ensureTablesExist once per process (Vercel never runs db:push). */
export function ensureSchema(): Promise<void> {
    if (!schemaReady) {
        schemaReady = ensureTablesExist().catch((error) => {
            schemaReady = null
            throw error
        })
    }
    return schemaReady
}

export async function initDatabase() {
    try {
        await ensureTablesExist()
        console.log('Database initialized successfully')
    } catch (error) {
        console.error('Failed to initialize database:', error)
        throw error
    }
}

export interface ModelPrice {
    id: string
    name: string
    input_price: number
    output_price: number
    per_msg_price: number
    /** null = use COST_PER_IMAGE */
    image_price: number | null
    updated_at: Date
}

function envNumber(name: string, fallback: number): number {
    const value = Number(process.env[name] ?? fallback)
    return Number.isFinite(value) ? value : fallback
}

/** Validated numbers: they are interpolated into DDL DEFAULT clauses. */
export function getDefaultPrices() {
    return {
        defaultInputPrice: envNumber('DEFAULT_MODEL_INPUT_PRICE', 60),
        defaultOutputPrice: envNumber('DEFAULT_MODEL_OUTPUT_PRICE', 60),
        defaultPerMsgPrice: envNumber('DEFAULT_MODEL_PER_MSG_PRICE', -1),
    }
}

/** Accepts null/undefined/'' (inherit), otherwise a finite number >= 0. */
export function parseImagePrice(
    value: unknown
): { ok: true; value: number | null } | { ok: false } {
    if (value === null || value === undefined || value === '') {
        return { ok: true, value: null }
    }
    const num = Number(value)
    if (!Number.isFinite(num) || num < 0 || num > 9999) return { ok: false }
    return { ok: true, value: num }
}

export function toModelPrice(row: Record<string, unknown>): ModelPrice {
    return {
        id: row.id as string,
        name: row.name as string,
        input_price: Number(row.input_price),
        output_price: Number(row.output_price),
        per_msg_price: Number(row.per_msg_price),
        image_price:
            row.image_price === null || row.image_price === undefined
                ? null
                : Number(row.image_price),
        updated_at: row.updated_at as Date,
    }
}

export interface UserUsageRecord {
    id: number
    userId: number
    nickname: string
    useTime: Date
    modelName: string
    inputTokens: number
    outputTokens: number
    cost: number
    balanceAfter: number
    imageCount: number
    imageCost: number
}

export async function getOrCreateModelPrices(
    models: Array<{ id: string; name: string; base_model_id?: string }>
): Promise<ModelPrice[]> {
    try {
        const { defaultInputPrice, defaultOutputPrice, defaultPerMsgPrice } =
            getDefaultPrices()

        const modelIds = models.map((m) => m.id)
        const baseModelIds = models
            .map((m) => m.base_model_id)
            .filter((id) => id)

        const existingModelsResult = await query(
            `SELECT * FROM model_prices WHERE id = ANY($1::text[])`,
            [modelIds]
        )

        const baseModelsResult = await query(
            `SELECT * FROM model_prices WHERE id = ANY($1::text[])`,
            [baseModelIds]
        )

        const existingModels = new Map(
            existingModelsResult.rows.map((row) => [row.id, row])
        )
        const baseModels = new Map(
            baseModelsResult.rows.map((row) => [row.id, row])
        )

        const modelsToUpdate = models.filter((m) => existingModels.has(m.id))
        const missingModels = models.filter((m) => !existingModels.has(m.id))

        if (modelsToUpdate.length > 0) {
            for (const model of modelsToUpdate) {
                await query(`UPDATE model_prices SET name = $2 WHERE id = $1`, [
                    model.id,
                    model.name,
                ])
            }
        }

        if (missingModels.length > 0) {
            for (const model of missingModels) {
                const baseModel = model.base_model_id
                    ? baseModels.get(model.base_model_id)
                    : null

                await query(
                    `INSERT INTO model_prices (id, name, input_price, output_price, per_msg_price, image_price)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (id) DO NOTHING`,
                    [
                        model.id,
                        model.name,
                        baseModel?.input_price ?? defaultInputPrice,
                        baseModel?.output_price ?? defaultOutputPrice,
                        baseModel?.per_msg_price ?? defaultPerMsgPrice,
                        baseModel?.image_price ?? null,
                    ]
                )
            }
        }

        const updatedModelsResult = await query(
            `SELECT * FROM model_prices WHERE id = ANY($1::text[])`,
            [modelIds]
        )

        return updatedModelsResult.rows.map(toModelPrice)
    } catch (error) {
        console.error('Error in getOrCreateModelPrices:', error)
        throw error
    }
}

/**
 * `image_price`: undefined keeps the stored value, null clears it (falls back
 * to COST_PER_IMAGE), a number sets it.
 */
export async function updateModelPrice(
    id: string,
    input_price: number,
    output_price: number,
    per_msg_price: number,
    image_price?: number | null
): Promise<ModelPrice | null> {
    try {
        const result = await query(
            `UPDATE model_prices 
       SET 
         input_price = CAST($2 AS NUMERIC(10,6)),
         output_price = CAST($3 AS NUMERIC(10,6)),
         per_msg_price = CAST($4 AS NUMERIC(10,6)),
         image_price = CASE WHEN $5::boolean THEN CAST($6 AS NUMERIC(10,6)) ELSE image_price END,
         updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
            [
                id,
                input_price,
                output_price,
                per_msg_price,
                image_price !== undefined,
                image_price ?? null,
            ]
        )

        return result.rows[0] ? toModelPrice(result.rows[0]) : null
    } catch (error) {
        console.error('Error updating model price:', error)
        throw error
    }
}

export async function updateUserBalance(userId: string, balance: number) {
    try {
        const result = await query(
            `UPDATE users
       SET balance = $2
       WHERE id = $1
       RETURNING id, email, balance`,
            [userId, balance]
        )

        return result.rows[0]
    } catch (error) {
        console.error('Error in updateUserBalance:', error)
        throw error
    }
}

export const pool = {
    connect: async () => {
        if (isVercel) {
            return {
                query: async (text: string, params?: any[]) => {
                    const client = await getVercelClient()
                    const result = await client.query({
                        text,
                        values: params || [],
                    })
                    return result
                },
                release: () => {},
            }
        } else {
            return (pgPool || (getClient() as Pool)).connect()
        }
    },
    query: async (text: string, params?: any[]) => {
        if (isVercel) {
            const client = await getVercelClient()
            return client.query({
                text,
                values: params || [],
            })
        } else {
            return (pgPool || (getClient() as Pool)).query(text, params)
        }
    },
    end: async () => {
        if (isVercel) {
            if (vercelPool?.client) {
                await vercelPool.client.end()
                vercelPool.isConnected = false
            }
        } else if (pgPool) {
            await pgPool.end()
        }
    },
}
