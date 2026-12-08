export function SnowCap() {
  return <span className="snow-cap" aria-hidden="true">
    <svg viewBox="0 0 200 14" preserveAspectRatio="none" focusable="false">
      <path d="M0 0H200V5C186 3 182 8 168 7S149 3 134 6S111 10 95 6S74 3 59 7S38 9 23 5S8 8 0 5Z" fill="#d5e0e9" />
      <path d="M0 0H200V3C183 2 179 6 166 5S149 2 134 4S111 7 96 4S73 1 58 5S37 6 23 3S8 5 0 3Z" fill="#f5f8fc" />
    </svg>
  </span>;
}

export function WinterHat() {
  return <span className="winter-hat" aria-hidden="true">
    <svg viewBox="0 0 72 52" fill="none" focusable="false">
      <g className="winter-hat-crown">
        <path d="M12 37C14 17 20 9 31 8C43 7 45 21 58 20C54 30 44 31 37 26C32 29 30 34 29 39Z" fill="#e30613" />
        <path d="M20 31C22 23 25 17 30 14M34 14C37 21 39 25 45 26" stroke="#ff6670" strokeWidth="2" strokeLinecap="round" opacity=".55" />
        <g className="winter-hat-pom">
          <path d="M58 14L60 17L64 17L64 21L67 24L64 27L64 31L60 31L57 34L54 31L50 31L50 27L47 24L50 21L50 17L54 17Z" fill="#f5f8fc" />
          <path d="M57 18V29M52 21L62 27M52 27L62 21" stroke="#b6c8d8" strokeWidth="1.3" strokeLinecap="round" />
        </g>
      </g>
      <path d="M9 35C17 31 30 33 37 38L34 47C25 43 16 42 7 45Z" fill="#f5f8fc" />
      <path d="M11 40C19 37 27 39 33 42" stroke="#c2d1df" strokeWidth="2" strokeLinecap="round" />
    </svg>
  </span>;
}
