import { useId } from "react";
import { capPath } from "./winter-hat/hat-shape";

const CAP_PATH = capPath();

/** Smooth cubic-bezier brim with gentle waves — crisp and velvety at 44–56 px, no jagged teeth. */
const BRIM_PATH =
  "M10,54 C11,40 22,31 36,28 C52,24 68,20 84,19 C100,18 116,19 132,22 C148,25 164,31 176,41 C181,46 184,50 185,55 C188,58 187,64 180,64 C166,61 150,55 132,52 C114,49 96,49 78,51 C60,53 42,57 24,62 C17,64 12,64 10,63 C5,62 4,56 10,54 Z";

/** Top edge of the brim only — used for the soft shadow the fur casts on the cap. */
const BRIM_TOP =
  "M10,54 C11,40 22,31 36,28 C52,24 68,20 84,19 C100,18 116,19 132,22 C148,25 164,31 176,41";

const BRIM_SEAM = "M180,64 C158,57 128,49.5 96,49.5 C64,49.5 34,57 12,64";

/** Smooth fluffy pompom (7 rounded lobes, Catmull-Rom cubic Beziers) around (189, 33). */
const POM_PATH =
  "M201.40,33.00 C201.76,33.92 202.37,35.11 202.16,36.00 C201.96,36.90 200.89,37.71 200.17,38.38 C199.45,39.05 198.41,39.33 197.83,40.05 C197.26,40.76 197.23,41.84 196.73,42.69 C196.24,43.55 195.69,44.76 194.86,45.16 C194.03,45.56 192.74,45.23 191.76,45.09 C190.78,44.95 189.92,44.30 189.00,44.30 C188.08,44.30 187.22,44.95 186.24,45.09 C185.26,45.23 183.97,45.56 183.14,45.16 C182.31,44.76 181.76,43.55 181.27,42.69 C180.77,41.84 180.74,40.76 180.17,40.05 C179.59,39.33 178.55,39.05 177.83,38.38 C177.11,37.71 176.04,36.90 175.84,36.00 C175.63,35.11 176.24,33.92 176.60,33.00 C176.96,32.08 177.78,31.38 177.98,30.49 C178.19,29.59 177.75,28.60 177.83,27.62 C177.90,26.64 177.87,25.30 178.45,24.58 C179.02,23.86 180.33,23.60 181.27,23.31 C182.21,23.01 183.27,23.22 184.10,22.82 C184.93,22.42 185.42,21.46 186.24,20.91 C187.06,20.36 188.08,19.50 189.00,19.50 C189.92,19.50 190.94,20.36 191.76,20.91 C192.58,21.46 193.07,22.42 193.90,22.82 C194.73,23.22 195.79,23.01 196.73,23.31 C197.67,23.60 198.98,23.86 199.55,24.58 C200.13,25.30 200.10,26.64 200.17,27.62 C200.25,28.60 199.81,29.59 200.02,30.49 C200.22,31.38 201.04,32.08 201.40,33.00 Z";

/**
 * v4 of the matte owner hat. Same artwork, palette tokens and viewBox as v1 (drop-in), with:
 *  - depth: contact shadow of the fur on the cap, fold ridges, soft specular, fur fuzz;
 *  - one transform per rigid part (cap / pompom) driven by CSS variables from hat-motion.ts, and a cap whose tip really bends (path updated by the controller, see data-hat-cap);
 *  - snow flakes (data-hat-flake) that the controller shakes off the cuff and pompom;
 *  - parallax layers (folds, glint, cuff) so the hat reads as a slightly 3D object when the pointer moves.
 * Colours come from --winter-* tokens.
 */
