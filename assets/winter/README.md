# Owner winter artwork

Supplied by the site owner on 2026-12-08 from skm-hat/out. Originals are preserved byte-for-byte; the site renders the same paths in WinterHat with instance-scoped IDs and global stylesheet animation rules. The original logo image is not embedded or replaced.

The standalone demo uses a global, frame-dependent pointer loop. It is intentionally not copied. Site wind uses the existing bounded local snow controller and its CSS variables. Reduced motion resets wind transforms; hidden tabs pause the CSS timelines through the same controller. Original geometry/placement translate(0 -4) is retained.

- owner-hat-animated.svg SHA256: `bfec0e965106b3ca8b4bc1a0f526089b511bf0dd38d21750752f8c1995fb692a`
- owner-hat-static.svg SHA256: `872213672bb17df959913d749bdaa37ccda3079b168b2d338e41d4d15c49968f`

## matte-v1 derivative (PR1/PR2 of the winter spec)

Originals above are untouched. skm-hat-matte-v1-static.svg / -animated.svg and the 44/56 px @1x/2x/3x PNGs are generated from components/winter-details.tsx (palette tokens --winter-* in app/globals.css). See matte-v1-manifest.json for hashes, anchors and changes; palette-review-44-56.png shows the hat at real size on the site dark background. Pink dome gradient, running shine and blue edge were removed; the pompom now rotates about a neck joint that overlaps cloth and pompom.
