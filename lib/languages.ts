export const LANGUAGES = [
    { code: 'pt-BR', label: 'Português (Brasil)', short: 'PT', html: 'pt-BR' },
    { code: 'en', label: 'English', short: 'EN', html: 'en' },
    { code: 'es', label: 'Español', short: 'ES', html: 'es' },
    { code: 'zh', label: '简体中文', short: '中', html: 'zh-CN' },
] as const

export const DEFAULT_LANGUAGE = 'pt-BR'

export function findLanguage(code: string | undefined) {
    if (code) {
        const exact = LANGUAGES.find((l) => l.code === code)
        if (exact) return exact
        const base = code.split('-')[0].toLowerCase()
        const partial = LANGUAGES.find(
            (l) => l.code.split('-')[0].toLowerCase() === base
        )
        if (partial) return partial
    }
    return LANGUAGES[0]
}
