import { useTranslations } from 'next-intl';

export default function SitePlan() {
  const t = useTranslations('rentalQuote.project.sitePlan');
  const trees = [[100,170,14],[145,210,17],[250,175,14],[350,200,10],[380,215,9],[300,260,17],[110,290,15],[175,350,18],[220,385,14],[335,310,7],[450,300,16],[395,360,18],[435,390,14],[310,420,13],[550,165,13],[840,155,13],[845,345,13],[685,325,13],[665,440,12]];
  return <figure className="mt-8 rounded-2xl border bg-card p-4 sm:p-6">
    <h3 className="text-xl font-semibold">{t('title')}</h3>
    <div className="mt-4 overflow-x-auto">
      <svg viewBox="0 0 1000 480" role="img" aria-labelledby="site-plan-title site-plan-description" className="w-full min-w-[600px] text-foreground">
        <title id="site-plan-title">{t('title')}</title>
        <desc id="site-plan-description">{t('description')}</desc>
        <rect x="65" y="10" width="865" height="50" rx="4" className="fill-status-ok/15" />
        <text x="500" y="42" textAnchor="middle" fill="currentColor" fontSize="20" fontFamily="serif">Reserva Montoya</text>
        <g fill="currentColor" className="text-muted-foreground" fontSize="11" letterSpacing="2">
          <text x="500" y="95" textAnchor="middle">CALLE MOURIEL</text>
          <text x="35" y="300" textAnchor="middle" transform="rotate(-90 35 300)">AVENIDA JAUREGUIBERRY</text>
        </g>
        <path d="M700 125H65V455H900V125H750" fill="none" stroke="currentColor" strokeWidth="1" className="text-border" />
        <g className="text-status-ok/25" fill="currentColor">
          {trees.map(([cx,cy,r],i) => <circle key={i} cx={cx} cy={cy} r={r} />)}
          <ellipse cx="405" cy="375" rx="62" ry="40" opacity="0.5" />
        </g>
        <g fill="none" stroke="currentColor" strokeWidth="8" className="text-muted-foreground/35">
          <path d="M730 105V435 M730 195H650 M730 270H790 M730 360H650 M730 405H790 M730 270Q590 275 520 235V155" />
          <circle cx="730" cy="270" r="18" className="fill-card" />
        </g>
        <g fill="currentColor" fontSize="11" textAnchor="middle">
          <text x="405" y="380">{t('playground')}</text>
        </g>
        <g className="fill-background stroke-foreground/60" strokeWidth="1.2">
          <path d="M400 125H560V157H400Z M480 125V157" />
          <rect x="610" y="157" width="75" height="75" />
          <rect x="590" y="290" width="80" height="140" />
          <rect x="570" y="334" width="20" height="52" />
          <rect x="774" y="165" width="80" height="136" />
          <rect x="854" y="205" width="20" height="52" />
          <rect x="787" y="365" width="75" height="75" />
          <path d="M610 166H685 M787 431H862" />
        </g>
        <g fill="currentColor" textAnchor="middle" fontSize="11">
          <text x="440" y="146">{t('laundry')}</text>
          <text x="520" y="146">{t('reception')}</text>
          {[[1,647,190,2],[2,630,350,1],[3,814,225,1],[4,824,395,2]].map(([number,x,y,floors]) => <g key={number}>
            <text x={x} y={y} fontSize="21" fontFamily="serif">{t('house', { number })}</text>
            <text x={x} y={y+24} className="text-muted-foreground">{t('floors', { count: floors })}</text>
          </g>)}
        </g>
      </svg>
    </div>
    <figcaption className="mt-3 text-sm text-muted-foreground">{t('note')}</figcaption>
  </figure>;
}
