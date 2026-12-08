import { useId } from "react";

/** Matte derivative of the owner artwork (assets/winter/skm-hat-matte-v1-*). Colours come from --winter-* tokens. */
export function WinterHat() {
  const id = useId();
  return <span className="winter-hat" aria-hidden="true">
    <svg viewBox="-16 -64 224 136" fill="none" focusable="false">
      <defs>
        <linearGradient id={`${id}-gCap`} x1="0" y1="0" x2="1" y2="0.6">
          <stop offset="0" style={{ stopColor: "var(--winter-cap-lit)" }}/>
          <stop offset=".5" style={{ stopColor: "var(--winter-cap-base)" }}/>
          <stop offset="1" style={{ stopColor: "var(--winter-cap-shade)" }}/>
        </linearGradient>
        <linearGradient id={`${id}-gBrim`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--winter-fur-lit)" }}/>
          <stop offset=".55" style={{ stopColor: "var(--winter-fur-base)" }}/>
          <stop offset="1" style={{ stopColor: "var(--winter-fur-shade)" }}/>
        </linearGradient>
        <radialGradient id={`${id}-gPom`} cx=".36" cy=".32" r=".75">
          <stop offset="0" style={{ stopColor: "var(--winter-fur-lit)" }}/>
          <stop offset=".6" style={{ stopColor: "var(--winter-fur-base)" }}/>
          <stop offset="1" style={{ stopColor: "var(--winter-fur-shade)" }}/>
        </radialGradient>
        <filter id={`${id}-blur`} x="-10%" y="-60%" width="120%" height="220%">
          <feGaussianBlur stdDeviation="2.4"/>
        </filter>
        <filter id={`${id}-blur2`} x="-20%" y="-40%" width="140%" height="180%">
          <feGaussianBlur stdDeviation="1.8"/>
        </filter>
      </defs>
      <g id={`${id}-skm-hat`} transform="translate(0 -4)">
        <g transform="translate(98 56)">
          <g className="winter-hat-pivot winter-hat-hover">
            <g className="winter-hat-pivot winter-hat-press">
              <g className="winter-hat-pivot winter-hat-idle">
                <g className="winter-hat-flex" id={`${id}-cap-wind`}>
                  <g transform="translate(-98 -56)">
                    <g id={`${id}-cap-motion`} className="winter-hat-cloth">
                      <g id={`${id}-fabric`}>
                        <path d="M17,52 C9,12 46,-23 98,-26 C142,-28 178,-8 190,30 C181,19 167,15 156,20 C168,30 176,42 181,52 C150,45 120,41 98,41 C66,41 36,46 17,52 Z" fill={`url(#${id}-gCap)`}/>
                        <g fill="none" strokeLinecap="round">
                          <path d="M52,44 C40,20 58,-6 82,-20" style={{ stroke: "var(--winter-cap-shade)" }} strokeOpacity=".8" strokeWidth="5.5"/>
                          <path d="M96,42 C92,18 104,-6 126,-18" style={{ stroke: "var(--winter-cap-shade)" }} strokeOpacity=".75" strokeWidth="5"/>
                          <path d="M142,46 C142,36 150,28 160,22" style={{ stroke: "var(--winter-cap-shade)" }} strokeOpacity=".85" strokeWidth="5"/>
                          <path d="M30,36 C32,12 56,-12 80,-22" style={{ stroke: "var(--winter-cap-stitch)" }} strokeOpacity=".25" strokeWidth="3.5"/>
                          <path d="M112,-27 C140,-26 166,-12 180,12" style={{ stroke: "var(--winter-cap-stitch)" }} strokeOpacity=".22" strokeWidth="3"/>
                          <path d="M60,-14 C80,-22 104,-24 124,-20" style={{ stroke: "var(--winter-cap-stitch)" }} strokeOpacity=".2" strokeWidth="2.4"/>
                        </g>
                        <path d="M156,20 C168,30 176,42 181,52 L160,48 C160,38 158,28 156,20Z" style={{ fill: "var(--winter-cap-shade)" }} fillOpacity=".4"/>
                      </g>
                      <path className="winter-hat-neck" d="M176,23 C180,25 183,28 187,32" fill="none" strokeLinecap="round" strokeWidth="8.5" style={{ stroke: "var(--winter-cap-base)" }}/>
                      <g transform="translate(184 30)">
                        <g className="winter-hat-pivot winter-hat-pom-comp"><g className="winter-hat-pivot winter-hat-pom-hover">
                          <g className="winter-hat-pivot winter-hat-pom">
                            <g className="winter-hat-tip" id={`${id}-pom-wind`}>
                              <g transform="translate(-184 -30)">
                                <g id={`${id}-pompom`}>
                                  <path d="M201.08,33.00 L201.53,34.41 L201.72,35.90 L201.60,37.41 L201.15,38.85 L200.40,40.16 L199.37,41.27 L198.14,42.14 L196.77,42.74 L195.34,43.08 L194.07,43.52 L193.04,44.56 L191.84,45.43 L190.47,46.07 L189.00,46.41 L187.49,46.41 L186.01,46.09 L184.65,45.44 L183.45,44.53 L182.46,43.41 L181.68,42.18 L180.62,41.38 L179.30,40.73 L178.09,39.85 L177.07,38.75 L176.30,37.44 L175.84,36.00 L175.72,34.50 L175.92,33.00 L176.42,31.58 L177.17,30.30 L178.09,29.18 L178.17,27.78 L178.37,26.32 L178.83,24.89 L179.58,23.58 L180.59,22.46 L181.83,21.59 L183.23,21.02 L184.72,20.76 L186.22,20.80 L187.66,21.11 L189.00,21.38 L190.36,20.89 L191.83,20.62 L193.33,20.62 L194.81,20.94 L196.18,21.57 L197.38,22.49 L198.34,23.66 L199.04,24.99 L199.46,26.43 L199.63,27.88 L200.13,29.11 L201.04,30.25 L201.76,31.56Z" fill="#5a6b88" fillOpacity=".35" filter={`url(#${id}-blur2)`} transform="translate(0 1.5)"/>
                                  <path d="M201.08,33.00 L201.53,34.41 L201.72,35.90 L201.60,37.41 L201.15,38.85 L200.40,40.16 L199.37,41.27 L198.14,42.14 L196.77,42.74 L195.34,43.08 L194.07,43.52 L193.04,44.56 L191.84,45.43 L190.47,46.07 L189.00,46.41 L187.49,46.41 L186.01,46.09 L184.65,45.44 L183.45,44.53 L182.46,43.41 L181.68,42.18 L180.62,41.38 L179.30,40.73 L178.09,39.85 L177.07,38.75 L176.30,37.44 L175.84,36.00 L175.72,34.50 L175.92,33.00 L176.42,31.58 L177.17,30.30 L178.09,29.18 L178.17,27.78 L178.37,26.32 L178.83,24.89 L179.58,23.58 L180.59,22.46 L181.83,21.59 L183.23,21.02 L184.72,20.76 L186.22,20.80 L187.66,21.11 L189.00,21.38 L190.36,20.89 L191.83,20.62 L193.33,20.62 L194.81,20.94 L196.18,21.57 L197.38,22.49 L198.34,23.66 L199.04,24.99 L199.46,26.43 L199.63,27.88 L200.13,29.11 L201.04,30.25 L201.76,31.56Z" fill={`url(#${id}-gPom)`} style={{ stroke: "var(--winter-fur-edge)" }} strokeWidth="1.1" strokeLinejoin="round"/>
                                  <path d="M183,41 C191,44 198,37 199,30" fill="none" style={{ stroke: "var(--winter-fur-edge)" }} strokeOpacity=".6" strokeWidth="2.4" strokeLinecap="round"/>
                                </g>
                              </g>
                            </g>
                          </g>
                        </g></g>
                      </g>
                    </g>
                  </g>
                </g>
              </g>
            </g>
          </g>
        </g>
        <g id={`${id}-contact-shadow`} className="winter-hat-contact-shadow">
          <path d="M10.26,54.24 L10.67,51.91 L11.29,49.74 L12.21,47.62 L13.45,45.60 L14.99,43.71 L16.82,42.00 L18.90,40.48 L21.21,39.14 L23.68,37.97 L25.77,36.07 L28.01,34.17 L30.50,32.43 L33.24,30.94 L36.21,29.73 L39.39,28.83 L42.74,28.21 L46.11,27.49 L49.30,25.87 L52.66,24.47 L56.21,23.42 L59.92,22.78 L63.76,22.54 L67.69,22.61 L71.53,21.70 L75.42,20.63 L79.42,19.95 L83.51,19.75 L87.66,20.04 L91.83,20.66 L96.00,20.08 L100.20,19.53 L104.37,19.42 L108.49,19.83 L112.52,20.69 L116.46,21.79 L120.50,21.51 L124.47,21.52 L128.34,21.94 L132.08,22.81 L135.65,24.06 L139.07,25.56 L142.63,26.14 L146.17,26.59 L149.56,27.34 L152.76,28.44 L155.74,29.86 L158.49,31.54 L161.02,33.38 L163.66,34.76 L166.41,35.78 L168.99,37.01 L171.33,38.45 L173.42,40.11 L175.22,41.96 L176.74,43.95 L177.96,46.04 L178.91,48.17 L179.81,50.20 L181.09,52.01 L182.11,53.89 L184.16,54.34 L185.72,55.64 L186.56,57.46 L186.61,59.49 L185.90,61.43 L184.46,62.99 L182.44,63.89 L180.01,63.92 L177.93,62.81 L175.65,62.10 L173.18,61.83 L170.70,61.50 L168.20,61.08 L165.69,60.52 L163.19,59.80 L160.68,58.93 L158.17,57.92 L155.63,56.80 L153.01,55.88 L150.17,55.77 L147.31,55.61 L144.45,55.32 L141.61,54.86 L138.77,54.22 L135.93,53.40 L133.08,52.45 L130.20,51.42 L127.14,51.50 L124.06,51.60 L120.99,51.58 L117.92,51.37 L114.86,50.96 L111.79,50.37 L108.69,49.64 L105.56,49.07 L102.37,49.54 L99.19,49.95 L96.00,50.20 L92.82,50.25 L89.64,50.10 L86.47,49.79 L83.29,49.38 L80.17,49.70 L77.10,50.50 L74.06,51.18 L71.02,51.68 L67.99,51.99 L64.94,52.11 L61.90,52.08 L58.85,51.99 L55.96,52.76 L53.15,53.78 L50.36,54.67 L47.56,55.41 L44.77,55.96 L41.96,56.34 L39.15,56.58 L36.35,56.74 L33.66,57.24 L31.18,58.39 L28.72,59.46 L26.28,60.41 L23.84,61.21 L21.41,61.86 L18.98,62.37 L16.56,62.77 L14.16,63.08 L11.95,63.32 L9.78,63.27 L7.89,62.58 L6.44,61.25 L5.61,59.46 L5.49,57.47 L6.18,55.57 L7.69,54.09Z" fill="#2b1517" fillOpacity=".4" filter={`url(#${id}-blur2)`} transform="translate(0 2.5)"/>
          <path d="M180,64 C158,57 128,49.5 96,49.5 C64,49.5 34,57 12,64" fill="none" stroke="#2a0408" strokeOpacity=".4" strokeWidth="6" strokeLinecap="round" transform="translate(0 3)" filter={`url(#${id}-blur)`}/>
        </g>
        <g id={`${id}-brim`} className="winter-hat-band">
          <path d="M10.26,54.24 L10.67,51.91 L11.29,49.74 L12.21,47.62 L13.45,45.60 L14.99,43.71 L16.82,42.00 L18.90,40.48 L21.21,39.14 L23.68,37.97 L25.77,36.07 L28.01,34.17 L30.50,32.43 L33.24,30.94 L36.21,29.73 L39.39,28.83 L42.74,28.21 L46.11,27.49 L49.30,25.87 L52.66,24.47 L56.21,23.42 L59.92,22.78 L63.76,22.54 L67.69,22.61 L71.53,21.70 L75.42,20.63 L79.42,19.95 L83.51,19.75 L87.66,20.04 L91.83,20.66 L96.00,20.08 L100.20,19.53 L104.37,19.42 L108.49,19.83 L112.52,20.69 L116.46,21.79 L120.50,21.51 L124.47,21.52 L128.34,21.94 L132.08,22.81 L135.65,24.06 L139.07,25.56 L142.63,26.14 L146.17,26.59 L149.56,27.34 L152.76,28.44 L155.74,29.86 L158.49,31.54 L161.02,33.38 L163.66,34.76 L166.41,35.78 L168.99,37.01 L171.33,38.45 L173.42,40.11 L175.22,41.96 L176.74,43.95 L177.96,46.04 L178.91,48.17 L179.81,50.20 L181.09,52.01 L182.11,53.89 L184.16,54.34 L185.72,55.64 L186.56,57.46 L186.61,59.49 L185.90,61.43 L184.46,62.99 L182.44,63.89 L180.01,63.92 L177.93,62.81 L175.65,62.10 L173.18,61.83 L170.70,61.50 L168.20,61.08 L165.69,60.52 L163.19,59.80 L160.68,58.93 L158.17,57.92 L155.63,56.80 L153.01,55.88 L150.17,55.77 L147.31,55.61 L144.45,55.32 L141.61,54.86 L138.77,54.22 L135.93,53.40 L133.08,52.45 L130.20,51.42 L127.14,51.50 L124.06,51.60 L120.99,51.58 L117.92,51.37 L114.86,50.96 L111.79,50.37 L108.69,49.64 L105.56,49.07 L102.37,49.54 L99.19,49.95 L96.00,50.20 L92.82,50.25 L89.64,50.10 L86.47,49.79 L83.29,49.38 L80.17,49.70 L77.10,50.50 L74.06,51.18 L71.02,51.68 L67.99,51.99 L64.94,52.11 L61.90,52.08 L58.85,51.99 L55.96,52.76 L53.15,53.78 L50.36,54.67 L47.56,55.41 L44.77,55.96 L41.96,56.34 L39.15,56.58 L36.35,56.74 L33.66,57.24 L31.18,58.39 L28.72,59.46 L26.28,60.41 L23.84,61.21 L21.41,61.86 L18.98,62.37 L16.56,62.77 L14.16,63.08 L11.95,63.32 L9.78,63.27 L7.89,62.58 L6.44,61.25 L5.61,59.46 L5.49,57.47 L6.18,55.57 L7.69,54.09Z" fill={`url(#${id}-gBrim)`} style={{ stroke: "var(--winter-fur-edge)" }} strokeWidth="1.2" strokeLinejoin="round"/>
          <path d="M180,64 C158,57 128,49.5 96,49.5 C64,49.5 34,57 12,64" fill="none" stroke="#b9b1a8" strokeOpacity=".6" strokeWidth="2.2" strokeLinecap="round" transform="translate(0 -3)"/>
        </g>
      </g>
    </svg>
  </span>;
}
