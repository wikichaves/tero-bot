import { useTranslations } from 'next-intl';
import styles from './project-details.module.css';
import SitePlan from './site-plan';
import { ExternalLink } from 'lucide-react';

// Geometry copied from the official Casa Bosque Montoya floor plans.
export default function ProjectDetails() {
  const t = useTranslations('rentalQuote.project');
  return <section className="mt-16 border-t pt-10" aria-labelledby="project-title">
    <h2 id="project-title" className="text-2xl font-semibold">{t('title')}</h2>
    <p className="mt-3 text-muted-foreground">{t('intro')}</p>
    <div className="mt-6 grid gap-6 sm:grid-cols-2">
      <article className="rounded-2xl border p-6"><p className="text-sm text-muted-foreground">{t('doubleHomes')}</p><h3 className="mt-2 text-xl font-semibold">{t('doubleTitle')}</h3><p className="mt-3 text-sm text-muted-foreground">{t('doubleCopy')}</p><div className={styles.plans}>
<figure><figcaption className="mb-3 text-sm text-muted-foreground">{t('groundLabel')}</figcaption><svg viewBox="0 0 260 200" role="img" aria-hidden="true"><rect className="layout-bedroom" x="0" y="40" width="260" height="160"></rect>
<rect className="layout-bath" x="8" y="52" width="60" height="48"></rect>
<rect className="layout-bath" x="192" y="52" width="60" height="48"></rect>
<path className="layout-wall" d="M130 40V200 M0 40H90 M115 40H145 M170 40H260 M68 64V52H8V100H68V88 M192 64V52H252V100H192V88"></path>
<path className="layout-stair" d="M20 8H240V30H20Z M40 8V30 M60 8V30 M80 8V30 M100 8V30 M120 8V30 M140 8V30 M160 8V30 M180 8V30 M200 8V30 M220 8V30"></path>
<text x="38" y="81">{t('bath')}</text><text x="222" y="81">{t('bath')}</text>
<text x="65" y="155">{t('bedroom')}</text><text x="195" y="155">{t('bedroom')}</text>
<rect className="layout-shell" width="260" height="200"></rect></svg></figure>
<figure><figcaption className="mb-3 text-sm text-muted-foreground">{t('upperLabel')}</figcaption><svg viewBox="0 0 260 200" role="img" aria-hidden="true"><rect className="layout-social" width="260" height="154"></rect><rect className="layout-balcony" y="154" width="260" height="46"></rect><path className="layout-stair" d="M20 8H240V30H20Z M40 8V30 M60 8V30 M80 8V30 M100 8V30 M120 8V30 M140 8V30 M160 8V30 M180 8V30 M200 8V30 M220 8V30"></path><rect className="layout-wall" x="62" y="70" width="26" height="62"></rect><text x="178" y="105">{t('living')}</text><text x="44" y="101" transform="rotate(-90 44 101)" dominantBaseline="central">{t('kitchen')}</text><path className="layout-wall" d="M0 154H100 M160 154H260"></path><text x="130" y="182">{t('balcony')}</text><rect className="layout-shell" width="260" height="200"></rect></svg></figure>
</div></article>
      <article className="rounded-2xl border p-6"><p className="text-sm text-muted-foreground">{t('singleHomes')}</p><h3 className="mt-2 text-xl font-semibold">{t('singleTitle')}</h3><p className="mt-3 text-sm text-muted-foreground">{t('singleCopy')}</p><div className={styles.plans}>
<figure><figcaption className="mb-3 text-sm text-muted-foreground">{t('singleLabel')}</figcaption><svg viewBox="0 0 260 452" role="img" aria-hidden="true"><rect className="layout-bedroom" width="260" height="108"></rect><rect className="layout-social" y="108" width="260" height="236"></rect><rect className="layout-bedroom" y="344" width="260" height="108"></rect><rect className="layout-bath" x="0" width="90" height="72"></rect><rect className="layout-toilet" x="0" y="72" width="90" height="36"></rect><rect className="layout-bath" x="0" y="344" width="90" height="108"></rect><path className="layout-wall" d="M90 0V4 M90 28V108 M0 72H90 M0 108H30 M60 108H210 M240 108H260 M90 344V384 M90 412V452 M0 344H210 M240 344H260"></path><rect className="layout-wall" x="90" y="185" width="80" height="22"></rect><text x="175" y="58">{t('bedroom')}</text><text x="45" y="40" dominantBaseline="central">{t('bath')}</text><text x="45" y="90" dominantBaseline="central" className="layout-small">{t('toilet')}</text><text x="130" y="280">{t('living')}</text><text x="130" y="163">{t('kitchen')}</text><text x="175" y="403">{t('bedroom')}</text><text x="45" y="398">{t('bath')}</text><rect className="layout-shell" width="260" height="452"></rect></svg></figure>
</div></article>
    </div>
    <p className="mt-4 text-sm text-muted-foreground">{t('note')}</p>
    <SitePlan />
    <a href="https://casabosquemontoya.com/" target="_blank" rel="noopener noreferrer" className="mt-6 inline-flex items-center gap-1.5 underline underline-offset-4">{t('more')}<ExternalLink className="size-3.5" aria-hidden="true" /></a>
  </section>;
}
