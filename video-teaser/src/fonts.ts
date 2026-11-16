import {continueRender, delayRender, staticFile} from 'remotion';

/**
 * The REAL Planify webfonts (Archivo + Fraunces, exactly the families the app
 * loads in public/assets/css/planify.css), served locally so the render has
 * zero network dependency. Loading is gated with delayRender so no frame is
 * ever painted with fallback fonts.
 */

const FILES = ['Archivo-var.woff2', 'Fraunces-var.woff2'] as const;
const DEFS: Array<{family: string; weight: string}> = [
  {family: 'Archivo', weight: '400'},
  {family: 'Archivo', weight: '500'},
  {family: 'Archivo', weight: '600'},
  {family: 'Archivo', weight: '700'},
  {family: 'Fraunces', weight: '600'},
  {family: 'Fraunces', weight: '700'},
];

const fileFor = (family: string) =>
  FILES.find((f) => f.toLowerCase().startsWith(family.toLowerCase())) ?? FILES[0];

const handle = delayRender('load-planify-fonts');

Promise.all(
  DEFS.map((d) =>
    new FontFace(d.family, `url(${staticFile('assets/fonts/' + fileFor(d.family))})`, {
      weight: d.weight,
      display: 'block',
    })
      .load()
      .then((face) => (document.fonts as unknown as {add: (f: FontFace) => void}).add(face))
  )
)
  .then(() => continueRender(handle))
  .catch((err) => {
    console.error('font load failed', err);
    continueRender(handle);
  });
