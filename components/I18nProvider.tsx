'use client'

import { PropsWithChildren, useEffect } from 'react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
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
    useEffect(() => {
        const updateDayjsLocale = () => {
            dayjs.locale(
                DAYJS_LOCALES[findLanguage(i18next.language).code] || 'pt-br'
            )
        }

        updateDayjsLocale()
        i18next.on('languageChanged', updateDayjsLocale)

        return () => {
            i18next.off('languageChanged', updateDayjsLocale)
        }
    }, [])

    return <I18nextProvider i18n={i18next}>{children}</I18nextProvider>
}
