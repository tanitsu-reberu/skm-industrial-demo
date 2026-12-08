export function WinterHat() {
  return <span className="winter-hat" aria-hidden="true">
    <svg viewBox="0 0 100 78" fill="none" focusable="false">
      <defs>
        <linearGradient id="skm-hat-fabric" x1="20" y1="16" x2="76" y2="62" gradientUnits="userSpaceOnUse">
          <stop stopColor="#f54850"/><stop offset=".42" stopColor="#e30620"/><stop offset="1" stopColor="#94051a"/>
        </linearGradient>
        <linearGradient id="skm-hat-fur" x1="36" y1="54" x2="37" y2="73" gradientUnits="userSpaceOnUse">
          <stop stopColor="#ffffff"/><stop offset=".6" stopColor="#f3f5f7"/><stop offset="1" stopColor="#c7d1dc"/>
        </linearGradient>
      </defs>
      <g className="winter-hat-flex"><g className="winter-hat-cloth">
        <path d="M13 60C12 43 22 20 40 14C57 9 65 22 70 30C74 36 81 30 85 34C90 40 88 47 82 49C73 52 65 39 61 36C57 43 63 55 69 61Z" fill="url(#skm-hat-fabric)" stroke="#9f0a20" strokeWidth="1"/>
        <path d="M62 35C58 31 55 25 47 23C57 30 48 46 44 57L68 61C61 52 57 43 62 35Z" fill="#8c0018" opacity=".28"/>
        <path d="M23 51C23 39 29 25 40 21C34 24 31 37 31 48" stroke="#f77a80" strokeWidth="1.7" strokeLinecap="round" opacity=".42"/>
        <path d="M35 54C36 44 39 36 42 31M52 53C49 48 48 43 49 37" stroke="#a40019" strokeWidth="1.7" strokeLinecap="round" opacity=".55"/>
        <path d="M71 32C74 37 79 40 83 39" stroke="#ff8089" strokeWidth="1.6" strokeLinecap="round" opacity=".55"/>
        <g className="winter-hat-tip"><g className="winter-hat-pom">
          <path d="M84 40C86 37 89 39 90 40C94 39 95 43 94 45C98 47 95 50 94 51C95 55 91 56 89 55C87 58 83 56 82 54C78 54 78 50 79 48C77 45 80 42 82 43Z" fill="url(#skm-hat-fur)"/>
          <path d="M83 47L87 45M88 51L91 48M84 52L86 50" stroke="#bac8d4" strokeWidth=".9" strokeLinecap="round"/>
        </g></g>
      </g></g>
      <g className="winter-hat-band"><path d="M10 58C25 51 54 51 72 59L76 68C57 64 25 64 9 70Z" fill="#57101a" opacity=".25"/>
      <path d="M10 56Q12 53 16 55Q19 51 23 54Q26 51 30 53Q33 50 38 53Q42 50 46 53Q51 51 55 54Q60 52 63 55Q69 53 72 57Q77 57 77 62L77 69Q74 73 70 69Q65 71 62 68Q57 70 53 67Q48 69 44 66Q39 68 35 66Q29 68 25 67Q20 70 17 68Q12 72 8 68L8 61Q7 57 10 56Z" fill="url(#skm-hat-fur)" stroke="#d7dee5" strokeWidth=".6"/>
      <path d="M14 59Q39 53 69 60" stroke="white" strokeWidth="2.3" strokeLinecap="round"/>
      <path d="M15 64Q17 61 19 63M30 59Q32 61 34 60M47 61Q48 63 51 62M64 64Q67 65 69 63" stroke="#cbd5de" strokeWidth=".7" strokeLinecap="round" opacity=".75"/>
      </g>
    </svg>
  </span>;
}
