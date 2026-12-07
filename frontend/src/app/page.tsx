import { Header } from '@/components/landing/Header';
import { Hero } from '@/components/landing/Hero';
// Скрыто 2026-05-10: SocialProof/Stats/Testimonials/Comparison содержали
// маркетинговые claims без подтверждения — риск ФЗ-38 ст.5. Восстановить
// можно после замены контента на проверяемые факты + явные дисклеймеры.
import { Supports } from '@/components/landing/Supports';
import { Showcase } from '@/components/landing/Showcase';
import { HowItWorks } from '@/components/landing/HowItWorks';
import { Features } from '@/components/landing/Features';
import { UseCases } from '@/components/landing/UseCases';
import { TrustSignals } from '@/components/landing/TrustSignals';
import { Pricing } from '@/components/landing/Pricing';
import { FAQ } from '@/components/landing/FAQ';
import { CTA } from '@/components/landing/CTA';
import { Footer } from '@/components/landing/Footer';

export default function Home() {
  return (
    <>
      <Header />
      <main>
        <Hero />
        <Supports />
        <Showcase />
        <HowItWorks />
        <Features />
        <UseCases />
        <TrustSignals />
        <Pricing />
        <FAQ />
        <CTA />
      </main>
      <Footer />
    </>
  );
}
