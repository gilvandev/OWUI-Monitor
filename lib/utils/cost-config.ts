interface ModelCostConfig {
    [key: string]: number
}

/**
 * Accepts either a single number applied to every model ("0.1") or a
 * comma-separated list of "model:price" pairs ("gpt-4:0.32,default:0.01").
 * The price is taken after the last ":" so model ids such as "llama3:8b" work.
 */
export function parseCostConfig(config: string | undefined): ModelCostConfig {
    if (!config || !config.trim()) return {}

    const numericValue = Number(config)
    if (!isNaN(numericValue)) {
        return { default: numericValue }
    }

    const costs: ModelCostConfig = {}
    config.split(',').forEach((pair) => {
        const separator = pair.lastIndexOf(':')
        if (separator <= 0) return
        const model = pair.slice(0, separator).trim()
        const costValue = Number(pair.slice(separator + 1).trim())
        if (model && !isNaN(costValue)) {
            costs[model] = costValue
        }
    })
    return costs
}

export function getModelCost(
    config: string | undefined,
    modelId: string | undefined
): number {
    const costConfig = parseCostConfig(config)
    const cost =
        (modelId !== undefined ? costConfig[modelId] : undefined) ??
        costConfig['default'] ??
        0
    return cost > 0 ? cost : 0
}

export function getModelInletCost(modelId: string | undefined): number {
    return getModelCost(process.env.COST_ON_INLET, modelId)
}

export function getModelImageCost(modelId: string | undefined): number {
    return getModelCost(process.env.COST_PER_IMAGE, modelId)
}
