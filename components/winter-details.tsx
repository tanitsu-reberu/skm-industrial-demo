import { useId } from "react";

const CAP_PATH =
  "M17,52 C9,12 46,-23 98,-26 C142,-28 178,-8 190,30 C181,19 167,15 156,20 C168,30 176,42 181,52 C150,45 120,41 98,41 C66,41 36,46 17,52 Z";

/** Smooth cubic-bezier brim with gentle waves — crisp and velvety at 44–56 px, no jagged teeth. */
const BRIM_PATH =
  "M10,54 C11,40 22,31 36,28 C52,24 68,20 84,19 C100,18 116,19 132,22 C148,25 164,31 176,41 C181,46 184,50 185,55 C188,58 187,64 180,64 C166,61 150,55 132,52 C114,49 96,49 78,51 C60,53 42,57 24,62 C17,64 12,64 10,63 C5,62 4,56 10,54 Z";

/** Smooth fluffy pompom (7 rounded lobes, Catmull-Rom cubic Beziers) around (189, 33). */
const POM_PATH =
  "M201.40,33.00 C201.76,33.92 202.37,35.11 202.16,36.00 C201.96,36.90 200.89,37.71 200.17,38.38 C199.45,39.05 198.41,39.33 197.83,40.05 C197.26,40.76 197.23,41.84 196.73,42.69 C196.24,43.55 195.69,44.76 194.86,45.16 C194.03,45.56 192.74,45.23 191.76,45.09 C190.78,44.95 189.92,44.30 189.00,44.30 C188.08,44.30 187.22,44.95 186.24,45.09 C185.26,45.23 183.97,45.56 183.14,45.16 C182.31,44.76 181.76,43.55 181.27,42.69 C180.77,41.84 180.74,40.76 180.17,40.05 C179.59,39.33 178.55,39.05 177.83,38.38 C177.11,37.71 176.04,36.90 175.84,36.00 C175.63,35.11 176.24,33.92 176.60,33.00 C176.96,32.08 177.78,31.38 177.98,30.49 C178.19,29.59 177.75,28.60 177.83,27.62 C177.90,26.64 177.87,25.30 178.45,24.58 C179.02,23.86 180.33,23.60 181.27,23.31 C182.21,23.01 183.27,23.22 184.10,22.82 C184.93,22.42 185.42,21.46 186.24,20.91 C187.06,20.36 188.08,19.50 189.00,19.50 C189.92,19.50 190.94,20.36 191.76,20.91 C192.58,21.46 193.07,22.42 193.90,22.82 C194.73,23.22 195.79,23.01 196.73,23.31 C197.67,23.60 198.98,23.86 199.55,24.58 C200.13,25.30 200.10,26.64 200.17,27.62 C200.25,28.60 199.81,29.59 200.02,30.49 C200.22,31.38 201.04,32.08 201.40,33.00 Z";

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
        <linearGradient id={`${id}-gGlint`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0"/>
          <stop offset=".5" stopColor="#ffffff" stopOpacity=".16"/>
          <stop offset="1" stopColor="#ffffff" stopOpacity="0"/>
        </linearGradient>
        <clipPath id={`${id}-clipCap`}>
          <path d={CAP_PATH}/>
        </clipPath>
        <linearGradient id={`${id}-gBrim`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--winter-fur-lit)" }}/>
          <stop offset=".58" style={{ stopColor: "var(--winter-fur-base)" }}/>
          <stop offset="1" style={{ stopColor: "var(--winter-fur-shade)" }}/>
        </linearGradient>
        <radialGradient id={`${id}-gPom`} cx=".38" cy=".32" r=".72">
          <stop offset="0" style={{ stopColor: "var(--winter-fur-lit)" }}/>
          <stop offset=".62" style={{ stopColor: "var(--winter-fur-base)" }}/>
          <stop offset="1" style={{ stopColor: "var(--winter-fur-shade)" }}/>
        </radialGradient>
        <radialGradient id={`${id}-gPomJoint`} cx=".16" cy=".36" r=".56">
          <stop offset="0" stopColor="#8f1d24" stopOpacity=".50"/>
          <stop offset=".48" stopColor="#8f1d24" stopOpacity=".20"/>
          <stop offset="1" stopColor="#8f1d24" stopOpacity="0"/>
        </radialGradient>
        <filter id={`${id}-blur`} x="-15%" y="-80%" width="130%" height="260%">
          <feGaussianBlur stdDeviation="3.2"/>
        </filter>
        <filter id={`${id}-blur2`} x="-20%" y="-40%" width="140%" height="180%">
          <feGaussianBlur stdDeviation="2.0"/>
        </filter>
      </defs>
      {/* Lifted 2-3 CSS px at 44-56 px so the red emblem inside the circle breathes freely */}
      <g id={`${id}-skm-hat`} transform="translate(0 -11)">
        <g transform="translate(98 56)">
          <g className="winter-hat-pivot winter-hat-hover">
            <g className="winter-hat-pivot winter-hat-press">
              <g className="winter-hat-pivot winter-hat-idle">
                <g className="winter-hat-flex" id={`${id}-cap-wind`}>
                  <g transform="translate(-98 -56)">
                    <g id={`${id}-cap-motion`} className="winter-hat-cloth">
                      <g id={`${id}-fabric`}>
                        <path d={CAP_PATH} fill={`url(#${id}-gCap)`}/>
                        <g className="winter-hat-folds" fill="none" strokeLinecap="round">
                          <path d="M52,44 C40,20 58,-6 82,-20" style={{ stroke: "var(--winter-cap-fold)" }} strokeOpacity=".92" strokeWidth="6.2"/>
                          <path d="M96,42 C92,18 104,-6 126,-18" style={{ stroke: "var(--winter-cap-fold)" }} strokeOpacity=".88" strokeWidth="5.8"/>
                          <path d="M142,46 C142,36 150,28 160,22" style={{ stroke: "var(--winter-cap-fold)" }} strokeOpacity=".92" strokeWidth="5.5"/>
                          <path d="M30,36 C32,12 56,-12 80,-22" style={{ stroke: "var(--winter-cap-stitch)" }} strokeOpacity=".36" strokeWidth="3.8"/>
                          <path d="M112,-27 C140,-26 166,-12 180,12" style={{ stroke: "var(--winter-cap-stitch)" }} strokeOpacity=".32" strokeWidth="3.2"/>
                          <path d="M60,-14 C80,-22 104,-24 124,-20" style={{ stroke: "var(--winter-cap-stitch)" }} strokeOpacity=".34" strokeWidth="2.8"/>
                        </g>
                        <g clipPath={`url(#${id}-clipCap)`}>
                          <g className="winter-hat-glint">
                            <rect x="-45" y="-50" width="38" height="120" fill={`url(#${id}-gGlint)`} transform="skewX(-22)"/>
                          </g>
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
                                  <path d={POM_PATH} fill="#5b6d8a" fillOpacity=".22" filter={`url(#${id}-blur2)`} transform="translate(0 1.8)"/>
                                  <path d={POM_PATH} fill={`url(#${id}-gPom)`} style={{ stroke: "var(--winter-fur-edge)" }} strokeWidth=".9" strokeLinejoin="round"/>
                                  {/* Contact shading + subtle warm red bounce where the pompom meets the red tip */}
                                  <path d={POM_PATH} fill={`url(#${id}-gPomJoint)`}/>
                                  <path d="M177,28 C179,32 180,36 179,39" fill="none" stroke="#64060d" strokeOpacity=".28" strokeWidth="2.2" strokeLinecap="round"/>
                                  <path d="M183,41 C191,44 198,37 199,30" fill="none" style={{ stroke: "var(--winter-fur-edge)" }} strokeOpacity=".45" strokeWidth="2.0" strokeLinecap="round"/>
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
        {/* Soft, light cool-tinted shadow on the white icon circle — no muddy dark stripe at 44 px */}
        <g id={`${id}-contact-shadow`} className="winter-hat-contact-shadow">
          <path d="M180,64 C158,57 128,49.5 96,49.5 C64,49.5 34,57 12,64" fill="none" stroke="#6b7c99" strokeOpacity=".24" strokeWidth="5.5" strokeLinecap="round" transform="translate(0 3.2)" filter={`url(#${id}-blur)`}/>
        </g>
        <g id={`${id}-brim`} className="winter-hat-band">
          <path d={BRIM_PATH} fill={`url(#${id}-gBrim)`} style={{ stroke: "var(--winter-fur-edge)" }} strokeWidth=".95" strokeLinejoin="round"/>
          <path d="M180,64 C158,57 128,49.5 96,49.5 C64,49.5 34,57 12,64" fill="none" stroke="#c5beb6" strokeOpacity=".5" strokeWidth="2.0" strokeLinecap="round" transform="translate(0 -3)"/>
        </g>
      </g>
    </svg>
  </span>;
}