export function WinterHat() {
  const id = useId();
  const ref = (name: string) => `url(#${id}-${name})`;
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
        <linearGradient id={`${id}-gVol`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff6a6e" stopOpacity=".26"/>
          <stop offset=".38" stopColor="#ff6a6e" stopOpacity="0"/>
          <stop offset=".72" stopColor="#1f0003" stopOpacity="0"/>
          <stop offset="1" stopColor="#1f0003" stopOpacity=".34"/>
        </linearGradient>
        <radialGradient id={`${id}-gSpec`} cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#ffffff" stopOpacity=".24"/>
          <stop offset="1" stopColor="#ffffff" stopOpacity="0"/>
        </radialGradient>
        <clipPath id={`${id}-clipCap`}>
          <path d={CAP_PATH} data-hat-cap=""/>
        </clipPath>
        <clipPath id={`${id}-clipBrim`}>
          <path d={BRIM_PATH}/>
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
        <filter id={`${id}-blurAo`} x="-10%" y="-60%" width="120%" height="220%">
          <feGaussianBlur stdDeviation="2.6"/>
        </filter>
      </defs>
      {/* Lifted 2-3 CSS px at 44-56 px so the red emblem inside the circle breathes freely */}
      <g transform="translate(0 -11)">
        <g transform="translate(98 56)">
          {/* One rigid body: lift, sway, skew and squash all come from --hat-* variables. */}
          <g className="winter-hat-cap">
            <g transform="translate(-98 -56)">
              <g className="winter-hat-cloth">
                <g>
                  <path d={CAP_PATH} fill={ref("gCap")} data-hat-cap=""/>
                  <g clipPath={ref("clipCap")}>
                    <path d={BRIM_TOP} stroke="#2a0105" strokeOpacity=".55" strokeWidth="11" strokeLinecap="round" transform="translate(0 -4)" filter={ref("blurAo")}/>
                    <rect x="-20" y="-40" width="240" height="100" fill={ref("gVol")}/>
                    <g className="winter-hat-folds" fill="none" strokeLinecap="round">
                      <path d="M52,44 C40,20 58,-6 82,-20" style={{ stroke: "var(--winter-cap-fold)" }} strokeOpacity=".92" strokeWidth="6.2"/>
                      <path d="M96,42 C92,18 104,-6 126,-18" style={{ stroke: "var(--winter-cap-fold)" }} strokeOpacity=".88" strokeWidth="5.8"/>
                      <path d="M142,46 C142,36 150,28 160,22" style={{ stroke: "var(--winter-cap-fold)" }} strokeOpacity=".92" strokeWidth="5.5"/>
                      <path d="M58,44 C47,20 64,-5 87,-18" style={{ stroke: "var(--winter-cap-stitch)" }} strokeOpacity=".2" strokeWidth="2.2"/>
                      <path d="M102,42 C98,19 109,-5 130,-16" style={{ stroke: "var(--winter-cap-stitch)" }} strokeOpacity=".2" strokeWidth="2.2"/>
                      <path d="M30,36 C32,12 56,-12 80,-22" style={{ stroke: "var(--winter-cap-stitch)" }} strokeOpacity=".36" strokeWidth="3.8"/>
                      <path d="M112,-27 C140,-26 166,-12 180,12" style={{ stroke: "var(--winter-cap-stitch)" }} strokeOpacity=".32" strokeWidth="3.2"/>
                      <path d="M60,-14 C80,-22 104,-24 124,-20" style={{ stroke: "var(--winter-cap-stitch)" }} strokeOpacity=".34" strokeWidth="2.8"/>
                    </g>
                    <g className="winter-hat-spec"><ellipse cx="62" cy="-6" rx="26" ry="11" fill={ref("gSpec")} transform="rotate(-28 62 -6)"/></g>
                    <g transform="translate(66 -2)"><g className="winter-hat-spark winter-hat-spark-a"><path d="M0,-6 C.7,-1.4 1.4,-.7 6,0 C1.4,.7 .7,1.4 0,6 C-.7,1.4 -1.4,.7 -6,0 C-1.4,-.7 -.7,-1.4 0,-6Z" fill="#ffffff"/></g></g>
                    <g transform="translate(150 8)"><g className="winter-hat-spark winter-hat-spark-b"><path d="M0,-5 C.6,-1.2 1.2,-.6 5,0 C1.2,.6 .6,1.2 0,5 C-.6,1.2 -1.2,.6 -5,0 C-1.2,-.6 -.6,-1.2 0,-5Z" fill="#ffffff"/></g></g>
                    <g className="winter-hat-glint-shift">
                      <g className="winter-hat-glint">
                        <rect x="-45" y="-50" width="38" height="120" fill={ref("gGlint")} transform="skewX(-22)"/>
                      </g>
                    </g>
                    <path d="M26,30 C30,6 58,-16 98,-21" stroke="#ff7a7f" strokeOpacity=".2" strokeWidth="1.8" strokeLinecap="round"/>
                  </g>
                  <path d="M156,20 C168,30 176,42 181,52 L160,48 C160,38 158,28 156,20Z" style={{ fill: "var(--winter-cap-shade)" }} fillOpacity=".4"/>
                </g>
                <g transform="translate(176 23)">
                  <g className="winter-hat-tip">
                    <g transform="translate(-176 -23)">
                      <path d="M176,23 C180,25 183,28 187,32" fill="none" strokeLinecap="round" strokeWidth="8.5" style={{ stroke: "var(--winter-cap-base)" }}/>
                      <g transform="translate(184 30)">
                        <g className="winter-hat-pom-comp">
                          <g className="winter-hat-pom">
                            <g transform="translate(-184 -30)">
                              <path d={POM_PATH} fill="#5b6d8a" fillOpacity=".22" filter={ref("blur2")} transform="translate(0 1.8)"/>
                              <path d={POM_PATH} fill={ref("gPom")} style={{ stroke: "var(--winter-fur-edge)" }} strokeWidth=".9" strokeLinejoin="round"/>
                              {/* Contact shading + subtle warm red bounce where the pompom meets the red tip */}
                              <path d={POM_PATH} fill={ref("gPomJoint")}/>
                              <path d="M177,28 C179,32 180,36 179,39" fill="none" stroke="#64060d" strokeOpacity=".28" strokeWidth="2.2" strokeLinecap="round"/>
                              <path d="M183,41 C191,44 198,37 199,30" fill="none" style={{ stroke: "var(--winter-fur-edge)" }} strokeOpacity=".45" strokeWidth="2.0" strokeLinecap="round"/>
                              {/* Fur: loose strands inside and a dotted fuzz on the silhouette */}
                              <g fill="none" strokeLinecap="round">
                                <path d="M185,25 C187,27 188,30 187,33" style={{ stroke: "var(--winter-fur-lit)" }} strokeOpacity=".7" strokeWidth="1.3"/>
                                <path d="M192,27 C194,29 195,32 194,35" style={{ stroke: "var(--winter-fur-lit)" }} strokeOpacity=".5" strokeWidth="1.1"/>
                                <path d="M181,34 C183,36 184,39 183,42" style={{ stroke: "var(--winter-fur-shade)" }} strokeOpacity=".4" strokeWidth="1.2"/>
                                <path d="M190,38 C192,40 194,41 196,40" style={{ stroke: "var(--winter-fur-shade)" }} strokeOpacity=".4" strokeWidth="1.2"/>
                              </g>
                              <path d={POM_PATH} fill="none" style={{ stroke: "var(--winter-fur-edge)" }} strokeOpacity=".55" strokeWidth="1.7" strokeLinecap="round" strokeDasharray="0.01 2.7"/>
                            </g>
                          </g>
                        </g>
                      </g>
                    </g>
                  </g>
                </g>
              </g>
            </g>
          </g>
        </g>
        {/* Soft, light cool-tinted shadow on the white icon circle — no muddy dark stripe at 44 px */}
        <g className="winter-hat-contact-shadow">
          <path d={BRIM_SEAM} fill="none" style={{ stroke: "var(--winter-shadow, #6b7c99)" }} strokeOpacity=".24" strokeWidth="5.5" strokeLinecap="round" transform="translate(0 3.2)" filter={ref("blur")}/>
        </g>
        <g className="winter-hat-band">
          <path d={BRIM_PATH} fill={ref("gBrim")} style={{ stroke: "var(--winter-fur-edge)" }} strokeWidth=".95" strokeLinejoin="round"/>
          <g clipPath={ref("clipBrim")}>
            <path d={BRIM_TOP} stroke="#c8202a" strokeOpacity=".2" strokeWidth="8" strokeLinecap="round" transform="translate(0 4)" filter={ref("blurAo")}/>
          </g>
          <path d={BRIM_SEAM} fill="none" stroke="#c5beb6" strokeOpacity=".5" strokeWidth="2.0" strokeLinecap="round" transform="translate(0 -3)"/>
          <path d="M180,64 C166,61 150,55 132,52 C114,49 96,49 78,51 C60,53 42,57 24,62" fill="none" style={{ stroke: "var(--winter-fur-shade)" }} strokeOpacity=".4" strokeWidth="2.4" strokeLinecap="round" transform="translate(0 -1.6)"/>
          {/* Fur clumps and fuzz on the cuff */}
          <g fill="none" strokeLinecap="round">
            <path d="M30,46 C44,40 58,37 74,36" style={{ stroke: "var(--winter-fur-shade)" }} strokeOpacity=".26" strokeWidth="1.7"/>
            <path d="M88,40 C104,37 120,38 134,42" style={{ stroke: "var(--winter-fur-shade)" }} strokeOpacity=".24" strokeWidth="1.7"/>
            <path d="M144,45 C156,46 166,50 174,55" style={{ stroke: "var(--winter-fur-shade)" }} strokeOpacity=".24" strokeWidth="1.6"/>
            <path d="M52,31 C66,27 82,25 98,25" stroke="#ffffff" strokeOpacity=".55" strokeWidth="1.6"/>
          </g>
          <path d={BRIM_PATH} fill="none" style={{ stroke: "var(--winter-fur-edge)" }} strokeOpacity=".5" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="0.01 3.1"/>
        </g>
        <g className="winter-hat-snow" aria-hidden="true">
          {Array.from({ length: 12 }, (_, i) => (
            <circle key={i} data-hat-flake="" cx="100" cy="20" r="3" fill="#ffffff" fillOpacity="0" stroke="#aebdd6" strokeOpacity="0" strokeWidth=".9"/>
          ))}
        </g>
      </g>
    </svg>
  </span>;
}
