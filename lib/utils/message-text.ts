const REASONING_BLOCK = /<details\s+type="reasoning"[^>]*>[\s\S]*?<\/details>/gi
const THINK_BLOCK = /<think>[\s\S]*?<\/think>/gi
const FILTER_FOOTER = /\n\n<details>\n<summary>📊 [\s\S]*$/
const DATA_URI = /data:[a-z]+\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+/gi

/**
 * Returns the plain text of an OpenAI-style message content, which may be a
 * string or a list of parts ({ type: 'text', text } / { type: 'image_url' }).
 */
export function contentToText(content: unknown): string {
    if (typeof content === 'string') return content
    if (Array.isArray(content)) {
        return content
            .map((part) => {
                if (typeof part === 'string') return part
                if (part && typeof part === 'object') {
                    const text = (part as { text?: unknown }).text
                    return typeof text === 'string' ? text : ''
                }
                return ''
            })
            .join('\n')
    }
    return ''
}

/**
 * Text that a previous turn contributes to the next prompt. Open WebUI does
 * not resend reasoning blocks to the model, so they must not be billed as
 * input tokens.
 */
export function historyText(content: unknown): string {
    return contentToText(content)
        .replace(REASONING_BLOCK, '')
        .replace(THINK_BLOCK, '')
        .replace(FILTER_FOOTER, '')
        .replace(DATA_URI, '')
}

export function outputText(content: unknown): string {
    return contentToText(content)
        .replace(FILTER_FOOTER, '')
        .replace(DATA_URI, '')
}
