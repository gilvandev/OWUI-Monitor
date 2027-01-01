import type { Metadata } from 'next'
import localFont from 'next/font/local'
import './globals.css'
import Header from '@/components/Header'
import AuthCheck from '@/components/AuthCheck'
import { Toaster } from '@/components/ui/toaster'
import I18nProvider from '@/components/I18nProvider'
import HtmlLangWrapper from '@/components/HtmlLangWrapper'
import CurrencyProvider, {
    CurrencyBoundary,
} from '@/components/CurrencyProvider'

const geistSans = localFont({
    src: './fonts/GeistVF.woff',
    variable: '--font-geist-sans',
    weight: '100 900',
})
const geistMono = localFont({
    src: './fonts/GeistMonoVF.woff',
    variable: '--font-geist-mono',
    weight: '100 900',
})

export const metadata: Metadata = {
    title: 'OWUI Monitor',
    description: 'Monitoramento de uso e gestão de saldo para o Open WebUI',
}

export default function RootLayout({
    children,
}: {
    children: React.ReactNode
}) {
    return (
        <html lang="pt-BR">
            <body>
                <div id="modal-root" className="relative z-[100]" />
                <I18nProvider>
                    <HtmlLangWrapper />
                    <AuthCheck>
                        <CurrencyProvider>
                            <Header />
                            <CurrencyBoundary>{children}</CurrencyBoundary>
                        </CurrencyProvider>
                    </AuthCheck>
                    <Toaster />
                </I18nProvider>
            </body>
        </html>
    )
}
