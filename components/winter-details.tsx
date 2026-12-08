export function WinterHat() {
  return <span className="winter-hat" aria-hidden="true">
    <svg viewBox="0 0 120 76" fill="none" focusable="false">
      <defs>
        <linearGradient id="skm-hat-fabric" x1="28" y1="22" x2="89" y2="65" gradientUnits="userSpaceOnUse">
          <stop stopColor="#f4424b"/><stop offset=".48" stopColor="#dc1028"/><stop offset="1" stopColor="#9b1024"/>
        </linearGradient>
        <linearGradient id="skm-hat-fur" x1="54" y1="50" x2="54" y2="69" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fff"/><stop offset=".58" stopColor="#f4f4f1"/><stop offset="1" stopColor="#cbd2d6"/>
        </linearGradient>
      </defs>
      <g className="winter-hat-flex"><g className="winter-hat-cloth">
        <path d="M14 61C12 43 23 25 43 23C64 20 77 30 88 37C95 42 100 39 104 42C110 47 108 56 101 57C91 57 86 47 79 44C86 52 88 57 89 63Z" fill="url(#skm-hat-fabric)" stroke="#a4182a" strokeWidth=".8"/>
        <path d="M46 25C33 31 26 41 25 54L18 58C17 43 28 28 46 25Z" fill="#ff9a96" opacity=".2"/>
        <path d="M64 29C74 36 79 48 78 59L89 63C87 54 84 48 79 44C88 48 91 56 101 57C89 51 84 36 64 29Z" fill="#830c21" opacity=".3"/>
        <path d="M43 48C45 42 49 37 53 34M65 53C64 48 62 44 59 42" stroke="#a81129" strokeWidth="1.1" strokeLinecap="round" opacity=".45"/>
        <g className="winter-hat-tip"><g className="winter-hat-pom">
          <path d="M103 39C105 37 108 38 109 40C112 40 114 43 113 45C116 48 114 51 112 52C112 56 109 57 106 56C103 58 100 56 99 54C95 53 95 50 97 48C95 45 97 42 100 42C100 40 101 39 103 39Z" fill="url(#skm-hat-fur)"/>
          <path d="M101 47Q104 43 108 44M104 52L109 49" stroke="#cbd3d9" strokeWidth=".8" strokeLinecap="round" opacity=".7"/>
        </g></g>
      </g></g>
      <path d="M10 59Q57 49 105 60L105 69Q56 62 10 70Z" fill="#38121b" opacity=".2"/>
      <g className="winter-hat-band">
        <path d="M12 55C25 50 42 49 56 50C75 50 92 52 104 57Q109 58 108 63Q110 67 105 68Q97 65 93 66Q79 63 72 64Q58 62 50 64Q34 63 27 66Q17 65 10 69Q6 68 7 63Q5 58 12 55Z" fill="url(#skm-hat-fur)" stroke="#d7dce0" strokeWidth=".6"/>
        <path d="M15 57Q55 48 101 59" stroke="#fff" strokeWidth="2.1" strokeLinecap="round"/>
        <path d="M19 62L22 59M39 59L41 56M64 59L65 56M88 61L90 59" stroke="#cbd2d6" strokeWidth=".75" strokeLinecap="round" opacity=".65"/>
      </g>
    </svg>
  </span>;
}
