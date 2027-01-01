'use client'

import { PropsWithChildren, useEffect, useState } from 'react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { ConfigProvider } from 'antd'
import type { Locale } from 'antd/es/locale'
import antdEnUS from 'antd/locale/en_US'
import antdEsES from 'antd/locale/es_ES'
import antdPtBR from 'antd/locale/pt_BR'
import antdZhCN from 'antd/locale/zh_CN'
import dayjs from '@/lib/dayjs'

import { DEFAULT_LANGUAGE, findLanguage } from '@/lib/languages'
import ptBRCommon from '@/locales/pt-BR/common.json'
import enCommon from '@/locales/en/common.json'
import zhCommon from '@/locales/zh/common.json'
import esCommon from '@/locales/es/common.json'

const DAYJS_LOCALES: Record<string, string> = {
    'pt-BR': 'pt-br',
    en: 'en',
    zh: 'zh-cn',
    es: 'es',
}

// Built-in texts of antd components: pagination, empty tables, pickers.
const ANTD_LOCALES: Record<string, Locale> = {
    'pt-BR': antdPtBR,
    en: antdEnUS,
    zh: antdZhCN,
    es: antdEsES,
}

i18next
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
        resources: {
            'pt-BR': { common: ptBRCommon },
            en: { common: enCommon },
            zh: { common: zhCommon },
            es: { common: esCommon },
        },
        supportedLngs: ['pt-BR', 'en', 'zh', 'es'],
        load: 'currentOnly',
        fallbackLng: DEFAULT_LANGUAGE,
        detection: {
            order: ['localStorage', 'navigator'],
            lookupLocalStorage: 'language',
            caches: ['localStorage'],
            convertDetectedLanguage: (lng: string) => findLanguage(lng).code,
        },
        interpolation: {
            escapeValue: false,
        },
    })

export default function I18nProvider({ children }: PropsWithChildren) {
    const [language, setLanguage] = useState(
        findLanguage(i18next.language).code
    )

    useEffect(() => {
        const onChange = () => {
            const code = findLanguage(i18next.language).code
            dayjs.locale(DAYJS_LOCALES[code] || 'pt-br')
            setLanguage(code)
        }

        onChange()
        i18next.on('languageChanged', onChange)

        return () => {
            i18next.off('languageChanged', onChange)
        }
    }, [])

    return (
        <I18nextProvider i18n={i18next}>
            <ConfigProvider locale={ANTD_LOCALES[language] || antdPtBR}>
                {children}
            </ConfigProvider>
        </I18nextProvider>
    )
}
